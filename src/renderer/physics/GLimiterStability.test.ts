import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { getAircraftById } from '../data/aircraft/catalog'
import { neutralControls } from '../input/neutralControls'
import { quatFromEulerZYX } from '../utils/MathUtils'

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
