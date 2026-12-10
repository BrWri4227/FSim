import type { AircraftState } from '../types/aircraft'
import { clamp } from '../utils/MathUtils'
import { ftToM } from '../utils/Units'

const G = 9.80665

/**
 * Heading hold: commanded turn rate (1/s) per unit heading error — a ~7 s
 * capture time constant at any airspeed. The rate becomes a bank through the
 * coordinated-turn relation, so a fast jet banks harder for the same rate.
 */
const HDG_TURN_RATE_GAIN = 0.15
/** Heading hold: bank limit (deg). */
const HDG_MAX_BANK_DEG = 30
/** Bank hold: roll stick per degree of bank error (stick is a roll-rate command). */
const ROLL_STICK_PER_DEG = 0.02
const ROLL_STICK_MAX = 0.4
/** Heading hold: how fast the commanded bank may change (deg/s), for a smooth roll-in. */
const BANK_CMD_SLEW_DEG_S = 10

/** Altitude capture: vertical speed (m/s) commanded per metre of altitude error. */
const ALT_VS_PER_M = 0.08
/** Altitude hold: largest climb / descent rate it will fly to a new altitude (~6000 fpm). */
const ALT_MAX_VS_MPS = 30
/** VS mode: limits on the selectable vertical speed (~±12000 fpm). */
const VS_LIMIT_MPS = 60
/** Flight-path loop: pitch rate (rad/s) per rad of flight-path-angle error. */
const GAMMA_GAIN = 0.8
/** Flight-path loop: load-factor authority, in G either side of 1 G. */
const PITCH_MAX_DELTA_G = 0.6

/** Autothrottle: throttle per knot of IAS error (proportional) and per knot·s (integral). */
const AT_KP = 0.02
const AT_KI = 0.006

/** Pilot stick beyond this disconnects the autopilot channel on that axis. */
const OVERRIDE_STICK = 0.15
/** Pilot throttle movement beyond this disconnects the autothrottle. */
const OVERRIDE_THROTTLE = 0.004

/** Envelope the autopilot will engage in and stay engaged in. */
const MAX_ENGAGE_BANK_DEG = 60
const MAX_ENGAGE_PITCH_DEG = 45
const MIN_ENGAGE_IAS_KTS = 140

export const HDG_BUG_STEP_DEG = 5
export const ALT_BUG_STEP_FT = 500
export const VS_BUG_STEP_FPM = 500
export const SPD_BUG_STEP_KTS = 10

export type AutopilotMode = 'HDG' | 'ALT' | 'VS' | 'SPD'

/** One tick of autopilot panel input (edges and bug steps). */
export interface AutopilotPanelInput {
  /** AP master: engage HDG + ALT on current values, or disconnect everything. */
  master: boolean
  hdg: boolean
  alt: boolean
  vs: boolean
  spd: boolean
  /** Heading bug steps this tick (−n left, +n right). */
  hdgBug: number
  /** Altitude / VS bug steps (+ = up). Moves the VS target in VS mode, else the altitude target. */
  altBug: number
  /** Speed bug steps (+ = faster). */
  spdBug: number
}

export const NO_AP_INPUT: AutopilotPanelInput = {
  master: false, hdg: false, alt: false, vs: false, spd: false, hdgBug: 0, altBug: 0, spdBug: 0,
}

export interface AutopilotCommand {
  /** Roll stick to fly, or null if the lateral channel is off. */
  roll: number | null
  /**
   * Pitch rate (rad/s) for the FBW attitude-hold law to fly with the stick
   * centred, or null if the vertical channel is off.
   */
  pitchRateCmd: number | null
  /** Throttle lever position, or null if the autothrottle is off. */
  throttle: number | null
}

export interface AutopilotLimits {
  /** Highest lever position the autothrottle uses (just below afterburner). */
  maxThrottle: number
}

/** Why the autopilot dropped out, for the HUD's disconnect warning. */
export type DisconnectReason = 'PILOT' | 'ENVELOPE' | 'GROUND' | null

function wrap180(deg: number): number {
  return ((deg + 540) % 360) - 180
}

/**
 * Basic fighter autopilot: heading hold, altitude hold, vertical-speed hold
 * and an autothrottle speed hold.
 *
 * It does not move the elevator itself. The vertical modes turn their target
 * into a pitch rate that the fly-by-wire's own neutral-stick attitude-hold law
 * flies, so the loop gains (and their q̄ scheduling) are the ones already tuned
 * for hands-off flight. The lateral mode commands bank through the roll stick,
 * which on these jets is a roll-rate command with bank hold at centre.
 *
 * Any real stick input on an axis disconnects that axis's mode, as on the real
 * aircraft; moving the throttle disconnects the autothrottle.
 */
export class Autopilot {
  hdgActive = false
  altActive = false
  vsActive = false
  spdActive = false

  /** Selected heading (deg true, 0–360). */
  targetHdgDeg = 0
  /** Selected altitude (m MSL). */
  targetAltM = 0
  /** Selected vertical speed (m/s, + up). */
  targetVsMps = 0
  /** Selected indicated airspeed (kt). */
  targetIasKts = 0

  /** Seconds left on the "AP OFF" warning. */
  disconnectWarnSec = 0
  lastDisconnect: DisconnectReason = null

  private atIntegral = 0
  /** Slew-limited bank command the lateral channel is flying (deg). */
  private bankCmdDeg = 0
  private lastThrottleOut: number | null = null

  get engaged(): boolean {
    return this.hdgActive || this.altActive || this.vsActive || this.spdActive
  }

  /** Modes that move the flight controls (not just the throttle). */
  get flightModesEngaged(): boolean {
    return this.hdgActive || this.altActive || this.vsActive
  }

  activeModes(): AutopilotMode[] {
    const m: AutopilotMode[] = []
    if (this.hdgActive) m.push('HDG')
    if (this.altActive) m.push('ALT')
    if (this.vsActive) m.push('VS')
    if (this.spdActive) m.push('SPD')
    return m
  }

  /** Disconnect every mode. A reason other than null raises the HUD warning. */
  disconnect(reason: DisconnectReason = null): void {
    const was = this.engaged
    this.hdgActive = this.altActive = this.vsActive = this.spdActive = false
    this.lastThrottleOut = null
    if (was && reason) {
      this.lastDisconnect = reason
      this.disconnectWarnSec = 3
    }
  }

  private canEngage(s: AircraftState): boolean {
    return !s.onGround && !s.ejected
      && Math.abs(s.rollDeg) < MAX_ENGAGE_BANK_DEG
      && Math.abs(s.pitchDeg) < MAX_ENGAGE_PITCH_DEG
      && s.iasKts >= MIN_ENGAGE_IAS_KTS
  }

  private engageHdg(s: AircraftState): void {
    this.hdgActive = true
    this.targetHdgDeg = Math.round(s.headingDeg) % 360
    this.bankCmdDeg = s.rollDeg
  }

  private engageAlt(s: AircraftState): void {
    this.altActive = true
    this.vsActive = false
    // Round to the nearest 100 ft so the readout is a sensible number.
    this.targetAltM = ftToM(Math.round(s.altitudeM * 3.28084 / 100) * 100)
  }

  private engageVs(s: AircraftState): void {
    this.vsActive = true
    this.altActive = false
    this.targetVsMps = clamp(s.vviMps, -VS_LIMIT_MPS, VS_LIMIT_MPS)
  }

  private engageSpd(s: AircraftState, pilotThrottle: number): void {
    this.spdActive = true
    this.targetIasKts = Math.round(s.iasKts)
    this.atIntegral = pilotThrottle
    this.lastThrottleOut = null
  }

  /** Apply this tick's panel buttons and bug knobs. */
  handlePanel(input: AutopilotPanelInput, s: AircraftState, pilotThrottle: number): void {
    const ok = this.canEngage(s)
    if (input.master) {
      if (this.engaged) this.disconnect()
      else if (ok) {
        this.engageHdg(s)
        this.engageAlt(s)
      }
    }
    if (input.hdg) {
      if (this.hdgActive) this.hdgActive = false
      else if (ok) this.engageHdg(s)
    }
    if (input.alt) {
      if (this.altActive) this.altActive = false
      else if (ok) this.engageAlt(s)
    }
    if (input.vs) {
      if (this.vsActive) this.vsActive = false
      else if (ok) this.engageVs(s)
    }
    if (input.spd) {
      if (this.spdActive) { this.spdActive = false; this.lastThrottleOut = null }
      else if (ok) this.engageSpd(s, pilotThrottle)
    }

    if (input.hdgBug !== 0) {
      // Bugging the heading with HDG off engages it on the new heading.
      if (!this.hdgActive && ok) this.engageHdg(s)
      if (this.hdgActive) {
        // Snap to the step grid so repeated presses land on round numbers.
        const base = Math.round(this.targetHdgDeg / HDG_BUG_STEP_DEG) * HDG_BUG_STEP_DEG
        this.targetHdgDeg = ((base + input.hdgBug * HDG_BUG_STEP_DEG) % 360 + 360) % 360
      }
    }
    if (input.altBug !== 0) {
      if (this.vsActive) {
        const fpm = Math.round(this.targetVsMps * 196.85 / VS_BUG_STEP_FPM) * VS_BUG_STEP_FPM
        this.targetVsMps = clamp((fpm + input.altBug * VS_BUG_STEP_FPM) / 196.85, -VS_LIMIT_MPS, VS_LIMIT_MPS)
      } else {
        if (!this.altActive && ok) this.engageAlt(s)
        if (this.altActive) {
          const ft = Math.round(this.targetAltM * 3.28084 / ALT_BUG_STEP_FT) * ALT_BUG_STEP_FT
          this.targetAltM = ftToM(Math.max(500, ft + input.altBug * ALT_BUG_STEP_FT))
        }
      }
    }
    if (input.spdBug !== 0) {
      if (!this.spdActive && ok) this.engageSpd(s, pilotThrottle)
      if (this.spdActive) {
        const kts = Math.round(this.targetIasKts / SPD_BUG_STEP_KTS) * SPD_BUG_STEP_KTS
        this.targetIasKts = clamp(kts + input.spdBug * SPD_BUG_STEP_KTS, 150, 900)
      }
    }
  }

  /**
   * Run the engaged modes for one tick.
   *
   * @param pilot — the pilot's own stick and throttle this tick, used to detect
   *   an override. Pass the throttle lever as the pilot left it (the autothrottle
   *   positions the lever, so any change from its last output is the pilot's).
   */
  update(
    s: AircraftState,
    pilot: { pitch: number; roll: number; throttle: number },
    limits: AutopilotLimits,
    dt: number,
  ): AutopilotCommand {
    if (this.disconnectWarnSec > 0) this.disconnectWarnSec = Math.max(0, this.disconnectWarnSec - dt)
    const none: AutopilotCommand = { roll: null, pitchRateCmd: null, throttle: null }
    if (!this.engaged) return none

    if (s.onGround || s.ejected) { this.disconnect('GROUND'); return none }
    const nearStall = Math.abs(s.alphaDeg) > 20
    if (Math.abs(s.rollDeg) > MAX_ENGAGE_BANK_DEG + 15 || Math.abs(s.pitchDeg) > MAX_ENGAGE_PITCH_DEG + 15 || nearStall) {
      this.disconnect('ENVELOPE')
      return none
    }

    // Pilot override, per axis.
    if (Math.abs(pilot.roll) > OVERRIDE_STICK && this.hdgActive) {
      this.hdgActive = false
      this.flagPilotDisconnect()
    }
    if (Math.abs(pilot.pitch) > OVERRIDE_STICK && (this.altActive || this.vsActive)) {
      this.altActive = this.vsActive = false
      this.flagPilotDisconnect()
    }
    if (this.spdActive && this.lastThrottleOut !== null && Math.abs(pilot.throttle - this.lastThrottleOut) > OVERRIDE_THROTTLE) {
      this.spdActive = false
      this.lastThrottleOut = null
      this.flagPilotDisconnect()
    }

    const cmd: AutopilotCommand = { roll: null, pitchRateCmd: null, throttle: null }

    if (this.hdgActive) {
      const hdgErr = wrap180(this.targetHdgDeg - s.headingDeg)
      const speed = Math.max(Math.hypot(s.velocityNED[0], s.velocityNED[1]), 50)
      const turnRate = HDG_TURN_RATE_GAIN * hdgErr * Math.PI / 180
      const bankWanted = clamp(Math.atan(speed * turnRate / G) * 180 / Math.PI, -HDG_MAX_BANK_DEG, HDG_MAX_BANK_DEG)
      const slew = BANK_CMD_SLEW_DEG_S * dt
      this.bankCmdDeg += clamp(bankWanted - this.bankCmdDeg, -slew, slew)
      cmd.roll = clamp((this.bankCmdDeg - s.rollDeg) * ROLL_STICK_PER_DEG, -ROLL_STICK_MAX, ROLL_STICK_MAX)
    }

    if (this.altActive || this.vsActive) {
      const [vn, ve, vd] = s.velocityNED
      const speed = Math.max(Math.hypot(vn, ve, vd), 50)
      let vsCmd: number
      if (this.altActive) {
        vsCmd = clamp((this.targetAltM - s.altitudeM) * ALT_VS_PER_M, -ALT_MAX_VS_MPS, ALT_MAX_VS_MPS)
      } else {
        vsCmd = this.targetVsMps
      }
      const gammaCmd = Math.asin(clamp(vsCmd / speed, -0.7, 0.7))
      const gamma = Math.asin(clamp(s.vviMps / speed, -1, 1))
      const qMax = PITCH_MAX_DELTA_G * G / speed
      cmd.pitchRateCmd = clamp(GAMMA_GAIN * (gammaCmd - gamma), -qMax, qMax)
    }

    if (this.spdActive) {
      const err = this.targetIasKts - s.iasKts
      this.atIntegral = clamp(this.atIntegral + AT_KI * err * dt, 0, limits.maxThrottle)
      const thr = clamp(this.atIntegral + AT_KP * err, 0, limits.maxThrottle)
      cmd.throttle = thr
      this.lastThrottleOut = thr
    }

    return cmd
  }

  private flagPilotDisconnect(): void {
    this.lastDisconnect = 'PILOT'
    this.disconnectWarnSec = 3
  }

  /** HUD annunciator text for the engaged modes, e.g. "HDG 270  ALT 15000". */
  annunciation(): string {
    const parts: string[] = []
    if (this.hdgActive) parts.push(`HDG ${String(Math.round(this.targetHdgDeg) % 360).padStart(3, '0')}`)
    if (this.altActive) parts.push(`ALT ${Math.round(this.targetAltM * 3.28084)}`)
    if (this.vsActive) {
      const fpm = Math.round(this.targetVsMps * 196.85 / 100) * 100
      parts.push(`VS ${fpm >= 0 ? '+' : ''}${fpm}`)
    }
    if (this.spdActive) parts.push(`SPD ${Math.round(this.targetIasKts)}`)
    return parts.join('  ')
  }
}

