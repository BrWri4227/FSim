import type { AirHit, CombatBatch, HitEvent } from './MultiplayerTypes'

export const BATCH_INTERVAL_SEC = 0.1

export class CombatBatcher {
  private air: AirHit[] = []
  private ageSec = 0

  add({ sourceId, targetId, weapon, zone, severity }: HitEvent): void {
    const entry = this.air.find(hit => hit.sourceId === sourceId && hit.targetId === targetId && hit.weapon === weapon)
    if (!entry) {
      this.air.push({ sourceId, targetId, weapon, parts: [[zone, severity, 1]] })
      return
    }
    const part = entry.parts.find(([hitZone, hitSeverity]) => hitZone === zone && hitSeverity === severity)
    if (part) part[2]++
    else entry.parts.push([zone, severity, 1])
  }

  flush(dtSec: number): CombatBatch | null {
    if (this.air.length === 0) return null
    this.ageSec += dtSec
    // Six steps of 1/60 can sum a fraction below 0.1 in floating point.
    return this.ageSec + Number.EPSILON >= BATCH_INTERVAL_SEC ? this.flushNow() : null
  }

  flushNow(): CombatBatch | null {
    if (this.air.length === 0) return null
    const batch = { air: this.air }
    this.air = []
    this.ageSec = 0
    return batch
  }
}
