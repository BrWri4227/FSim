import type { AircraftState } from '../types/aircraft'
import type { MissileSpec } from '../types/weapons'
import type { Aircraft } from '../entities/Aircraft'
import { v3sub, v3len, quatRotateVec, offAxisDeg } from '../utils/MathUtils'

/** With nothing designated, a heat-seeker only takes a bandit this close to the nose. */
export const BORESIGHT_CONE_DEG = 30

export interface SeekerDesignations {
  lockedId: string | null
  helmetId: string | null
  selectedId: string | null
}

/**
 * What a heat-seeker would guide on if fired now, or null. The launch and the
 * seeker tone both use this, so the tone never promises a different target.
 */
export function irSeekerTarget(
  own: AircraftState,
  spec: MissileSpec,
  enemies: Aircraft[],
  d: SeekerDesignations,
): Aircraft | null {
  const nose = quatRotateVec(own.attitudeQuat, [1, 0, 0])
  const gimbal = spec.irSeeker?.gimbalLimitDeg ?? BORESIGHT_CONE_DEG
  const find = (id: string | null) => (id ? enemies.find(e => e.entityId === id) : undefined)
  const rangeTo = (e: Aircraft) => v3len(v3sub(e.state.positionNED, own.positionNED))
  const angleTo = (e: Aircraft) => offAxisDeg(nose, v3sub(e.state.positionNED, own.positionNED))

  // A radar lock is a deliberate choice: never swap it for another aircraft.
  const locked = find(d.lockedId)
  if (locked) return angleTo(locked) <= gimbal ? locked : null

  const helmet = spec.irSeeker?.hmsCapable ? find(d.helmetId) : undefined
  if (helmet && angleTo(helmet) <= gimbal) return helmet

  const inReach = (e: Aircraft, cone: number) => rangeTo(e) <= spec.maxRangeM && angleTo(e) <= cone
  const selected = find(d.selectedId)
  if (selected && inReach(selected, gimbal)) return selected

  let best: Aircraft | null = null
  for (const e of enemies) {
    if (inReach(e, BORESIGHT_CONE_DEG) && (!best || rangeTo(e) < rangeTo(best))) best = e
  }
  return best
}
