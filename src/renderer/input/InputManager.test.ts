/**
 * InputManager controller integration: stick → control axes, right-stick throttle,
 * one-shot button edges, and the paused-safe frame actions (View / Menu).
 */
import { describe, it, expect, vi } from 'vitest'
import { InputManager } from './InputManager'
import { GamepadManager, PAD, type GamepadLike } from './GamepadManager'
import { DEFAULT_BINDINGS, DEFAULT_GAMEPAD_BINDINGS as GB } from './ControlMapping'
import { preferences } from './PilotPreferences'
import type { ControlInputs } from '../types/aircraft'

const DT = 1 / 60

function makePad(over: Partial<GamepadLike> = {}): GamepadLike {
  return {
    id: 'Xbox Wireless Controller',
    index: 0,
    mapping: 'standard',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    ...over,
  }
}

function press(indices: number[], axes = [0, 0, 0, 0]): GamepadLike {
  const buttons = makePad().buttons.map((b) => ({ ...b }))
  for (const i of indices) buttons[i] = { pressed: true, value: 1 }
  return makePad({ axes, buttons })
}

function harness(getPad: () => GamepadLike | null) {
  const gm = new GamepadManager({ getGamepads: () => [getPad()], target: null })
  const im = new InputManager({ gamepad: gm })
  return im
}

describe('InputManager — no controller', () => {
  it('applies one fine throttle step per press, including taps between ticks', () => {
    const im = harness(() => null)
    im.handleKey('ShiftRight', true)
    im.handleKey('ShiftLeft', true)
    im.handleKey('ShiftLeft', true)
    expect(im.getControls(0.5).throttle).toBeCloseTo(0.31)
    im.handleKey('ShiftLeft', false)
    im.handleKey('ControlLeft', true)
    im.handleKey('ControlLeft', false)
    expect(im.getControls(DT).throttle).toBeCloseTo(0.30)
    im.dispose()
  })

  it('reports a neutral frame from a fresh manager', () => {
    const im = new InputManager({ gamepad: new GamepadManager({ getGamepads: () => [], target: null }) })
    im.beginFrame()
    const c = im.getControls(DT)
    expect(c.pitch).toBe(0)
    expect(c.roll).toBe(0)
    expect(c.throttle).toBeCloseTo(0.3)
    expect(im.hasGamepad()).toBe(false)
  })
})

describe('InputManager — controller axes', () => {
  it('maps the left stick to roll (X) and pitch (Y, pull back = nose up)', () => {
    const roll = harness(() => makePad({ axes: [1, 0, 0, 0] }))
    roll.beginFrame()
    expect(roll.getControls(DT).roll).toBeGreaterThan(0.9)
    expect(roll.hasGamepad()).toBe(true)

    const pitch = harness(() => makePad({ axes: [0, 1, 0, 0] })) // stick pulled back
    pitch.beginFrame()
    expect(pitch.getControls(DT).pitch).toBeGreaterThan(0.9)
  })

  it('maps the right stick X to yaw', () => {
    const im = harness(() => makePad({ axes: [0, 0, -1, 0] }))
    im.beginFrame()
    expect(im.getControls(DT).yaw).toBeLessThan(-0.9)
  })

  it('raises throttle while the right stick is held up and lowers it when held down', () => {
    let axes = [0, 0, 0, -1] // right stick up
    const im = harness(() => makePad({ axes }))
    for (let i = 0; i < 120; i++) { im.beginFrame(); im.getControls(DT) }
    const up = im.getControls(DT).throttle
    expect(up).toBeGreaterThan(0.3)

    axes = [0, 0, 0, 1] // right stick down
    for (let i = 0; i < 240; i++) { im.beginFrame(); im.getControls(DT) }
    expect(im.getControls(DT).throttle).toBeLessThan(up)
  })
})

describe('InputManager — controller buttons', () => {
  it('fires the gun while the right trigger is held', () => {
    const im = harness(() => press([GB.fireGun]))
    im.beginFrame()
    expect(im.getControls(DT).fireGun).toBe(true)
  })

  it('emits a single edge for cycle-missile no matter how long the button is held', () => {
    const im = harness(() => press([GB.cycleMissile]))
    im.beginFrame()
    expect(im.getControls(DT).cycleMissile).toBe(true)
    im.beginFrame()
    expect(im.getControls(DT).cycleMissile).toBe(false)
  })

  it('routes the D-pad to radar actions', () => {
    const im = harness(() => press([GB.radarLockTarget]))
    im.beginFrame()
    expect(im.getControls(DT).radarLockTarget).toBe(true)
  })

  it('holds the wheel brake while the face button is down', () => {
    const im = harness(() => press([GB.wheelBrake]))
    im.beginFrame()
    expect(im.getControls(DT).brakeHeld).toBe(true)
  })
})

describe('InputManager — parking brake', () => {
  it('toggles once per key press, however long it is held', () => {
    const im = harness(() => null)
    im.handleKey(DEFAULT_BINDINGS.parkingBrake, true)
    expect(im.getControls(DT).parkingBrakeToggle).toBe(true)
    expect(im.getControls(DT).parkingBrakeToggle).toBe(false)
  })
})

describe('InputManager — carrier keys', () => {
  it.each([['tailhook', 'tailhookToggle'], ['catapult', 'catapultAction']] as const)('%s acts once per key press', (key, control) => {
    const im = harness(() => null)
    im.handleKey(DEFAULT_BINDINGS[key], true)
    expect(im.getControls(DT)[control]).toBe(true)
    expect(im.getControls(DT)[control]).toBe(false)
  })
})

describe('InputManager — frame actions (work while paused)', () => {
  it('emits one camera-toggle edge per View press', () => {
    let down = false
    const im = harness(() => (down ? press([PAD.VIEW]) : makePad()))
    im.beginFrame()
    expect(im.getFrameActions().cameraToggle).toBe(false)

    down = true
    im.beginFrame()
    expect(im.getFrameActions().cameraToggle).toBe(true)
    im.beginFrame()
    expect(im.getFrameActions().cameraToggle).toBe(false)
  })

  it('emits a pause edge on the Menu button', () => {
    const im = harness(() => press([PAD.MENU]))
    im.beginFrame()
    expect(im.getFrameActions().pauseToggle).toBe(true)
  })
})

describe('InputManager — focus loss', () => {
  const noPad = () => new GamepadManager({ getGamepads: () => [], target: null })

  it('drops held keys when asked, so nothing stays latched', () => {
    const im = new InputManager({ gamepad: noPad() })
    im.handleKey('Space', true)
    im.handleKey('KeyS', true)
    im.beginFrame()
    expect(im.getControls(DT).fireGun).toBe(true)

    im.releaseAllKeys()
    const c = im.getControls(DT)
    expect(c.fireGun).toBe(false)
    expect(c.pitch).toBe(0)
  })

  it('releases held keys when the window loses focus (alt-tab)', () => {
    const fakeWindow = new EventTarget()
    vi.stubGlobal('window', fakeWindow)
    try {
      const im = new InputManager({ gamepad: noPad() })
      im.handleKey('Space', true)
      im.beginFrame()
      expect(im.getControls(DT).fireGun).toBe(true)

      fakeWindow.dispatchEvent(new Event('blur'))
      expect(im.getControls(DT).fireGun).toBe(false)
      im.dispose()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

it('polls a sight mode press once and releases it at focus loss', () => {
  const input = harness(() => null)
  input.handleKey('F3', true)
  expect(input.pollAimingActions().sightMode).toBe(true)
  expect(input.pollAimingActions().sightMode).toBe(false)
  input.releaseAllKeys()
  expect(input.pollAimingActions().sightMode).toBe(false)
  input.handleKey('F3', true)
  expect(input.pollAimingActions().sightMode).toBe(true)
  input.dispose()
})

it('reports padlock hold and a single cycle edge', () => {
  const input = harness(() => null)
  input.handleKey('F4', true)
  input.handleKey('F5', true)
  expect(input.pollAimingActions()).toMatchObject({ padlockHold: true, visualTargetCycle: true })
  expect(input.pollAimingActions()).toMatchObject({ padlockHold: true, visualTargetCycle: false })
  input.releaseAllKeys()
  expect(input.pollAimingActions()).toMatchObject({ padlockHold: false, visualTargetCycle: false })
  input.dispose()
})

it('reports Say Again once per press, on F6', () => {
  const input = harness(() => null)
  expect(input.getControls(DT).sayAgain).toBe(false)
  input.handleKey('F6', true)
  expect(input.getControls(DT).sayAgain).toBe(true)
  input.handleKey('F6', true) // key repeat
  expect(input.getControls(DT).sayAgain).toBe(false)
  input.handleKey('F6', false)
  expect(input.getControls(DT).sayAgain).toBe(false)
  input.handleKey('F6', true)
  expect(input.getControls(DT).sayAgain).toBe(true)
  input.dispose()
})

it('leaves Say Again to the keyboard: no controller button or stick triggers it', () => {
  const everyButton = Array.from({ length: 17 }, (_, i) => i)
  const input = harness(() => press(everyButton, [1, 1, 1, 1]))
  input.beginFrame()
  expect(input.getControls(DT).sayAgain).toBe(false)
  input.dispose()
})

it('reports the kneeboard key once per press, on F7, apart from Say Again', () => {
  const input = harness(() => null)
  expect(input.getControls(DT).kneeboardToggle).toBe(false)
  input.handleKey('F7', true)
  expect(input.getControls(DT)).toMatchObject({ kneeboardToggle: true, sayAgain: false })
  input.handleKey('F7', true) // key repeat
  expect(input.getControls(DT).kneeboardToggle).toBe(false)
  input.handleKey('F7', false)
  input.handleKey('F6', true)
  expect(input.getControls(DT)).toMatchObject({ kneeboardToggle: false, sayAgain: true })
  input.dispose()
})

describe('InputManager — TGP control mode (D-02, D-18)', () => {
  /** A manager on a pad whose sticks and buttons the test can change between frames. */
  function rig() {
    let current = makePad()
    const im = harness(() => current)
    const frame = (buttons: number[] = [], axes = [0, 0, 0, 0], dt = DT) => {
      current = press(buttons, axes)
      im.beginFrame()
      return im.getControls(dt)
    }
    return { im, frame }
  }

  it('holds pad yaw and throttle and turns the right stick into pod slew, keeping the lever', () => {
    const { im, frame } = rig()
    const before = frame([], [0, 0, 1, -1])
    expect(before.yaw).toBeGreaterThan(0.6)
    im.setPodMode(true)
    const held = frame([], [0.5, 0, 1, -1], 1)
    expect(held.yaw).toBe(0)
    expect(held.throttle).toBeCloseTo(before.throttle, 6)
    expect(held.roll).toBeGreaterThan(0.2)          // the jet still flies on the other controls
    expect(held.podSlewX).toBeGreaterThan(0.6)
    expect(held.podSlewY).toBeLessThan(-0.6)        // stick up looks up
    const released = frame()
    expect(released.podSlewX).toBe(0)
    expect(released.podSlewY).toBe(0)
    im.setPodMode(false)
    expect(frame([], [0, 0, 1, 0]).yaw).toBeGreaterThan(0.9)
    expect(frame([], [0, 0, 1, 0]).podSlewX).toBe(0)
  })

  it('leaves keyboard yaw and throttle working in control mode', () => {
    const { im, frame } = rig()
    im.setPodMode(true)
    im.handleKey(preferences.keys.yawRight, true)
    im.handleKey(preferences.keys.throttleUp, true)
    const c = frame([], [0, 0, 0, 0], 0.4)
    expect(c.yaw).toBe(1)
    expect(c.throttle).toBeCloseTo(0.4)
    im.dispose()
  })

  it('takes the mode, zoom, recenter and help keys once per press', () => {
    const im = harness(() => null)
    for (const [action, read] of [
      ['podControl', (c: ControlInputs) => c.podControlToggle],
      ['podRecenter', (c: ControlInputs) => c.podRecenter],
      ['podHelp', (c: ControlInputs) => c.podHelpToggle],
    ] as const) {
      im.handleKey(preferences.keys[action], true)
      expect(read(im.getControls(DT))).toBe(true)
      expect(read(im.getControls(DT))).toBe(false)
      im.handleKey(preferences.keys[action], false)
    }
    im.handleKey(preferences.keys.podZoomIn, true)
    expect(im.getControls(DT).podZoomStep).toBe(1)
    expect(im.getControls(DT).podZoomStep).toBe(0)
    im.handleKey(preferences.keys.podZoomIn, false)
    im.handleKey(preferences.keys.podZoomOut, true)
    expect(im.getControls(DT).podZoomStep).toBe(-1)
    im.dispose()
  })

  it('taps L3 for pod power and holds it for control mode', () => {
    const { frame } = rig()
    expect(frame([PAD.L3]).tgpToggle).toBe(false)
    const tap = frame()
    expect(tap.tgpToggle).toBe(true)
    expect(tap.podControlToggle).toBe(false)

    expect(frame([PAD.L3], undefined, 0.3).podControlToggle).toBe(false)
    expect(frame([PAD.L3], undefined, 0.3).podControlToggle).toBe(true)
    expect(frame([PAD.L3], undefined, 0.3).podControlToggle).toBe(false)
    expect(frame().tgpToggle).toBe(false)
  })

  it('in control mode taps R3 to lock and holds it to recenter', () => {
    const { im, frame } = rig()
    expect(frame([PAD.R3]).tgpLock).toBe(true)      // unchanged outside the mode
    frame()
    im.setPodMode(true)
    expect(frame([PAD.R3]).tgpLock).toBe(false)
    expect(frame().tgpLock).toBe(true)
    expect(frame([PAD.R3], undefined, 0.6).podRecenter).toBe(true)
    expect(frame().tgpLock).toBe(false)
  })

  it('gives the D-pad to the pod in control mode, not the radar', () => {
    const { im, frame } = rig()
    expect(frame([PAD.DPAD_UP]).radarAirGroundToggle).toBe(true)
    frame()
    im.setPodMode(true)
    const up = frame([PAD.DPAD_UP])
    expect(up.podZoomStep).toBe(1)
    expect(up.radarAirGroundToggle).toBe(false)
    frame()
    const down = frame([PAD.DPAD_DOWN])
    expect(down.podZoomStep).toBe(-1)
    expect(down.radarSelectNext).toBe(false)
    frame()
    expect(frame([PAD.DPAD_LEFT]).radarUnlock).toBe(false)
    expect(frame([PAD.DPAD_RIGHT]).radarLockTarget).toBe(false)
    // Leaving the mode with a button still down is not a fresh radar press.
    im.setPodMode(false)
    expect(frame([PAD.DPAD_RIGHT]).radarLockTarget).toBe(false)
  })

  it('forgets a held button at a focus change without firing its tap', () => {
    const { im, frame } = rig()
    frame([PAD.L3])
    im.releaseAllKeys()
    expect(frame().tgpToggle).toBe(false)
  })
})

describe('InputManager — laser (D-09)', () => {
  it('raises laserToggle once per press of F9, and from D-pad right only in control mode', () => {
    let current = makePad()
    const im = harness(() => current)
    im.handleKey('F9', true)
    expect(im.getControls(DT).laserToggle).toBe(true)
    expect(im.getControls(DT).laserToggle).toBe(false)
    im.handleKey('F9', false)

    const frame = (buttons: number[]) => { current = press(buttons); im.beginFrame(); return im.getControls(DT) }
    expect(frame([PAD.DPAD_RIGHT]).laserToggle).toBe(false)
    frame([])
    im.setPodMode(true)
    const on = frame([PAD.DPAD_RIGHT])
    expect(on.laserToggle).toBe(true)
    expect(on.radarLockTarget).toBe(false)
    expect(frame([PAD.DPAD_RIGHT]).laserToggle).toBe(false)
    im.dispose()
  })
})

describe('InputManager — TGP snap (D-01)', () => {
  it('raises tgpSnap once per press of the snap key, and from D-pad left only in control mode', () => {
    let current = makePad()
    const im = harness(() => current)
    im.handleKey('ArrowUp', true)
    expect(im.getControls(DT).tgpSnap).toBe(true)
    expect(im.getControls(DT).tgpSnap).toBe(false)
    im.handleKey('ArrowUp', false)

    const frame = (buttons: number[]) => { current = press(buttons); im.beginFrame(); return im.getControls(DT) }
    expect(frame([PAD.DPAD_LEFT]).tgpSnap).toBe(false)
    frame([])
    im.setPodMode(true)
    const snap = frame([PAD.DPAD_LEFT])
    expect(snap.tgpSnap).toBe(true)
    expect(snap.radarUnlock).toBe(false)
    im.dispose()
  })
})
