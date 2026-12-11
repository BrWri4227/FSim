/**
 * Terrain contact severity.
 *
 * The integrator's ground clamp only stops the aircraft sinking through the
 * surface — it pushes the position up and zeroes a descending vertical speed.
 * Judging damage purely on that vertical sink rate meant a jet flying level
 * (sink ≈ 0) into a hillside was simply lifted onto the slope and slid up it,
 * and a gear-up Mach 1 pass at sea level skipped along the water unharmed.
 *
 * These helpers measure contact against the terrain *normal* instead, so a
 * flat runway still reads as plain sink rate while a slope converts forward
 * speed into impact speed.
 */

/** Gear-down impact speed (m/s) above which the airframe fails outright. */
export const GEAR_STRUCTURAL_IMPACT_MS = 9
/** Gear-up (belly) impact speed (m/s) above which the airframe fails outright. */
export const BELLY_STRUCTURAL_IMPACT_MS = 6
/** Ground speed (m/s, ≈195 kt) above which any gear-up contact is a crash. */
export const BELLY_MAX_GROUND_SPEED_MS = 100
/** Bank (deg) beyond which a moving ground contact is a wingtip strike. */
export const WINGTIP_STRIKE_ROLL_DEG = 60
/** Ground speed (m/s) below which a high-bank contact is just a tip-over. */
export const WINGTIP_STRIKE_MIN_SPEED_MS = 20

/** Finite-difference step (m) for the terrain gradient. */
const GRADIENT_STEP_M = 5

/**
 * Terrain slope at a point as dh/dN and dh/dE (metres of rise per metre).
 * `heightAt` takes NED north/east and returns surface elevation, m MSL.
 */
export function terrainGradient(
  heightAt: (northM: number, eastM: number) => number,
  northM: number,
  eastM: number,
): { dhdN: number; dhdE: number } {
  const h = GRADIENT_STEP_M
  return {
    dhdN: (heightAt(northM + h, eastM) - heightAt(northM - h, eastM)) / (2 * h),
    dhdE: (heightAt(northM, eastM + h) - heightAt(northM, eastM - h)) / (2 * h),
  }
}

/**
 * Speed (m/s) at which the aircraft is driving into the terrain surface, along
 * the surface normal. Zero when moving parallel to or away from the ground.
 *
 * On flat ground this is exactly the sink rate (NED +down velocity), so landing
 * grading is unchanged; on a slope, horizontal speed toward rising ground counts.
 */
export function terrainImpactSpeedMS(
  velocityNED: readonly [number, number, number],
  dhdN: number,
  dhdE: number,
): number {
  // Surface u = h(N,E) with u = -D. Upward normal in NED is (-hN, -hE, -1)/|n|;
  // speed into the surface is -(v · n̂).
  const into = (dhdN * velocityNED[0] + dhdE * velocityNED[1] + velocityNED[2]) /
    Math.sqrt(dhdN * dhdN + dhdE * dhdE + 1)
  return Math.max(0, into)
}

export interface GroundContactInput {
  impactSpeedMS: number
  groundSpeedMS: number
  rollDeg: number
  /** Rolling on locked, intact gear right now. */
  gearOk: boolean
  /**
   * Whether the wheels took this contact when it began. Grades the impact, so
   * a gear that collapses during a touchdown is not then re-judged as a belly
   * landing on the next tick while the jet is still sinking. Defaults to gearOk.
   */
  gearOkAtTouchdown?: boolean
}

/**
 * True when a contact with the ground destroys the airframe regardless of
 * whether it is the first tick of contact — flying into a hillside, a fast
 * gear-up contact, or dragging a wingtip at speed.
 */
export function isLethalGroundContact(c: GroundContactInput): boolean {
  const impactLimit = (c.gearOkAtTouchdown ?? c.gearOk) ? GEAR_STRUCTURAL_IMPACT_MS : BELLY_STRUCTURAL_IMPACT_MS
  if (c.impactSpeedMS > impactLimit) return true
  if (!c.gearOk && c.groundSpeedMS > BELLY_MAX_GROUND_SPEED_MS) return true
  if (Math.abs(c.rollDeg) > WINGTIP_STRIKE_ROLL_DEG && c.groundSpeedMS > WINGTIP_STRIKE_MIN_SPEED_MS) return true
  return false
}
