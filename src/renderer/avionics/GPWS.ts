import { carrierPattern } from '../mission/CarrierApproach'
import { approachData } from '../mission/Approach'
import type { AircraftState } from '../types/aircraft'
import { getAGLM } from '../scene/Terrain'
import { mToFt } from '../utils/Units'

export class GPWS {
  private lastAglFt = 0
  private warningCooldown = 0
  private readonly WARN_INTERVAL = 3.0

  update(state: Pick<AircraftState, 'positionNED' | 'velocityNED' | 'onGround' | 'gearDown' | 'gearPosition' | 'gearCollapsed'>, dt: number, audioCallback: (event: 'PULL_UP' | 'PULL_UP_URGENT') => void): void {
    if (this.warningCooldown > 0) {
      this.warningCooldown -= dt
    }

    const aglFt = mToFt(getAGLM(state.positionNED))
    const climbRateFtMin = (aglFt - this.lastAglFt) / dt * 60
    this.lastAglFt = aglFt

    const descending = climbRateFtMin < -200

    if (state.onGround || carrierPattern(state)) return
    // A normal descent on final otherwise repeats the terrain call all the
    // way through the flare. Keep calls for excess closure and short landings.
    if (state.gearDown && state.gearPosition === 1 && !state.gearCollapsed && aglFt < 500) {
      const a = approachData(state)
      const runwayHeight = Math.max(0, a.distance + 300) * Math.tan(Math.PI / 60)
      const aligned = Math.abs(a.offset) < 30 && Math.abs(state.velocityNED[1]) < 5
      const onPath = a.height > runwayHeight - 10 && a.height < runwayHeight + 22
      if (a.onFinal && aligned && onPath && a.sink <= 5 && climbRateFtMin > -1200) return
    }

    if (this.warningCooldown <= 0) {
      if (aglFt < 200 && descending) {
        audioCallback('PULL_UP_URGENT')
        this.warningCooldown = 1.5
      } else if (aglFt < 500 && descending) {
        audioCallback('PULL_UP')
        this.warningCooldown = this.WARN_INTERVAL
      }
    }
  }
}
