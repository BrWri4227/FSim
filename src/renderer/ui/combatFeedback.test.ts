/**
 * End-to-end tracer for one player gun hit:
 * GunSystem -> HitResolver.sweepRound -> HIT event on a CombatEventBus ->
 * createCombatFeedback -> HUD, audio, sortie stats and replay.
 *
 * The geometry is the 01-01 tunnelling control: a round flying north at
 * 1000 m/s and a stationary F-16C 8 m up its path, so one tick is a sure hit.
 *
 * Every test builds its own scene, gun, bus and target; nothing is shared.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { GunSystem } from '../weapons/GunSystem'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { M61A1 } from '../data/weapons/m61a1'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent } from '../combat/CombatEvents'
import { createCombatFeedback } from './combatFeedback'
import type { Vec3 } from '../types/common'
import type { GunRoundState } from '../types/weapons'

const DT = 1 / 60
const ALT_M = -5000
const ROUND_POS: Vec3 = [0, 0, ALT_M]
const ROUND_VEL: Vec3 = [1000, 0, 0]
const CLOCK_T = 42.5

interface GunInternals {
  rounds: GunRoundState[]
  roundMeshes: THREE.Mesh[]
}

/** Put one round with exact geometry into the gun's private arrays (test only). */
function placeRound(gun: GunSystem, scene: THREE.Scene): void {
  const internals = gun as unknown as GunInternals
  internals.rounds.push({
    positionNED: [...ROUND_POS] as Vec3,
    velocityNED: [...ROUND_VEL] as Vec3,
    ageSec: 0.5,
    active: true,
    shooterEntityId: 'player',
    spec: M61A1,
  })
  const mesh = new THREE.Mesh()
  scene.add(mesh)
  internals.roundMeshes.push(mesh)
}

function bandit(): PlayerAircraft {
  const a = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  Object.defineProperty(a, 'entityId', { value: 'bandit' })
  a.state.positionNED = [8, 0, ALT_M]
  a.state.velocityNED = [0, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  return a
}

function feedbackHarness() {
  const bus = new CombatEventBus(() => CLOCK_T)
  const deps = {
    hud: { notifyHitDealt: vi.fn() },
    audio: { play: vi.fn() },
    stats: { onWeaponHit: vi.fn() },
    replay: { mark: vi.fn() },
    localShooterId: 'player',
  }
  const feedback = createCombatFeedback(bus, deps)
  const events: CombatEvent[] = []
  bus.onAny(e => { events.push(e) })
  return { bus, deps, feedback, events }
}

function expectNoFeedback(deps: ReturnType<typeof feedbackHarness>['deps']): void {
  expect(deps.hud.notifyHitDealt).not.toHaveBeenCalled()
  expect(deps.audio.play).not.toHaveBeenCalled()
  expect(deps.stats.onWeaponHit).not.toHaveBeenCalled()
  expect(deps.replay.mark).not.toHaveBeenCalled()
}

describe('combat feedback tracer: player gun hit to HUD, audio, stats and replay', () => {
  it('a player gun hit reaches all four consumers once, with the GUN arguments', () => {
    const { bus, deps, events } = feedbackHarness()
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(F16C, [], scene, true, false)
    shooter.setCombatEventBus(bus, 'player')
    const target = bandit()
    placeRound(shooter.gun, scene)

    shooter.gun.update(DT, [target])

    expect(events).toHaveLength(1)
    const hit = events[0]!
    expect(hit).toMatchObject({
      kind: 'HIT',
      t: CLOCK_T,
      shooterId: 'player',
      targetId: 'bandit',
      targetKind: 'AIR',
      weaponId: M61A1.id,
      weaponClass: 'GUN',
      damage: 0.22,
    })
    expect(hit.kind === 'HIT' && hit.zone).toBeTruthy()

    expect(deps.stats.onWeaponHit).toHaveBeenCalledTimes(1)
    expect(deps.stats.onWeaponHit).toHaveBeenCalledWith('GUN')
    expect(deps.hud.notifyHitDealt).toHaveBeenCalledTimes(1)
    expect(deps.hud.notifyHitDealt).toHaveBeenCalledWith('GUN')
    expect(deps.audio.play).toHaveBeenCalledTimes(1)
    expect(deps.audio.play).toHaveBeenCalledWith('HIT_DEALT_GUN')
    expect(deps.replay.mark).toHaveBeenCalledTimes(1)
    expect(deps.replay.mark).toHaveBeenCalledWith(CLOCK_T, 'hit-dealt', 'Gun hit')
    // Same order the old FlightSession callback used.
    expect(deps.stats.onWeaponHit).toHaveBeenCalledBefore(deps.hud.notifyHitDealt)
    expect(deps.hud.notifyHitDealt).toHaveBeenCalledBefore(deps.audio.play)
    expect(deps.audio.play).toHaveBeenCalledBefore(deps.replay.mark)
  })

  it('an AI gun hit is emitted under its owner id and gives the local pilot no feedback', () => {
    const { bus, deps, events } = feedbackHarness()
    const scene = new THREE.Scene()
    const gun = new GunSystem(M61A1, scene)
    gun.setCombatEventSink(e => bus.emit(e), 'aircraft_7')
    placeRound(gun, scene)

    gun.update(DT, [bandit()])

    expect(events).toHaveLength(1)
    // The round itself still says 'player'; the sink owner's id wins.
    expect(events[0]).toMatchObject({ kind: 'HIT', shooterId: 'aircraft_7', weaponClass: 'GUN' })
    expectNoFeedback(deps)
  })

  it('a ground hit by the local pilot gives no hit-dealt feedback', () => {
    const { bus, deps } = feedbackHarness()
    bus.emit({
      kind: 'HIT',
      shooterId: 'player',
      targetId: 'tank_1',
      targetKind: 'GROUND',
      weaponId: M61A1.id,
      weaponClass: 'GUN',
      damage: 0.22,
      impactNED: [0, 0, 0],
    })
    expectNoFeedback(deps)
  })

  it('after dispose, a player gun hit gives no feedback', () => {
    const { bus, deps, feedback } = feedbackHarness()
    feedback.dispose()
    const scene = new THREE.Scene()
    const gun = new GunSystem(M61A1, scene)
    gun.setCombatEventSink(e => bus.emit(e), 'player')
    placeRound(gun, scene)
    gun.update(DT, [bandit()])
    expectNoFeedback(deps)
  })

  it('a gun with no sink set still hits through its old callback and emits nothing', () => {
    const { deps, events } = feedbackHarness()
    const scene = new THREE.Scene()
    const gun = new GunSystem(M61A1, scene)
    const legacy: string[] = []
    gun.setOnTargetHit(t => { legacy.push(t.entityId) })
    placeRound(gun, scene)
    gun.update(DT, [bandit()])
    expect(legacy).toEqual(['bandit'])
    expect(events).toHaveLength(0)
    expectNoFeedback(deps)
  })
})
