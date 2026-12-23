/**
 * Phase 9: the A-10's weapons.
 *
 * - GAU-8: spins up, then fires at 3,900 rpm from a 1,174-round drum;
 *   recoil slows the jet; rounds kill light armour in a short burst and
 *   publish GROUND GUN HITs (WPN-01, WPN-02, A10-07, HIT-08);
 * - bombs land at the CCIP pipper, dud when they hit before arming, and the
 *   CBU-87 lays its bomblets over a column (WPN-05);
 * - CCRP: a consented release comes off by itself and lands on the
 *   designated point (WPN-06);
 * - Hydra-70 rockets land at their pipper; HE kills soft targets, WP leaves a
 *   lasting mark (WPN-08);
 * - the A-10 takes more hits than a fighter and flies on one engine (A10-06);
 * - guided stores: a GBU-38 takes the 9-line target unless the pod designates
 *   a point, fixes it at release, and both HUDs name the source (WPN-09, D-13).
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { GunSystem } from './GunSystem'
import { BombSystem } from './BombSystem'
import { RocketSystem, WP_MARK_SEC } from './RocketSystem'
import { predictBombImpact, ccrpSolution } from './BombBallistics'
import { predictRocketImpact, rocketLaunchVelocity } from './RocketBallistics'
import { GAU8 } from '../data/weapons/gau8'
import { CBU87, MK82 } from '../data/weapons/bombs'
import { HYDRA70_HE, HYDRA70_WP } from '../data/weapons/rockets'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { BMP2, T90, URAL } from '../data/groundTargets/catalog'
import { GroundTarget } from '../entities/GroundTarget'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { createSeededRng } from '../combat/rng'
import type { CombatEvent } from '../combat/CombatEvents'
import { CombatEventBus } from '../combat/CombatEventBus'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { neutralControls } from '../input/neutralControls'
import { applyHit } from '../systems/DamageModel'
import { getLoadoutStore } from '../data/weapons/groundStores'
import { buildStationLoadout } from '../data/weapons/stationLoadout'
import type { AircraftState } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import type { LoadedStore } from '../types/weapons'
import { FlightSession } from '../FlightSession'
import { GlassHUD } from '../cockpit/GlassHUD'
import { HUD } from '../ui/HUD'
import { refusalText } from '../ui/HUDElements/AimingAids'
import type { EntityManager } from '../entities/EntityManager'
import { CAS_BRIEF_DEV } from '../mission/scenarios'
import { briefNavigation } from '../ui/BriefNavigation'
import { GBU38 } from '../data/weapons/bombs'
import { WEAPON_IDS } from '../../shared/registry/ids'

// The card is covered by BriefKneeboard.test.ts.
vi.mock('../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    dispose = vi.fn()
  },
}))

const DT = 1 / 60
const LEVEL: [number, number, number, number] = [1, 0, 0, 0]
const ground = (n: number, e: number): number => getTerrainHeightAtNED([n, e, 0])

function shooterState(pos: Vec3, vel: Vec3, q = LEVEL): AircraftState {
  return { positionNED: pos, velocityNED: vel, attitudeQuat: q } as unknown as AircraftState
}

function hog(stores: LoadedStore[] = [], altM = 1500, speed = 160): PlayerAircraft {
  const a = new PlayerAircraft(A10C, stores, new THREE.Scene(), true, false)
  const h = ground(0, 0) + altM
  a.state.positionNED = [0, 0, -h]
  a.state.velocityNED = [speed, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  a.state.sv = [0, 0, -h, speed, 0, 0, 1, 0, 0, 0, 0, 0, 0]
  a.state.onGround = false
  return a
}

function store(hardpointId: string, weaponId: string): LoadedStore {
  const s = getLoadoutStore(weaponId)!
  expect(s, `${weaponId} is a store the game can load`).toBeDefined()
  return { hardpointId, weaponId, category: s.category, massKg: s.massKg, dragPenalty: s.dragPenalty, remainingRounds: s.rounds }
}

describe('GAU-8', () => {
  it('spins up, then fires about 65 rounds a second until the drum is empty', () => {
    const gun = new GunSystem(GAU8, new THREE.Scene())
    const st = shooterState([0, 0, -3000], [150, 0, 0])
    let fired10 = 0
    for (let i = 0; i < 6; i++) { gun.fire(st, A10C); gun.update(DT, []) }
    fired10 = GAU8.totalRounds - gun.roundsRemaining
    for (let i = 0; i < 54; i++) { gun.fire(st, A10C); gun.update(DT, []) }
    const firstSec = GAU8.totalRounds - gun.roundsRemaining
    for (let i = 0; i < 60; i++) { gun.fire(st, A10C); gun.update(DT, []) }
    const secondSec = GAU8.totalRounds - gun.roundsRemaining - firstSec
    expect(fired10 / 0.1).toBeLessThan(40)          // still spinning up
    expect(secondSec).toBeGreaterThanOrEqual(64)
    expect(secondSec).toBeLessThanOrEqual(66)
    for (let i = 0; i < 60 * 30; i++) { gun.fire(st, A10C); gun.update(DT, []) }
    expect(gun.roundsRemaining).toBe(0)
  })

  it('pushes back about 45 kN at full rate, and the jet slows when it fires', () => {
    const gun = new GunSystem(GAU8, new THREE.Scene())
    const st = shooterState([0, 0, -3000], [150, 0, 0])
    let f = 0
    for (let i = 0; i < 120; i++) { gun.fire(st, A10C); gun.update(DT, []); f = gun.recoilForceN }
    expect(f).toBeGreaterThan(30_000)
    expect(f).toBeLessThan(60_000)

    const speedAfter = (firing: boolean): number => {
      const a = hog([], 1500, 160)
      a.weaponsSafe = false
      for (let i = 0; i < 120; i++) a.update(DT, neutralControls({ throttle: 0.8, fireGun: firing }), [])
      return Math.hypot(...a.state.velocityNED)
    }
    expect(speedAfter(false) - speedAfter(true)).toBeGreaterThan(3)
  })

  it('kills light armour in a short burst, barely dents a tank, and publishes GROUND GUN HITs', () => {
    const burstOn = (spec: typeof BMP2, sec: number) => {
      const scene = new THREE.Scene()
      const gun = new GunSystem(GAU8, scene)
      gun.setRng(createSeededRng(4))
      const events: CombatEvent[] = []
      gun.setCombatEventSink(e => { events.push(e as CombatEvent) }, 'hog')
      const g = ground(1000, 0)
      const unit = new GroundTarget(spec, scene, [1000, 0, -g], 0, 'u1')
      // 30° dive from 1,150 m slant, pipper on the unit: aim above it by the
      // round's gravity drop over the time of flight (what the gun CCIP does).
      const from: Vec3 = [1000 - 1000, 0, -g - 577]
      const tof = 1155 / (GAU8.muzzleVelocityMS + 150) * 1.08
      const drop = 0.5 * 9.81 * tof * tof
      const d: Vec3 = [1000, 0, 577 - drop]
      const pitch = -Math.atan2(d[2], d[0])
      const q: [number, number, number, number] = [Math.cos(pitch / 2), 0, Math.sin(pitch / 2), 0]
      const st = shooterState(from, [d[0] / 1155 * 150, 0, d[2] / 1155 * 150], q)
      for (let t = 0; t < sec; t += DT) { gun.fire(st, A10C); gun.update(DT, [], [unit]) }
      for (let t = 0; t < 3; t += DT) gun.update(DT, [], [unit])
      return { unit, hits: events.filter(e => e.kind === 'HIT') }
    }
    const ifv = burstOn(BMP2, 1)
    expect(ifv.unit.state.destroyed).toBe(true)
    expect(ifv.hits[0]).toMatchObject({ targetKind: 'GROUND', weaponClass: 'GUN', weaponId: 'gau8', targetId: 'u1' })
    const tank = burstOn(T90, 0.5)
    expect(tank.hits.length).toBeGreaterThan(5)
    expect(tank.unit.state.destroyed).toBe(false)
  })
})

describe('bombs (CCIP, arming, cluster)', () => {
  it('a free-fall bomb lands where the CCIP predictor said it would', () => {
    const scene = new THREE.Scene()
    const bombs = new BombSystem(scene)
    const events: CombatEvent[] = []
    bombs.setCombatEventSink(e => { events.push(e as CombatEvent) }, 'hog')
    const pos: Vec3 = [0, 0, -(ground(0, 0) + 1500)]
    const vel: Vec3 = [180, 10, 5]
    const predicted = predictBombImpact(MK82, pos, vel, getTerrainHeightAtNED)!
    bombs.drop(MK82, pos, vel, LEVEL)
    for (let t = 0; t < 40 && !events.some(e => e.kind === 'IMPACT'); t += DT) bombs.update(DT, [])
    const impact = events.find(e => e.kind === 'IMPACT')!
    if (impact.kind !== 'IMPACT') throw new Error('no impact')
    expect(Math.hypot(impact.impactNED[0] - predicted.impactNED[0], impact.impactNED[1] - predicted.impactNED[1])).toBeLessThan(3)
  })

  it.each([[T90], [URAL]])('a Mk-82 landing on a vehicle destroys it instead of going off short', spec => {
    const scene = new THREE.Scene()
    const bombs = new BombSystem(scene)
    const pos: Vec3 = [0, 0, -(ground(0, 0) + 1500)]
    const vel: Vec3 = [180, 0, 0]
    const at = predictBombImpact(MK82, pos, vel, getTerrainHeightAtNED)!.impactNED
    const target = new GroundTarget(spec, scene, at, 0, 'on')
    const near = new GroundTarget(T90, scene, [at[0], at[1] + 40, at[2]], 0, 'near')
    bombs.drop(MK82, pos, vel, LEVEL)
    for (let t = 0; t < 40 && bombs.getBombs().length > 0; t += DT) bombs.update(DT, [target, near])
    expect(target.state.destroyed).toBe(true)
    // The blast still falls off with distance.
    expect(near.state.hp).toBeLessThan(T90.hpMax)
    expect(near.state.destroyed).toBe(false)
  })

  it('a bomb that hits before its fuze arms is a dud', () => {
    const scene = new THREE.Scene()
    const bombs = new BombSystem(scene)
    const g = ground(200, 0)
    const tank = new GroundTarget(T90, scene, [200, 0, -g], 0, 't')
    bombs.drop(MK82, [0, 0, -(g + 40)], [200, 0, 0], LEVEL)
    for (let t = 0; t < 5; t += DT) bombs.update(DT, [tank])
    expect(bombs.duds).toBe(1)
    expect(tank.state.hp).toBe(T90.hpMax)
  })

  it('a CBU-87 opens over a truck column and wrecks most of it', () => {
    const scene = new THREE.Scene()
    const bombs = new BombSystem(scene)
    bombs.setRng(createSeededRng(9))
    const pos: Vec3 = [0, 0, -(ground(0, 0) + 1200)]
    const vel: Vec3 = [170, 0, 0]
    const centre = predictBombImpact(CBU87, pos, vel, getTerrainHeightAtNED)!.impactNED
    const trucks = [-60, -30, 0, 30, 60].map((dn, i) => new GroundTarget(URAL, scene, [centre[0] + dn, centre[1], centre[2]], 0, `tr${i}`))
    bombs.drop(CBU87, pos, vel, LEVEL)
    for (let t = 0; t < 30; t += DT) bombs.update(DT, trucks)
    expect(trucks.filter(t => t.state.destroyed).length).toBeGreaterThanOrEqual(3)
  })
})

describe('release identity', () => {
  it('a CBU-87 stays unresolved until its bomblets have landed', () => {
    const bombs = new BombSystem(new THREE.Scene())
    bombs.setRng(createSeededRng(9))
    const events: CombatEvent[] = []
    bombs.setCombatEventSink(e => { events.push(e as CombatEvent) }, 'hog')
    bombs.drop(CBU87, [0, 0, -(ground(0, 0) + 1200)], [170, 0, 0], LEVEL)
    for (let t = 0; t < 30 && bombs.getBombs().length > 0; t += DT) bombs.update(DT, [])
    // The dispenser is gone and its bomblets are still falling.
    expect(bombs.outstandingCount).toBe(1)
    expect(bombs.unresolvedReleaseIds).toEqual(['hog:BOMB:1'])
    for (let t = 0; t < 30 && bombs.outstandingCount > 0; t += DT) bombs.update(DT, [])
    expect(bombs.unresolvedReleaseIds).toEqual([])
    expect(events.map(e => e.kind)).toEqual(['RELEASE', 'IMPACT'])
  })
})

describe('CCRP', () => {
  it('a consented release comes off on its own and lands on the designated point', () => {
    const a = hog([store('W3', 'mk82')], 1500, 170)
    const g = ground(0, 0)
    // Designate a point far enough ahead that the release is still to come.
    const probe = ccrpSolution(MK82, a.state.positionNED, a.state.velocityNED, [0, 0, 0], getTerrainHeightAtNED)!
    const tgtN = probe.impact.impactNED[0] + 2500
    const target: Vec3 = [tgtN, 0, -ground(tgtN, 0)]
    a.targetingPod.state.active = true
    a.targetingPod.state.designatedNED = target
    a.weaponsSafe = false
    const events: CombatEvent[] = []
    const bus = new CombatEventBus(() => 0)
    bus.onAny(e => { events.push(e) })
    a.setCombatEventBus(bus, 'hog')
    a.ccrpPending = { hardpointId: 'W3', untilSec: 1e9 }
    void g
    const step = a as unknown as { stepCcrp(): void }
    for (let t = 0; t < 40; t += DT) {
      const p = a.state.positionNED
      const v = a.state.velocityNED
      a.state.positionNED = [p[0] + v[0] * DT, p[1] + v[1] * DT, p[2]]
      step.stepCcrp()
      a.bombs.update(DT, [])
      if (events.some(e => e.kind === 'IMPACT')) break
    }
    expect(a.ccrpPending).toBeNull()
    const impact = events.find(e => e.kind === 'IMPACT')
    expect(impact).toBeDefined()
    if (impact?.kind === 'IMPACT') {
      expect(Math.hypot(impact.impactNED[0] - target[0], impact.impactNED[1] - target[1])).toBeLessThan(15)
    }
  })
})

describe('Hydra-70 rockets', () => {
  it('a rocket lands where the rocket pipper said, and HE wrecks a truck there', () => {
    const scene = new THREE.Scene()
    const rockets = new RocketSystem(scene)
    const events: CombatEvent[] = []
    rockets.setCombatEventSink(e => { events.push(e as CombatEvent) }, 'hog')
    const spec = { ...HYDRA70_HE, dispersionMrad: 0 }
    const g = ground(0, 0)
    const pos: Vec3 = [0, 0, -(g + 800)]
    const nose: Vec3 = [Math.cos(0.35), 0, Math.sin(0.35)]       // 20° dive
    const vel: Vec3 = [nose[0] * 150, 0, nose[2] * 150]
    const pred = predictRocketImpact(spec, pos, rocketLaunchVelocity(vel, nose), getTerrainHeightAtNED)!
    const truck = new GroundTarget(URAL, scene, [pred.impactNED[0], 0, pred.impactNED[2]], 0, 'tr')
    rockets.fire(spec, pos, vel, nose)
    for (let t = 0; t < 10; t += DT) rockets.update(DT, [truck])
    const impact = events.find(e => e.kind === 'IMPACT')
    expect(impact).toBeDefined()
    if (impact?.kind === 'IMPACT') expect(Math.hypot(impact.impactNED[0] - pred.impactNED[0], impact.impactNED[1] - pred.impactNED[1])).toBeLessThan(5)
    expect(truck.state.destroyed).toBe(true)
  })

  it('a WP rocket leaves a mark that stands for about a minute', () => {
    const rockets = new RocketSystem(new THREE.Scene())
    const g = ground(0, 0)
    const nose: Vec3 = [Math.cos(0.35), 0, Math.sin(0.35)]
    rockets.fire(HYDRA70_WP, [0, 0, -(g + 600)], [nose[0] * 150, 0, nose[2] * 150], nose)
    for (let t = 0; t < 10; t += DT) rockets.update(DT, [])
    expect(rockets.getMarks()).toHaveLength(1)
    for (let t = 0; t < WP_MARK_SEC; t += DT) rockets.update(DT, [])
    expect(rockets.getMarks()).toHaveLength(0)
  })

  it('a pod fires seven rockets, one per press, and stays on the pylon', () => {
    const a = hog([store('W2', 'hydra70_he')])
    a.weaponsSafe = false
    const s = a.state.loadedStores[0]!
    const full = s.massKg
    const fire = a as unknown as { fireRocket(st: LoadedStore): unknown }
    for (let i = 0; i < 7; i++) fire.fireRocket(s)
    expect(s.remainingRounds).toBe(0)
    expect(s.massKg).toBeCloseTo(full - 7 * HYDRA70_HE.massKg, 3)
    expect(a.rockets.getRockets()).toHaveLength(7)
  })
})

describe('A-10 survivability (A10-06)', () => {
  it('takes more than twice the 23 mm hits a fighter does before it is lost', () => {
    const hitsToKill = (spec: typeof A10C): number => {
      const a = new PlayerAircraft(spec, [], new THREE.Scene(), true, false)
      const zones = ['FUSELAGE', 'WING_LEFT', 'WING_RIGHT', 'TAIL', 'ENGINE', 'COCKPIT'] as const
      for (let n = 1; n < 2000; n++) {
        if (a.applyIncomingHit(zones[n % zones.length]!, 0.045, false)) return n
      }
      return 2000
    }
    expect(hitsToKill(A10C)).toBeGreaterThan(2 * hitsToKill(F16C))
  })

  it('one engine hit barely touches the other engine', () => {
    const a = new PlayerAircraft(A10C, [], new THREE.Scene(), true, false)
    a.applyIncomingHit('ENGINE', 0.9, false)
    const [e0, e1] = a.damage.engines
    expect(Math.min(e0!.damage, e1!.damage)).toBeLessThan(0.05)
  })

  it('flies on one engine: holds heading and stays airborne', () => {
    const a = hog([], 1500, 150)
    applyHit(a.damage, 'ENGINE', 1, false, 0)
    const h0 = a.state.headingDeg
    const alt0 = -a.state.positionNED[2]
    for (let i = 0; i < 60 * 15; i++) {
      a.update(DT, neutralControls({ throttle: 1, pitch: a.state.pitchDeg < 2 ? 0.15 : 0 }), [])
    }
    let d = a.state.headingDeg - h0
    if (d > 180) d -= 360
    if (d < -180) d += 360
    expect(Math.abs(d)).toBeLessThan(30)
    expect(a.damage.engines[1]!.failed).toBe(false)
    expect(-a.state.positionNED[2]).toBeGreaterThan(alt0 - 400)
    expect(a.state.ejected).toBe(false)
  })
})

// ── Guided stores (WPN-09, D-13) ─────────────────────────────────────────────

/** A 2D context that accepts any drawing and keeps the text. */
function recorder() {
  const texts: string[] = []
  const ctx = new Proxy({}, {
    get: (_t, key) => {
      if (key === 'fillText') return (text: unknown) => { texts.push(String(text)) }
      if (key === 'measureText') return (text: string) => ({ width: text.length * 6 })
      return () => {}
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D
  return { ctx, texts }
}

/** What the cockpit glass and the external HUD each print for this jet. */
function huds(player: PlayerAircraft, targets: GroundTarget[] = []) {
  const glass = new GlassHUD()
  const cockpit = recorder()
  ;(glass as unknown as { ctx2d: CanvasRenderingContext2D }).ctx2d = cockpit.ctx
  glass.update(player, { getGroundTargets: () => targets, getHostiles: () => [] } as unknown as EntityManager)
  const external = recorder()
  const hud = Object.assign(Object.create(HUD.prototype), { player, projectNEDToScreen: () => ({ x: 400, y: 300 }) })
  hud['drawAttackCues'](external.ctx, new THREE.PerspectiveCamera(), 800, 600)
  return { cockpit: cockpit.texts.join(' | '), external: external.texts.join(' | ') }
}

/** The development tasking's 9-line, read through the session as in flight. */
function tasked(player: PlayerAircraft): void {
  const flight = Object.assign(Object.create(FlightSession.prototype), {
    scenario: CAS_BRIEF_DEV, disposed: false, player,
    radioVoice: { play: vi.fn(() => new Promise(() => {})), whenIdle: vi.fn(async () => {}) },
    briefing: null, taskingNav: null, taskingPoints: [], kneeboard: null, practiceClockSec: 0,
    nav: { route: [] }, desk: { setTasking: vi.fn() },
    hud: { setSteerpoint: vi.fn(), setPracticeLines: vi.fn(), render: vi.fn() },
    sceneManager: { camera: {} }, cameraManager: { getMode: () => 'COCKPIT' },
  })
  flight['startBriefing']()
}

const NINE_LINE = briefNavigation(CAS_BRIEF_DEV.brief!).target
/** A point `north` / `east` metres off the 9-line target, on the ground. */
function nearTarget(north = 0, east = 0): Vec3 {
  const n = NINE_LINE.north + north, e = NINE_LINE.east + east
  return [n, e, -ground(n, e)]
}

/**
 * The jet flown level and north through its real update, 3.5 km short of the
 * 9-line target and 1500 m above it.
 */
function attackRun(stores: LoadedStore[], brief = true) {
  const player = hog(stores)
  player.weaponsSafe = false
  // The pilot has stepped the selector off the gun to the bomb.
  player.cycleWeapon()
  if (brief) tasked(player)
  const events: CombatEvent[] = []
  const bus = new CombatEventBus(() => 0)
  bus.onAny(e => { events.push(e) })
  player.setCombatEventBus(bus, 'player')
  const start = nearTarget(-3500)
  const alt = start[2] - 1500
  let t = 0
  const targets: GroundTarget[] = []
  const tick = (press = false): void => {
    const p: Vec3 = [start[0] + 160 * t, start[1], alt]
    player.state.positionNED = p
    player.state.velocityNED = [160, 0, 0]
    player.state.attitudeQuat = [1, 0, 0, 0]
    player.state.sv = [...p, 160, 0, 0, 1, 0, 0, 0, 0, 0, 0]
    player.update(DT, neutralControls({ throttle: 0.8, fireMissile: press }), [], undefined, targets)
    t += DT
  }
  /** Run until `done` or `sec` have passed; says which. */
  const until = (done: () => boolean, sec = 45): boolean => {
    for (let i = 0; i < sec / DT && !done(); i++) tick()
    return done()
  }
  const impact = (): Vec3 => {
    expect(until(() => events.some(e => e.kind === 'IMPACT'))).toBe(true)
    const hit = events.find(e => e.kind === 'IMPACT')!
    return (hit as Extract<CombatEvent, { kind: 'IMPACT' }>).impactNED
  }
  const unit = (id: string, at: Vec3): GroundTarget => {
    const g = new GroundTarget(T90, new THREE.Scene(), at, 0, id)
    targets.push(g)
    return g
  }
  return { player, events, targets, tick, until, impact, unit }
}

const flat = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1])

describe('guided stores on the A-10', () => {
  it('ignores pod input when the virtual aircraft has no pod fitted', () => {
    const a = hog()
    expect(a.state.loadedStores).toEqual([])
    a.update(DT, neutralControls({ tgpToggle: true, podControlToggle: true }), [])
    expect(a.targetingPod.state.active).toBe(false)
    expect(a.targetingPod.state.controlMode).toBe(false)
  })

  it('builds one record per station and cycles the mixed A-10 game load', () => {
    const { errors, stores, massKg } = buildStationLoadout(A10C, {
      W1: 'aim9x', W2: 'targeting_pod', W3: 'agm65d', W4: 'hydra70_he', CL: 'mk82', E3: 'gbu12',
    })
    expect(errors).toEqual([])
    expect(new Set(stores.map(s => s.hardpointId)).size).toBe(6)
    expect(massKg).toBe(stores.reduce((sum, s) => sum + s.massKg, 0))
    const a = hog(stores)
    const offered: string[] = []
    for (let i = 0; i < 6; i++) { offered.push(a.getSelectedWeaponName()); a.cycleWeapon() }
    expect(offered).toEqual(['AIM9X', 'GUN', 'AGM65D', 'HYDRA70_HE', 'MK82', 'GBU12'])
    a.update(DT, neutralControls({ tgpToggle: true }), [])
    expect(a.targetingPod.state.active).toBe(true)
  })

  it('spends a rack one round at a time, reloads it and removes a jettisoned pod', () => {
    const { stores } = buildStationLoadout(A10C, { W3: 'mk82*3', W2: 'targeting_pod' })
    const rack = stores.find(s => s.hardpointId === 'W3')!
    const a = hog(stores)
    a.weaponsSafe = false
    a.cycleWeapon()
    a.update(DT, neutralControls({ fireMissile: true, tgpToggle: true }), [])
    const spent = a.state.loadedStores.find(s => s.hardpointId === 'W3')!
    expect(a.bombs.getBombs()).toHaveLength(1)
    expect(spent.remainingRounds).toBe(2)
    expect(spent.massKg).toBeCloseTo(rack.massKg - MK82.massKg)
    expect(a.targetingPod.state.active).toBe(true)
    expect(a.jettisonStores(s => s.category === 'TGP_POD')).toBe(1)
    a.update(DT, neutralControls(), [])
    expect(a.targetingPod.state.active).toBe(false)
    a.reloadWeapons()
    expect(spent.remainingRounds).toBe(3)
    expect(spent.massKg).toBeCloseTo(rack.massKg)
  })

  it('keeps radar-fighter air and ground mode selection separate', () => {
    const { stores, errors } = buildStationLoadout(F16C, { W1: 'aim9x', W2: 'mk82' })
    expect(errors).toEqual([])
    const player = new PlayerAircraft(F16C, stores, new THREE.Scene(), true, false)
    expect(player.getSelectedWeaponName()).toBe('AIM9X')
    player.radar.state.mode = 'GMTI'
    expect(player.getSelectedWeaponName()).toBe('MK82')
  })

  it('steps to its bombs with AIM-9s still on the rails (it has no radar)', () => {
    const a = hog([store('W1', 'aim9x'), store('W3', 'gbu12'), store('E3', 'mk82'), store('E1', 'aim9x')])
    const offered: string[] = []
    for (let i = 0; i < 4; i++) { offered.push(a.getSelectedWeaponName()); a.cycleWeapon() }
    expect(offered.join(' ')).toBe('AIM9X GUN GBU12 MK82')
  })

  it('carries the GBU-38 as a registered 500 lb store', () => {
    expect(getLoadoutStore('gbu38')).toMatchObject({ category: 'BOMB', massKg: GBU38.massKg })
    expect(WEAPON_IDS).toContain('gbu38')
    expect(A10C.hardpoints.filter(h => h.compatibleTypes.includes('BOMB')).length).toBeGreaterThan(0)
  })

  it('a GBU-38 steers onto its release point from any height and offset', () => {
    for (const altM of [1500, 3000, 5000]) {
      for (const [dn, de] of [[0, 0], [150, 0], [-150, 0], [500, 0], [-500, 0], [0, 300], [0, -300]] as const) {
        const bombs = new BombSystem(new THREE.Scene())
        const events: CombatEvent[] = []
        bombs.setCombatEventSink(e => { events.push(e as CombatEvent) }, 'hog')
        const pos: Vec3 = [0, 0, -(ground(0, 0) + altM)]
        const vel: Vec3 = [160, 0, 0]
        const free = predictBombImpact(GBU38, pos, vel, getTerrainHeightAtNED)!.impactNED
        const aim: Vec3 = [free[0] + dn, free[1] + de, -ground(free[0] + dn, free[1] + de)]
        bombs.drop(GBU38, pos, vel, LEVEL, undefined, aim)
        for (let i = 0; i < 60 * 60 && !events.some(e => e.kind === 'IMPACT'); i++) bombs.update(DT, [])
        const hit = events.find(e => e.kind === 'IMPACT') as Extract<CombatEvent, { kind: 'IMPACT' }>
        expect(flat(hit.impactNED, aim), `from ${altM} m, offset ${dn}/${de}`).toBeLessThan(6)
      }
    }
  })

  it('takes the 9-line target, releases on consent and destroys what is there; both HUDs say 9-LINE', () => {
    const run = attackRun([store('W3', 'gbu38')])
    const tank = run.unit('t', nearTarget())
    run.tick(true)
    expect(run.player.ccrpPending).not.toBeNull()
    expect(run.player.bombs.getBombs()).toHaveLength(0)
    const before = huds(run.player, run.targets)
    for (const view of [before.cockpit, before.external]) {
      expect(view).toContain('TGT 9-LINE')
      expect(view).toContain('REL ')
      expect(view).toContain('TD')
    }
    expect(flat(run.impact(), nearTarget())).toBeLessThan(6)
    expect(tank.state.destroyed).toBe(true)
    expect(run.player.state.loadedStores[0]!.remainingRounds).toBe(0)
  })

  it('a pod designation overrides the 9-line, and both HUDs say POD', () => {
    const run = attackRun([store('W3', 'gbu38'), store('W2', 'targeting_pod')])
    const other = run.unit('alt', nearTarget(300))
    run.player.targetingPod.toggle()
    expect(run.player.targetingPod.lockEntity('alt', run.targets)).toBe(true)
    run.tick(true)
    const view = huds(run.player, run.targets)
    for (const text of [view.cockpit, view.external]) {
      expect(text).toContain('TGT POD')
      expect(text).not.toContain('9-LINE')
    }
    expect(flat(run.impact(), other.state.positionNED)).toBeLessThan(6)
  })

  it('fixes the point at release: moving the pod afterwards does not move the bomb', () => {
    const run = attackRun([store('W3', 'gbu38'), store('W2', 'targeting_pod')])
    run.unit('first', nearTarget(300))
    run.unit('second', nearTarget(300, 400))
    run.player.targetingPod.toggle()
    run.player.targetingPod.lockEntity('first', run.targets)
    run.tick(true)
    expect(run.until(() => run.player.bombs.getBombs().length === 1)).toBe(true)
    run.player.targetingPod.lockEntity('second', run.targets)
    expect(flat(run.impact(), nearTarget(300))).toBeLessThan(6)
  })

  it('with neither source it refuses, says why, and keeps the bomb', () => {
    const run = attackRun([store('W3', 'gbu38')], false)
    run.tick(true)
    expect(run.events).toContainEqual(expect.objectContaining({
      kind: 'LAUNCH_REFUSED', weaponId: 'gbu38', reason: 'NO_TARGET_POINT',
    }))
    expect(refusalText({ combat: { lastRefusal: { reason: 'NO_TARGET_POINT', weaponId: 'gbu38', t: 0 } } }, 1))
      .toBe('NO TARGET POINT')
    expect(run.player.ccrpPending).toBeNull()
    expect(run.player.bombs.getBombs()).toHaveLength(0)
    expect(run.player.state.loadedStores[0]!.remainingRounds).toBe(1)
    const view = huds(run.player)
    expect(view.cockpit).toContain('NO TARGET POINT')
    expect(view.external).toContain('NO TARGET POINT')
  })

  it('leaves the Mk-82 alone: the 9-line is not its aim point, and it drops at the press', () => {
    const run = attackRun([store('W3', 'mk82')])
    expect(run.player.ccrpTarget()).toBeNull()
    expect(huds(run.player).cockpit).toContain('CCIP')
    run.tick(true)
    expect(run.player.ccrpPending).toBeNull()
    expect(run.player.bombs.getBombs()).toHaveLength(1)
  })
})
