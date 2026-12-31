/**
 * Weapon-level combat events for missiles and bombs: RELEASE on launch or drop,
 * HIT for every ground unit damaged (fuze or splash) and IMPACT for
 * every terrain detonation.
 *
 * Damage is pinned to the pre-migration formulas, written out here from the
 * old inline loops (MissileSystem ground fuze and terrain splash, BombSystem
 * terrain splash), so a resolver that drifts turns a case red.
 * A side-by-side run with no sink proves the events change nothing.
 *
 * Every test builds its own scene, systems and targets; nothing is shared.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'

vi.mock('../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

import { createAttackRun } from '../../test/casAttackRun'
import { stubBrowser } from '../../test/casSession'
import { buildPreset } from '../data/hardpoints/presets'
import { buildStationLoadout } from '../data/weapons/stationLoadout'
import { A10C } from '../data/aircraft/a10c'
import { HYDRA70_HE, HYDRA70_WP, type RocketSpec } from '../data/weapons/rockets'
import { predictRocketImpact, rocketLaunchVelocity } from './RocketBallistics'
import { MissileSystem } from './MissileSystem'
import { BombSystem } from './BombSystem'
import { GunSystem } from './GunSystem'
import { RocketSystem } from './RocketSystem'
import { CBU87, MK82 } from '../data/weapons/bombs'
import { GAU8 } from '../data/weapons/gau8'
import { createSeededRng } from '../combat/rng'
import { computeLethality } from './Warhead'
import { GroundTarget } from '../entities/GroundTarget'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { T90 } from '../data/groundTargets/catalog'
import { armouredDamage, groundDamageMultiplier, type GroundDamageKind } from '../combat/DamageTable'

/** An Mk-82 whose fuze is armed at release: these drops reach the ground in under a second. */
const ARMED_MK82 = { ...MK82, armingSec: 0 }

/** The legacy raw damage after the T-90's heavy armour, capped at its hp. */
const armoured = (raw: number, kind: GroundDamageKind): number =>
  Math.min(T90.hpMax, raw * groundDamageMultiplier(kind, 'HEAVY'))
import { AGM65 } from '../data/weapons/agm65'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { CombatEventDraft } from '../combat/CombatEvents'
import type { AircraftState } from '../types/aircraft'
import type { Vec3 } from '../types/common'

const DT = 1 / 60

function shooterState(positionNED: Vec3 = [0, 0, -3000]): AircraftState {
  const jet = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  jet.state.positionNED = positionNED
  jet.state.velocityNED = [250, 0, 0]
  jet.state.attitudeQuat = [1, 0, 0, 0]
  return jet.state
}

function recorder() {
  const events: CombatEventDraft[] = []
  return { events, sink: (e: CombatEventDraft) => { events.push(e) } }
}

const kinds = (events: CombatEventDraft[]) => events.map(e => e.kind)

function horiz(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)
}

// ── Missiles ────────────────────────────────────────────────────────────────

/** An AGM-65 with no valid target id (so it coasts), past its arming delay. */
function agm(scene: THREE.Scene, sink: ((e: CombatEventDraft) => void) | null) {
  const ms = new MissileSystem(scene)
  if (sink) ms.setCombatEventSink(sink)
  ms.launch('agm65', shooterState(), 'no_such_target', 'shooter')
  const m = ms.getMissiles()[0]!
  m.ageSec = 1.0
  m.burnActive = false
  return { ms, m }
}

describe('missile ground fuze', () => {
  it('an AGM fuze hit on a ground unit is one GROUND HIT with the legacy damage after armour', () => {
    const scene = new THREE.Scene()
    const gt = new GroundTarget(T90, scene, [3000, 0, 0], 0, 'tank_1')
    const tp = gt.state.positionNED
    const { events, sink } = recorder()
    const { ms, m } = agm(scene, sink)
    events.length = 0
    // Ends the tick 6 m above the tank, well inside the 10.8 m ground fuze.
    m.positionNED = [tp[0] - 5, tp[1], tp[2] - 6]
    m.velocityNED = [300, 0, 0]

    ms.update(DT, shooterState(), [], undefined, undefined, [gt])

    const lethality = computeLethality(dist3(m.positionNED, tp), AGM65.lethalRadiusM)
    const legacyDamage = (AGM65.lethalRadiusM * 4) * Math.max(0.3, lethality)
    expect(ms.getMissiles()).toHaveLength(0)
    expect(kinds(events)).toEqual(['HIT', 'IMPACT'])
    expect(events[0]).toMatchObject({
      kind: 'HIT',
      shooterId: 'shooter',
      targetId: 'tank_1',
      targetKind: 'GROUND',
      weaponId: 'agm65',
      weaponClass: 'MISSILE',
    })
    const hit = events[0]!
    expect(hit.kind === 'HIT' ? hit.damage : NaN).toBeCloseTo(armoured(legacyDamage, 'AGM'), 9)
    expect(hit.kind === 'HIT' ? hit.zone : 'x').toBeUndefined()
    expect(gt.state.hp).toBeCloseTo(T90.hpMax - armoured(legacyDamage, 'AGM'), 9)
  })

  it('a missile never fuses on its own launcher', () => {
    const scene = new THREE.Scene()
    const gt = new GroundTarget(T90, scene, [3000, 0, 0], 0, 'shooter')
    const tp = gt.state.positionNED
    const { events, sink } = recorder()
    const { ms, m } = agm(scene, sink)
    events.length = 0
    m.positionNED = [tp[0] - 5, tp[1], tp[2] - 30]
    m.velocityNED = [300, 0, 0]

    ms.update(DT, shooterState(), [], undefined, undefined, [gt])

    expect(events.filter(e => e.kind === 'HIT')).toHaveLength(0)
    expect(gt.state.hp).toBe(T90.hpMax)
  })
})

describe('missile terrain splash', () => {
  /**
   * The AGM reaches the terrain between two tanks 12 m and 15 m away: outside
   * the 10.8 m ground fuze, inside the 18 m splash radius.
   */
  function splash(withSink: boolean) {
    const scene = new THREE.Scene()
    const a = new GroundTarget(T90, scene, [3012, 0, 0], 0, 'tank_a')
    const b = new GroundTarget(T90, scene, [3000, 15, 0], 0, 'tank_b')
    const ground = -getTerrainHeightAtNED([3000, 0, 0])
    const { events, sink } = recorder()
    const { ms, m } = agm(scene, withSink ? sink : null)
    events.length = 0
    m.positionNED = [3000, 0, ground - 0.2]
    m.velocityNED = [0, 0, 30]

    ms.update(DT, shooterState(), [], undefined, undefined, [a, b])
    return { events, a, b, m, ms }
  }

  it('two tanks in the splash give two GROUND HITs then one IMPACT, with the legacy falloff after armour', () => {
    const { events, a, b, m, ms } = splash(true)
    expect(ms.getMissiles()).toHaveLength(0)
    expect(kinds(events)).toEqual(['HIT', 'HIT', 'IMPACT'])

    const R = AGM65.lethalRadiusM
    const legacy = (gt: GroundTarget) => R * 4 * (1 - horiz(m.positionNED, gt.state.positionNED) / R)
    const dA = armoured(legacy(a), 'AGM')
    const dB = armoured(legacy(b), 'AGM')
    expect(dA).toBeGreaterThan(0)
    expect(dB).toBeGreaterThan(0)
    expect(events[0]).toMatchObject({ kind: 'HIT', targetId: 'tank_a', targetKind: 'GROUND', weaponClass: 'MISSILE' })
    expect(events[1]).toMatchObject({ kind: 'HIT', targetId: 'tank_b', targetKind: 'GROUND', weaponClass: 'MISSILE' })
    expect(events[0]!.kind === 'HIT' ? events[0]!.damage : NaN).toBeCloseTo(dA, 9)
    expect(events[1]!.kind === 'HIT' ? events[1]!.damage : NaN).toBeCloseTo(dB, 9)
    expect(a.state.hp).toBeCloseTo(T90.hpMax - dA, 9)
    expect(b.state.hp).toBeCloseTo(T90.hpMax - dB, 9)
    expect(events[2]).toMatchObject({
      kind: 'IMPACT',
      shooterId: 'shooter',
      weaponId: 'agm65',
      weaponClass: 'MISSILE',
      impactNED: m.positionNED,
    })
  })

  it('every victim of one splash carries that missile\'s identity', () => {
    const { events, m } = splash(true)
    expect(events.map(e => (e as { releaseId?: string }).releaseId)).toEqual([m.id, m.id, m.id])
  })

  it('with no sink the splash emits nothing and applies identical damage', () => {
    const wired = splash(true)
    const bare = splash(false)
    expect(bare.events).toHaveLength(0)
    expect(bare.a.state.hp).toBe(wired.a.state.hp)
    expect(bare.b.state.hp).toBe(wired.b.state.hp)
    expect(bare.a.state.hp).toBeLessThan(T90.hpMax)
  })
})

describe('missile release', () => {
  it('a launch gives one RELEASE with the shooter id, weapon and shooter state', () => {
    const { events, sink } = recorder()
    const ms = new MissileSystem(new THREE.Scene())
    ms.setCombatEventSink(sink)
    const own = shooterState([100, 200, -3000])
    ms.launch('aim120b', own, 'bandit', 'player')
    expect(events).toEqual([{
      kind: 'RELEASE',
      shooterId: 'player',
      weaponId: 'aim120b',
      weaponClass: 'MISSILE',
      motorDelaySec: 0.4,
      shooterState: { positionNED: [100, 200, -3000], velocityNED: [250, 0, 0] },
      releaseId: ms.getMissiles()[0]!.id,
      aimTargetId: 'bandit',
    }])
    // A snapshot, not a live reference to the shooter's state.
    const release = events[0]!
    if (release.kind !== 'RELEASE') throw new Error('expected RELEASE')
    expect(release.shooterState.positionNED).not.toBe(own.positionNED)
  })

  it('the air-defence system tags its launches SAM', () => {
    const { events, sink } = recorder()
    const ms = new MissileSystem(new THREE.Scene())
    ms.setCombatEventSink(sink, { weaponClass: 'SAM' })
    ms.launch('r77', shooterState(), 'player', 'sam_site_1')
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ kind: 'RELEASE', shooterId: 'sam_site_1', weaponClass: 'SAM' })
  })

  it('an unknown weapon id launches nothing and publishes nothing', () => {
    const { events, sink } = recorder()
    const ms = new MissileSystem(new THREE.Scene())
    ms.setCombatEventSink(sink)
    ms.launch('no_such_missile', shooterState(), 'bandit', 'player')
    expect(ms.getMissiles()).toHaveLength(0)
    expect(events).toHaveLength(0)
  })
})

describe('missile release identity', () => {
  const marks = (events: CombatEventDraft[]) =>
    events.map(e => `${e.kind}:${(e as { releaseId?: string }).releaseId}`).join()

  it('an air hit carries the identity of the missile that made it', () => {
    const scene = new THREE.Scene()
    const bandit = new PlayerAircraft(F16C, [], scene, true, false)
    bandit.state.positionNED = [3000, 0, -3000]
    bandit.state.velocityNED = [0, 0, 0]
    const { events, sink } = recorder()
    const ms = new MissileSystem(scene)
    ms.setCombatEventSink(sink)
    ms.launch('aim9x', shooterState(), bandit.entityId, 'shooter')
    const m = ms.getMissiles()[0]!
    m.positionNED = [2995, 0, -3000]
    m.velocityNED = [300, 0, 0]

    ms.update(DT, shooterState(), [bandit])

    expect(marks(events)).toBe(`RELEASE:${m.id},HIT:${m.id},IMPACT:${m.id}`)
  })

  it('a Maverick that misses still names itself and what it was fired at', () => {
    const { events, sink } = recorder()
    const ms = new MissileSystem(new THREE.Scene())
    ms.setCombatEventSink(sink)
    ms.launch('agm65', shooterState(), 'gone', 'player')
    const m = ms.getMissiles()[0]!
    m.ageSec = 1
    m.burnActive = false
    m.positionNED = [3000, 0, -getTerrainHeightAtNED([3000, 0, 0]) - 0.2]
    m.velocityNED = [0, 0, 30]

    ms.update(DT, shooterState(), [], undefined, undefined, [])

    expect(ms.getMissiles()).toHaveLength(0)
    expect(marks(events)).toBe(`RELEASE:${m.id},IMPACT:${m.id}`)
    expect(events[0]).toMatchObject({ aimTargetId: 'gone' })
  })

  describe('on a CAS sortie', () => {
    beforeEach(() => stubBrowser())
    afterEach(() => vi.unstubAllGlobals())

    it('same-model Mavericks keep launch target and release ID through reverse impacts', async () => {
      const stores = buildStationLoadout(A10C, buildPreset(A10C, 'TANK_KILLER')).stores
      const s = await createAttackRun(undefined, { stores })
      const [farTank, nearTank] = s.tanksOf()
      // Two vehicles 2 km apart, on open ground well away from every other unit.
      const base = { north: s.clear.north - 3000, east: s.clear.east - 3000 }
      const move = (unit: GroundTarget, east: number) => {
        const at: Vec3 = [base.north, base.east + east, 0]
        unit.state.positionNED = [at[0], at[1], -getTerrainHeightAtNED(at)]
      }
      move(farTank!, -1000)
      move(nearTank!, 1000)

      // The first from 1000 m out, the second from 600 m, so they arrive in reverse.
      await s.launch('agm65d', farTank!, { north: base.north - 400, east: base.east - 1000 })
      await s.fly(30)
      await s.launch('agm65d', nearTank!)

      const releases = s.of('RELEASE')
      expect(releases.map(e => `${e.weaponId}@${e.aimTargetId}`).join())
        .toBe(`agm65d@${farTank!.entityId},agm65d@${nearTank!.entityId}`)
      // The second left on the tick the button was pressed.
      expect(s.flight.simTimeSec - releases[1]!.t).toBeLessThanOrEqual(DT + 1e-9)
      const [farId, nearId] = releases.map(e => e.releaseId)
      expect(nearId).not.toBe(farId)
      const inFlight = () => s.player.missiles.getMissiles().map(m => m.id)
      expect(inFlight()).toEqual([farId, nearId])
      const effects = (id: string | undefined) => [...s.of('HIT'), ...s.of('IMPACT')]
        .filter(e => e.releaseId === id).map(e => e.kind === 'HIT' ? e.targetId : e.kind)
      const flyToImpacts = async (count: number) => {
        for (let i = 0; i < 80 && s.of('IMPACT').length < count; i++) await s.flySec(0.25)
      }

      await flyToImpacts(1)
      expect(effects(nearId)).toEqual([nearTank!.entityId, 'IMPACT'])
      expect(effects(farId)).toEqual([])
      expect(inFlight()).toEqual([farId])

      await flyToImpacts(2)
      expect(effects(farId)).toEqual([farTank!.entityId, 'IMPACT'])
      expect(inFlight()).toEqual([])
    })
  })
})

// ── Bombs ───────────────────────────────────────────────────────────────────

const LEVEL: [number, number, number, number] = [1, 0, 0, 0]

describe('bomb fuzing and splash', () => {
  it('a drop gives one RELEASE with class BOMB, credited to the owner', () => {
    const { events, sink } = recorder()
    const bombs = new BombSystem(new THREE.Scene())
    bombs.setCombatEventSink(sink, 'player')
    bombs.drop(ARMED_MK82, [10, 20, -1500], [220, 0, 0], LEVEL)
    expect(events).toEqual([{
      kind: 'RELEASE',
      shooterId: 'player',
      weaponId: 'mk82',
      weaponClass: 'BOMB',
      releaseId: 'player:BOMB:1',
      shooterState: { positionNED: [10, 20, -1500], velocityNED: [220, 0, 0] },
    }])
  })

  it('a bomb passing over a tank inside its lethal radius does not go off until it lands', () => {
    const scene = new THREE.Scene()
    const gt = new GroundTarget(T90, scene, [3000, 0, 0], 0, 'tank_1')
    const tp = gt.state.positionNED
    const { events, sink } = recorder()
    const bombs = new BombSystem(scene)
    bombs.setCombatEventSink(sink, 'player')
    bombs.drop(ARMED_MK82, [tp[0] - 5, tp[1], tp[2] - 20], [300, 0, 0], LEVEL)
    events.length = 0

    bombs.update(DT, [gt])

    expect(bombs.getBombs()).toHaveLength(1)
    expect(events).toHaveLength(0)
    expect(gt.state.hp).toBe(T90.hpMax)
  })

  /**
   * A bomb reaching the terrain next to two units on a 60 m rooftop: the splash
   * radius is horizontal, so their height does not matter.
   */
  function bombSplash(withSink: boolean) {
    const scene = new THREE.Scene()
    const a = new GroundTarget(T90, scene, [3020, 0, 0], 0, 'unit_a')
    const b = new GroundTarget(T90, scene, [3000, 30, 0], 0, 'unit_b')
    for (const gt of [a, b]) {
      const p = gt.state.positionNED
      gt.state.positionNED = [p[0], p[1], p[2] - 60]
    }
    const ground = -getTerrainHeightAtNED([3000, 0, 0])
    const { events, sink } = recorder()
    const bombs = new BombSystem(scene)
    if (withSink) bombs.setCombatEventSink(sink, 'player')
    bombs.drop(ARMED_MK82, [3000, 0, ground - 0.2], [0, 0, 30], LEVEL)
    const bomb = bombs.getBombs()[0]!
    events.length = 0
    bombs.update(DT, [a, b])
    return { events, a, b, bomb, bombs }
  }

  it('a terrain splash gives a HIT per damaged unit, then one IMPACT, with the 0.85 splash factor after armour', () => {
    const { events, a, b, bomb, bombs } = bombSplash(true)
    expect(bombs.getBombs()).toHaveLength(0)
    expect(kinds(events)).toEqual(['HIT', 'HIT', 'IMPACT'])

    const R = MK82.lethalRadiusM
    const legacy = (gt: GroundTarget) =>
      MK82.damageAtCenter * (1 - horiz(bomb.positionNED, gt.state.positionNED) / R) * 0.85
    const dA = armoured(legacy(a), 'BOMB')
    const dB = armoured(legacy(b), 'BOMB')
    expect(events[0]).toMatchObject({ kind: 'HIT', targetId: 'unit_a', weaponClass: 'BOMB' })
    expect(events[1]).toMatchObject({ kind: 'HIT', targetId: 'unit_b', weaponClass: 'BOMB' })
    expect(events[0]!.kind === 'HIT' ? events[0]!.damage : NaN).toBeCloseTo(dA, 9)
    expect(events[1]!.kind === 'HIT' ? events[1]!.damage : NaN).toBeCloseTo(dB, 9)
    expect(a.state.hp).toBeCloseTo(T90.hpMax - dA, 9)
    expect(b.state.hp).toBeCloseTo(T90.hpMax - dB, 9)
    expect(events[2]).toMatchObject({
      kind: 'IMPACT', shooterId: 'player', weaponId: 'mk82', weaponClass: 'BOMB', impactNED: bomb.positionNED,
    })
  })

  it('with no sink the bomb splash emits nothing and applies identical damage', () => {
    const wired = bombSplash(true)
    const bare = bombSplash(false)
    expect(bare.events).toHaveLength(0)
    expect(bare.a.state.hp).toBe(wired.a.state.hp)
    expect(bare.b.state.hp).toBe(wired.b.state.hp)
    expect(bare.b.state.hp).toBeLessThan(T90.hpMax)
  })
})

describe('release identity on a CAS sortie', () => {
  beforeEach(() => stubBrowser())
  afterEach(() => vi.unstubAllGlobals())

  it('a cluster drop is one release and one weapon used', async () => {
    const s = await createAttackRun(undefined, { stores: buildStationLoadout(A10C, { W3: 'cbu87' }).stores })
    const truck = s.units.find(u => u.spec.id === 'ural')!
    const before = s.left('cbu87')

    await s.drop('cbu87', truck)

    expect(s.left('cbu87')).toBe(before - 1)
    expect(s.of('RELEASE').map(e => e.weaponId).join()).toBe('cbu87')
    const id = s.of('RELEASE')[0]!.releaseId
    expect(id).toBe('player:BOMB:1')
    expect(s.of('HIT').length).toBeGreaterThan(0)
    expect(s.of('HIT').map(e => e.releaseId)).toEqual(s.of('HIT').map(() => id))
    expect(s.of('IMPACT').map(e => e.releaseId)).toEqual([id])
    expect(s.player.bombs.unresolvedReleaseIds).toEqual([])
  })

  it('a bomb that fuzes on a vehicle still counts as an effect', async () => {
    const s = await createAttackRun()
    const truck = s.units.find(u => u.spec.id === 'ural')!

    s.bomb('mk82', s.place(truck), 400)
    await s.flySec(12)

    const id = s.of('RELEASE')[0]!.releaseId
    expect(id).toBe('player:BOMB:1')
    const onTruck = s.of('HIT').filter(e => e.targetId === truck.entityId)
    expect(onTruck).toEqual([expect.objectContaining({ releaseId: id, targetKind: 'GROUND', weaponId: 'mk82' })])
    expect(onTruck[0]!.damage).toBeGreaterThan(0)
    // The fuze is a contact fuze: the one detonation also reports its IMPACT.
    expect(s.of('IMPACT').map(e => e.releaseId)).toEqual([id])
  })

  it('same-tick bombs finish in reverse order with their original release IDs', async () => {
    const s = await createAttackRun()
    const tank = s.tanksOf()[0]!

    s.bomb('mk82', s.clear, 800)
    s.bomb('mk82', s.place(tank), 300)

    const [high, low] = s.of('RELEASE').map(e => e.releaseId)
    expect([high, low]).toEqual(['player:BOMB:1', 'player:BOMB:2'])
    expect(s.player.bombs.unresolvedReleaseIds).toEqual([high, low])

    await s.flySec(9)
    expect(s.of('IMPACT').map(e => e.releaseId)).toEqual([low])
    expect(s.of('HIT').map(e => e.releaseId)).toContain(low)
    expect(s.player.bombs.unresolvedReleaseIds).toEqual([high])

    await s.flySec(8)
    expect(s.of('IMPACT').map(e => e.releaseId)).toEqual([low, high])
    expect(s.of('HIT').filter(e => e.releaseId !== low && e.releaseId !== high)).toEqual([])
    expect(s.player.bombs.unresolvedReleaseIds).toEqual([])

    // Neither a rearm nor a fresh jet hands an identity out twice.
    s.player.bombs.clear()
    s.player.reloadWeapons()
    s.bomb('mk82', s.clear, 800)
    expect(s.of('RELEASE').at(-1)!.releaseId).toBe('player:BOMB:3')
  })
})

describe('rocket release identity on a CAS sortie', () => {
  beforeEach(() => stubBrowser())
  afterEach(() => vi.unstubAllGlobals())

  it('overlapping rockets keep their identities through splash and expiry', async () => {
    const s = await createAttackRun()
    const units = () => s.em.getGroundTargets()
    /** A rocket with no scatter, the way to fire it, and where it will come down. */
    const shot = (spec: RocketSpec, eastOffsetM: number, heightM: number) => {
      const from: Vec3 = [s.clear.north, s.clear.east + eastOffsetM, 0]
      from[2] = getTerrainHeightAtNED(from) * -1 - heightM
      const nose: Vec3 = [Math.cos(0.35), 0, Math.sin(0.35)]
      const exact = { ...spec, dispersionMrad: 0 }
      const at = predictRocketImpact(
        exact, from, rocketLaunchVelocity([0, 0, 0], nose), getTerrainHeightAtNED)!.impactNED
      return { spec: exact, from, nose, at }
    }
    const far = shot(HYDRA70_HE, 0, 500)
    const mark = shot(HYDRA70_WP, 300, 300)
    const near = shot(HYDRA70_HE, 600, 120)
    const theirs = shot(HYDRA70_HE, 900, 200)

    const [first, second] = s.tanksOf()
    const gunTruck = s.units.find(u => u.spec.id === 'zu232')!
    const truck = s.units.find(u => u.spec.id === 'ural')!
    const move = (unit: typeof truck, at: Vec3, eastM = 0) => { unit.state.positionNED = [at[0], at[1] + eastM, at[2]] }
    move(first!, far.at, -4)
    move(second!, far.at, 4)
    move(truck, near.at)
    move(gunTruck, theirs.at)

    const fire = (r: ReturnType<typeof shot>) => s.player.rockets.fire(r.spec, r.from, [0, 0, 0], r.nose)
    fire(far)
    fire(mark)
    fire(near)
    // Level, far too high to come down before it is given up on.
    s.player.rockets.fire(HYDRA70_HE, [s.clear.north, s.clear.east, -12_000], [0, 0, 0], [1, 0, 0])
    // Another shooter's first rocket, on the same bus, numbered from one as well.
    const foreign = new RocketSystem(s.scene)
    foreign.setCombatEventSink(e => s.bus.emit(e), 'bandit')
    foreign.fire(theirs.spec, theirs.from, [0, 0, 0], theirs.nose)

    const ids = s.of('RELEASE').map(e => e.releaseId)
    expect(ids.join()).toBe('player:ROCKET:1,player:ROCKET:2,player:ROCKET:3,player:ROCKET:4,bandit:ROCKET:1')
    const [farId, markId, nearId, lostId, theirId] = ids
    const mine = [farId, markId, nearId, lostId]
    expect(s.player.rockets.getRockets().map(r => r.releaseId)).toEqual(mine)
    expect(s.player.rockets.unresolvedReleaseIds).toEqual(mine)

    await s.flySec(12)
    for (let t = 0; t < 12; t += DT) foreign.update(DT, units())

    const hitBy = (id: string | undefined) =>
      s.of('HIT').filter(e => e.releaseId === id).map(e => e.targetId).sort()
    expect(hitBy(farId)).toEqual([first!.entityId, second!.entityId].sort())
    expect(hitBy(nearId)).toEqual([truck.entityId])
    expect(hitBy(theirId)).toEqual([gunTruck.entityId])
    expect(hitBy(markId)).toEqual([])
    expect(s.of('HIT')).toHaveLength(4)
    // They came down nearest first, not in the order they left.
    expect(s.of('IMPACT').map(e => e.releaseId)).toEqual([nearId, markId, farId, theirId])
    expect(foreign.unresolvedReleaseIds).toEqual([])
    // The mark still smokes, but its rocket is spent.
    expect(s.player.rockets.getMarks()).toHaveLength(1)
    expect(s.player.rockets.unresolvedReleaseIds).toEqual([lostId])

    const effects = s.of('HIT').length + s.of('IMPACT').length
    await s.flySec(15)
    expect(s.player.rockets.unresolvedReleaseIds).toEqual([])
    expect(s.of('HIT').length + s.of('IMPACT').length).toBe(effects)
  })
})

describe('owner wiring', () => {
  it('PlayerAircraft.setCombatEventBus routes its bomb drops to the bus under the owner id', async () => {
    const { CombatEventBus } = await import('../combat/CombatEventBus')
    const bus = new CombatEventBus(() => 7)
    const seen: string[] = []
    bus.onAny(e => { seen.push(`${e.kind}:${e.kind === 'RELEASE' ? e.shooterId + ':' + e.weaponClass : ''}`) })
    const jet = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
    jet.setCombatEventBus(bus, 'player')
    jet.bombs.drop(MK82, [0, 0, -1500], [200, 0, 0], LEVEL)
    jet.setCombatEventBus(null, 'player')
    jet.bombs.drop(MK82, [0, 0, -1500], [200, 0, 0], LEVEL)
    expect(seen).toEqual(['RELEASE:player:BOMB'])
  })
})

// ── What the server is told ─────────────────────────────────────────────────

type Sink = (e: CombatEventDraft) => void
type Shot = (scene: THREE.Scene, gt: GroundTarget, sink: Sink) => void

/** One real hit from each place a weapon damages a ground unit. */
const SHOTS: Record<string, Shot> = {
  gun(scene, gt, sink) {
    const [n, e, d] = gt.state.positionNED
    const gun = new GunSystem(GAU8, scene)
    gun.setRng(createSeededRng(1))
    gun.setCombatEventSink(sink, 'player')
    const own = shooterState([n, e, d - 200])
    own.velocityNED = [0, 0, 0]
    own.attitudeQuat = [Math.SQRT1_2, 0, -Math.SQRT1_2, 0]
    gun.fire(own, F16C)
    gun.update(1 / 600, [], [gt])
    while (gun.activeRoundCount > 0) gun.update(DT, [], [gt])
  },
  rocket(scene, gt, sink) {
    const [n, e, d] = gt.state.positionNED
    const rockets = new RocketSystem(scene)
    rockets.setCombatEventSink(sink, 'player')
    rockets.fire(HYDRA70_HE, [n, e, d - 300], [0, 0, 0], [0, 0, 1])
    for (let t = 0; t < 25 && rockets.getRockets().length > 0; t += DT) rockets.update(DT, [gt])
  },
  'bomb splash'(scene, gt, sink) {
    const [n, e] = gt.state.positionNED
    const bombs = new BombSystem(scene)
    bombs.setCombatEventSink(sink, 'player')
    bombs.drop(ARMED_MK82, [n + 20, e, -getTerrainHeightAtNED([n + 20, e, 0]) - 0.2], [0, 0, 30], LEVEL)
    bombs.update(DT, [gt])
  },
  cluster(scene, gt, sink) {
    const [n, e] = gt.state.positionNED
    const bombs = new BombSystem(scene)
    bombs.setRng(createSeededRng(7))
    bombs.setCombatEventSink(sink, 'player')
    bombs.drop({ ...CBU87, armingSec: 0 }, [n, e, -getTerrainHeightAtNED([n, e, 0]) - 440], [1, 0, 50], LEVEL)
    for (let t = 0; t < 40 && bombs.outstandingCount > 0; t += DT) bombs.update(DT, [gt])
  },
  'missile fuze'(scene, gt, sink) {
    const tp = gt.state.positionNED
    const { ms, m } = agm(scene, sink)
    m.positionNED = [tp[0] - 5, tp[1], tp[2] - 6]
    m.velocityNED = [300, 0, 0]
    ms.update(DT, shooterState(), [], undefined, undefined, [gt])
  },
  'missile splash'(scene, gt, sink) {
    const [n, e] = gt.state.positionNED
    const { ms, m } = agm(scene, sink)
    m.positionNED = [n - 12, e, -getTerrainHeightAtNED([n - 12, e, 0]) - 0.2]
    m.velocityNED = [0, 0, 30]
    ms.update(DT, shooterState(), [], undefined, undefined, [gt])
  },
}

it('every weapon reports the raw damage it did to a ground unit', () => {
  const real = GroundTarget.prototype.applyDamage
  const sites = new Set<string>()
  const spy = vi.spyOn(GroundTarget.prototype, 'applyDamage')
    .mockImplementation(function (this: GroundTarget, amount, kind) {
      sites.add(new Error().stack!.split('\n').find(line => /[\\/]\w+System\.ts/.test(line))!.trim())
      return real.call(this, amount, kind)
    })
  try {
    for (const [name, shoot] of Object.entries(SHOTS)) {
      const scene = new THREE.Scene()
      const gt = new GroundTarget(T90, scene, [3000, 0, 0], 0, 'tank')
      // Enough health that no hit is cut short by the unit dying.
      gt.state.hp = 10_000
      const { events, sink } = recorder()
      shoot(scene, gt, sink)

      const hits = events.filter(e => e.kind === 'HIT')
      expect(hits, name).toHaveLength(1)
      const { rawDamage, damageKind } = hits[0]!
      expect(rawDamage, name).toBeGreaterThan(0)
      expect(armouredDamage(rawDamage!, damageKind, gt.armour), name).toBeCloseTo(10_000 - gt.state.hp, 9)
    }
  } finally {
    spy.mockRestore()
  }
  // A new call in any weapon fails here until a shot above covers it.
  const dir = fileURLToPath(new URL('.', import.meta.url))
  const calls = readdirSync(dir).filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .flatMap(file => readFileSync(dir + file, 'utf8').match(/\.applyDamage\(/g) ?? [])
  expect(sites.size).toBe(calls.length)
})
