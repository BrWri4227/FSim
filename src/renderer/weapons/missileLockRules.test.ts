/**
 * Radar-missile lock and datalink rules, and nation-locked stores.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { MissileSystem } from './MissileSystem'
import { MISSILE_SPECS, LAUNCHER_DATALINK_MISSILES, canCarryWeapon, getStoreDragPenalty } from '../data/weapons/catalog'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { Aircraft } from '../entities/Aircraft'
import { MIG29 } from '../data/aircraft/mig29'
import { neutralControls } from '../input/neutralControls'
import type { AircraftState } from '../types/aircraft'

const DT = 1 / 60

describe('radar missile lock rules', () => {
  it('puts every radar missile in the catalog under the lock + datalink rule', () => {
    const arh = Object.values(MISSILE_SPECS).filter(m => m.category === 'ARH_MISSILE').map(m => m.id)
    for (const id of arh) expect(LAUNCHER_DATALINK_MISSILES.has(id)).toBe(true)
  })

  it('refuses to fire an R-77 without a radar lock', () => {
    const scene = new THREE.Scene()
    const r77 = MISSILE_SPECS.r77!
    const hp = MIG29.hardpoints.find(h => h.compatibleTypes.includes('ARH_MISSILE'))!
    const player = new PlayerAircraft(MIG29, [{
      hardpointId: hp.id, weaponId: 'r77', category: 'ARH_MISSILE',
      massKg: r77.massKg, dragPenalty: getStoreDragPenalty(r77), remainingRounds: 1,
    }], scene, true, false)
    const bandit = new PlayerAircraft(MIG29, [], scene, true, false)
    bandit.state.positionNED = [-20_000, 0, -5000]   // behind us, never locked

    player.update(DT, neutralControls({ throttle: 0.8, fireMissile: true }), [bandit])
    expect(player.missiles.getMissiles()).toHaveLength(0)
    expect(player.weaponInhibitRemainSec).toBeGreaterThan(0)
  })
})

describe('ARH datalink', () => {
  function shotAtPlayer(radarTargetId: string | undefined): string {
    const scene = new THREE.Scene()
    const target = new PlayerAircraft(MIG29, [], scene, true, false)   // entityId 'player'
    target.state.positionNED = [40_000, 0, -5000]
    target.state.velocityNED = [-250, 0, 0]
    const shooter = {
      positionNED: [0, 0, -5000],
      velocityNED: [250, 0, 0],
      attitudeQuat: [1, 0, 0, 0],
    } as unknown as AircraftState
    const ms = new MissileSystem(scene)
    ms.launch('aim120b', shooter, 'player', 'ai_1',
      [...target.state.positionNED] as [number, number, number],
      [...target.state.velocityNED] as [number, number, number])
    ms.update(DT, shooter, [], target, id => id === radarTargetId ? target.state : undefined)
    return ms.getMissiles()[0]!.guidanceMode
  }

  it('gives an AI shot at the player midcourse updates from its own track', () => {
    // Used to be excluded outright: AI shots at the player flew inertially.
    expect(shotAtPlayer('player')).toBe('DATALINK')
  })

  it('ignores a launcher track on some other aircraft', () => {
    expect(shotAtPlayer('aircraft_99')).toBe('INERTIAL')
    expect(shotAtPlayer(undefined)).toBe('INERTIAL')
  })
})

describe('nation-locked stores', () => {
  it('lets each side carry only its own missiles', () => {
    expect(canCarryWeapon('USA', 'aim120b')).toBe(true)
    expect(canCarryWeapon('USA', 'aim260')).toBe(true)
    expect(canCarryWeapon('USA', 'r77')).toBe(false)
    expect(canCarryWeapon('RUS', 'r77')).toBe(true)
    expect(canCarryWeapon('RUS', 'aim260')).toBe(false)
    expect(canCarryWeapon('RUS', 'not_a_weapon')).toBe(false)
  })
})

describe('ARH datalink on several targets', () => {
  it('guides missiles at two different bandits from one TWS radar', () => {
    const scene = new THREE.Scene()
    const shooter = {
      positionNED: [0, 0, -5000],
      velocityNED: [250, 0, 0],
      attitudeQuat: [1, 0, 0, 0],
    } as unknown as AircraftState
    const a = new Aircraft(MIG29, [], scene, 'a')
    const b = new Aircraft(MIG29, [], scene, 'b')
    a.state.positionNED = [40_000, -3_000, -5000]
    b.state.positionNED = [45_000, 4_000, -6000]
    for (const t of [a, b]) t.state.velocityNED = [-250, 0, 0]
    const byId: Record<string, Aircraft> = { a, b }
    const ms = new MissileSystem(scene)
    for (const t of [a, b]) {
      ms.launch('aim120b', shooter, t.entityId, 'player',
        [...t.state.positionNED] as [number, number, number], [...t.state.velocityNED] as [number, number, number])
    }
    ms.update(DT, shooter, [a, b], undefined, id => byId[id]?.state)
    expect(ms.getMissiles().map(m => m.guidanceMode)).toEqual(['DATALINK', 'DATALINK'])
    expect(ms.getMissiles().map(m => m.lastKnownTargetPos[1])).toEqual([-3_000, 4_000])
  })
})
