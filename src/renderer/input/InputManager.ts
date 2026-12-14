import type { ControlInputs } from '../types/aircraft'
import { DEFAULT_BINDINGS, DEFAULT_GAMEPAD_BINDINGS, type GamepadBindings } from './ControlMapping'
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
  private radarSelectPrev = false
  private radarLockPrev = false
  private radarUnlockPrev = false
  private speedBrakePrev = false
  private tgpTogglePrev = false
  private tgpLockPrev = false
  private tgpUnlockPrev = false
  private wmEngagePrev = false
  private wmCoverPrev = false
  private wmRtbPrev = false
  private wmRejoinPrev = false
  private cmdsProgramPrev = false
  private cmdsModePrev = false
  private apMasterPrev = false
  private apHdgPrev = false
  private apAltPrev = false
  private apVsPrev = false
  private apSpdPrev = false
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
    // A key lost to a focus change was not a tap: do not drop tanks for it.
    this.jettisonHeldSec = 0
    this.jettisonFired = false
    this.jettisonPressLatched = false
  }

  setInvertPitch(invert: boolean): void { this.opts.invertPitch = invert }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey && (e.code === 'KeyW' || e.code === 'KeyS' || e.code === 'KeyR')) e.preventDefault()
    this.handleKey(e.code, true)
  }

  private onKeyUp = (e: KeyboardEvent) => { this.handleKey(e.code, false) }

  /** Test seam: feed a key event without a DOM. */
  handleKey(code: string, down: boolean): void {
    if (down && code === DEFAULT_BINDINGS.jettison && !this.keys.has(code)) this.jettisonPressLatched = true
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

  getControls(dt: number): ControlInputs {
    const pad = this.lastPad
    let pitch = 0, roll = 0, yaw = 0

    const kPitch = this.axis(DEFAULT_BINDINGS.pitchUp, DEFAULT_BINDINGS.pitchDown)
    const kRoll  = this.axis(DEFAULT_BINDINGS.rollRight, DEFAULT_BINDINGS.rollLeft)
    const kYaw   = this.axis(DEFAULT_BINDINGS.yawRight, DEFAULT_BINDINGS.yawLeft)

    if (pad) {
      // Left stick → roll / pitch, right stick → yaw / throttle.
      roll  = pad.leftX
      pitch = this.gpAxis.invertPitch ? pad.leftY : -pad.leftY
      yaw   = pad.rightX
      // Right stick Y is already flipped so up = +1 → push up for more thrust.
      this.throttle = clamp(
        this.throttle + pad.rightY * this.gpAxis.throttleRate * dt,
        0, 1,
      )
      // A held key always wins over the stick for that axis.
      if (kPitch !== 0) pitch = kPitch
      if (kRoll  !== 0) roll  = kRoll
      if (kYaw   !== 0) yaw   = kYaw
    } else {
      pitch = kPitch
      roll  = kRoll
      yaw   = kYaw
    }

    if (this.keys.has(DEFAULT_BINDINGS.throttleUp))
      this.throttle = clamp(this.throttle + 0.25 * dt, 0, 1)
    if (this.keys.has(DEFAULT_BINDINGS.throttleDown) && this.throttle > 0)
      this.throttle = clamp(this.throttle - 0.25 * dt, 0, 1)

    if (this.opts.invertPitch) pitch = -pitch

    const gb = this.gpBind
    const fireGun      = this.keys.has(DEFAULT_BINDINGS.fireGun)      || this.padDown(gb.fireGun)
    const fireMissile  = this.keys.has(DEFAULT_BINDINGS.fireMissile)  || this.padDown(gb.fireMissile)
    const cycleMissile = this.keys.has(DEFAULT_BINDINGS.cycleMissile) || this.padDown(gb.cycleMissile)
    const cyclePrev = this.keys.has(DEFAULT_BINDINGS.cyclePrevWeapon)
    // The pad has no free button to separate them, so its one countermeasure
    // button still dispenses both. The keyboard treats them as distinct
    // decisions — see the note on DEFAULT_BINDINGS.chaff.
    const bothCM = this.padDown(gb.countermeasures) || this.keys.has(DEFAULT_BINDINGS.countermeasuresBoth)
    const flare = this.keys.has(DEFAULT_BINDINGS.flare) || bothCM
    const chaff = this.keys.has(DEFAULT_BINDINGS.chaff) || bothCM
    const gear        = this.keys.has(DEFAULT_BINDINGS.gear)            || this.padDown(gb.toggleGear)
    const flaps       = this.keys.has(DEFAULT_BINDINGS.flaps)           || this.padDown(gb.cycleFlaps)
    const radarAirGnd = this.keys.has(DEFAULT_BINDINGS.radarAirGround)  || this.padDown(gb.radarAirGround)
    const radarSelect = this.keys.has(DEFAULT_BINDINGS.radarSelectNext) || this.padDown(gb.radarSelectNext)
    const radarLock   = this.keys.has(DEFAULT_BINDINGS.radarLockTarget) || this.padDown(gb.radarLockTarget)
    const radarUnlock = this.keys.has(DEFAULT_BINDINGS.radarUnlock)     || this.padDown(gb.radarUnlock)
    const tgpToggle   = this.keys.has(DEFAULT_BINDINGS.tgpToggle)       || this.padDown(gb.tgpToggle)
    const tgpLock     = this.keys.has(DEFAULT_BINDINGS.tgpLock)         || this.padDown(gb.tgpLock)
    const tgpUnlock   = this.keys.has(DEFAULT_BINDINGS.tgpUnlock)
    const speedBrake  = this.keys.has(DEFAULT_BINDINGS.speedBrake)      || this.padDown(gb.speedBrake)
    const brakeHeld   = this.keys.has(DEFAULT_BINDINGS.brake)           || this.padDown(gb.wheelBrake)
    const wmEngage = this.keys.has(DEFAULT_BINDINGS.wingmanEngage)
    const wmCover  = this.keys.has(DEFAULT_BINDINGS.wingmanCover)
    const wmRtb    = this.keys.has(DEFAULT_BINDINGS.wingmanRTB)
    const wmRejoin = this.keys.has(DEFAULT_BINDINGS.wingmanRejoin)
    const lookBack = this.keys.has(DEFAULT_BINDINGS.lookBack)
    const padlock  = this.keys.has(DEFAULT_BINDINGS.padlock)

    // Edge detection for one-shot actions
    const fireMissileEdge = fireMissile && !this.fireMissilePrev
    const cycleMissileEdge = cycleMissile && !this.cycleMissilePrev
    const gearEdge = gear && !this.gearPrev
    const flapsEdge = flaps && !this.flapsPrev
    const radarAirGndEdge = radarAirGnd && !this.radarAirGroundPrev
    const padlockEdge = padlock && !this.padlockPrev
    const radarSelectEdge = radarSelect && !this.radarSelectPrev
    const radarLockEdge = radarLock && !this.radarLockPrev
    const radarUnlockEdge = radarUnlock && !this.radarUnlockPrev
    const tgpToggleEdge = tgpToggle && !this.tgpTogglePrev
    const tgpLockEdge = tgpLock && !this.tgpLockPrev
    const tgpUnlockEdge = tgpUnlock && !this.tgpUnlockPrev
    const speedBrakeToggle = speedBrake && !this.speedBrakePrev
    const wmEngageEdge = wmEngage && !this.wmEngagePrev
    const wmCoverEdge = wmCover && !this.wmCoverPrev
    const wmRtbEdge = wmRtb && !this.wmRtbPrev
    const wmRejoinEdge = wmRejoin && !this.wmRejoinPrev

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
    this.wmEngagePrev = wmEngage
    this.wmCoverPrev = wmCover
    this.wmRtbPrev = wmRtb
    this.wmRejoinPrev = wmRejoin
    const cmdsProgram = this.keys.has(DEFAULT_BINDINGS.cmdsProgram)
    const cmdsMode = this.keys.has(DEFAULT_BINDINGS.cmdsMode)
    const cmdsProgramEdge = cmdsProgram && !this.cmdsProgramPrev
    const cmdsModeEdge = cmdsMode && !this.cmdsModePrev
    this.cmdsProgramPrev = cmdsProgram
    this.cmdsModePrev = cmdsMode
    const fuelDump = this.keys.has(DEFAULT_BINDINGS.fuelDump)
    const fuelDumpEdge = fuelDump && !this.fuelDumpPrev
    this.fuelDumpPrev = fuelDump
    const gLimiter = this.keys.has(DEFAULT_BINDINGS.gLimiter)
    const gLimiterEdge = gLimiter && !this.gLimiterPrev
    this.gLimiterPrev = gLimiter
    // Jettison is guarded like the real switch: one stray tap must not throw
    // the whole loadout away, so the key has to be held for a moment.
    // A tap (released before the hold completes) is the selective switch:
    // drop tanks only, so they can be punched off before a merge without
    // losing the missiles.
    let jettisonEdge = false
    let jettisonTanksEdge = false
    if (this.keys.has(DEFAULT_BINDINGS.jettison)) {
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

    const apMaster = this.keys.has(DEFAULT_BINDINGS.apMaster)
    const apHdg = this.keys.has(DEFAULT_BINDINGS.apHdg)
    const apAlt = this.keys.has(DEFAULT_BINDINGS.apAlt)
    const apVs = this.keys.has(DEFAULT_BINDINGS.apVs)
    const apSpd = this.keys.has(DEFAULT_BINDINGS.apSpd)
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

    return {
      pitch,
      roll,
      yaw,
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
      speedBrakeToggle,
      radarAirGroundToggle: radarAirGndEdge,
      radarSelectNext: radarSelectEdge,
      radarLockTarget: radarLockEdge,
      radarUnlock: radarUnlockEdge,
      ejectRequested: this.keys.has(DEFAULT_BINDINGS.eject),
      fuelDumpToggle: fuelDumpEdge,
      gLimiterToggle: gLimiterEdge,
      jettisonStores: jettisonEdge,
      jettisonTanks: jettisonTanksEdge,
      tgpToggle: tgpToggleEdge,
      tgpLock: tgpLockEdge,
      tgpUnlock: tgpUnlockEdge,
      wingmanEngage: wmEngageEdge,
      wingmanCover: wmCoverEdge,
      wingmanRTB: wmRtbEdge,
      wingmanRejoin: wmRejoinEdge,
      lookBack,
      padlockToggle: padlockEdge,
      apMaster: apMasterEdge,
      apHdg: apHdgEdge,
      apAlt: apAltEdge,
      apVs: apVsEdge,
      apSpd: apSpdEdge,
      apHdgBug: this.bugAxis(DEFAULT_BINDINGS.apHdgRight, DEFAULT_BINDINGS.apHdgLeft, dt),
      apAltBug: this.bugAxis(DEFAULT_BINDINGS.apAltUp, DEFAULT_BINDINGS.apAltDown, dt),
      apSpdBug: this.bugAxis(DEFAULT_BINDINGS.apSpdUp, DEFAULT_BINDINGS.apSpdDown, dt),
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
