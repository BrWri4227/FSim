import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { getAircraftById } from '../data/aircraft/catalog'
import { stationStore } from '../data/weapons/stationLoadout'
import { AIAircraft } from '../ai/AIAircraft'
import { Aircraft } from '../entities/Aircraft'
import { motorLevel } from '../scene/MissileMotor'
import { neutralControls } from '../input/neutralControls'
import { EJECT_DROP_SEC, LAUNCH_IMPULSE_MS, type LaunchMode } from './MissileKinematics'
import { MissileSystem } from './MissileSystem'

const DT = 1 / 60
function fire(weaponId: string, mode?: LaunchMode) {
  const jet = new Aircraft(getAircraftById('f22')!, [], new THREE.Scene())
  const system = new MissileSystem(new THREE.Scene())
  system.launch(weaponId, jet.state, 'nobody', 'player', [40000, 0, -5000], [0, 0, 0], [0, 0, 0], mode)
  const m = system.getMissiles()[0]!
  const start = [...jet.state.positionNED], speed = jet.state.velocityNED[0]
  let t = 0
  /** Position relative to a jet that flies straight on. */
  const until = (sec: number) => {
    for (; t < sec - 1e-9; t += DT) system.update(DT, jet.state, [])
    return { ahead: m.positionNED[0] - start[0]! - speed * t, below: m.positionNED[2] - start[2]!, gained: m.velocityNED[0] - speed }
  }
  return { m, until }
}

describe('missile launch', () => {
  it('drops a radar missile clear before its motor lights', () => {
    const { until } = fire('aim120b')
    const falling = until(EJECT_DROP_SEC)
    expect(falling.below).toBeGreaterThan(2.5)
    expect(falling.gained).toBeLessThanOrEqual(0)
    const lit = until(EJECT_DROP_SEC + 0.6)
    expect(lit.gained).toBeGreaterThan(LAUNCH_IMPULSE_MS * 0.95)
    expect(lit.ahead).toBeGreaterThan(20)
  })

  it('sends a heat-seeker straight off its rail', () => {
    const { until } = fire('aim9x')
    const early = until(0.2)
    expect(early.ahead).toBeGreaterThan(3)
    expect(early.below).toBeLessThan(0.4)
  })

  it('keeps a slow ejected missile alive while it falls', () => {
    const { m, until } = fire('aim120b', 'EJECT')
    m.velocityNED = [150, 0, 0]
    until(1)
    expect(m.burnActive).toBe(true)
  })
})

describe('motor output', () => {
  it('flashes, settles, tails off and dies', () => {
    expect(motorLevel(-0.1, 6)).toBe(0)
    expect(motorLevel(0.02, 6)).toBeGreaterThan(1.4)
    expect(motorLevel(2, 6)).toBeCloseTo(1, 2)
    expect(motorLevel(5.9, 6)).toBeLessThan(0.6)
    expect(motorLevel(7, 6)).toBe(0)
  })
})

describe('an AI jet with internal bays', () => {
  const setup = () => {
    const spec = getAircraftById('f22')!, scene = new THREE.Scene()
    const stores = ['MB1', 'MB2'].map(id => stationStore(spec, id, 'aim120b').store!)
    const ai = new AIAircraft(spec, stores, scene, 'FLY_STRAIGHT', [0, 0, -5000], [250, 0, 0])
    return { ai, target: new Aircraft(getAircraftById('su27')!, [], scene, 'bandit') }
  }
  it('counts a shot as fired from the trigger, and launches when the doors are open', () => {
    const { ai, target } = setup()
    const before = ai.getRemainingARH()
    expect(ai.fireBVRMissile(target)).toBe(true)
    expect(ai.missiles.getMissiles()).toHaveLength(0)
    expect(ai.getRemainingARH()).toBe(before - 1)
    expect(ai.missilesInFlightAt('bandit')).toBe(1)
    for (let i = 0; i < 27; i++) ai.update(neutralControls(), DT)
    expect(ai.missiles.getMissiles()).toHaveLength(1)
    expect(ai.missilesInFlightAt('bandit')).toBe(1)
    expect(ai.getRemainingARH()).toBe(before - 1)
  })

  it('does not fire a store that was jettisoned while the doors opened', () => {
    const { ai, target } = setup()
    ai.fireBVRMissile(target)
    ai.jettisonStores()
    for (let i = 0; i < 40; i++) ai.update(neutralControls(), DT)
    expect(ai.missiles.getMissiles()).toHaveLength(0)
  })
})
