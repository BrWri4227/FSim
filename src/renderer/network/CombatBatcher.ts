import {
  MAX_BATCH_AIR, MAX_BATCH_GROUND, MAX_GROUND_ROUNDS, MAX_HIT_PARTS, MAX_PART_REPEATS,
} from '../../shared/network/validation'
import type { ExtraHit } from '../combat/CombatEvents'
import type { AirHit, CombatBatch, GroundHit, HitEvent, HitPart } from './MultiplayerTypes'

export const BATCH_INTERVAL_SEC = 0.1

/** Both lists as one, counting equal hits together; null when that breaks a message limit. */
function mergeParts(current: readonly HitPart[], added: readonly HitPart[]): HitPart[] | null {
  const merged = current.map((part): HitPart => [...part])
  for (const [zone, severity, repeats] of added) {
    const existing = merged.find(([z, s]) => z === zone && s === severity)
    if (existing) existing[2] += repeats
    else merged.push([zone, severity, repeats])
  }
  return merged.length <= MAX_HIT_PARTS && merged.every(([, , repeats]) => repeats <= MAX_PART_REPEATS) ? merged : null
}

export class CombatBatcher {
  private readonly pending: AirHit[][] = []
  private readonly ground: GroundHit[][] = []
  private ageSec = 0

  /**
   * Queue one hit. `extraHits` are the other zones of the same detonation: they
   * travel in the same entry, never split over two batches, so the victim takes
   * them as one event.
   */
  add({ sourceId, targetId, weapon, zone, severity }: HitEvent, extraHits: readonly ExtraHit[] = []): void {
    const parts: HitPart[] = [[zone, severity, 1], ...extraHits.map(([z, s]): HitPart => [z, s, 1])]
    // The newest entry of this kind in any waiting batch, not only the last: with more shooters than one
    // batch holds, each would otherwise open a new batch every time and the queue would grow without end.
    let entry: AirHit | undefined
    for (let i = this.pending.length - 1; i >= 0 && !entry; i--) {
      entry = this.pending[i]!.find(hit => hit.sourceId === sourceId && hit.targetId === targetId && hit.weapon === weapon)
    }
    if (entry) {
      const merged = mergeParts(entry.parts, parts)
      if (merged) {
        entry.parts = merged
        return
      }
    } else {
      const air = this.pending.at(-1)
      if (air && air.length < MAX_BATCH_AIR) {
        air.push({ sourceId, targetId, weapon, parts })
        return
      }
    }
    this.pending.push([{ sourceId, targetId, weapon, parts }])
  }

  /**
   * Queue one ground hit, summed with others of its kind on the same unit.
   * Armour is a constant factor, so the sum does the same damage.
   */
  addGround({ targetId, kind, raw, rounds }: GroundHit): void {
    const batch = this.ground.at(-1)
    const entry = batch?.find(hit => hit.targetId === targetId && hit.kind === kind)
    if (entry && entry.rounds + rounds <= MAX_GROUND_ROUNDS) {
      entry.raw += raw
      entry.rounds += rounds
    } else if (batch && !entry && batch.length < MAX_BATCH_GROUND) {
      batch.push({ targetId, kind, raw, rounds })
    } else {
      this.ground.push([{ targetId, kind, raw, rounds }])
    }
  }

  flush(dtSec: number): CombatBatch | null {
    if (this.pending.length === 0 && this.ground.length === 0) return null
    this.ageSec += dtSec
    // Six steps of 1/60 can sum a fraction below 0.1 in floating point.
    return this.ageSec + Number.EPSILON >= BATCH_INTERVAL_SEC ? this.flushNow() : null
  }

  flushNow(): CombatBatch | null {
    const air = this.pending.shift()
    const ground = this.ground.shift()
    if (!air && !ground) return null
    this.ageSec = 0
    return { ...(air && { air }), ...(ground && { ground }) }
  }
}
