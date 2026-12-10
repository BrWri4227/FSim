/**
 * Landing flare: the jet must have a float phase between "flying" and "on the
 * runway". Guards ground effect, the gear-down pitch law (stick = pitch rate,
 * centred = attitude hold) and the gear-down AoA ceiling.
 *
 * Before these, a short flare pull at 40 ft snapped the jet to ~85° AoA (the
 * low-speed post-stall gate and pitch assist were live with the gear down) and
 * it hit the runway at ~14 m/s within a second.
 */
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { TRAFFIC_PATTERN } from '../mission/scenarios'
import { applyPlayerSpawn } from '../mission/ScenarioSpawner'
import { neutralControls } from '../input/neutralControls'
import { getAGLM } from '../scene/Terrain'
import { quatFromEulerZYX } from '../utils/MathUtils'
import type { StateVec } from '../types/common'
import { groundEffectDeltas, groundEffectFraction } from './GroundEffect'

const DT = 1 / 60
const GLIDE_RAD = -3 * Math.PI / 180

interface FlareResult { approachAoA: number; floatSec: number; sinkMS: number; maxAoA: number; crashed: boolean }

/**
 * Fly a 3° gear-down, landing-flap approach from 200 ft at `kts`, then at 40 ft
 * go idle, pull full aft for `pullSec` and release the stick.
 */
function flare(kts: number, pullSec: number): FlareResult {
  const p = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  applyPlayerSpawn(p, TRAFFIC_PATTERN)
  const v = kts / 1.94384
  const hdg = p.state.headingDeg * Math.PI / 180
  const pos = p.state.positionNED
  const groundD = pos[2] + getAGLM(pos)
  const vel: [number, number, number] = [
    v * Math.cos(GLIDE_RAD) * Math.cos(hdg), v * Math.cos(GLIDE_RAD) * Math.sin(hdg), -v * Math.sin(GLIDE_RAD),
  ]
  const q = quatFromEulerZYX(hdg, 4 * Math.PI / 180, 0)
  p.state.sv = [pos[0], pos[1], groundD - 60, ...vel, q[0], q[1], q[2], q[3], 0, 0, 0] as StateVec
  p.state.positionNED = [pos[0], pos[1], groundD - 60]
  p.state.velocityNED = vel
  p.state.onGround = false
  p.state.gearDown = true
  p.state.flaps = 2
  p.state.fuelKg = F16C.mass.fuelCapacityKg * 0.3

  const tgtSink = v * Math.sin(-GLIDE_RAD)
  let iThr = 15, t = 0, flareT = -1, maxAoA = 0, approachAoA = 0
  for (let i = 0; i < 60 * 90; i++) {
    const s = p.state
    const h = getAGLM(s.positionNED) - 1.2
    let throttle = 0, pitch = 0
    if (flareT < 0) {
      const spd = Math.hypot(...s.velocityNED)
      iThr += (v - spd) * DT
      throttle = Math.max(0, Math.min(0.74, 0.05 * (v - spd) + 0.01 * iThr))
      pitch = Math.max(-1, Math.min(1, 0.15 * (s.velocityNED[2] - tgtSink)))
      if (h < 12) { flareT = t; approachAoA = s.alphaDeg }
    } else {
      pitch = t - flareT < pullSec ? 1 : 0
      maxAoA = Math.max(maxAoA, s.alphaDeg)
    }
    p.update(DT, neutralControls({ throttle, pitch }), [])
    t += DT
    if (flareT >= 0 && p.state.onGround) {
      return { approachAoA, floatSec: t - flareT, sinkMS: p.state.lastTouchdownSinkMS ?? 0, maxAoA, crashed: p.damage.structuralFailure }
    }
  }
  throw new Error('never touched down')
}

describe('ground effect', () => {
  it('is strong at the runway and gone by a span up', () => {
    expect(groundEffectFraction(1.5, 9.45)).toBeGreaterThan(0.1)
    expect(groundEffectFraction(9.45, 9.45)).toBeLessThan(0.01)
  })

  it('adds lift and cuts drag near the ground, nothing at altitude', () => {
    const low = groundEffectDeltas(0.5, 9.45, 27.87, 1.5, 10)
    expect(low.dCL).toBeGreaterThan(0)
    expect(low.dCD).toBeLessThan(0)
    expect(groundEffectDeltas(500, 9.45, 27.87, 1.5, 10)).toEqual({ dCL: 0, dCD: 0 })
  })
})

describe('landing flare', () => {
  it('landing flaps put a ~130 kt approach near the published on-speed AoA', () => {
    // F-16 on-speed is 13°; a fighter approach is flown at ~8–13°, not the
    // near-zero AoA that oversized flap lift used to give.
    const r = flare(130, 0.7)
    expect(r.approachAoA).toBeGreaterThan(9)
    expect(r.approachAoA).toBeLessThan(14)
  })

  it.each([130, 135, 145])('a raise-the-nose-and-release flare at %i kt floats and lands softly', (kts) => {
    const r = flare(kts, 0.7)
    expect(r.crashed).toBe(false)
    expect(r.floatSec).toBeGreaterThan(3)
    expect(r.sinkMS).toBeLessThan(3)
    expect(r.maxAoA).toBeLessThan(16)
  })

  it('a long full-aft pull with the gear down stays near the placard AoA', () => {
    const r = flare(130, 3)
    expect(r.maxAoA).toBeLessThan(F16C.maxAoADeg + 2)
  })
})
