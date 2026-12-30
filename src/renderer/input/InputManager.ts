import type { ControlInputs } from '../types/aircraft'
import { preferences } from './PilotPreferences'
import { DEFAULT_GAMEPAD_BINDINGS, type GamepadBindings } from './ControlMapping'
import {
  GamepadManager,
  DEFAULT_GAMEPAD_AXES,
  type GamepadAxisConfig,
  type PadSample,
} from './GamepadManager'
import { clamp } from '../utils/MathUtils'

export interface InputOptions {
  /** Flip the pitch axis for players who expect pull-back-to-climb on W. */
  invertPitch?: boolean
  gamepad?: GamepadManager
  gamepadAxes?: GamepadAxisConfig
  gamepadBindings?: GamepadBindings
}

/** How long the jettison key must be held before the stores go (s). */
export const JETTISON_HOLD_SEC = 0.5

/** How long L3 or R3 must be held for its second job (s). */
export const PAD_HOLD_SEC = 0.5

/** A pad button with two jobs: a tap, told at release, or a hold. */
class TapHold {
  private heldSec: number | null = null
  private fired = false

  step(pressed: boolean, dt: number): 'TAP' | 'HOLD' | null {
    if (pressed) {
      if (this.heldSec === null) { this.heldSec = 0; this.fired = false }
      this.heldSec += dt
      if (this.fired || this.heldSec < PAD_HOLD_SEC) return null
      this.fired = true
      return 'HOLD'
    }
    if (this.heldSec === null) return null
    this.heldSec = null
    return this.fired ? null : 'TAP'
  }

  reset(): void { this.heldSec = null }
}

/**
 * Merges keyboard and controller input into a single {@link ControlInputs} frame.
 *
 * Keyboard and gamepad are always live at the same time: a held key overrides the
 * corresponding stick axis, and any button action fires if *either* the key or
 * the pad button is down. Camera-toggle and pause are surfaced separately through
 * {@link getFrameActions} so they keep working while the sim loop is paused.
 */

export class InputManager {
  private keys = new Set<string>()
  private fineThrottleKeys = new Set<string>()
  private throttle = 0.3
  private opts: InputOptions

  private readonly pad: GamepadManager
  private readonly gpAxis: GamepadAxisConfig
  private readonly gpBind: GamepadBindings
  private lastPad: PadSample | null = null

  private fireMissilePrev = false
  private cycleMissilePrev = false
  private cyclePrevWeaponPrev = false
  private gearPrev = false
  private flapsPrev = false
  private radarAirGroundPrev = false
  private padlockPrev = false
  private sightModePrev = false
  private visualTargetCyclePrev = false
  private radarSelectPrev = false
  private radarLockPrev = false
  private radarUnlockPrev = false
  private speedBrakePrev = false
  private parkingBrakePrev = false
  private tailhookPrev = false
  private catapultPrev = false
  private tgpTogglePrev = false
  private tgpLockPrev = false
  private tgpUnlockPrev = false
  private tgpSnapPrev = false
  private padSnapPrev = false
  private laserPrev = false
  private padLaserPrev = false
  private podControlPrev = false
  private podRecenterPrev = false
  private podHelpPrev = false
  private podZoomInPrev = false
  private podZoomOutPrev = false
  private padZoomInPrev = false
  private padZoomOutPrev = false
  private readonly powerHold = new TapHold()
  private readonly lockHold = new TapHold()
  private padLockPrev = false
  /** Whether the current R3 press began in TGP control mode. */
  private lockPressInPodMode = false
  private podMode = false
  private wmEngagePrev = false
  private wmCoverPrev = false
  private wmRtbPrev = false
  private wmRejoinPrev = false
  private sayAgainPrev = false
  private kneeboardPrev = false
  private cmdsProgramPrev = false
  private cmdsModePrev = false
  private apMasterPrev = false
  private apHdgPrev = false
  private apAltPrev = false
  private apVsPrev = false
  private apSpdPrev = false
  private apNavPrev = false
  private apFlcPrev = false
  /** Seconds each autopilot bug key has been held, for auto-repeat. */
  private bugHeldSec = new Map<string, number>()
  private fuelDumpPrev = false
  private gLimiterPrev = false
  /** How long the jettison key has been held (s); stores go at {@link JETTISON_HOLD_SEC}. */
  private jettisonHeldSec = 0
  private jettisonFired = false
  /** A jettison press seen since the last frame, so a tap shorter than a frame still counts. */
  private jettisonPressLatched = false

  private cameraTogglePrev = false
  private pausePrev = false

  private onContextMenu = (e: Event): void => { e.preventDefault() }

  /**
   * The window never sees a keyup for a key released while it is unfocused,
   * so alt-tabbing with Space or a pitch key down left it held for good —
   * the gun kept firing until the player pressed that key again.
   */
  private onFocusLost = (): void => { this.releaseAllKeys() }
  private onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) this.releaseAllKeys()
  }

  constructor(opts: InputOptions = {}) {
    this.opts = opts
    this.gpAxis = opts.gamepadAxes ?? DEFAULT_GAMEPAD_AXES
    this.gpBind = opts.gamepadBindings ?? DEFAULT_GAMEPAD_BINDINGS
    this.pad = opts.gamepad ?? new GamepadManager({ axisConfig: this.gpAxis })

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKeyDown)
      window.addEventListener('keyup', this.onKeyUp)
      window.addEventListener('contextmenu', this.onContextMenu)
      window.addEventListener('blur', this.onFocusLost)
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this.onVisibilityChange)
    }
  }

  /** Forget every held key, as if all were released. Throttle is kept. */
  releaseAllKeys(): void {
    this.keys.clear()
    this.sightModePrev = false
    this.visualTargetCyclePrev = false
    this.fineThrottleKeys.clear()
    this.lastPad = null
    // A key lost to a focus change was not a tap: do not drop tanks for it.
    this.jettisonHeldSec = 0
    this.jettisonFired = false
    this.jettisonPressLatched = false
    this.powerHold.reset()
    this.lockHold.reset()
  }

  /**
   * TGP control mode: the right stick slews the pod and its yaw and throttle
   * pause, and the D-pad works the pod instead of the radar.
   */
  setPodMode(on: boolean): void { this.podMode = on }

  pollAimingActions(): { sightMode: boolean; padlockHold: boolean; visualTargetCycle: boolean } {
    const held = this.keys.has(preferences.keys.sightMode)
    const sightMode = held && !this.sightModePrev
    this.sightModePrev = held
    const cycleHeld = this.keys.has(preferences.keys.visualTargetCycle)
    const visualTargetCycle = cycleHeld && !this.visualTargetCyclePrev
    this.visualTargetCyclePrev = cycleHeld
    return { sightMode, padlockHold: this.keys.has(preferences.keys.padlockHold), visualTargetCycle }
  }

  setInvertPitch(invert: boolean): void { this.opts.invertPitch = invert }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey && (e.code === 'KeyW' || e.code === 'KeyS' || e.code === 'KeyR')) e.preventDefault()
    const panelKey = this.panelKeys().includes(e.code)
    if (panelKey) {
      // The flight panel's sliders and lists still take arrows and page keys.
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    }
    if (panelKey || [preferences.keys.sightMode, preferences.keys.padlockHold, preferences.keys.visualTargetCycle,
      preferences.keys.sayAgain, preferences.keys.kneeboard].includes(e.code)) {
      e.preventDefault()
      if (e.repeat && !this.keys.has(e.code)) return
    }
    this.handleKey(e.code, true)
  }

  private onKeyUp = (e: KeyboardEvent) => { this.handleKey(e.code, false) }

  /** Keys whose defaults the flight panel's sliders and lists also use. */
  private panelKeys(): string[] {
    const k = preferences.keys
    return [k.tgpSnap, k.podControl, k.podRecenter, k.podZoomIn, k.podZoomOut, k.podHelp, k.laserToggle, k.parkingBrake, k.tailhook, k.catapult]
  }

  /** Test seam: feed a key event without a DOM. */
  handleKey(code: string, down: boolean): void {
    if (down && code === preferences.keys.jettison && !this.keys.has(code)) this.jettisonPressLatched = true
    const direction = Number(code === preferences.keys.throttleUp) - Number(code === preferences.keys.throttleDown)
    if (down && direction && this.precisionHeld && !this.keys.has(code)) {
      this.stepThrottle(direction)
      this.fineThrottleKeys.add(code)
    }
    if (!down) this.fineThrottleKeys.delete(code)
    if (down) this.keys.add(code)
    else this.keys.delete(code)
  }

  /**
   * Poll the controller once per rendered frame. Must be called before
   * {@link getControls} / {@link getFrameActions} and also while paused so the
   * Menu button can resume the sim.
   */
  beginFrame(): void {
    this.lastPad = this.pad.poll()
  }

  /** True when a controller is currently driving input. */
  hasGamepad(): boolean { return this.lastPad !== null }

  /**
   * Steps from a held bug key: one on the press, then auto-repeat after a short
   * hold, like turning a knob. Returns how many steps fired this tick.
   */
  private bugSteps(code: string, dt: number): number {
    if (!this.keys.has(code)) { this.bugHeldSec.delete(code); return 0 }
    const prev = this.bugHeldSec.get(code)
    if (prev === undefined) { this.bugHeldSec.set(code, 0); return 1 }
    const now = prev + dt
    this.bugHeldSec.set(code, now)
    const DELAY = 0.4, PERIOD = 0.1
    if (now < DELAY) return 0
    if (prev < DELAY) return 1
    return Math.floor((now - DELAY) / PERIOD) - Math.floor((prev - DELAY) / PERIOD)
  }

  private bugAxis(posCode: string, negCode: string, dt: number): number {
    return this.bugSteps(posCode, dt) - this.bugSteps(negCode, dt)
  }

  private axis(posCode: string, negCode: string): number {
    const pos = this.keys.has(posCode) ? 1 : 0
    const neg = this.keys.has(negCode) ? 1 : 0
    return pos - neg
  }

  /** A gamepad button/trigger counts as held once past the trigger threshold. */
  private padDown(index: number): boolean {
    const p = this.lastPad
    if (!p) return false
    return p.down(index) || p.value(index) >= this.gpAxis.triggerThreshold
  }

  get precisionHeld(): boolean { return this.keys.has(preferences.keys.precision) }

  getControls(dt: number): ControlInputs {
    const pad = this.lastPad
    let pitch = 0, roll = 0, yaw = 0
    let podSlewX = 0, podSlewY = 0

    const kPitch = this.axis(preferences.keys.pitchUp, preferences.keys.pitchDown)
    const kRoll  = this.axis(preferences.keys.rollRight, preferences.keys.rollLeft)
    const kYaw   = this.axis(preferences.keys.yawRight, preferences.keys.yawLeft)

    if (pad) {
      // Left stick → roll / pitch, right stick → yaw / throttle.
      roll  = pad.leftX
      pitch = this.gpAxis.invertPitch ? pad.leftY : -pad.leftY
      if (this.podMode) {
        // The right stick is the pod's: the throttle lever stays where it is.
        yaw = 0
        podSlewX = pad.rightX
        podSlewY = 0 - pad.rightY // stick up looks up
      } else {
        yaw = pad.rightX
        // Right stick Y is already flipped so up = +1 → push up for more thrust.
        this.throttle = clamp(
          this.throttle + pad.rightY * this.gpAxis.throttleRate * dt,
          0, 1,
        )
      }
      // A held key always wins over the stick for that axis.
      if (kPitch !== 0) pitch = kPitch
      if (kRoll  !== 0) roll  = kRoll
      if (kYaw   !== 0) yaw   = kYaw
    } else {
      pitch = kPitch
      roll  = kRoll
      yaw   = kYaw
    }

    if (!this.fineThrottleKeys.has(preferences.keys.throttleUp) && this.keys.has(preferences.keys.throttleUp))
      this.throttle = clamp(this.throttle + 0.25 * dt, 0, 1)
    if (!this.fineThrottleKeys.has(preferences.keys.throttleDown) && this.keys.has(preferences.keys.throttleDown) && this.throttle > 0)
      this.throttle = clamp(this.throttle - 0.25 * dt, 0, 1)

    if (this.opts.invertPitch) pitch = -pitch

    const gb = this.gpBind
    const fireGun      = this.keys.has(preferences.keys.fireGun)      || this.padDown(gb.fireGun)
    const fireMissile  = this.keys.has(preferences.keys.fireMissile)  || this.padDown(gb.fireMissile)
    const cycleMissile = this.keys.has(preferences.keys.cycleMissile) || this.padDown(gb.cycleMissile)
    const cyclePrev = this.keys.has(preferences.keys.cyclePrevWeapon)
    // The pad has no free button to separate them, so its one countermeasure
    // button still dispenses both. The keyboard treats them as distinct
    // decisions — see the note on preferences.keys.chaff.
    const bothCM = this.padDown(gb.countermeasures) || this.keys.has(preferences.keys.countermeasuresBoth)
    const flare = this.keys.has(preferences.keys.flare) || bothCM
    const chaff = this.keys.has(preferences.keys.chaff) || bothCM
    const gear        = this.keys.has(preferences.keys.gear)            || this.padDown(gb.toggleGear)
    const flaps       = this.keys.has(preferences.keys.flaps)           || this.padDown(gb.cycleFlaps)
    const radarAirGnd = this.keys.has(preferences.keys.radarAirGround)  || this.padDown(gb.radarAirGround)
    const radarSelect = this.keys.has(preferences.keys.radarSelectNext) || this.padDown(gb.radarSelectNext)
    const radarLock   = this.keys.has(preferences.keys.radarLockTarget) || this.padDown(gb.radarLockTarget)
    const radarUnlock = this.keys.has(preferences.keys.radarUnlock)     || this.padDown(gb.radarUnlock)
    const tgpToggle   = this.keys.has(preferences.keys.tgpToggle)
    const tgpLock     = this.keys.has(preferences.keys.tgpLock)
    const tgpUnlock   = this.keys.has(preferences.keys.tgpUnlock)
    const speedBrake  = this.keys.has(preferences.keys.speedBrake)      || this.padDown(gb.speedBrake)
    const brakeHeld   = this.keys.has(preferences.keys.brake)           || this.padDown(gb.wheelBrake)
    const parkingBrake = this.keys.has(preferences.keys.parkingBrake)
    const tailhook = this.keys.has(preferences.keys.tailhook)
    const catapult = this.keys.has(preferences.keys.catapult)
    const wmEngage = this.keys.has(preferences.keys.wingmanEngage)
    const wmCover  = this.keys.has(preferences.keys.wingmanCover)
    const wmRtb    = this.keys.has(preferences.keys.wingmanRTB)
    const wmRejoin = this.keys.has(preferences.keys.wingmanRejoin)
    const sayAgain = this.keys.has(preferences.keys.sayAgain)
    const kneeboard = this.keys.has(preferences.keys.kneeboard)
    const lookBack = this.keys.has(preferences.keys.lookBack)
    const padlock  = this.keys.has(preferences.keys.padlock)

    // Edge detection for one-shot actions
    const fireMissileEdge = fireMissile && !this.fireMissilePrev
    const cycleMissileEdge = cycleMissile && !this.cycleMissilePrev
    const gearEdge = gear && !this.gearPrev
    const flapsEdge = flaps && !this.flapsPrev
    // While the pod has the D-pad its presses must not reach the radar; the
    // radar keys still do. Edges are tracked either way, so leaving the mode
    // with a button down is not a fresh press.
    const radarFree = (key: string): boolean => !this.podMode || this.keys.has(key)
    const radarAirGndEdge = radarAirGnd && !this.radarAirGroundPrev && radarFree(preferences.keys.radarAirGround)
    const padlockEdge = padlock && !this.padlockPrev
    const radarSelectEdge = radarSelect && !this.radarSelectPrev && radarFree(preferences.keys.radarSelectNext)
    const radarLockEdge = radarLock && !this.radarLockPrev && radarFree(preferences.keys.radarLockTarget)
    const radarUnlockEdge = radarUnlock && !this.radarUnlockPrev && radarFree(preferences.keys.radarUnlock)
    // L3: tap for pod power, hold for control mode.
    const powerGesture = this.powerHold.step(this.padDown(gb.tgpToggle), dt)
    const tgpToggleEdge = (tgpToggle && !this.tgpTogglePrev) || powerGesture === 'TAP'
    // R3 locks on the press; in control mode it locks on a tap and recenters on a hold.
    const padLock = this.padDown(gb.tgpLock)
    const padLockPress = padLock && !this.padLockPrev
    this.padLockPrev = padLock
    if (padLockPress) this.lockPressInPodMode = this.podMode
    const lockGesture = this.lockHold.step(padLock, dt)
    const tgpLockEdge = (tgpLock && !this.tgpLockPrev) ||
      (this.lockPressInPodMode ? lockGesture === 'TAP' : padLockPress)

    const tgpSnap = this.keys.has(preferences.keys.tgpSnap)
    const padSnap = this.padDown(gb.tgpSnap)
    const tgpSnapEdge = (tgpSnap && !this.tgpSnapPrev) || (this.podMode && padSnap && !this.padSnapPrev)
    this.tgpSnapPrev = tgpSnap
    this.padSnapPrev = padSnap
    const laser = this.keys.has(preferences.keys.laserToggle)
    const padLaser = this.padDown(gb.laserToggle)
    const laserEdge = (laser && !this.laserPrev) || (this.podMode && padLaser && !this.padLaserPrev)
    this.laserPrev = laser
    this.padLaserPrev = padLaser
    const podControl = this.keys.has(preferences.keys.podControl)
    const podRecenter = this.keys.has(preferences.keys.podRecenter)
    const podHelp = this.keys.has(preferences.keys.podHelp)
    const podZoomIn = this.keys.has(preferences.keys.podZoomIn)
    const podZoomOut = this.keys.has(preferences.keys.podZoomOut)
    const padZoomIn = this.padDown(gb.podZoomIn)
    const padZoomOut = this.padDown(gb.podZoomOut)
    const podControlEdge = (podControl && !this.podControlPrev) || powerGesture === 'HOLD'
    const podRecenterEdge = (podRecenter && !this.podRecenterPrev) ||
      (this.lockPressInPodMode && lockGesture === 'HOLD')
    const podHelpEdge = podHelp && !this.podHelpPrev
    const zoomInEdge = (podZoomIn && !this.podZoomInPrev) || (this.podMode && padZoomIn && !this.padZoomInPrev)
    const zoomOutEdge = (podZoomOut && !this.podZoomOutPrev) || (this.podMode && padZoomOut && !this.padZoomOutPrev)
    this.podControlPrev = podControl
    this.podRecenterPrev = podRecenter
    this.podHelpPrev = podHelp
    this.podZoomInPrev = podZoomIn
    this.podZoomOutPrev = podZoomOut
    this.padZoomInPrev = padZoomIn
    this.padZoomOutPrev = padZoomOut
    const tgpUnlockEdge = tgpUnlock && !this.tgpUnlockPrev
    const speedBrakeToggle = speedBrake && !this.speedBrakePrev
    const parkingBrakeToggle = parkingBrake && !this.parkingBrakePrev
    const tailhookToggle = tailhook && !this.tailhookPrev
    const catapultAction = catapult && !this.catapultPrev
    const wmEngageEdge = wmEngage && !this.wmEngagePrev
    const wmCoverEdge = wmCover && !this.wmCoverPrev
    const wmRtbEdge = wmRtb && !this.wmRtbPrev
    const wmRejoinEdge = wmRejoin && !this.wmRejoinPrev
    const sayAgainEdge = sayAgain && !this.sayAgainPrev
    const kneeboardEdge = kneeboard && !this.kneeboardPrev

    this.fireMissilePrev = fireMissile
    const cyclePrevEdge = cyclePrev && !this.cyclePrevWeaponPrev
    this.cyclePrevWeaponPrev = cyclePrev
    this.cycleMissilePrev = cycleMissile
    this.gearPrev = gear
    this.flapsPrev = flaps
    this.radarAirGroundPrev = radarAirGnd
    this.padlockPrev = padlock
    this.radarSelectPrev = radarSelect
    this.radarLockPrev = radarLock
    this.radarUnlockPrev = radarUnlock
    this.tgpTogglePrev = tgpToggle
    this.tgpLockPrev = tgpLock
    this.tgpUnlockPrev = tgpUnlock
    this.speedBrakePrev = speedBrake
    this.parkingBrakePrev = parkingBrake
    this.tailhookPrev = tailhook
    this.catapultPrev = catapult
    this.wmEngagePrev = wmEngage
    this.wmCoverPrev = wmCover
    this.wmRtbPrev = wmRtb
    this.wmRejoinPrev = wmRejoin
    this.sayAgainPrev = sayAgain
    this.kneeboardPrev = kneeboard
    const cmdsProgram = this.keys.has(preferences.keys.cmdsProgram)
    const cmdsMode = this.keys.has(preferences.keys.cmdsMode)
    const cmdsProgramEdge = cmdsProgram && !this.cmdsProgramPrev
    const cmdsModeEdge = cmdsMode && !this.cmdsModePrev
    this.cmdsProgramPrev = cmdsProgram
    this.cmdsModePrev = cmdsMode
    const fuelDump = this.keys.has(preferences.keys.fuelDump)
    const fuelDumpEdge = fuelDump && !this.fuelDumpPrev
    this.fuelDumpPrev = fuelDump
    const gLimiter = this.keys.has(preferences.keys.gLimiter)
    const gLimiterEdge = gLimiter && !this.gLimiterPrev
    this.gLimiterPrev = gLimiter
    // Jettison is guarded like the real switch: one stray tap must not throw
    // the whole loadout away, so the key has to be held for a moment.
    // A tap (released before the hold completes) is the selective switch:
    // drop tanks only, so they can be punched off before a merge without
    // losing the missiles.
    let jettisonEdge = false
    let jettisonTanksEdge = false
    if (this.keys.has(preferences.keys.jettison)) {
      this.jettisonHeldSec += dt
      if (!this.jettisonFired && this.jettisonHeldSec >= JETTISON_HOLD_SEC) {
        jettisonEdge = true
        this.jettisonFired = true
      }
    } else {
      if ((this.jettisonHeldSec > 0 || this.jettisonPressLatched) && !this.jettisonFired) jettisonTanksEdge = true
      this.jettisonHeldSec = 0
      this.jettisonFired = false
    }
    this.jettisonPressLatched = false

    const apMaster = this.keys.has(preferences.keys.apMaster)
    const apHdg = this.keys.has(preferences.keys.apHdg)
    const apAlt = this.keys.has(preferences.keys.apAlt)
    const apVs = this.keys.has(preferences.keys.apVs)
    const apSpd = this.keys.has(preferences.keys.apSpd)
    const apMasterEdge = apMaster && !this.apMasterPrev
    const apHdgEdge = apHdg && !this.apHdgPrev
    const apAltEdge = apAlt && !this.apAltPrev
    const apVsEdge = apVs && !this.apVsPrev
    const apSpdEdge = apSpd && !this.apSpdPrev
    this.apMasterPrev = apMaster
    this.apHdgPrev = apHdg
    this.apAltPrev = apAlt
    this.apVsPrev = apVs
    this.apSpdPrev = apSpd
    const apNav = this.keys.has(preferences.keys.apNav)
    const apFlc = this.keys.has(preferences.keys.apFlc)
    const apNavEdge = apNav && !this.apNavPrev
    const apFlcEdge = apFlc && !this.apFlcPrev
    this.apNavPrev = apNav
    this.apFlcPrev = apFlc

    const factor = this.precisionHeld ? 0.35 : 1
    return {
      pitch: pitch * factor,
      roll: roll * factor,
      yaw: yaw * factor,
      throttle: this.throttle,
      fireGun,
      fireMissile: fireMissileEdge,
      cycleMissile: cycleMissileEdge,
      cyclePrevWeapon: cyclePrevEdge,
      dispenseFlare: flare,
      dispenseChaff: chaff,
      cmdsCycleProgram: cmdsProgramEdge,
      cmdsCycleMode: cmdsModeEdge,
      toggleGear: gearEdge,
      cycleFlaps: flapsEdge,
      brakeHeld,
      parkingBrakeToggle,
      tailhookToggle,
      catapultAction,
      speedBrakeToggle,
      radarAirGroundToggle: radarAirGndEdge,
      radarSelectNext: radarSelectEdge,
      radarLockTarget: radarLockEdge,
      radarUnlock: radarUnlockEdge,
      ejectRequested: this.keys.has(preferences.keys.eject),
      fuelDumpToggle: fuelDumpEdge,
      gLimiterToggle: gLimiterEdge,
      jettisonStores: jettisonEdge,
      jettisonTanks: jettisonTanksEdge,
      tgpToggle: tgpToggleEdge,
      tgpLock: tgpLockEdge,
      tgpUnlock: tgpUnlockEdge,
      tgpSnap: tgpSnapEdge,
      laserToggle: laserEdge,
      podControlToggle: podControlEdge,
      podSlewX,
      podSlewY,
      podZoomStep: Number(zoomInEdge) - Number(zoomOutEdge),
      podRecenter: podRecenterEdge,
      podHelpToggle: podHelpEdge,
      wingmanEngage: wmEngageEdge,
      wingmanCover: wmCoverEdge,
      wingmanRTB: wmRtbEdge,
      wingmanRejoin: wmRejoinEdge,
      sayAgain: sayAgainEdge,
      kneeboardToggle: kneeboardEdge,
      lookBack,
      padlockToggle: padlockEdge,
      apMaster: apMasterEdge,
      apHdg: apHdgEdge,
      apAlt: apAltEdge,
      apVs: apVsEdge,
      apSpd: apSpdEdge,
      apNav: apNavEdge,
      apFlc: apFlcEdge,
      apHdgBug: this.bugAxis(preferences.keys.apHdgRight, preferences.keys.apHdgLeft, dt),
      apAltBug: this.bugAxis(preferences.keys.apAltUp, preferences.keys.apAltDown, dt),
      apSpdBug: this.bugAxis(preferences.keys.apSpdUp, preferences.keys.apSpdDown, dt),
    }
  }

  /**
   * One-shot navigation actions that must work even while the sim loop is paused
   * (so they are polled every frame from the render loop, not per fixed tick).
   * The keyboard equivalents (Tab, Esc) are still handled by their own listeners.
   */
  getFrameActions(): { cameraToggle: boolean; pauseToggle: boolean } {
    const cameraDown = this.padDown(this.gpBind.cameraToggle)
    const pauseDown = this.padDown(this.gpBind.pause)
    const cameraToggle = cameraDown && !this.cameraTogglePrev
    const pauseToggle = pauseDown && !this.pausePrev
    this.cameraTogglePrev = cameraDown
    this.pausePrev = pauseDown
    return { cameraToggle, pauseToggle }
  }

  stepThrottle(steps: number): void { this.setThrottle(this.throttle + steps / 100) }

  setThrottle(v: number): void { this.throttle = clamp(v, 0, 1) }

  dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown',      this.onKeyDown)
      window.removeEventListener('keyup',        this.onKeyUp)
      window.removeEventListener('contextmenu',  this.onContextMenu)
      window.removeEventListener('blur',         this.onFocusLost)
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange)
    }
    this.pad.dispose()
  }
}
