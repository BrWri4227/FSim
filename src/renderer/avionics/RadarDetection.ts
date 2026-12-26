import type { AircraftSpec, AircraftState } from '../types/aircraft'
import type { RadarState } from '../types/radar'
import type { Quat, Vec3 } from '../types/common'
import { RAD2DEG, clamp, quatConjugate, quatRotateVec, v3len, v3sub } from '../utils/MathUtils'

// Blake radar range equation (simplified)
// R_max = ( P_t * G^2 * lambda^2 * sigma / ((4*pi)^3 * P_min * L) )^(1/4)
export function computeDetectionRange(spec: AircraftSpec, targetRcsM2: number): number {
  // Approximate radar parameters from aircraft type
  const Pt   = spec.nation === 'USA' ? 12000 : 10000  // Watts
  const G    = 2000  // linear gain
  const freq = 10e9  // Hz
  const c    = 3e8
  const lambda = c / freq
  // Realistic minimum detectable signal for a narrowband fighter radar
  // (1e-15 ≈ -120 dBm → ~75 km against 5 m² target for APG-68 class)
  const Pmin = 1e-15
  const L    = 6      // system losses (linear)

  const numerator = Pt * G * G * lambda * lambda * targetRcsM2
  const denominator = Math.pow(4 * Math.PI, 3) * Pmin * L
  return Math.pow(numerator / denominator, 0.25)
}

/** Half-width of the azimuth beam, degrees. */
export const SCAN_BEAM_HALF_AZ_DEG = 3
/** Half-height of each elevation bar, degrees. Bars are spaced 2× this so they tile without gaps. */
export const SCAN_BAR_HALF_EL_DEG = 6

/** How far off the nose (azimuth and elevation) the antenna can physically point. */
const ANTENNA_LIMIT_DEG = 60
/** Nose pitch the level scan ignores: the centre of the outermost bar, so the nose is always covered. */
const LEVEL_SCAN_MAX_PITCH_DEG = 18

/** True when a line of sight (NED, from own-ship) is one the antenna can point along. */
export function isWithinAntennaLimits(attitudeQuat: Quat, toTargetNED: Vec3): boolean {
  const body = quatRotateVec(quatConjugate(attitudeQuat), toTargetNED)
  const range = v3len(body)
  if (range < 1) return true
  const azDeg = Math.atan2(body[1], body[0]) * RAD2DEG
  const elDeg = Math.asin(clamp(-body[2] / range, -1, 1)) * RAD2DEG
  return Math.abs(azDeg) <= ANTENNA_LIMIT_DEG && Math.abs(elDeg) <= ANTENNA_LIMIT_DEG
}

/**
 * Elevation above the horizon that the bars are centred on. The horizon itself in ordinary
 * flight; in a steep climb or dive the pattern follows, so it never leaves the nose uncovered.
 */
export function scanCentreElDeg(attitudeQuat: Quat): number {
  const nose = quatRotateVec(attitudeQuat, [1, 0, 0])
  const pitchDeg = Math.atan2(-nose[2], Math.hypot(nose[0], nose[1])) * RAD2DEG
  return pitchDeg - clamp(pitchDeg, -LEVEL_SCAN_MAX_PITCH_DEG, LEVEL_SCAN_MAX_PITCH_DEG)
}

/**
 * Azimuth and elevation of a line of sight (NED, from own-ship) in the scan's own frame:
 * lined up with the nose heading but held level, so banking does not move a contact.
 */
export function scanAngles(attitudeQuat: Quat, toTargetNED: Vec3): { azDeg: number; elDeg: number } {
  const nose = quatRotateVec(attitudeQuat, [1, 0, 0])
  const horizontal = Math.hypot(nose[0], nose[1])
  // Straight up or down has no heading; any will do for that instant.
  const ch = horizontal > 1e-6 ? nose[0] / horizontal : 1
  const sh = horizontal > 1e-6 ? nose[1] / horizontal : 0
  const centre = scanCentreElDeg(attitudeQuat) / RAD2DEG
  const cc = Math.cos(centre), sc = Math.sin(centre)

  const [n, e, d] = toTargetNED
  const ahead = n * ch + e * sh
  const forward = ahead * cc - d * sc
  const right = e * ch - n * sh
  const up = -(ahead * sc + d * cc)
  return {
    azDeg: Math.atan2(right, forward) * RAD2DEG,
    elDeg: Math.atan2(up, Math.hypot(forward, right)) * RAD2DEG,
  }
}

/**
 * True when the target lies inside the beam during this frame's sweep.
 *
 * The beam moves from `prevAzDeg` to `radarState.azimuthDeg` within one frame, so the whole
 * swept arc counts — otherwise a slow frame (azimuth step > beam width) jumps over targets.
 */
export function isInScanBeam(
  radarState: RadarState,
  ownState: AircraftState,
  targetState: AircraftState,
  prevAzDeg: number = radarState.azimuthDeg
): boolean {
  const toTarget = v3sub(targetState.positionNED, ownState.positionNED)
  if (v3len(toTarget) < 1) return false
  const { azDeg, elDeg } = scanAngles(ownState.attitudeQuat, toTarget)

  const lo = Math.min(prevAzDeg, radarState.azimuthDeg) - SCAN_BEAM_HALF_AZ_DEG
  const hi = Math.max(prevAzDeg, radarState.azimuthDeg) + SCAN_BEAM_HALF_AZ_DEG
  const azInBeam = azDeg >= lo && azDeg <= hi
  const elInBeam = Math.abs(elDeg - radarState.elevationBarDeg) <= SCAN_BAR_HALF_EL_DEG

  return azInBeam && elInBeam && isWithinAntennaLimits(ownState.attitudeQuat, toTarget)
}
