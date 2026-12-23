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
import { describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { MissileSystem } from './MissileSystem'
import { BombSystem } from './BombSystem'
import { GunSystem } from './GunSystem'
import { RocketSystem } from './RocketSystem'
import { CBU87, MK82 } from '../data/weapons/bombs'
import { GAU8 } from '../data/weapons/gau8'
import { HYDRA70_HE } from '../data/weapons/rockets'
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
      shooterState: { positionNED: [100, 200, -3000], velocityNED: [250, 0, 0] },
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
