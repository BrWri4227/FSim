/**
 * Regression suite for the CONCERNS.md entry "Gamepad silently disables keyboard
 * flight controls". Owning requirement: HIT-10.
 *
 * ALREADY FIXED (Phase 1 triage). Evidence: InputManager.getControls reads the
 * stick when a pad is connected, then lets any held key override its axis
 * ("A held key always wins over the stick for that axis":
 * `if (kPitch !== 0) pitch = kPitch`, same for roll and yaw). The class header
 * says keyboard and gamepad are always live together. The tests below pin it
 * for a connected pad at rest and for a pad whose sticks drift just past the
 * deadzone, which is what an idle controller on a desk looks like.
 *
 * Every test builds its own pad and InputManager; nothing is shared between
 * tests, so results do not depend on file or test order.
 */
import { describe, expect, it } from 'vitest'
import { InputManager } from './InputManager'
import { GamepadManager, DEFAULT_GAMEPAD_AXES, type GamepadLike } from './GamepadManager'
import { preferences } from './PilotPreferences'

const DT = 1 / 60

function makePad(axes: number[]): GamepadLike {
  return {
    id: 'Xbox Wireless Controller',
    index: 0,
    mapping: 'standard',
    connected: true,
    axes,
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  }
}

function harness(axes: number[]): InputManager {
  const pad = makePad(axes)
  const gm = new GamepadManager({ getGamepads: () => [pad], target: null })
  return new InputManager({ gamepad: gm })
}

const AT_REST = [0, 0, 0, 0]
/** Left stick drifting diagonally just past the radial deadzone. */
const DRIFT = DEFAULT_GAMEPAD_AXES.deadzone + 0.04
const DRIFTING = [DRIFT, DRIFT, 0, 0]

function frame(im: InputManager, keys: string[]): { pitch: number; roll: number } {
  for (const k of keys) im.handleKey(k, true)
  im.beginFrame()
  const c = im.getControls(DT)
  return { pitch: c.pitch, roll: c.roll }
}

describe('a connected gamepad does not disable keyboard flight controls (HIT-10)', () => {
  for (const [name, axes] of [['at rest', AT_REST], ['drifting past the deadzone', DRIFTING]] as const) {
    it(`held pitch-up and roll-right keys drive the frame with a pad ${name}`, () => {
      const im = harness([...axes])
      const c = frame(im, [preferences.keys.pitchUp, preferences.keys.rollRight])
      expect(im.hasGamepad()).toBe(true)
      expect(c.pitch).toBe(1)
      expect(c.roll).toBe(1)
      im.dispose()
    })

    it(`held pitch-down and roll-left keys drive the frame with a pad ${name}`, () => {
      const im = harness([...axes])
      const c = frame(im, [preferences.keys.pitchDown, preferences.keys.rollLeft])
      expect(im.hasGamepad()).toBe(true)
      expect(c.pitch).toBe(-1)
      expect(c.roll).toBe(-1)
      im.dispose()
    })
  }

  // Guard: the drift case is only meaningful if the drift reaches the axes.
  it('geometry: the drifting pad really produces stick input with no keys held', () => {
    const im = harness([...DRIFTING])
    const c = frame(im, [])
    expect(Math.abs(c.roll)).toBeGreaterThan(0)
    expect(Math.abs(c.pitch)).toBeGreaterThan(0)
    im.dispose()
  })

  // Control: same harness, no keys held, stick deflected: the stick drives the frame.
  it('control: with no keys held, the stick drives pitch and roll', () => {
    const pulled = harness([0, 1, 0, 0]) // stick pulled back = nose up
    expect(frame(pulled, []).pitch).toBeGreaterThan(0.9)
    pulled.dispose()
    const right = harness([1, 0, 0, 0])
    expect(frame(right, []).roll).toBeGreaterThan(0.9)
    right.dispose()
  })

  it('empty probe: a pad at rest with no keys held gives a neutral frame', () => {
    const im = harness([...AT_REST])
    const c = frame(im, [])
    // -0 from the stick's sign flip is still neutral.
    expect(c.pitch).toBeCloseTo(0, 9)
    expect(c.roll).toBeCloseTo(0, 9)
    im.dispose()
  })
})

it('returns pitch and roll to a connected pad as soon as held keys are released', () => {
  const input = harness([...DRIFTING])
  try {
    const pad = frame(input, [])
    const keys = [preferences.keys.pitchDown, preferences.keys.rollLeft]
    expect(frame(input, keys)).toEqual({ pitch: -1, roll: -1 })
    for (const key of keys) input.handleKey(key, false)
    expect(frame(input, [])).toEqual(pad)
  } finally {
    input.dispose()
  }
})
