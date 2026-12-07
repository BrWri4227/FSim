import type { IRSeekerSpec } from '../types/weapons'
import type { AircraftState } from '../types/aircraft'
import type { AircraftSpec } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import { v3norm, v3dot, quatRotateVec, RAD2DEG } from '../utils/MathUtils'

export function computeHeatSignatureKW(
  spec: AircraftSpec,
  state: AircraftState,
  seekerToTargetNED: Vec3
): number {
  const dir = v3norm(seekerToTargetNED)

  // Aspect: dot of missile-to-target with the target's forward.
  //
  // This used to read the first three components of the attitude quaternion as
  // if they were a direction. They are (w, x, y), which is not a vector at all:
  // a target heading due south produced [0, 0, 0], so the hottest possible
  // aspect — straight up the tailpipe — scored as neutral, and every heading
  // other than due north was simply wrong.
  const forward = quatRotateVec(state.attitudeQuat, [1, 0, 0])
  // `dir` points from the seeker to the target, so it lines up with the
  // target's forward when the seeker sits behind it looking up the tailpipe.
  const aspect = v3dot(dir, forward)   // 1=tail-on, -1=head-on

  // Tail-on has highest signature. This used to read `-aspect`, which gave the
  // 4× tailpipe bonus to a head-on seeker and the cool nose to one in trail.
  const aspectFactor = 1.0 + Math.max(0, aspect) * 3.0
  return spec.heatSignatureBaseKW * aspectFactor * (0.5 + state.throttle * 0.5)
}

/** Flare effectiveness against a seeker dead ahead of the target, as a fraction of tail-on. */
export const HEAD_ON_FLARE_EFFECTIVENESS = 0.35

/**
 * How well a flare works given where the seeker sits relative to the target.
 *
 * Seen from behind, a flare falls back toward the seeker and stays inside its
 * field of view, overlapping the tailpipe it is imitating. Seen from the front,
 * the flare drops away behind the target and opens from it at the target's
 * full speed, so the seeker sees two separating sources and keeps the one
 * still on its track. Scales linearly from 1 (tail-on) to
 * {@link HEAD_ON_FLARE_EFFECTIVENESS} (head-on).
 */
export function flareAspectEffectiveness(state: AircraftState, seekerToTargetNED: Vec3): number {
  const forward = quatRotateVec(state.attitudeQuat, [1, 0, 0])
  const aspect = v3dot(v3norm(seekerToTargetNED), forward) // 1=tail-on, -1=head-on
  const t = (aspect + 1) / 2
  return HEAD_ON_FLARE_EFFECTIVENESS + (1 - HEAD_ON_FLARE_EFFECTIVENESS) * t
}

export function angleBetweenVecsRad(a: Vec3, b: Vec3): number {
  const dot = v3dot(v3norm(a), v3norm(b))
  return Math.acos(Math.max(-1, Math.min(1, dot)))
}

/** Power a seeker at `seekerPos` receives from a source radiating `heatKW` at `sourcePos` (heat / range²). */
export function irradiance(heatKW: number, seekerPos: Vec3, sourcePos: Vec3): number {
  const dx = sourcePos[0] - seekerPos[0]
  const dy = sourcePos[1] - seekerPos[1]
  const dz = sourcePos[2] - seekerPos[2]
  return heatKW / Math.max(1, dx * dx + dy * dy + dz * dz)
}

/**
 * Roll whether a flare seduces the seeker.
 *
 * Both arguments are irradiance at the seeker (see `irradiance`), not raw
 * radiated power. The gate used to demand a flare's raw power be 1.5× the
 * target's, which a fresh 400-unit flare can never be against an Su-27 or
 * Su-35 seen from behind in afterburner (~280–300) — flares failed in exactly
 * the geometry they exist for. Now the flare just has to outshine the target
 * as the seeker sees it, so a burned-down flare or a hot, close target still
 * wins, and which seeker is fooled is left to `flareRejectionCapability`.
 */
export function evaluateFlareSeduction(
  seekerSpec: IRSeekerSpec,
  targetIrradiance: number,
  flareIrradiance: number,
  /** Geometry multiplier from `flareAspectEffectiveness`; 1 = tail-on. */
  aspectEffectiveness = 1,
): boolean {
  if (flareIrradiance < targetIrradiance) return false
  const susceptibility = (1 - seekerSpec.flareRejectionCapability) * aspectEffectiveness
  return Math.random() < susceptibility
}

export interface ScoredFlare {
  positionNED: [number, number, number]
  velocityNED?: [number, number, number]
  heatSignatureKW: number
  ageSec: number
}

/**
 * Select the flare a seeker would most fixate on.
 * Scores each candidate by perceived irradiance (heatKW / dist²) after confirming
 * it falls within the seeker's gimbal cone from the missile boresight.
 * Separating scoring from the binary seduction roll lets pulling a hot flare
 * into the FOV matter independently of the random susceptibility check.
 */
export function selectBestFlare(
  missilePos: Vec3,
  missileVelUnit: Vec3,
  seekerGimbalDeg: number,
  flares: ReadonlyArray<ScoredFlare>,
): ScoredFlare | null {
  let best: ScoredFlare | null = null
  let bestScore = 0

  for (const flare of flares) {
    if (flare.heatSignatureKW <= 0) continue
    const dx = flare.positionNED[0] - missilePos[0]
    const dy = flare.positionNED[1] - missilePos[1]
    const dz = flare.positionNED[2] - missilePos[2]
    const dist2 = dx * dx + dy * dy + dz * dz
    if (dist2 < 1) continue

    const dist = Math.sqrt(dist2)
    const flareDir = [dx / dist, dy / dist, dz / dist] as Vec3
    const cosAngle = v3dot(missileVelUnit, flareDir)
    const offBoresightDeg = Math.acos(Math.max(-1, Math.min(1, cosAngle))) * RAD2DEG
    if (offBoresightDeg > seekerGimbalDeg) continue

    // Perceived irradiance falls off with inverse square of range
    const score = flare.heatSignatureKW / dist2
    if (score > bestScore) { bestScore = score; best = flare }
  }

  return best
}
