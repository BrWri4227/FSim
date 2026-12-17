/**
 * Air-to-ground guidance: the AGM branch of MissileSystem's guidance state
 * machine, moved here so ground-attack seeker work does not edit
 * MissileSystem.update. Track 2 extends this for Maverick seeker lock in
 * Phase 10.
 */
import type { MissileState } from '../types/weapons'
import type { GroundTarget } from '../entities/GroundTarget'
import type { Vec3 } from '../types/common'

/**
 * Air-to-ground guidance — fixed-point pursuit against a GroundTarget.
 *
 * A live target sets IR_TRACK with a lock, refreshes the last-known point and
 * returns copies of its position and velocity to steer at. A destroyed or
 * missing target drops the round to COAST onto that last-known point (once:
 * a round already coasting is left as it is) and returns null.
 */
export function updateAGMGuidance(
  m: MissileState,
  gt: GroundTarget | undefined,
): { targetPos: Vec3; targetVel: Vec3 } | null {
  if (gt && !gt.state.destroyed) {
    const gtVel = gt.state.velocityNED as [number, number, number]
    const targetPos = [...gt.state.positionNED] as [number, number, number]
    const targetVel = [...gtVel] as [number, number, number]
    m.lastKnownTargetPos = [...targetPos] as [number, number, number]
    m.lastKnownTargetVel = [...targetVel] as [number, number, number]
    m.locked = true
    m.guidanceMode = 'IR_TRACK'
    return { targetPos, targetVel }
  }
  if (m.guidanceMode !== 'COAST') {
    // Target destroyed or not found — coast onto last known point
    m.guidanceMode = 'COAST'
    m.locked = false
  }
  return null
}
