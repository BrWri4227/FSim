import type { HMSState } from '../types/ir'
import type { AircraftState } from '../types/aircraft'
import type { Aircraft } from '../entities/Aircraft'
import { v3sub, v3len, quatRotateVec, offAxisDeg } from '../utils/MathUtils'

/** The helmet takes the bandit nearest the line of sight, inside this cone and range. */
export const HMS_CONE_DEG = 10
const HMS_RANGE_M = 12_000

export class HMS {
  state: HMSState = {
    cursorAzDeg: 0, cursorElDeg: 0,
    locked: false, lockedEntityId: null, enabled: true
  }

  /** Designate whatever the pilot is looking at. */
  update(ownState: AircraftState, enemies: Aircraft[]): void {
    if (!this.state.enabled) {
      this.breakLock()
      return
    }
    const az = this.state.cursorAzDeg * (Math.PI / 180)
    const el = this.state.cursorElDeg * (Math.PI / 180)
    const look = quatRotateVec(ownState.attitudeQuat, [
      Math.cos(el) * Math.cos(az),
      Math.cos(el) * Math.sin(az),
      -Math.sin(el),
    ])

    let bestId: string | null = null
    let bestDeg = HMS_CONE_DEG
    for (const e of enemies) {
      const los = v3sub(e.state.positionNED, ownState.positionNED)
      if (v3len(los) > HMS_RANGE_M) continue
      const deg = offAxisDeg(look, los)
      if (deg <= bestDeg) { bestDeg = deg; bestId = e.entityId }
    }
    if (bestId) this.lockOn(bestId)
    else this.breakLock()
  }

  /** Head direction: azimuth positive right, elevation positive up. */
  setHeadDir(azDeg: number, elDeg: number): void {
    this.state.cursorAzDeg = azDeg
    this.state.cursorElDeg = elDeg
  }

  lockOn(entityId: string): void {
    this.state.locked = true
    this.state.lockedEntityId = entityId
  }

  breakLock(): void {
    this.state.locked = false
    this.state.lockedEntityId = null
  }
}
