import type { ControlInputs } from '../../types/aircraft'
import type { AIAircraft } from '../AIAircraft'
import { clamp } from '../../utils/MathUtils'
import { neutralControls } from '../../input/neutralControls'

const G = 9.80665
const RAD = Math.PI / 180

/** Commanded turn rate (1/s) per radian of track error: a ~3 s heading capture. */
const TRACK_TURN_RATE_GAIN = 0.35
/** Roll stick per degree of bank error (stick is a roll-rate command, bank hold at centre). */
const ROLL_STICK_PER_DEG = 0.035
const ROLL_STICK_MAX = 0.8
/** Flight-path loop: pitch rate (rad/s) per radian of flight-path-angle error. */
const GAMMA_GAIN = 1.2
/** Flight-path loop: load-factor authority either side of the turn's own G. */
const PITCH_MAX_DELTA_G = 1.5
/** Bank the FBW's own turn compensation stops at (Aircraft.attitudeHoldRate clamps here). */
const FBW_TURN_COMP_BANK_DEG = 60
/** Steepest climb or dive the director will ask for. */
const MAX_GAMMA_RAD = 25 * RAD
/** Speed loop: throttle per m/s of TAS error, and per m/s·s. */
const THROTTLE_KP = 0.04
const THROTTLE_KI = 0.012
/** Speed brake out when this much too fast (m/s) with the throttle already at idle. */
const SPEED_BRAKE_OVERSPEED_MS = 12

export interface DirectorLimits {
  /** Bank limit (deg). */
  maxBankDeg: number
  /**
   * Turn rate (rad/s, + right) the wanted velocity is itself rotating at — the
   * leader's turn, or an orbit's. Without it the track loop lags a steady turn
   * by turnRate / gain (~9° at 3°/s), and the slot error builds up behind it.
   */
  turnRateFF?: number
}

/**
 * Fly a velocity vector the way a pilot flies a flight director: track from
 * bank, climb angle from pitch rate, speed from throttle.
 *
 * The REJOIN / COVER / RTB behaviours used to point the nose at a point with
 * raw stick — full deflection whenever the point was behind them, and a
 * throttle that ramped a fixed step every frame, so it slammed 0 ↔ 1. This
 * instead uses the same channels as the player's autopilot: roll stick as a
 * roll-rate command with bank hold at centre, and a pitch-rate command flown
 * by the FBW's neutral-stick attitude hold, which also carries the pull a
 * level turn needs. The throttle is a PI loop on true airspeed.
 *
 * `vDesNED` is the velocity wanted, in m/s (NED, +z down).
 */
export function flyVelocity(
  self: AIAircraft,
  vDesNED: readonly [number, number, number],
  dt: number,
  limits: DirectorLimits,
): ControlInputs {
  const s = self.state
  const [vn, ve, vd] = s.velocityNED
  const speed = Math.max(Math.hypot(vn, ve, vd), 50)
  const desSpeed = Math.hypot(vDesNED[0], vDesNED[1], vDesNED[2])

  // ── Lateral: track error → turn rate → coordinated bank → roll stick.
  const desTrack = Math.atan2(vDesNED[1], vDesNED[0])
  const track = Math.atan2(ve, vn)
  let trackErr = desTrack - track
  if (trackErr > Math.PI) trackErr -= 2 * Math.PI
  if (trackErr < -Math.PI) trackErr += 2 * Math.PI
  const turnRate = TRACK_TURN_RATE_GAIN * trackErr + (limits.turnRateFF ?? 0)
  const bankWanted = clamp(Math.atan(speed * turnRate / G) / RAD, -limits.maxBankDeg, limits.maxBankDeg)
  const roll = clamp((bankWanted - s.rollDeg) * ROLL_STICK_PER_DEG, -ROLL_STICK_MAX, ROLL_STICK_MAX)

  // ── Vertical: flight-path angle → pitch rate, flown by the FBW attitude hold.
  const desHoriz = Math.max(Math.hypot(vDesNED[0], vDesNED[1]), 1)
  const gammaCmd = clamp(Math.atan2(-vDesNED[2], desHoriz), -MAX_GAMMA_RAD, MAX_GAMMA_RAD)
  const gamma = Math.asin(clamp(-vd / speed, -1, 1))
  const qMax = PITCH_MAX_DELTA_G * G / speed
  // The attitude hold pulls for a level turn only up to 60° of bank. Past that
  // add the rest, or a hard turn to stay with a breaking leader sags away
  // nose-low at 3 G when the bank asks for 5-6.
  const turnPull = (g: number): number => {
    const c = Math.cos(clamp(g, -85, 85) * RAD)
    return 1 / c - c
  }
  const extraPull = G * Math.cos(s.pitchDeg * RAD) / speed *
    (turnPull(s.rollDeg) - turnPull(clamp(s.rollDeg, -FBW_TURN_COMP_BANK_DEG, FBW_TURN_COMP_BANK_DEG)))
  self.setPitchRateAssist(clamp(GAMMA_GAIN * (gammaCmd - gamma), -qMax, qMax) + extraPull)

  // ── Speed: PI on TAS. The integrator starts from wherever the lever was.
  const err = desSpeed - speed
  self.directorThrottleI = clamp((self.directorThrottleI ?? s.throttle) + THROTTLE_KI * err * dt, 0, 1)
  const throttle = clamp(self.directorThrottleI + THROTTLE_KP * err, 0, 1)
  // Idle alone bleeds a few m/s per second; a rejoin carrying 100 kt of overtake
  // needs the boards, or it sails through the slot and spends a minute coming back.
  s.speedBrake = throttle <= 0 && err < -SPEED_BRAKE_OVERSPEED_MS

  return neutralControls({ roll, throttle })
}
