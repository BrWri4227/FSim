import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { getAircraftById } from '../data/aircraft/catalog'
import { neutralControls } from '../input/neutralControls'
import { quatFromEulerZYX } from '../utils/MathUtils'
import { OVERRIDE_G_FACTOR } from '../systems/OverGModel'

/**
 * A held full pull at high q-bar must settle on the placard G, not hunt.
 * The limiter once sat behind the keyboard stick slew, which delayed every
 * cut ~0.2 s: G cycled 7 ↔ 10 and the stabilators swung full travel.
 */
function pull(id: string, frameDt: (n: number) => number) {
  const spec = getAircraftById(id)!
  const p = new PlayerAircraft(spec, [], new THREE.Scene(), true, false)
  const q = quatFromEulerZYX(0, 2 * Math.PI / 180, 75 * Math.PI / 180)
  p.state.sv = [0, 0, -1000, 280, 0, 0, q[0], q[1], q[2], q[3], 0, 0, 0]
  p.state.positionNED = [0, 0, -1000]
  p.state.velocityNED = [280, 0, 0]
  p.state.attitudeQuat = q
  p.state.gearDown = false
  p.state.gearPosition = 0
  p.state.onGround = false
  const g: number[] = []
  let t = 0
  for (let n = 0; t < 4; n++) {
    const dt = frameDt(n)
    p.update(dt, neutralControls({ throttle: 1, pitch: 1 }), [])
    t += dt
    if (t > 1.5) g.push(p.state.gCurrent)
  }
  return { g, limit: spec.maxGPositive }
}

describe('G limiter stability', () => {
  for (const id of ['f22', 'f16c', 'fa18c']) {
    for (const [name, frameDt] of [
      ['60 fps', () => 1 / 60],
      ['uneven frames', (n: number) => (n % 3 === 0 ? 1 / 30 : 1 / 75)],
    ] as const) {
      it(`${id} holds the limit without hunting (${name})`, () => {
        const { g, limit } = pull(id, frameDt)
        const swing = Math.max(...g) - Math.min(...g)
        expect(swing).toBeLessThan(0.6)
        expect(Math.max(...g)).toBeLessThan(limit + 0.4)
        expect(Math.min(...g)).toBeGreaterThan(limit - 1)
      })
    }
  }
})

describe('G limiter override', () => {
  function heldPull(
    id: string,
    toggleAtSec: number | null,
    toggleBackAtSec: number | null = null,
    pitchAt: (t: number) => number = () => 1,
    seconds = 4,
  ) {
    const spec = getAircraftById(id)!
    const p = new PlayerAircraft(spec, [], new THREE.Scene(), true, false)
    const q = quatFromEulerZYX(0, 2 * Math.PI / 180, 75 * Math.PI / 180)
    p.state.sv = [0, 0, -3000, 350, 0, 0, q[0], q[1], q[2], q[3], 0, 0, 0]
    p.state.positionNED = [0, 0, -3000]
    p.state.velocityNED = [350, 0, 0]
    p.state.attitudeQuat = q
    p.state.gearDown = false
    p.state.gearPosition = 0
    p.state.onGround = false
    const dt = 1 / 60
    let peak = 0
    const tail: number[] = []
    for (let t = 0; t < seconds; t += dt) {
      const flip = (toggleAtSec !== null && Math.abs(t - toggleAtSec) < dt / 2)
        || (toggleBackAtSec !== null && Math.abs(t - toggleBackAtSec) < dt / 2)
      p.update(dt, neutralControls({ throttle: 1, pitch: pitchAt(t), gLimiterToggle: flip }), [])
      peak = Math.max(peak, p.state.gCurrent)
      if (t > seconds - 1) tail.push(p.state.gCurrent)
    }
    return { p, peak, tail, limit: spec.maxGPositive, off: !!p.state.gLimiterOff }
  }

  it('defaults to on', () => {
    const { peak, limit, off } = heldPull('f16c', null)
    expect(off).toBe(false)
    expect(peak).toBeLessThan(limit + 0.4)
  })

  it('switched off in flight, a held pull goes past the placard G but not past the override ceiling', () => {
    const { peak, limit, off } = heldPull('f16c', 0.05)
    expect(off).toBe(true)
    expect(peak).toBeGreaterThan(limit + 1.5)
    expect(peak).toBeLessThan(limit * OVERRIDE_G_FACTOR + 0.6)
  })

  it('switched back on mid-pull, the jet settles back to the limit', () => {
    const { tail, limit, off } = heldPull('f16c', 0.05, 2.5)
    expect(off).toBe(false)
    expect(Math.max(...tail)).toBeLessThan(limit + 0.4)
  })

  it('a held pull with the limiter off wears the wings down', () => {
    const { p } = heldPull('f22', 0.05, null, () => 1, 8)
    expect(p.damage.zones.WING_LEFT).toBeGreaterThan(0.1)
    expect(p.damage.zones.WING_LEFT).toBeLessThan(0.4)
    expect(p.damage.zones.WING_LEFT).toBeCloseTo(p.damage.zones.WING_RIGHT, 6)
    expect(p.damage.structuralFailure).toBe(false)
  })

  // Keyboard pitch is binary: a pull is always a full-stick pull. Jinks and
  // short defensive yanks must cost nothing even with the limiter off.
  for (const id of ['f16c', 'fa18c', 'f22', 'su27']) {
    it(`${id}: keyboard yanks and pulses with the limiter off do no airframe damage`, () => {
      const yank = heldPull(id, 0.05, null, () => 1, 1.2)
      const pulses = heldPull(id, 0.05, null, t => ((t % 1) < 0.6 ? 1 : 0), 8)
      // "Nothing a player could see" — a sliver can come off a pulse that
      // just starts to earn the override, never a dent.
      expect(yank.p.damage.zones.WING_LEFT).toBeLessThan(0.001)
      expect(pulses.p.damage.zones.WING_LEFT).toBeLessThan(0.001)
      expect(yank.p.overGStressed).toBe(false)
    })
  }
})
