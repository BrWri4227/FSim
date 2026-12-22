/**
 * End-to-end tracer for one player gun hit:
 * GunSystem -> HitResolver.sweepRound -> HIT event on a CombatEventBus ->
 * createCombatFeedback -> HUD, audio, sortie stats, replay and the shared
 * HUD track slots.
 *
 * The geometry is the 01-01 tunnelling control: a round flying north at
 * 1000 m/s and a stationary F-16C 8 m up its path, so one tick is a sure hit.
 *
 * The refused-launch tracer runs a real PlayerAircraft trigger pull through
 * the bus to the refused-launch sound and the combat HUD slot.
 *
 * Every test builds its own scene, gun, bus and target; nothing is shared.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { GunSystem } from '../weapons/GunSystem'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { M61A1 } from '../data/weapons/m61a1'
import { MISSILE_SPECS, getStoreDragPenalty } from '../data/weapons/catalog'
import { CombatEventBus } from '../combat/CombatEventBus'
import { LAUNCH_REFUSAL, type CombatEvent, type LaunchRefusal } from '../combat/CombatEvents'
import { createCombatFeedback } from './combatFeedback'
import { createHudTrackSlots } from './hudSlots'
import { HUD } from './HUD'
import { GlassHUD } from '../cockpit/GlassHUD'
import { CockpitController } from '../cockpit/CockpitController'
import type { Vec3 } from '../types/common'
import type { GunRoundState, LoadedStore } from '../types/weapons'
import { neutralControls } from '../input/neutralControls'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'

const DT = 1 / 60
const ALT_M = -5000
const ROUND_POS: Vec3 = [0, 0, ALT_M]
const ROUND_VEL: Vec3 = [1000, 0, 0]
const CLOCK_T = 42.5

interface GunInternals {
  rounds: GunRoundState[]
}

/** Put one round with exact geometry into the gun's private arrays (test only). */
function placeRound(gun: GunSystem, scene: THREE.Scene, shooterId = 'player'): void {
  const internals = gun as unknown as GunInternals
  internals.rounds.push({
    positionNED: [...ROUND_POS] as Vec3,
    velocityNED: [...ROUND_VEL] as Vec3,
    ageSec: 0.5,
    active: true,
    shooterEntityId: shooterId,
    spec: M61A1,
  })
  const mesh = new THREE.Mesh()
  scene.add(mesh)
}

function bandit(): PlayerAircraft {
  const a = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  Object.defineProperty(a, 'entityId', { value: 'bandit' })
  a.state.positionNED = [8, 0, ALT_M]
  a.state.velocityNED = [0, 0, 0]
  a.state.attitudeQuat = [1, 0, 0, 0]
  return a
}

const LOCAL_NAME = 'Viper'

function feedbackHarness() {
  const bus = new CombatEventBus(() => CLOCK_T)
  let live = false
  const deps = {
    hud: { notifyHitDealt: vi.fn(), notifyKillScored: vi.fn(), notifyKill: vi.fn() },
    audio: { play: vi.fn() },
    stats: { onWeaponHit: vi.fn(), onMissileLaunch: vi.fn() },
    replay: { mark: vi.fn() },
    localShooterId: 'player',
    announceSplash: vi.fn(),
    killerName: (id: string) => id,
    localDisplayName: () => LOCAL_NAME,
    isMultiplayerLive: () => live,
    slots: createHudTrackSlots(),
  }
  const feedback = createCombatFeedback(bus, deps)
  const events: CombatEvent[] = []
  bus.onAny(e => { events.push(e) })
  return { bus, deps, feedback, events, setLive: (on: boolean) => { live = on } }
}

function expectNoFeedback(deps: ReturnType<typeof feedbackHarness>['deps']): void {
  expect(deps.hud.notifyHitDealt).not.toHaveBeenCalled()
  expect(deps.hud.notifyKillScored).not.toHaveBeenCalled()
  expect(deps.hud.notifyKill).not.toHaveBeenCalled()
  expect(deps.audio.play).not.toHaveBeenCalled()
  expect(deps.stats.onWeaponHit).not.toHaveBeenCalled()
  expect(deps.stats.onMissileLaunch).not.toHaveBeenCalled()
  expect(deps.replay.mark).not.toHaveBeenCalled()
}

describe('combat feedback tracer: player gun hit to HUD, audio, stats and replay', () => {
  it('records a gun hit without a HUD marker or hit sound', () => {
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
      damage: 0.0085,
    })
    expect(hit.kind === 'HIT' && hit.zone).toBeTruthy()

    expect(deps.stats.onWeaponHit).toHaveBeenCalledTimes(1)
    expect(deps.stats.onWeaponHit).toHaveBeenCalledWith('GUN')
    expect(deps.hud.notifyHitDealt).not.toHaveBeenCalled()
    expect(deps.audio.play).not.toHaveBeenCalled()
    expect(deps.replay.mark).toHaveBeenCalledTimes(1)
    expect(deps.replay.mark).toHaveBeenCalledWith(CLOCK_T, 'hit-dealt', 'Gun hit', undefined, undefined, expect.any(Array))
  })

  it('a player gun hit writes the shared combat slot that both HUDs read back', () => {
    const { bus, deps } = feedbackHarness()
    // The way FlightSession wires them: one slot object, handed to both HUDs
    // (the GlassHUD through its CockpitController) and to combatFeedback.
    const hud = Object.create(HUD.prototype) as HUD
    hud.setTrackSlots(deps.slots)
    const glass = Object.create(GlassHUD.prototype) as GlassHUD
    const cockpit = Object.create(CockpitController.prototype) as CockpitController
    ;(cockpit as unknown as { glassHUD: GlassHUD }).glassHUD = glass
    cockpit.setHudTrackSlots(deps.slots)

    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(F16C, [], scene, true, false)
    shooter.setCombatEventBus(bus, 'player')
    placeRound(shooter.gun, scene)
    shooter.gun.update(DT, [bandit()])

    expect(deps.slots.combat?.lastHitDealt).toEqual({ weaponClass: 'GUN', targetId: 'bandit', t: CLOCK_T })
    expect(hud.getTrackSlots()).toBe(deps.slots)
    expect(glass.getTrackSlots()).toBe(deps.slots)
    expect(hud.getTrackSlots().combat?.lastHitDealt).toEqual({ weaponClass: 'GUN', targetId: 'bandit', t: CLOCK_T })
    expect(glass.getTrackSlots().combat?.lastHitDealt?.targetId).toBe('bandit')
  })

  it('a later hit replaces lastHitDealt and keeps the rest of the combat slot', () => {
    const { bus, deps } = feedbackHarness()
    const refusal = { reason: 'NO_RADAR_TRACK' as const, weaponId: 'aim120b', t: 1 }
    deps.slots.combat = { lastRefusal: refusal }
    bus.emit({
      kind: 'HIT',
      shooterId: 'player',
      targetId: 'bandit_2',
      targetKind: 'AIR',
      weaponId: 'aim120b',
      weaponClass: 'MISSILE',
      zone: 'FUSELAGE',
      damage: 1,
      impactNED: [0, 0, 0],
    })
    expect(deps.slots.combat).toEqual({
      lastRefusal: refusal,
      lastHitDealt: { weaponClass: 'MISSILE', targetId: 'bandit_2', t: CLOCK_T },
    })
  })

  it('an AI gun hit is emitted under its owner id and gives the local pilot no feedback', () => {
    const { bus, deps, events } = feedbackHarness()
    const scene = new THREE.Scene()
    const gun = new GunSystem(M61A1, scene)
    gun.setCombatEventSink(e => bus.emit(e), 'aircraft_7')
    placeRound(gun, scene, 'aircraft_7')

    gun.update(DT, [bandit()])

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ kind: 'HIT', shooterId: 'aircraft_7', weaponClass: 'GUN' })
    expectNoFeedback(deps)
    expect(deps.slots).toEqual({})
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
    expect(deps.slots).toEqual({})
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

afterEach(() => { vi.restoreAllMocks() })

/**
 * Missile tracer: a real MissileSystem, guided on a bandit, fused on its first
 * update. The geometry is the 01-01 one-shot-kill control: a head-on AIM-120
 * placed so its closest approach falls mid-tick at zero miss distance, so the
 * hit is at lethality 1 and the silent secondary fragments also apply.
 */
describe('combat feedback tracer: player missile hit to HUD, audio, stats and replay', () => {
  const TARGET_VEL: Vec3 = [300, 0, 0]
  const MISSILE_VEL: Vec3 = [-1000, 0, 0]

  /** `wired` false leaves the shooter's bus unset (the legacy callback only). */
  function fusedShot(wired = true) {
    const harness = feedbackHarness()
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(F16C, [], scene, true, false)
    shooter.state.positionNED = [-20000, 0, ALT_M]
    shooter.state.velocityNED = [250, 0, 0]
    shooter.state.attitudeQuat = [1, 0, 0, 0]
    if (wired) shooter.setCombatEventBus(harness.bus, 'player')

    const target = bandit()
    target.state.positionNED = [0, 0, ALT_M]
    target.state.velocityNED = [...TARGET_VEL] as Vec3
    const applied = vi.spyOn(target, 'applyIncomingHit')

    const ms = shooter.missiles
    const legacy: string[] = []
    ms.setOnTargetHit(t => { legacy.push(t.entityId) })
    ms.launch('aim120b', shooter.state, 'bandit', 'player',
      [...target.state.positionNED] as Vec3, [...target.state.velocityNED] as Vec3)
    const m = ms.getMissiles()[0]!
    const relV: Vec3 = [TARGET_VEL[0] - MISSILE_VEL[0], TARGET_VEL[1] - MISSILE_VEL[1], TARGET_VEL[2] - MISSILE_VEL[2]]
    const tPos = target.state.positionNED
    // Target - missile = -relV * dt/2, so the two meet half-way through the tick.
    m.positionNED = [tPos[0] + relV[0] * DT / 2, tPos[1] + relV[1] * DT / 2, tPos[2] + relV[2] * DT / 2]
    m.velocityNED = [...MISSILE_VEL] as Vec3
    m.ageSec = 2
    m.burnActive = false

    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    try {
      ms.update(DT, shooter.state, [target], undefined, id => id === 'bandit' ? target.state : undefined)
    } finally {
      vi.restoreAllMocks()
    }
    return { ...harness, ms, applied, legacy }
  }

  it('a fused player missile hit reaches all four consumers once, with the MISSILE arguments', () => {
    const { deps, events, ms } = fusedShot()

    expect(ms.getMissiles()).toHaveLength(0)
    const hits = events.filter(e => e.kind === 'HIT')
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      kind: 'HIT',
      t: CLOCK_T,
      shooterId: 'player',
      targetId: 'bandit',
      targetKind: 'AIR',
      weaponId: MISSILE_SPECS['aim120b']!.id,
      weaponClass: 'MISSILE',
      zone: 'FUSELAGE',
    })
    expect(hits[0]!.kind === 'HIT' ? hits[0]!.damage : NaN).toBeCloseTo(1.15)

    expect(deps.stats.onWeaponHit).toHaveBeenCalledTimes(1)
    expect(deps.stats.onWeaponHit).toHaveBeenCalledWith('MISSILE')
    expect(deps.hud.notifyHitDealt).not.toHaveBeenCalled()
    expect(deps.audio.play.mock.calls).toEqual([['MISSILE_LAUNCH_ARH']])
    expect(deps.stats.onMissileLaunch).toHaveBeenCalledTimes(1)
    expect(deps.replay.mark).toHaveBeenCalledTimes(1)
    expect(deps.replay.mark).toHaveBeenCalledWith(CLOCK_T, 'hit-dealt', 'Missile hit', undefined, undefined, expect.any(Array))
    expect(deps.slots.combat?.lastHitDealt).toEqual({ weaponClass: 'MISSILE', targetId: 'bandit', t: CLOCK_T })
    expect(events.map(e => e.kind)).toEqual(['RELEASE', 'HIT', 'IMPACT'])
  })

  it('a lethal detonation emits one HIT and stops applying damage', () => {
    const { events, applied, legacy } = fusedShot()
    expect(applied).toHaveBeenCalledTimes(1)
    expect(legacy).toEqual(['bandit'])
    expect(events.filter(e => e.kind === 'HIT')).toHaveLength(1)
  })

  it('a missile system with no sink still hits through its old callback and emits nothing', () => {
    const { deps, events, applied, legacy } = fusedShot(false)
    expect(applied).toHaveBeenCalledTimes(1)
    expect(legacy).toEqual(['bandit'])
    expect(events).toHaveLength(0)
    expectNoFeedback(deps)
  })
})

// ── Launches ────────────────────────────────────────────────────────────────

describe('combat feedback: missile launch sound and launch count', () => {
  function release(bus: CombatEventBus, weaponId: string, shooterId = 'player', weaponClass: 'MISSILE' | 'SAM' | 'BOMB' = 'MISSILE') {
    bus.emit({
      kind: 'RELEASE',
      shooterId,
      weaponId,
      weaponClass,
      shooterState: { positionNED: [0, 0, ALT_M], velocityNED: [250, 0, 0] },
    })
  }

  it('an IR missile launch plays the IR launch sound and counts one launch', () => {
    const { bus, deps } = feedbackHarness()
    release(bus, 'aim9x')
    expect(deps.audio.play.mock.calls).toEqual([['MISSILE_LAUNCH_IR']])
    expect(deps.stats.onMissileLaunch).toHaveBeenCalledTimes(1)
    expect(deps.audio.play).toHaveBeenCalledBefore(deps.stats.onMissileLaunch)
  })

  it('a radar missile launch plays the ARH launch sound and counts one launch', () => {
    const { bus, deps } = feedbackHarness()
    release(bus, 'aim120b')
    expect(deps.audio.play.mock.calls).toEqual([['MISSILE_LAUNCH_ARH']])
    expect(deps.stats.onMissileLaunch).toHaveBeenCalledTimes(1)
  })

  it('an air-to-ground missile leaves the rail silently and is not counted', () => {
    const { bus, deps } = feedbackHarness()
    release(bus, 'agm65')
    expectNoFeedback(deps)
  })

  it('a gun burst into the ground gives no launch sound or launch count', () => {
    const { bus, deps, events } = feedbackHarness()
    const jet = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
    jet.setCombatEventBus(bus, 'player')
    // Pointed straight down from 100 m above the waterline.
    jet.state.positionNED = [0, 0, -(getTerrainHeightAtNED([0, 0, 0]) + 100)]
    jet.state.velocityNED = [0, 0, 0]
    jet.state.attitudeQuat = [Math.SQRT1_2, 0, -Math.SQRT1_2, 0]
    jet.gun.fire(jet.state, jet.spec)
    for (let i = 0; i < 60; i++) jet.gun.update(DT, [])
    expect(events.map(e => e.kind)).toContain('RELEASE')
    expect(events.map(e => e.kind)).toContain('IMPACT')
    expectNoFeedback(deps)
  })

  it('bomb drops, AI launches and SAM launches give the local pilot nothing', () => {
    const { bus, deps } = feedbackHarness()
    release(bus, 'mk82', 'player', 'BOMB')
    release(bus, 'r73', 'aircraft_7')
    release(bus, 'r77', 'sam_site_1', 'SAM')
    expectNoFeedback(deps)
  })

  it('a real player launch through PlayerAircraft reaches the launch feedback', () => {
    const { bus, deps } = feedbackHarness()
    const jet = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
    jet.setCombatEventBus(bus, 'player')
    jet.missiles.launch('aim9x', jet.state, 'bandit', 'player')
    expect(deps.audio.play.mock.calls).toEqual([['MISSILE_LAUNCH_IR']])
    expect(deps.stats.onMissileLaunch).toHaveBeenCalledTimes(1)
  })
})

// ── Kills ───────────────────────────────────────────────────────────────────

describe('combat feedback: kill announcements', () => {
  function destroyed(
    bus: CombatEventBus,
    over: Partial<{ targetKind: 'AIR' | 'GROUND'; friendlyToLocal: boolean; killerId: string | null; name: string }> = {},
  ) {
    bus.emit({
      kind: 'DESTROYED',
      targetId: 'target_1',
      targetKind: over.targetKind ?? 'AIR',
      targetDisplayName: over.name ?? 'MiG-29',
      friendlyToLocal: over.friendlyToLocal ?? false,
      killerId: over.killerId === undefined ? 'player' : over.killerId,
      weaponClass: 'MISSILE',
    })
  }

  function expectAnnounced(deps: ReturnType<typeof feedbackHarness>['deps'], name: string): void {
    expect(deps.hud.notifyKillScored).toHaveBeenCalledTimes(1)
    expect(deps.hud.notifyKill).toHaveBeenCalledTimes(1)
    expect(deps.hud.notifyKill).toHaveBeenCalledWith(LOCAL_NAME, name, true, false)
    expect(deps.audio.play.mock.calls).toEqual([['KILL_CONFIRMED']])
    expect(deps.replay.mark).toHaveBeenCalledTimes(1)
    expect(deps.replay.mark).toHaveBeenCalledWith(CLOCK_T, 'kill', `Kill: ${name}`)
    // Same order the old onEnemyDestroyed handler used.
    expect(deps.hud.notifyKillScored).toHaveBeenCalledBefore(deps.hud.notifyKill)
    expect(deps.hud.notifyKill).toHaveBeenCalledBefore(deps.audio.play)
    expect(deps.audio.play).toHaveBeenCalledBefore(deps.replay.mark)
  }

  it('a bandit credited to the local pilot is announced', () => {
    const { bus, deps } = feedbackHarness()
    destroyed(bus, { name: 'MiG-29' })
    expectAnnounced(deps, 'MiG-29')
  })

  it('ground kills only credit the identified local shooter', () => {
    const { bus, deps } = feedbackHarness()
    destroyed(bus, { targetKind: 'GROUND', killerId: null, name: 'T-90 MBT' })
    expect(deps.hud.notifyKill).toHaveBeenCalledWith(null, 'T-90 MBT', false, false)
    expect(deps.audio.play).not.toHaveBeenCalled()
    deps.hud.notifyKill.mockClear()
    destroyed(bus, { targetKind: 'GROUND', killerId: 'player', name: 'T-90 MBT' })
    expectAnnounced(deps, 'T-90 MBT')
    expect(deps.announceSplash).toHaveBeenCalledTimes(1)
  })

  it('shows other credited and unknown kills without a player splash', () => {
    const { bus, deps } = feedbackHarness()
    destroyed(bus, { friendlyToLocal: true, killerId: 'aircraft_7', name: 'Wingman' })
    destroyed(bus, { killerId: null, name: 'Bandit' })
    expect(deps.hud.notifyKill.mock.calls).toEqual([
      ['aircraft_7', 'Wingman', false, false],
      [null, 'Bandit', false, false],
    ])
    expect(deps.announceSplash).not.toHaveBeenCalled()
    expect(deps.audio.play).not.toHaveBeenCalled()
  })

  describe('friendly casualty suppression', () => {
    const TRUCK = 'Ural-4320'

    /** A friendly truck destroyed by the local pilot, as the bus reports it. */
    function friendlyLoss(killerId: string | null = 'player') {
      const h = feedbackHarness()
      destroyed(h.bus, { targetKind: 'GROUND', friendlyToLocal: true, killerId, name: TRUCK })
      return h
    }

    it('keeps a neutral HUD casualty line naming the killer, with no kill flash', () => {
      const { deps } = friendlyLoss()
      expect(deps.hud.notifyKillScored).not.toHaveBeenCalled()
      expect(deps.hud.notifyKill.mock.calls).toEqual([[LOCAL_NAME, TRUCK, false, false]])
    })

    it('plays no victory sound', () => {
      expect(friendlyLoss().deps.audio.play).not.toHaveBeenCalled()
    })

    it('makes no splash radio call', () => {
      expect(friendlyLoss().deps.announceSplash).not.toHaveBeenCalled()
    })

    it('adds no replay kill mark', () => {
      expect(friendlyLoss().deps.replay.mark).not.toHaveBeenCalled()
    })

    it('still scores a hostile ground kill that follows, once', () => {
      const { bus, deps } = friendlyLoss()
      deps.hud.notifyKill.mockClear()
      destroyed(bus, { targetKind: 'GROUND', name: 'T-90 MBT' })
      expectAnnounced(deps, 'T-90 MBT')
      expect(deps.announceSplash).toHaveBeenCalledTimes(1)
    })

    it('leaves a friendly ground loss to another shooter as it was', () => {
      const { deps } = friendlyLoss('aircraft_7')
      expect(deps.hud.notifyKill.mock.calls).toEqual([['aircraft_7', TRUCK, false, false]])
      expect(deps.audio.play).not.toHaveBeenCalled()
    })

    it('leaves a friendly aircraft credited to the local pilot as it was', () => {
      const { bus, deps } = feedbackHarness()
      destroyed(bus, { targetKind: 'AIR', friendlyToLocal: true, name: 'Wingman' })
      expectAnnounced(deps, 'Wingman')
    })

    it('says nothing in a live multiplayer session', () => {
      const { bus, deps, setLive } = feedbackHarness()
      setLive(true)
      destroyed(bus, { targetKind: 'GROUND', friendlyToLocal: true, name: TRUCK })
      expectNoFeedback(deps)
    })
  })

  it('nothing is announced in a live multiplayer session (the server echoes it)', () => {
    const { bus, deps, setLive } = feedbackHarness()
    setLive(true)
    destroyed(bus)
    destroyed(bus, { targetKind: 'GROUND', killerId: null })
    expectNoFeedback(deps)
  })

  it('after dispose, nothing is announced', () => {
    const { bus, deps, feedback } = feedbackHarness()
    feedback.dispose()
    destroyed(bus)
    expectNoFeedback(deps)
  })
})

// ── Launch refusals ─────────────────────────────────────────────────────────

describe('combat feedback tracer: refused launch to sound and HUD slot', () => {
  function storeFor(weaponId: string): LoadedStore {
    const spec = MISSILE_SPECS[weaponId]!
    const hp = F16C.hardpoints.find(h => h.compatibleTypes.includes(spec.category))!
    return {
      hardpointId: hp.id,
      weaponId,
      category: spec.category,
      massKg: spec.massKg,
      dragPenalty: getStoreDragPenalty(spec),
      remainingRounds: 1,
    }
  }

  /** A real F-16C carrying one store, wired to the bus under shooterId (the combatFixes jet() pattern). */
  function shooterWith(bus: CombatEventBus, weaponId: string, shooterId = 'player'): PlayerAircraft {
    const stores = [storeFor(weaponId)]
    const jet = new PlayerAircraft(F16C, stores, new THREE.Scene(), true, false)
    jet.state.loadedStores = stores
    jet.state.positionNED = [0, 0, ALT_M]
    jet.state.velocityNED = [250, 0, 0]
    jet.state.attitudeQuat = [1, 0, 0, 0]
    jet.setCombatEventBus(bus, shooterId)
    return jet
  }

  /** One trigger pull with the fire control set and nothing to shoot at. */
  function pullTrigger(jet: PlayerAircraft): void {
    jet.update(DT, neutralControls({ throttle: 0.8, fireMissile: true }), [], undefined, [])
  }

  function expectOneRefusal(
    h: ReturnType<typeof feedbackHarness>,
    jet: PlayerAircraft,
    weaponId: string,
    reason: LaunchRefusal,
  ): void {
    const refusals = h.events.filter(e => e.kind === 'LAUNCH_REFUSED')
    expect(refusals).toEqual([{ kind: 'LAUNCH_REFUSED', t: CLOCK_T, shooterId: 'player', weaponId, reason }])
    expect(h.deps.audio.play.mock.calls).toEqual([['LAUNCH_REFUSED']])
    expect(h.deps.slots.combat?.lastRefusal).toEqual({ reason, weaponId, t: CLOCK_T })
    // The NO LOCK cue's timer is unchanged, and nothing left the rail.
    expect(jet.weaponInhibitRemainSec).toBe(1.6)
    expect(jet.missiles.getMissiles()).toHaveLength(0)
    expect(jet.state.loadedStores[0]!.remainingRounds).toBe(1)
  }

  it('a heat-seeker with no seeker target is refused with NO_LOCK', () => {
    const h = feedbackHarness()
    const jet = shooterWith(h.bus, 'aim9x')
    pullTrigger(jet)
    expectOneRefusal(h, jet, 'aim9x', LAUNCH_REFUSAL.NO_LOCK)
  })

  it('a datalink radar missile with no launch track is refused with NO_LOCK', () => {
    const h = feedbackHarness()
    const jet = shooterWith(h.bus, 'aim120b')
    pullTrigger(jet)
    expectOneRefusal(h, jet, 'aim120b', LAUNCH_REFUSAL.NO_LOCK)
  })

  it('an air-to-ground missile with no ground target in its cone is refused with NO_LOCK', () => {
    const h = feedbackHarness()
    const jet = shooterWith(h.bus, 'agm65')
    jet.cycleWeapon()   // gun first; step to the AGM
    expect(jet.getSelectedWeaponName()).toBe('AGM65')
    pullTrigger(jet)
    expectOneRefusal(h, jet, 'agm65', LAUNCH_REFUSAL.NO_LOCK)
  })

  it('reports safe release as WRONG_MODE', () => {
    const h = feedbackHarness()
    const jet = shooterWith(h.bus, 'aim9x')
    jet.weaponsSafe = true
    pullTrigger(jet)
    expectOneRefusal(h, jet, 'aim9x', LAUNCH_REFUSAL.WRONG_MODE)
  })

  it('reports empty compatible stores as NO_STORES', () => {
    const h = feedbackHarness()
    const jet = shooterWith(h.bus, 'aim9x')
    jet.state.loadedStores[0]!.remainingRounds = 0
    pullTrigger(jet)
    expect(h.events).toEqual([expect.objectContaining({ kind: 'LAUNCH_REFUSED', reason: 'NO_STORES' })])
    expect(h.deps.audio.play).toHaveBeenCalledTimes(1)
    expect(jet.state.loadedStores[0]!.remainingRounds).toBe(0)
  })

  it('reports a known radar target past range as OUT_OF_RANGE', () => {
    const h = feedbackHarness()
    const jet = shooterWith(h.bus, 'aim120b')
    const target = bandit()
    target.state.positionNED[0] = MISSILE_SPECS.aim120b!.maxRangeM + 100
    vi.spyOn(jet.radar, 'getLaunchTrackId').mockReturnValue(target.entityId)
    jet.update(DT, neutralControls({ fireMissile: true }), [target])
    expectOneRefusal(h, jet, 'aim120b', LAUNCH_REFUSAL.OUT_OF_RANGE)
  })

  it('a later refusal replaces lastRefusal and keeps the rest of the combat slot', () => {
    const h = feedbackHarness()
    h.deps.slots.combat = { lastHitDealt: { weaponClass: 'GUN', targetId: 'bandit', t: 1 } }
    pullTrigger(shooterWith(h.bus, 'aim9x'))
    pullTrigger(shooterWith(h.bus, 'aim120b'))
    expect(h.deps.slots.combat).toEqual({
      lastHitDealt: { weaponClass: 'GUN', targetId: 'bandit', t: 1 },
      lastRefusal: { reason: LAUNCH_REFUSAL.NO_LOCK, weaponId: 'aim120b', t: CLOCK_T },
    })
  })

  it('a refusal by another shooter is published but silent for the local pilot', () => {
    const h = feedbackHarness()
    const jet = shooterWith(h.bus, 'aim9x', 'aircraft_7')
    pullTrigger(jet)
    expect(h.events.filter(e => e.kind === 'LAUNCH_REFUSED')).toHaveLength(1)
    expectNoFeedback(h.deps)
    expect(h.deps.slots.combat).toBeUndefined()
    expect(jet.weaponInhibitRemainSec).toBe(1.6)
  })

  it('a jet with no bus still sets the NO LOCK timer and emits nothing', () => {
    const h = feedbackHarness()
    const jet = shooterWith(h.bus, 'aim9x')
    jet.setCombatEventBus(null, 'player')
    pullTrigger(jet)
    expect(h.events).toHaveLength(0)
    expectNoFeedback(h.deps)
    expect(jet.weaponInhibitRemainSec).toBe(1.6)
  })

  it('after dispose, a refusal gives no feedback', () => {
    const h = feedbackHarness()
    h.feedback.dispose()
    pullTrigger(shooterWith(h.bus, 'aim9x'))
    expectNoFeedback(h.deps)
    expect(h.deps.slots.combat).toBeUndefined()
  })
})
