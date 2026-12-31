import type { MissileSpec } from '../types/weapons'
import { computeAtmosphere } from '../physics/Atmosphere'

/**
 * The missile energy model, shared by the flying missile and the HUD launch
 * zone so the displayed ranges are the ranges the weapon can actually reach.
 */

/** Speed the boost phase adds on top of the sustained thrust, over {@link BOOST_SEC}. */
export const LAUNCH_IMPULSE_MS = 120
/** How long the boost lasts once the motor lights. */
export const BOOST_SEC = 0.5
/** Downward push from the ejector rack. */
export const EJECT_SPEED_MS = 7
/** Free fall between leaving the rack and motor ignition. */
export const EJECT_DROP_SEC = 0.4

/**
 * RAIL: the motor lights in place and drives the missile off forward.
 * EJECT: pushed clear of the jet, then the motor lights.
 * SURFACE: off a ground launcher at full launch speed.
 */
export type LaunchMode = 'RAIL' | 'EJECT' | 'SURFACE'

/** Seconds after release at which the motor lights and at which the missile may steer. */
export const LAUNCH_TIMING: Readonly<Record<'RAIL' | 'EJECT', { igniteSec: number; guideSec: number }>> = {
  RAIL: { igniteSec: 0, guideSec: 0.2 },
  EJECT: { igniteSec: EJECT_DROP_SEC, guideSec: EJECT_DROP_SEC + 0.15 },
}
/** After burnout an air-to-air missile slower than this can no longer intercept. */
export const MIN_CONTROL_SPEED_MS = 300
/** Speed lost to induced drag, per unit of sideways guidance acceleration. */
export const INDUCED_DRAG_FRACTION = 0.15
/**
 * Straight-line range overstates what a guided shot reaches (gravity, loft and
 * steering corrections). Measured against full flyouts of every missile.
 */
const GUIDED_RANGE_FRACTION = 0.85

export function missileDragAccel(spec: MissileSpec, altM: number, speedMS: number): number {
  const rho = computeAtmosphere(Math.max(0, altM), speedMS).densityKgM3
  const area = Math.PI * (spec.bodyDiameterM / 2) ** 2
  return (0.5 * rho * spec.dragCd * (spec.flightDragFactor ?? 1) * area * speedMS * speedMS) / spec.massKg
}

/**
 * Farthest range from which a straight shot still reaches the target.
 *
 * @param targetClosingMS target speed toward the launcher; negative when it runs.
 */
export function kinematicRangeM(
  spec: MissileSpec,
  altM: number,
  ownSpeedMS: number,
  targetClosingMS: number,
): number {
  const dt = 0.1
  let speed = ownSpeedMS + LAUNCH_IMPULSE_MS
  let flown = 0
  let best = 0
  for (let t = dt; t <= spec.batteryLifeSec; t += dt) {
    const burning = t <= spec.burnTimeSec
    const thrust = burning ? spec.maxThrustN / spec.massKg : 0
    speed += (thrust - missileDragAccel(spec, altM, speed)) * dt
    flown += speed * dt
    if (!burning && speed < MIN_CONTROL_SPEED_MS) break
    best = Math.max(best, flown + targetClosingMS * t)
  }
  return best * GUIDED_RANGE_FRACTION
}
