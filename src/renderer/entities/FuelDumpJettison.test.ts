/**
 * Fuel dump and emergency stores jettison: the dump drains to its floor and
 * closes itself, jettison sheds every store's mass and drag, and the input
 * layer guards jettison behind a short hold.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from './PlayerAircraft'
import { FUEL_DUMP_RATE_KG_S } from './Aircraft'
import { F16C } from '../data/aircraft/f16c'
import { MISSILE_SPECS, getStoreDragPenalty } from '../data/weapons/catalog'
import { neutralControls } from '../input/neutralControls'
import { computeStoreDrag, computeTotalMass } from '../physics/MassProperties'
import { InputManager, JETTISON_HOLD_SEC } from '../input/InputManager'
import { GamepadManager } from '../input/GamepadManager'
import { DEFAULT_BINDINGS } from '../input/ControlMapping'
import type { LoadedStore } from '../types/weapons'

const DT = 1 / 60

function store(weaponId: string, n: number): LoadedStore {
  const spec = MISSILE_SPECS[weaponId]!
  return {
    hardpointId: F16C.hardpoints[n]!.id,
    weaponId,
    category: spec.category,
    massKg: spec.massKg,
    dragPenalty: getStoreDragPenalty(spec),
    remainingRounds: 1,
  }
}

function jet(stores: LoadedStore[] = []): PlayerAircraft {
  const a = new PlayerAircraft(F16C, stores, new THREE.Scene(), true, false)
  a.state.positionNED = [0, 0, -5000]
  a.state.velocityNED = [250, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  a.state.onGround = false
  return a
}

describe('fuel dump', () => {
  it('drains faster than engine burn alone, then stops at the floor', () => {
    const burnOnly = jet()
    const dumping = jet()
    dumping.update(DT, neutralControls({ throttle: 0.6, fuelDumpToggle: true }), [])
    expect(dumping.state.fuelDumping).toBe(true)
    for (let i = 0; i < 60 * 10; i++) {
      burnOnly.update(DT, neutralControls({ throttle: 0.6 }), [])
      dumping.update(DT, neutralControls({ throttle: 0.6 }), [])
    }
    const extra = burnOnly.state.fuelKg - dumping.state.fuelKg
    expect(extra).toBeGreaterThan(FUEL_DUMP_RATE_KG_S * 9.5)
    expect(extra).toBeLessThan(FUEL_DUMP_RATE_KG_S * 10.5)
  })

  it('closes itself at the dump floor and refuses to reopen below it', () => {
    const a = jet()
    a.state.fuelKg = a.fuelDumpFloorKg + 5
    expect(a.setFuelDump(true)).toBe(true)
    for (let i = 0; i < 120; i++) a.update(DT, neutralControls({ throttle: 0 }), [])
    expect(a.state.fuelDumping).toBe(false)
    // Engine burn may take it a touch below; the dump itself never does.
    expect(a.state.fuelKg).toBeGreaterThan(a.fuelDumpFloorKg - 5)
    expect(a.setFuelDump(true)).toBe(false)
  })

  it('toggles off on a second press', () => {
    const a = jet()
    a.update(DT, neutralControls({ fuelDumpToggle: true }), [])
    a.update(DT, neutralControls({ fuelDumpToggle: true }), [])
    expect(a.state.fuelDumping).toBe(false)
  })
})

describe('stores jettison', () => {
  it('sheds every store’s mass and drag', () => {
    const a = jet([store('aim120b', 2), store('aim9x', 0)])
    a.state.loadedStores = [store('aim120b', 2), store('aim9x', 0)]
    const before = computeTotalMass(F16C, a.state.fuelKg, a.state.loadedStores)
    expect(computeStoreDrag(a.state.loadedStores)).toBeGreaterThan(0)

    a.update(DT, neutralControls({ throttle: 0.6, jettisonStores: true }), [])

    expect(a.state.loadedStores.every(s => s.remainingRounds === 0)).toBe(true)
    expect(computeStoreDrag(a.state.loadedStores)).toBe(0)
    const after = computeTotalMass(F16C, a.state.fuelKg, a.state.loadedStores)
    const storesKg = MISSILE_SPECS['aim120b']!.massKg + MISSILE_SPECS['aim9x']!.massKg
    expect(before - after).toBeGreaterThan(storesKg - 1)
  })

  it('is inhibited with weight on wheels', () => {
    const a = jet()
    a.state.loadedStores = [store('aim120b', 2)]
    a.state.onGround = true
    expect(a.jettisonStores()).toBe(0)
    expect(a.state.loadedStores[0]!.remainingRounds).toBe(1)
  })

  it('jettisoned stores are restored by a respawn reload', () => {
    const a = jet()
    a.state.loadedStores = [store('aim120b', 2)]
    expect(a.jettisonStores()).toBe(1)
    a.reloadWeapons()
    expect(a.state.loadedStores[0]!.remainingRounds).toBe(1)
  })
})

describe('jettison input guard', () => {
  function manager(): InputManager {
    return new InputManager({ gamepad: new GamepadManager({ getGamepads: () => [], target: null }) })
  }

  it('fires once after the key is held, not on a tap', () => {
    const im = manager()
    im.handleKey(DEFAULT_BINDINGS.jettison, true)
    im.beginFrame()
    expect(im.getControls(DT).jettisonStores).toBe(false)
    im.handleKey(DEFAULT_BINDINGS.jettison, false)
    im.beginFrame()
    expect(im.getControls(DT).jettisonStores).toBe(false)

    im.handleKey(DEFAULT_BINDINGS.jettison, true)
    let fired = 0
    const frames = Math.ceil(JETTISON_HOLD_SEC / DT) + 30
    for (let i = 0; i < frames; i++) {
      im.beginFrame()
      if (im.getControls(DT).jettisonStores) fired++
    }
    expect(fired).toBe(1)
  })

  it('fuel dump key is a one-shot edge', () => {
    const im = manager()
    im.handleKey(DEFAULT_BINDINGS.fuelDump, true)
    im.beginFrame()
    expect(im.getControls(DT).fuelDumpToggle).toBe(true)
    im.beginFrame()
    expect(im.getControls(DT).fuelDumpToggle).toBe(false)
  })
})
