/**
 * Loadout-screen preflight options reach the jet: drop tanks feed the engine
 * first and can be dropped on their own, the fuel load and dispenser split are
 * what the pilot picked, and stored settings are coerced into range.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from './PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { FA18C } from '../data/aircraft/fa18c'
import { MISSILE_SPECS, getStoreDragPenalty } from '../data/weapons/catalog'
import { buildTankStore, FUEL_TANK_SPECS } from '../data/weapons/fuelTanks'
import { DEFAULT_PREFLIGHT, sanitizePreflight, splitCountermeasures } from '../data/preflight'
import { summariseStores } from '../data/hardpoints/presets'
import { neutralControls } from '../input/neutralControls'
import { computeTotalMass } from '../physics/MassProperties'
import { InputManager } from '../input/InputManager'
import { GamepadManager } from '../input/GamepadManager'
import { DEFAULT_BINDINGS } from '../input/ControlMapping'
import type { LoadedStore } from '../types/weapons'

const DT = 1 / 60
const TANK = FUEL_TANK_SPECS['tank370']!

function aim120(hardpointId: string): LoadedStore {
  const spec = MISSILE_SPECS['aim120b']!
  return {
    hardpointId, weaponId: 'aim120b', category: spec.category,
    massKg: spec.massKg, dragPenalty: getStoreDragPenalty(spec), remainingRounds: 1,
  }
}

function jet(stores: LoadedStore[], preflight = DEFAULT_PREFLIGHT): PlayerAircraft {
  const a = new PlayerAircraft(F16C, stores, new THREE.Scene(), true, false, preflight)
  a.state.positionNED = [0, 0, -5000]
  a.state.velocityNED = [250, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  a.state.onGround = false
  return a
}

describe('drop tanks', () => {
  it('feed the engine before internal fuel, and get lighter as they drain', () => {
    const a = jet([buildTankStore('CL', 'tank370')!])
    const internal = a.state.fuelKg
    expect(a.externalFuelKg).toBe(TANK.fuelKg)
    const massBefore = computeTotalMass(F16C, a.state.fuelKg, a.state.loadedStores)
    for (let i = 0; i < 60 * 20; i++) a.update(DT, neutralControls({ throttle: 1 }), [])
    expect(a.state.fuelKg).toBe(internal)
    expect(a.externalFuelKg).toBeLessThan(TANK.fuelKg)
    expect(computeTotalMass(F16C, a.state.fuelKg, a.state.loadedStores)).toBeLessThan(massBefore)
  })

  it('selective jettison drops tanks and keeps missiles', () => {
    const a = jet([buildTankStore('CL', 'tank370')!, aim120('W3')])
    a.update(DT, neutralControls({ jettisonTanks: true }), [])
    expect(a.state.loadedStores.find(s => s.weaponId === 'tank370')!.remainingRounds).toBe(0)
    expect(a.state.loadedStores.find(s => s.weaponId === 'aim120b')!.remainingRounds).toBe(1)
    expect(a.externalFuelKg).toBe(0)
  })

  it('does not mutate the stores the loadout screen passed in', () => {
    const stores = [buildTankStore('CL', 'tank370')!]
    const a = jet(stores)
    for (let i = 0; i < 60; i++) a.update(DT, neutralControls({ throttle: 1 }), [])
    expect(stores[0]!.fuelKg).toBe(TANK.fuelKg)
  })

  it('count toward the loadout summary as mass, drag and fuel', () => {
    const s = summariseStores({ CL: 'tank370', W3: 'none' })
    expect(s.count).toBe(1)
    expect(s.massKg).toBe(TANK.emptyMassKg + TANK.fuelKg)
    expect(s.externalFuelKg).toBe(TANK.fuelKg)
    expect(s.dragPenalty).toBeCloseTo(TANK.dragPenalty)
  })

  it('a tap of the jettison key asks for tanks only', () => {
    const im = new InputManager({ gamepad: new GamepadManager({ getGamepads: () => [], target: null }) })
    im.handleKey(DEFAULT_BINDINGS.jettison, true)
    im.beginFrame()
    expect(im.getControls(DT).jettisonTanks).toBe(false)
    im.handleKey(DEFAULT_BINDINGS.jettison, false)
    im.beginFrame()
    const c = im.getControls(DT)
    expect(c.jettisonTanks).toBe(true)
    expect(c.jettisonStores).toBe(false)
  })

  it('a tap shorter than one frame still drops the tanks', () => {
    const im = new InputManager({ gamepad: new GamepadManager({ getGamepads: () => [], target: null }) })
    im.handleKey(DEFAULT_BINDINGS.jettison, true)
    im.handleKey(DEFAULT_BINDINGS.jettison, false)
    im.beginFrame()
    expect(im.getControls(DT).jettisonTanks).toBe(true)
    im.beginFrame()
    expect(im.getControls(DT).jettisonTanks).toBe(false)
  })
})

describe('preflight config', () => {
  it('starts with the chosen fuel load and refuels to it on respawn', () => {
    const a = jet([], { ...DEFAULT_PREFLIGHT, fuelFraction: 0.5 })
    expect(a.state.fuelKg).toBeCloseTo(F16C.mass.fuelCapacityKg * 0.5)
    a.state.fuelKg = 10
    a.respawn()
    expect(a.state.fuelKg).toBeCloseTo(F16C.mass.fuelCapacityKg * 0.5)
  })

  it('splits the dispenser without changing its size, flares in pairs', () => {
    const total = F16C.cmdsFlareCount! + F16C.cmdsChaffCount!
    for (const share of [0, 0.33, 0.5, 0.8, 1]) {
      const { flares, chaff } = splitCountermeasures(F16C, share)
      expect(flares + chaff).toBe(total)
      expect(flares % 2).toBe(0)
    }
    expect(splitCountermeasures(FA18C, null)).toEqual({ flares: FA18C.cmdsFlareCount, chaff: FA18C.cmdsChaffCount })
  })

  it('arms the chosen CMDS program, mode and dispenser load', () => {
    const a = jet([], { ...DEFAULT_PREFLIGHT, flareShare: 1, cmdsProgram: 2, cmdsMode: 'SEMI' })
    expect(a.cmds.flareCount).toBe(F16C.cmdsFlareCount! + F16C.cmdsChaffCount!)
    expect(a.cmds.chaffCount).toBe(0)
    expect(a.cmdsProgrammer.programIndex).toBe(2)
    expect(a.cmdsProgrammer.mode).toBe('SEMI')
  })

  it('coerces hand-edited settings into range', () => {
    expect(sanitizePreflight(undefined)).toEqual(DEFAULT_PREFLIGHT)
    const s = sanitizePreflight({ fuelFraction: 7, flareShare: -1, bingoFraction: 0.22, cmdsProgram: 99, cmdsMode: 'AUTO' })
    expect(s.fuelFraction).toBe(1)
    expect(s.flareShare).toBe(0)
    expect(s.bingoFraction).toBe(0.2)
    expect(s.cmdsProgram).toBe(2)
    expect(s.cmdsMode).toBe('MAN')
  })
})
