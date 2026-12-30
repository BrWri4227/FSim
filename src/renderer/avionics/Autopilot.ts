import type { AircraftState } from '../types/aircraft'
import { clamp } from '../utils/MathUtils'
import { ftToM } from '../utils/Units'

const G = 9.80665
const DEG = Math.PI / 180

/**
 * Heading hold: commanded turn rate (1/s) per unit heading error — a ~7 s
 * capture time constant at any airspeed. The rate becomes a bank through the
 * coordinated-turn relation, so a fast jet banks harder for the same rate.
 */
const HDG_TURN_RATE_GAIN = 0.15
/**
 * Bank limit for heading and NAV turns (deg): gentle when slow, steeper when
 * fast, where a 30° turn takes minutes to come round.
 */
const BANK_LIMIT_SLOW_DEG = 30
const BANK_LIMIT_FAST_DEG = 45
const BANK_LIMIT_SLOW_KTS = 250
const BANK_LIMIT_FAST_KTS = 400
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
/** Ignore rounding and small deviations from level flight when entering VS. */
const VS_ARM_DISTANCE_M = ftToM(100)
/** Flight-path loop: pitch rate (rad/s) per rad of flight-path-angle error. */
const GAMMA_GAIN = 0.8
/** Flight-path loop: load-factor authority, in G either side of 1 G. */
const PITCH_MAX_DELTA_G = 0.6

/** FLC: flight-path angle (rad) per knot of speed error — fast pitches up. */
const FLC_GAMMA_PER_KT = 0.004
/** FLC: steepest climb and descent it will fly to hold speed (rad). */
const FLC_MAX_CLIMB = 20 * DEG
const FLC_MAX_DESCENT = 15 * DEG
/**
 * FLC: shallowest climb and descent (rad). Speed alone would hold the jet
 * level when there is too much power to descend (or too little to climb):
 * it keeps heading for the selected altitude and lets the speed run instead.
 */
const FLC_MIN_CLIMB = 1 * DEG
const FLC_MIN_DESCENT = 2.5 * DEG

/** Autothrottle: throttle per knot of IAS error (proportional) and per knot·s (integral). */
const AT_KP = 0.02
const AT_KI = 0.006

/**
 * Low-speed protection: pitch rate (rad/s) per degree of angle of attack the
 * jet is above the protection limit. The vertical channel never commands more
 * than this, so it trades height for speed instead of riding into a stall.
 */
const ALPHA_PROTECT_GAIN = 0.03
/** Default protection limit (deg) when the airframe does not give one. */
const DEFAULT_PROTECT_ALPHA_DEG = 12

/** Wings-level recovery: the bank and flight path it hands over to HDG + ALT at. */
const RECOVER_DONE_BANK_DEG = 8
const RECOVER_DONE_GAMMA_DEG = 3
/** Recovery and fly-up: steeper roll authority than normal turns. */
const RECOVER_ROLL_STICK_MAX = 0.8
const RECOVER_ROLL_STICK_PER_DEG = 0.03
/** Recovery: pull authority above 1 G, once the wings are near level. */
const RECOVER_DELTA_G = 2.5
/** Recovery and fly-up only pull once the bank is inside this (deg). */
const PULL_BANK_LIMIT_DEG = 60

/** Terrain protection: predicted clearance (m) that starts a fly-up. */
export const TERRAIN_FLOOR_M = 60
/** Terrain protection: predicted clearance (m) needed before the fly-up ends. */
const TERRAIN_CLEAR_M = 120
/** Terrain protection: shortest and longest look-ahead (s). */
const TERRAIN_LOOKAHEAD_MIN_SEC = 10
const TERRAIN_LOOKAHEAD_MAX_SEC = 20
/** Fly-up: steepest flight path it climbs at, and its pull authority above 1 G. */
const FLYUP_GAMMA = 20 * DEG
const FLYUP_DELTA_G = 3
/** Fly-up: push authority below 1 G, to level at the safe altitude without zooming past. */
const FLYUP_PUSH_G = 0.8
/** Fly-up: climb rate (m/s) per metre below the safe altitude, so it levels off there smoothly. */
const FLYUP_VS_PER_M = 0.12
/** Fly-up: extra height (m) above the clearance it needs, to level at. */
const FLYUP_MARGIN_M = 40
/** Fly-up: shortest time it stays in, so it does not chatter at the floor. */
const FLYUP_MIN_SEC = 2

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

export type AutopilotMode = 'HDG' | 'NAV' | 'ALT' | 'VS' | 'FLC' | 'SPD'

/** One tick of autopilot panel input (edges and bug steps). */
export interface AutopilotPanelInput {
  /**
   * AP master: engage HDG + ALT on current values, or disconnect everything.
   * Outside the engage envelope (steep bank or pitch) it rolls wings level
   * first, then engages.
   */
  master: boolean
  hdg: boolean
  /** Steer to the active waypoint. */
  nav?: boolean
  alt: boolean
  vs: boolean
  /** Climb or descend to the selected altitude at the selected speed. */
  flc?: boolean
  spd: boolean
  /** Heading bug steps this tick (−n left, +n right). */
  hdgBug: number
  /** Altitude / VS bug steps (+ = up). Moves the VS target in VS mode, else the altitude target. */
  altBug: number
  /** Speed bug steps (+ = faster). */
  spdBug: number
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
  /** Angle of attack (deg) the vertical modes will not fly past. */
  protectAlphaDeg?: number
  /** Terrain elevation (m MSL) under a point, for terrain protection. Omit to turn it off. */
  terrainM?: (north: number, east: number) => number
}

/** A point to steer to in NAV. */
export interface NavTarget {
  name: string
  north: number
  east: number
}

/** Why the autopilot dropped out, for the HUD's disconnect warning. */
export type DisconnectReason = 'PILOT' | 'ENVELOPE' | 'GROUND' | null

/** Why a button press was refused, or a mode changed on its own, for the HUD. */
export type AutopilotNotice = 'LIMITS' | 'WOW' | 'NO WPT' | 'ROUTE END' | 'TERRAIN CLR'

function wrap180(deg: number): number {
  return ((deg + 540) % 360) - 180
}

/** Bank limit (deg) for heading and NAV turns at this indicated airspeed. */
export function turnBankLimitDeg(iasKts: number): number {
  const t = clamp((iasKts - BANK_LIMIT_SLOW_KTS) / (BANK_LIMIT_FAST_KTS - BANK_LIMIT_SLOW_KTS), 0, 1)
  return BANK_LIMIT_SLOW_DEG + t * (BANK_LIMIT_FAST_DEG - BANK_LIMIT_SLOW_DEG)
}

/**
 * Lowest predicted clearance (m) over terrain along the current velocity, out
 * to `lookaheadSec`, sampled each second (and now). `levelOffM` is an altitude
 * the path will level at (an altitude hold's target): a descent is not
 * projected below it.
 */
export function predictedClearanceM(
  s: Pick<AircraftState, 'positionNED' | 'velocityNED'>,
  terrainM: (north: number, east: number) => number,
  lookaheadSec: number,
  levelOffM = -Infinity,
): number {
  const [n, e, d] = s.positionNED
  const [vn, ve, vd] = s.velocityNED
  const floor = Math.min(levelOffM, -d)
  let min = Infinity
  for (let t = 0; t <= lookaheadSec; t += 1) {
    const clear = Math.max(-(d + vd * t), floor) - terrainM(n + vn * t, e + ve * t)
    if (clear < min) min = clear
  }
  return min
}

/** Highest terrain (m MSL) under the level path ahead, out to `lookaheadSec`. */
export function highestTerrainAheadM(
  s: Pick<AircraftState, 'positionNED' | 'velocityNED'>,
  terrainM: (north: number, east: number) => number,
  lookaheadSec: number,
): number {
  const [n, e] = s.positionNED
  const [vn, ve] = s.velocityNED
  let max = -Infinity
  for (let t = 0; t <= lookaheadSec; t += 1) max = Math.max(max, terrainM(n + vn * t, e + ve * t))
  return max
}

/**
 * Basic fighter autopilot: heading hold, steering to a waypoint (NAV),
 * altitude hold, vertical-speed hold, flight-level change at a set speed
 * (FLC), and an autothrottle speed hold.
 *
 * It does not move the elevator itself. The vertical modes turn their target
 * into a pitch rate that the fly-by-wire's own neutral-stick attitude-hold law
 * flies, so the loop gains (and their q̄ scheduling) are the ones already tuned
 * for hands-off flight. The lateral modes command bank through the roll stick,
 * which on these jets is a roll-rate command with bank hold at centre.
 *
 * Three protections sit over the modes:
 * - low speed: the vertical channel will not hold the jet above a set angle of
 *   attack; it lets the nose down and trades height for speed (SPEED caution)
 * - terrain: with a vertical mode engaged, a predicted loss of clearance rolls
 *   wings level and climbs until the path ahead is clear (FLY-UP)
 * - engage outside limits: the master button rolls wings level and recovers to
 *   level flight first (LVL), then engages heading and altitude hold
 *
 * Any real stick input on an axis disconnects that axis's mode, as on the real
 * aircraft; moving the throttle disconnects the autothrottle.
 */
export class Autopilot {
  hdgActive = false
  navActive = false
  altActive = false
  vsActive = false
  flcActive = false
  spdActive = false
  /** Recovering to wings-level flight before engaging (master pressed outside limits). */
  recovering = false
  /** Terrain fly-up in progress. */
  flyUp = false
  /** The vertical channel is holding the nose down for speed. */
  speedProtect = false

  /** Selected heading (deg true, 0–360). */
  targetHdgDeg = 0
  /** Selected altitude (m MSL). */
  targetAltM = 0
  /** Selected vertical speed (m/s, + up). */
  targetVsMps = 0
  /** Selected indicated airspeed (kt). */
  targetIasKts = 0
  /** The waypoint NAV steers to, set by the navigator each tick (null: none). */
  navTarget: NavTarget | null = null

  /** Seconds left on the "AP OFF" warning. */
  disconnectWarnSec = 0
  lastDisconnect: DisconnectReason = null
  /** A refused press or a mode change the pilot should know about, and how long to show it. */
  notice: AutopilotNotice | null = null
  noticeSec = 0

  private atIntegral = 0
  /** Direction to the altitude selected on entry to VS. Zero means unrestricted VS. */
  private vsCaptureDirection = 0

  private get vsCaptureArmed(): boolean {
    return this.vsActive && this.targetVsMps * this.vsCaptureDirection > 0
  }
  /** Slew-limited bank command the lateral channel is flying (deg). */
  private bankCmdDeg = 0
  private lastThrottleOut: number | null = null
  private flyUpSec = 0
  /** Altitude (m MSL) the fly-up is climbing to: level flight there clears what is ahead. */
  private flyUpAltM = 0

  get engaged(): boolean {
    return this.hdgActive || this.navActive || this.altActive || this.vsActive || this.flcActive ||
      this.spdActive || this.recovering
  }

  /** Modes that move the flight controls (not just the throttle). */
  get flightModesEngaged(): boolean {
    return this.hdgActive || this.navActive || this.verticalEngaged || this.recovering
  }

  private get verticalEngaged(): boolean {
    return this.altActive || this.vsActive || this.flcActive
  }

  activeModes(): AutopilotMode[] {
    const m: AutopilotMode[] = []
    if (this.hdgActive) m.push('HDG')
    if (this.navActive) m.push('NAV')
    if (this.altActive) m.push('ALT')
    if (this.vsActive) m.push('VS')
    if (this.flcActive) m.push('FLC')
    if (this.spdActive) m.push('SPD')
    return m
  }

  /** Disconnect every mode. A reason other than null raises the HUD warning. */
  disconnect(reason: DisconnectReason = null): void {
    const was = this.engaged
    this.hdgActive = this.navActive = this.altActive = this.vsActive = this.flcActive = this.spdActive = false
    this.recovering = this.flyUp = this.speedProtect = false
    this.lastThrottleOut = null
    if (was && reason) {
      this.lastDisconnect = reason
      this.disconnectWarnSec = 3
    }
  }

  private flash(notice: AutopilotNotice): void {
    this.notice = notice
    this.noticeSec = 3
  }

  private canEngage(s: AircraftState): boolean {
    return !s.onGround && !s.ejected
      && Math.abs(s.rollDeg) < MAX_ENGAGE_BANK_DEG
      && Math.abs(s.pitchDeg) < MAX_ENGAGE_PITCH_DEG
      && s.iasKts >= MIN_ENGAGE_IAS_KTS
  }

  /** Tell the pilot why a mode button did nothing. */
  private refuse(s: AircraftState): void {
    this.flash(s.onGround ? 'WOW' : 'LIMITS')
  }

  private engageHdg(s: AircraftState): void {
    this.hdgActive = true
    this.navActive = false
    this.targetHdgDeg = Math.round(s.headingDeg) % 360
    this.bankCmdDeg = s.rollDeg
  }

  private engageNav(s: AircraftState): boolean {
    if (!this.navTarget) { this.flash('NO WPT'); return false }
    this.navActive = true
    this.hdgActive = false
    this.bankCmdDeg = s.rollDeg
    return true
  }

  private holdAltitudeHere(s: AircraftState): void {
    // Round to the nearest 100 ft so the readout is a sensible number.
    this.targetAltM = ftToM(Math.round(s.altitudeM * 3.28084 / 100) * 100)
  }

  private engageAlt(s: AircraftState): void {
    this.altActive = true
    this.vsActive = this.flcActive = false
    this.holdAltitudeHere(s)
  }

  private engageVs(s: AircraftState): void {
    const remaining = this.targetAltM - s.altitudeM
    this.vsCaptureDirection = (this.altActive || this.flcActive) && Math.abs(remaining) > VS_ARM_DISTANCE_M
      ? Math.sign(remaining) : 0
    this.vsActive = true
    this.altActive = this.flcActive = false
    this.targetVsMps = clamp(s.vviMps, -VS_LIMIT_MPS, VS_LIMIT_MPS)
  }

  private engageFlc(s: AircraftState): void {
    // Keep a selected altitude if one is set, so FLC goes to it.
    if (!this.altActive && !this.flcActive && !this.vsCaptureArmed) this.holdAltitudeHere(s)
    this.flcActive = true
    this.altActive = this.vsActive = false
    if (!this.spdActive) this.targetIasKts = Math.round(s.iasKts)
  }

  private engageSpd(s: AircraftState, pilotThrottle: number): void {
    this.spdActive = true
    if (!this.flcActive) this.targetIasKts = Math.round(s.iasKts)
    this.atIntegral = pilotThrottle
    this.lastThrottleOut = null
  }

  /** Apply this tick's panel buttons and bug knobs. */
  handlePanel(input: AutopilotPanelInput, s: AircraftState, pilotThrottle: number): void {
    const ok = this.canEngage(s)
    if (input.master) {
      if (this.engaged) this.disconnect()
      else if (ok) {
        this.notice = null
        this.engageHdg(s)
        this.engageAlt(s)
      } else if (!s.onGround && !s.ejected) {
        // Outside the limits: get the jet level first, then engage.
        this.recovering = true
      } else this.refuse(s)
    }
    const toggle = (pressed: boolean | undefined, active: boolean, off: () => void, on: () => void): void => {
      if (!pressed) return
      if (active) off()
      else if (ok) {
        // A mode that engages replaces any stale refusal on the HUD.
        this.notice = null
        on()
      } else this.refuse(s)
    }
    toggle(input.hdg, this.hdgActive, () => { this.hdgActive = false }, () => this.engageHdg(s))
    toggle(input.nav, this.navActive, () => { this.navActive = false }, () => { this.engageNav(s) })
    toggle(input.alt, this.altActive, () => { this.altActive = false }, () => this.engageAlt(s))
    toggle(input.vs, this.vsActive, () => { this.vsActive = false }, () => this.engageVs(s))
    toggle(input.flc, this.flcActive, () => { this.flcActive = false }, () => this.engageFlc(s))
    toggle(input.spd, this.spdActive, () => { this.spdActive = false; this.lastThrottleOut = null }, () => this.engageSpd(s, pilotThrottle))

    if (input.hdgBug !== 0) {
      // Bugging the heading with HDG off engages it on the new heading (NAV
      // hands over to it).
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
        if (!this.altActive && !this.flcActive && ok) this.engageAlt(s)
        if (this.altActive || this.flcActive) {
          const ft = Math.round(this.targetAltM * 3.28084 / ALT_BUG_STEP_FT) * ALT_BUG_STEP_FT
          this.targetAltM = ftToM(Math.max(500, ft + input.altBug * ALT_BUG_STEP_FT))
        }
      }
    }
    if (input.spdBug !== 0) {
      // In FLC the speed bug sets the speed it climbs or descends at, with or
      // without the autothrottle.
      if (!this.spdActive && !this.flcActive && ok) this.engageSpd(s, pilotThrottle)
      if (this.spdActive || this.flcActive) {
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
    if (this.noticeSec > 0 && (this.noticeSec = Math.max(0, this.noticeSec - dt)) === 0) this.notice = null
    const none: AutopilotCommand = { roll: null, pitchRateCmd: null, throttle: null }
    if (!this.engaged) { this.speedProtect = false; return none }

    if (s.onGround || s.ejected) { this.disconnect('GROUND'); return none }

    // Pilot override, per axis. During a recovery any stick input hands the jet back.
    if (this.recovering && (Math.abs(pilot.roll) > OVERRIDE_STICK || Math.abs(pilot.pitch) > OVERRIDE_STICK)) {
      this.disconnect('PILOT')
      return none
    }
    if (Math.abs(pilot.roll) > OVERRIDE_STICK && (this.hdgActive || this.navActive)) {
      this.hdgActive = this.navActive = false
      this.flagPilotDisconnect()
    }
    if (Math.abs(pilot.pitch) > OVERRIDE_STICK && this.verticalEngaged) {
      this.altActive = this.vsActive = this.flcActive = this.flyUp = false
      this.flagPilotDisconnect()
    }
    if (this.spdActive && this.lastThrottleOut !== null && Math.abs(pilot.throttle - this.lastThrottleOut) > OVERRIDE_THROTTLE) {
      this.spdActive = false
      this.lastThrottleOut = null
      this.flagPilotDisconnect()
    }

    // A recovery rolls through any attitude; otherwise drop out outside limits.
    if (!this.recovering) {
      const nearStall = Math.abs(s.alphaDeg) > 20
      if (Math.abs(s.rollDeg) > MAX_ENGAGE_BANK_DEG + 15 || Math.abs(s.pitchDeg) > MAX_ENGAGE_PITCH_DEG + 15 || nearStall) {
        this.disconnect('ENVELOPE')
        return none
      }
    }
    if (!this.engaged) return none

    const [vn, ve, vd] = s.velocityNED
    const speed = Math.max(Math.hypot(vn, ve, vd), 50)
    const gamma = Math.asin(clamp(s.vviMps / speed, -1, 1))
    const cmd: AutopilotCommand = { roll: null, pitchRateCmd: null, throttle: null }

    this.updateTerrain(s, limits, dt)

    // ── Lateral ──────────────────────────────────────────────────────────────
    if (this.recovering || this.flyUp) {
      // Wings level, briskly, the short way round.
      cmd.roll = clamp(-s.rollDeg * RECOVER_ROLL_STICK_PER_DEG, -RECOVER_ROLL_STICK_MAX, RECOVER_ROLL_STICK_MAX)
      this.bankCmdDeg = s.rollDeg
    } else if (this.navActive || this.hdgActive) {
      if (this.navActive && !this.navTarget) {
        // Last waypoint passed: hold the heading it left us on.
        this.engageHdg(s)
        this.flash('ROUTE END')
      }
      let turnErrDeg: number
      let groundSpeed: number
      if (this.navActive && this.navTarget) {
        // Steer the ground track, not the nose, so crosswind is corrected for.
        const [n, e] = s.positionNED
        const bearing = Math.atan2(this.navTarget.east - e, this.navTarget.north - n) / DEG
        const track = Math.atan2(ve, vn) / DEG
        turnErrDeg = wrap180(bearing - track)
        groundSpeed = Math.hypot(vn, ve)
      } else {
        turnErrDeg = wrap180(this.targetHdgDeg - s.headingDeg)
        groundSpeed = Math.hypot(vn, ve)
      }
      const v = Math.max(groundSpeed, 50)
      const turnRate = HDG_TURN_RATE_GAIN * turnErrDeg * DEG
      const limit = turnBankLimitDeg(s.iasKts)
      const bankWanted = clamp(Math.atan(v * turnRate / G) / DEG, -limit, limit)
      const slew = BANK_CMD_SLEW_DEG_S * dt
      this.bankCmdDeg += clamp(bankWanted - this.bankCmdDeg, -slew, slew)
      cmd.roll = clamp((this.bankCmdDeg - s.rollDeg) * ROLL_STICK_PER_DEG, -ROLL_STICK_MAX, ROLL_STICK_MAX)
    }

    // ── Vertical ─────────────────────────────────────────────────────────────
    let gammaCmd: number | null = null
    let deltaG = PITCH_MAX_DELTA_G
    let pushG = PITCH_MAX_DELTA_G
    if (this.recovering || this.flyUp) {
      // The fly-up climbs to a safe altitude and levels there, rather than
      // zooming past it.
      const target = this.flyUp
        ? clamp(Math.asin(clamp((this.flyUpAltM - s.altitudeM) * FLYUP_VS_PER_M / speed, -1, 1)), 0, FLYUP_GAMMA)
        : 0
      deltaG = this.flyUp ? FLYUP_DELTA_G : RECOVER_DELTA_G
      if (this.flyUp) pushG = FLYUP_PUSH_G
      // Pulling while steeply banked only tightens the turn: roll out first.
      gammaCmd = Math.abs(s.rollDeg) < PULL_BANK_LIMIT_DEG ? target : null
      cmd.pitchRateCmd = 0
    } else if (this.flcActive) {
      const altErr = this.targetAltM - s.altitudeM
      if (Math.abs(altErr) * ALT_VS_PER_M <= Math.max(Math.abs(s.vviMps), 1)) {
        // Close enough that altitude hold would ask no more than we are flying: capture.
        this.flcActive = false
        this.altActive = true
        gammaCmd = this.altitudeGamma(s, speed)
      } else {
        const climb = altErr > 0
        const wanted = gamma + FLC_GAMMA_PER_KT * (s.iasKts - this.targetIasKts)
        gammaCmd = climb ? clamp(wanted, FLC_MIN_CLIMB, FLC_MAX_CLIMB) : clamp(wanted, -FLC_MAX_DESCENT, -FLC_MIN_DESCENT)
      }
    } else if (this.altActive) {
      gammaCmd = this.altitudeGamma(s, speed)
    } else if (this.vsActive) {
      // Hand off where ALT would command the current closing rate. Signed
      // distance also catches a crossing between ticks.
      const remaining = this.vsCaptureDirection * (this.targetAltM - s.altitudeM)
      const closing = this.vsCaptureDirection * s.vviMps
      if (this.vsCaptureArmed && remaining * ALT_VS_PER_M <= Math.max(0, closing)) {
        this.vsActive = false
        this.altActive = true
        gammaCmd = this.altitudeGamma(s, speed)
      } else {
        gammaCmd = Math.asin(clamp(this.targetVsMps / speed, -0.7, 0.7))
      }
    }
    if (gammaCmd !== null) {
      const qMax = deltaG * G / speed
      const qMin = pushG * G / speed
      cmd.pitchRateCmd = clamp(GAMMA_GAIN * (gammaCmd - gamma), -qMin, qMax)
    }
    if (cmd.pitchRateCmd !== null) {
      // Low-speed protection: never hold the nose above the protection alpha.
      const protect = limits.protectAlphaDeg ?? DEFAULT_PROTECT_ALPHA_DEG
      const ceiling = ALPHA_PROTECT_GAIN * (protect - s.alphaDeg)
      this.speedProtect = cmd.pitchRateCmd > ceiling && s.alphaDeg > protect - 1
      cmd.pitchRateCmd = Math.min(cmd.pitchRateCmd, ceiling)
    } else {
      this.speedProtect = false
    }

    // A recovery is done once the jet is level: engage heading and altitude hold there.
    if (this.recovering && Math.abs(s.rollDeg) < RECOVER_DONE_BANK_DEG &&
        Math.abs(gamma) < RECOVER_DONE_GAMMA_DEG * DEG && this.canEngage(s)) {
      this.recovering = false
      this.engageHdg(s)
      this.engageAlt(s)
    }

    // ── Throttle ─────────────────────────────────────────────────────────────
    if (this.spdActive) {
      let thr: number
      if (this.flcActive) {
        // FLC flies the speed on pitch: the autothrottle sets climb power or idle.
        thr = this.targetAltM > s.altitudeM ? limits.maxThrottle : 0
        this.atIntegral = thr
      } else {
        const err = this.targetIasKts - s.iasKts
        // Don't accumulate more throttle error while the lever is pinned.
        // Allow the integral to unwind as soon as the error reverses.
        const demand = this.atIntegral + AT_KP * err
        if (err > 0 ? demand < limits.maxThrottle : demand > 0) {
          this.atIntegral = clamp(this.atIntegral + AT_KI * err * dt, 0, limits.maxThrottle)
        }
        thr = clamp(this.atIntegral + AT_KP * err, 0, limits.maxThrottle)
      }
      cmd.throttle = thr
      this.lastThrottleOut = thr
    }

    return cmd
  }

  private altitudeGamma(s: AircraftState, speed: number): number {
    const vsCmd = clamp((this.targetAltM - s.altitudeM) * ALT_VS_PER_M, -ALT_MAX_VS_MPS, ALT_MAX_VS_MPS)
    return Math.asin(clamp(vsCmd / speed, -0.7, 0.7))
  }

  /** Start or end a terrain fly-up. Only with a vertical mode engaged: otherwise the pilot has the pitch axis. */
  private updateTerrain(s: AircraftState, limits: AutopilotLimits, dt: number): void {
    if (!limits.terrainM || !this.verticalEngaged || this.recovering) {
      this.flyUp = false
      return
    }
    const lookahead = clamp(TERRAIN_LOOKAHEAD_MIN_SEC + Math.max(0, -s.vviMps) / 10,
      TERRAIN_LOOKAHEAD_MIN_SEC, TERRAIN_LOOKAHEAD_MAX_SEC)
    // Altitude hold and FLC level at their target, so a descent toward it is
    // only a threat if the target itself is too low.
    const levelOff = this.altActive || this.flcActive ? this.targetAltM : -Infinity
    const clearance = predictedClearanceM(s, limits.terrainM, lookahead, levelOff)
    if (!this.flyUp) {
      if (clearance < TERRAIN_FLOOR_M) {
        this.flyUp = true
        this.flyUpSec = 0
        this.flyUpAltM = highestTerrainAheadM(s, limits.terrainM, TERRAIN_LOOKAHEAD_MAX_SEC) + TERRAIN_CLEAR_M + FLYUP_MARGIN_M
      }
      return
    }
    this.flyUpSec += dt
    // Done once level flight from here clears what is ahead, not just the
    // climbing path, so holding this height afterwards is safe.
    this.flyUpAltM = Math.max(this.flyUpAltM,
      highestTerrainAheadM(s, limits.terrainM, TERRAIN_LOOKAHEAD_MAX_SEC) + TERRAIN_CLEAR_M + FLYUP_MARGIN_M)
    // Hand back only once levelled off, so altitude hold has nothing to catch.
    if (this.flyUpSec < FLYUP_MIN_SEC || Math.abs(s.vviMps) > 5) return
    if (s.altitudeM < this.flyUpAltM - FLYUP_MARGIN_M) return
    this.flyUp = false
    // Don't go straight back down into what we just climbed over: hold the
    // height we recovered to if the selection was below it.
    const below = (this.vsActive && this.targetVsMps < 0) ||
      ((this.altActive || this.flcActive) && this.targetAltM < s.altitudeM)
    if (below) {
      this.altActive = true
      this.vsActive = this.flcActive = false
      this.targetAltM = ftToM(Math.ceil(s.altitudeM * 3.28084 / 100) * 100)
      this.flash('TERRAIN CLR')
    }
  }

  private flagPilotDisconnect(): void {
    this.lastDisconnect = 'PILOT'
    this.disconnectWarnSec = 3
  }

  /** HUD annunciator text for the engaged modes, e.g. "HDG 270  ALT 15000". */
  annunciation(): string {
    const parts: string[] = []
    if (this.recovering) parts.push('LVL')
    if (this.hdgActive) parts.push(`HDG ${String(Math.round(this.targetHdgDeg) % 360).padStart(3, '0')}`)
    if (this.navActive) parts.push(`NAV ${(this.navTarget?.name ?? '').toUpperCase()}`.trim())
    if (this.altActive) parts.push(`ALT ${Math.round(this.targetAltM * 3.28084)}`)
    if (this.flcActive) parts.push(`FLC ${Math.round(this.targetAltM * 3.28084)} @${Math.round(this.targetIasKts)}`)
    if (this.vsActive) {
      const fpm = Math.round(this.targetVsMps * 196.85 / 100) * 100
      parts.push(`VS ${fpm >= 0 ? '+' : ''}${fpm}`)
      if (this.vsCaptureArmed) parts.push(`ALT ARM ${Math.round(this.targetAltM * 3.28084)}`)
    }
    if (this.spdActive) parts.push(this.flcActive ? 'THR' : `SPD ${Math.round(this.targetIasKts)}`)
    return parts.join('  ')
  }
}
