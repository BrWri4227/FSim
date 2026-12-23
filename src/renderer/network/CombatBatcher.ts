import { MAX_BATCH_AIR, MAX_HIT_PARTS, MAX_PART_REPEATS } from '../../shared/network/validation'
import type { AirHit, CombatBatch, HitEvent, HitPart } from './MultiplayerTypes'

export const BATCH_INTERVAL_SEC = 0.1

export class CombatBatcher {
  private readonly pending: AirHit[][] = []
  private ageSec = 0

  add({ sourceId, targetId, weapon, zone, severity }: HitEvent): void {
    const part: HitPart = [zone, severity, 1]
    const air = this.pending.at(-1)
    if (air) {
      const entry = air.find(hit => hit.sourceId === sourceId && hit.targetId === targetId && hit.weapon === weapon)
      if (entry) {
        const existing = entry.parts.find(([hitZone, hitSeverity]) => hitZone === zone && hitSeverity === severity)
        if (existing && existing[2] < MAX_PART_REPEATS) {
          existing[2]++
          return
        }
        if (!existing && entry.parts.length < MAX_HIT_PARTS) {
          entry.parts.push(part)
          return
        }
      } else if (air.length < MAX_BATCH_AIR) {
        air.push({ sourceId, targetId, weapon, parts: [part] })
        return
      }
    }
    this.pending.push([{ sourceId, targetId, weapon, parts: [part] }])
  }

  flush(dtSec: number): CombatBatch | null {
    if (this.pending.length === 0) return null
    this.ageSec += dtSec
    // Six steps of 1/60 can sum a fraction below 0.1 in floating point.
    return this.ageSec + Number.EPSILON >= BATCH_INTERVAL_SEC ? this.flushNow() : null
  }

  flushNow(): CombatBatch | null {
    const air = this.pending.shift()
    if (!air) return null
    this.ageSec = 0
    return { air }
  }
}
