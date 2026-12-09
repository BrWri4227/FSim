import type { AircraftSpec, AircraftState } from '../types/aircraft'
import type { RadarState } from '../types/radar'
import { v3sub } from '../utils/MathUtils'
import { quatRotateVec, quatConjugate } from '../utils/MathUtils'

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
  const toTargetBody = quatRotateVec(quatConjugate(ownState.attitudeQuat), toTarget)

  // Az/el of target in body frame
  const range = Math.sqrt(toTargetBody[0]**2 + toTargetBody[1]**2 + toTargetBody[2]**2)
  if (range < 1) return false
  const azDeg = Math.atan2(toTargetBody[1], toTargetBody[0]) * (180/Math.PI)
  const elDeg = Math.asin(-toTargetBody[2] / range) * (180/Math.PI)

  const lo = Math.min(prevAzDeg, radarState.azimuthDeg) - SCAN_BEAM_HALF_AZ_DEG
  const hi = Math.max(prevAzDeg, radarState.azimuthDeg) + SCAN_BEAM_HALF_AZ_DEG
  const azInBeam = azDeg >= lo && azDeg <= hi
  const elInBeam = Math.abs(elDeg - radarState.elevationBarDeg) <= SCAN_BAR_HALF_EL_DEG

  return azInBeam && elInBeam
}
