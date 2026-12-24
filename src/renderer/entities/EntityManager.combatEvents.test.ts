/**
 * EntityManager on the combat event stream:
 * - one HIT subscriber records kill credit for every shooter (player, AI, SAM)
 *   and passes AI hits on remote players on to the session, as the old
 *   per-weapon callbacks did;
 * - AI, wingman and SAM weapons publish under their own entity id;
 * - every AI, wingman and ground unit removed as destroyed publishes one
 *   DESTROYED, after the hit that caused it, with killerId from the same
 *   last-hit credit window isPlayerKill uses.
 *
 * Every test builds its own scene, manager and entities; nothing is shared.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from './EntityManager'
import { PlayerAircraft } from './PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { MIG29 } from '../data/aircraft/mig29'
import { T90 } from '../data/groundTargets/catalog'
import { M61A1 } from '../data/weapons/m61a1'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent, CombatEventDraft } from '../combat/CombatEvents'
import type { GunSystem } from '../weapons/GunSystem'
import type { MissileSystem } from '../weapons/MissileSystem'
import type { NetPlayerState } from '../network/MultiplayerTypes'
import type { GunRoundState } from '../types/weapons'
import type { Vec3 } from '../types/common'

const DT = 1 / 60
/** Beyond the AI sim-cull range, so the update only runs the removal paths. */
const FAR_AWAY: Vec3 = [150_000, 0, -5000]

function setup() {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const em = new EntityManager(scene, player)
  const announced: string[] = []
  em.onEnemyDestroyed = name => announced.push(name)
  const events: CombatEvent[] = []
  em.combatEvents.onAny(e => { events.push(e) })
  return { scene, player, em, announced, events }
}

function hit(shooterId: string, targetId: string, over: Partial<Extract<CombatEventDraft, { kind: 'HIT' }>> = {}): CombatEventDraft {
  return {
    kind: 'HIT',
    shooterId,
    targetId,
    targetKind: 'AIR',
    weaponId: 'aim120b',
    weaponClass: 'MISSILE',
    zone: 'FUSELAGE',
    damage: 0.4,
    impactNED: [0, 0, 0],
    ...over,
  }
}

const destroyedOf = (events: CombatEvent[]) =>
  events.filter((e): e is Extract<CombatEvent, { kind: 'DESTROYED' }> => e.kind === 'DESTROYED')

interface GunInternals {
  rounds: GunRoundState[]
}

/** One round, 8 m short of `target` on a straight line through it (sure hit in one tick). */
function placeRound(gun: GunSystem, scene: THREE.Scene, at: Vec3, shooterId: string): void {
  const internals = gun as unknown as GunInternals
  internals.rounds.push({
    positionNED: [at[0] - 8, at[1], at[2]],
    velocityNED: [1000, 0, 0],
    ageSec: 0.5,
    active: true,
    shooterEntityId: shooterId,
    spec: M61A1,
  })
  const mesh = new THREE.Mesh()
  scene.add(mesh)
}

function netState(pos: Vec3): NetPlayerState {
  return {
    positionNED: pos,
    velocityNED: [200, 0, 0],
    attitudeQuat: [1, 0, 0, 0],
    throttle: 0.6,
    ejected: false,
    structuralFailure: false,
    radar: { mode: 'RWS', sttTargetId: null },
    missiles: [],
    countermeasures: null,
  }
}

describe('EntityManager HIT credit subscriber', () => {
  it("an AI gun hit is published under the AI's id and credits the AI with the kill", () => {
    const { scene, player, em, events } = setup()
    const bandit = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    const wm = em.spawnWingman(F16C, [], [FAR_AWAY[0] + 500, 0, -5000], [200, 0, 0])
    wm.state.velocityNED = [0, 0, 0]
    wm.state.attitudeQuat = [1, 0, 0, 0]
    placeRound(bandit.gun, scene, wm.state.positionNED, bandit.entityId)
    const losses: Array<{ killerName: string | null }> = []
    em.onWingmanLost = loss => losses.push(loss)

    bandit.gun.update(DT, [wm])
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ kind: 'HIT', shooterId: bandit.entityId, targetId: wm.entityId, weaponClass: 'GUN' })

    wm.damage.zones.COCKPIT = 1
    em.update(DT, player)
    expect(losses).toEqual([expect.objectContaining({ killerName: MIG29.displayName })])
    expect(destroyedOf(events)).toEqual([expect.objectContaining({
      targetId: wm.entityId, killerId: bandit.entityId, weaponClass: 'GUN', friendlyToLocal: true,
    })])
  })

  it("an AI missile launch and hit are published under the AI's id", () => {
    const { em, events } = setup()
    const bandit = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    bandit.missiles.launch('r73', bandit.state, 'player', bandit.entityId)
    expect(events).toEqual([expect.objectContaining({ kind: 'RELEASE', shooterId: bandit.entityId, weaponClass: 'MISSILE' })])
  })

  it('a player HIT then the bandit going down gives DESTROYED with killerId player, after the HIT', () => {
    const { player, em, announced, events } = setup()
    const ai = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    em.combatEvents.emit(hit(LOCAL_PLAYER_SOURCE_ID, ai.entityId))
    ai.damage.structuralFailure = true
    em.update(DT, player)

    expect(events.map(e => e.kind)).toEqual(['HIT', 'DESTROYED'])
    expect(events[1]).toMatchObject({
      kind: 'DESTROYED',
      targetId: ai.entityId,
      targetKind: 'AIR',
      targetDisplayName: MIG29.displayName,
      friendlyToLocal: false,
      killerId: LOCAL_PLAYER_SOURCE_ID,
      weaponClass: 'MISSILE',
    })
    // The legacy callback and counters are unchanged.
    expect(em.killCount).toBe(1)
    expect(announced).toEqual([MIG29.displayName])
  })

  it('a hit older than the credit window gives killerId null', () => {
    const { player, em, announced, events } = setup()
    const ai = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    em.combatEvents.emit(hit(LOCAL_PLAYER_SOURCE_ID, ai.entityId))
    em.update(11, player)                              // culled: clock only
    ai.damage.structuralFailure = true
    em.update(DT, player)

    expect(destroyedOf(events)).toEqual([expect.objectContaining({ targetId: ai.entityId, killerId: null, weaponClass: null })])
    expect(em.killCount).toBe(0)
    expect(announced).toEqual([])
  })

  it('a bandit finished by an AI is credited to that AI, not to the player', () => {
    const { scene, player, em, announced, events } = setup()
    const ai = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    em.combatEvents.emit(hit(LOCAL_PLAYER_SOURCE_ID, ai.entityId))
    const wingman = em.spawnWingman(F16C, [], FAR_AWAY, [200, 0, 0])
    ai.state.velocityNED = [0, 0, 0]
    ai.damage.zones.FUSELAGE = 0.999
    placeRound(wingman.gun, scene, ai.state.positionNED, wingman.entityId)
    wingman.gun.update(DT, [ai])
    expect(events.at(-1)).toMatchObject({ kind: 'HIT', shooterId: wingman.entityId })
    em.update(DT, player)

    expect(destroyedOf(events)).toEqual([expect.objectContaining({ killerId: wingman.entityId, weaponClass: 'GUN' })])
    expect(em.killCount).toBe(0)
    expect(announced).toEqual([])
  })

  it('a destroyed ground unit gives one GROUND DESTROYED and drops its credit entry', () => {
    const { player, em, announced, events } = setup()
    const gt = em.spawnGroundTarget(T90, FAR_AWAY)
    em.combatEvents.emit(hit(LOCAL_PLAYER_SOURCE_ID, gt.entityId, {
      targetKind: 'GROUND', weaponId: 'mk82', weaponClass: 'BOMB', zone: undefined, damage: 200,
    }))
    gt.applyDamage(1000)
    em.update(DT, player)

    expect(events.map(e => e.kind)).toEqual(['HIT', 'DESTROYED'])
    expect(events[1]).toMatchObject({
      kind: 'DESTROYED',
      targetId: gt.entityId,
      targetKind: 'GROUND',
      targetDisplayName: T90.displayName,
      friendlyToLocal: false,
      killerId: LOCAL_PLAYER_SOURCE_ID,
      weaponClass: 'BOMB',
    })
    expect(em.groundKillCount).toBe(1)
    expect(em.playerGroundKillCount).toBe(1)
    expect(announced).toEqual([T90.displayName])
    const lastHitBy = (em as unknown as { lastHitBy: Map<string, unknown> }).lastHitBy
    expect(lastHitBy.has(gt.entityId)).toBe(false)
  })

  it('a lost wingman gives DESTROYED with friendlyToLocal true', () => {
    const { player, em, events } = setup()
    const wm = em.spawnWingman(F16C, [], FAR_AWAY, [200, 0, 0])
    wm.state.ejected = true
    em.update(DT, player)

    expect(destroyedOf(events)).toEqual([{
      kind: 'DESTROYED',
      t: expect.any(Number) as number,
      targetId: wm.entityId,
      targetKind: 'AIR',
      targetDisplayName: F16C.displayName,
      friendlyToLocal: true,
      killerId: null,
      weaponClass: null,
    }])
  })
})

describe('AI hits on remote players', () => {
  it('an AI gun hit on a remote player reaches onAIHitRemotePlayer with the old arguments', () => {
    const { scene, em } = setup()
    const bandit = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    const peerPos: Vec3 = [FAR_AWAY[0] + 500, 0, -5000]
    em.upsertRemotePlayer('peer_2', F16C, netState(peerPos), 'Peer', 'BLUE')
    const peer = em.getAllAircraft().find(a => a.entityId === 'peer_2')!
    peer.state.positionNED = [...peerPos]
    peer.state.velocityNED = [0, 0, 0]
    const reported = vi.fn()
    em.onAIHitRemotePlayer = reported
    placeRound(bandit.gun, scene, peer.state.positionNED, bandit.entityId)

    bandit.gun.update(DT, [peer])

    expect(reported).toHaveBeenCalledTimes(1)
    const [shooter, target, zone, severity, weapon] = reported.mock.calls[0]!
    expect([shooter, target, severity, weapon]).toEqual([bandit.entityId, 'peer_2', 0.0085, 'GUN'])
    expect(typeof zone).toBe('string')
  })

  it('passes on AI missile hits and ground fire, and nothing from the player or for a local target', () => {
    const { em } = setup()
    const bandit = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    em.upsertRemotePlayer('peer_2', F16C, netState([0, 0, -5000]), 'Peer', 'BLUE')
    const reported = vi.fn()
    em.onAIHitRemotePlayer = reported

    em.combatEvents.emit(hit(bandit.entityId, 'peer_2', { zone: 'WING_LEFT', damage: 0.3, extraHits: [['ENGINE', 0.15]] }))
    em.combatEvents.emit(hit(LOCAL_PLAYER_SOURCE_ID, 'peer_2'))
    em.combatEvents.emit(hit('sam_site_1', 'peer_2', { weaponClass: 'SAM', zone: 'TAIL', damage: 0.5 }))
    em.combatEvents.emit(hit('gun_1', 'peer_2', { weaponClass: 'AAA', zone: 'ENGINE', damage: 0.045 }))
    // A missile that is neither an AI's nor a ground unit's, such as a debug launch.
    em.combatEvents.emit(hit('debug', 'peer_2'))
    em.combatEvents.emit(hit(bandit.entityId, 'aircraft_local'))
    em.combatEvents.emit(hit('sam_site_1', 'aircraft_local', { weaponClass: 'SAM' }))

    expect(reported.mock.calls).toEqual([
      [bandit.entityId, 'peer_2', 'WING_LEFT', 0.3, 'MISSILE', [['ENGINE', 0.15]]],
      ['sam_site_1', 'peer_2', 'TAIL', 0.5, 'SAM', undefined],
      ['gun_1', 'peer_2', 'ENGINE', 0.045, 'AAA', undefined],
    ])
  })
})

describe('SAM weapons on the bus', () => {
  it("a SAM launch and fused hit are published as weaponClass SAM under the site's id", () => {
    const { player, em, events } = setup()
    const sam = (em as unknown as { samMissiles: MissileSystem }).samMissiles
    player.state.positionNED = [0, 0, -5000]
    player.state.velocityNED = [300, 0, 0]
    player.state.attitudeQuat = [1, 0, 0, 0]
    const site = { ...player.state, positionNED: [-20000, 0, -10] as Vec3, velocityNED: [0, 0, 0] as Vec3 }
    sam.launch('r77', site, 'player', 'sam_site_1', [...player.state.positionNED] as Vec3, [...player.state.velocityNED] as Vec3)

    // Head-on, closest approach mid-tick at zero miss distance: a sure fuse.
    const m = sam.getMissiles()[0]!
    const vM: Vec3 = [-1000, 0, 0]
    const relV: Vec3 = [300 - vM[0], 0, 0]
    const tp = player.state.positionNED
    m.positionNED = [tp[0] + relV[0] * DT / 2, tp[1], tp[2]]
    m.velocityNED = vM
    m.ageSec = 2
    m.burnActive = false
    sam.update(DT, player.state, [], player, undefined, [])

    expect(events.map(e => e.kind)).toEqual(['RELEASE', 'HIT', 'IMPACT'])
    expect(events[0]).toMatchObject({ kind: 'RELEASE', shooterId: 'sam_site_1', weaponClass: 'SAM' })
    expect(events[1]).toMatchObject({ kind: 'HIT', shooterId: 'sam_site_1', targetId: player.entityId, weaponClass: 'SAM' })
    const lastHitBy = (em as unknown as { lastHitBy: Map<string, { sourceId: string; weaponClass?: string }> }).lastHitBy
    expect(lastHitBy.get(player.entityId)).toMatchObject({ sourceId: 'sam_site_1', weaponClass: 'SAM' })
  })
})

describe('EntityManager.setCombatEventBus', () => {
  it('moves the credit subscription and every weapon sink to the injected bus', () => {
    const { player, em } = setup()
    const before = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    const fallback = em.combatEvents
    const session = new CombatEventBus(() => 99)
    const seen: CombatEvent[] = []
    session.onAny(e => { seen.push(e) })

    em.setCombatEventBus(session)
    expect(em.combatEvents).toBe(session)

    // A hit on the old fallback no longer credits anyone.
    fallback.emit(hit(LOCAL_PLAYER_SOURCE_ID, before.entityId))
    // An AI spawned before the swap publishes on the session bus.
    before.missiles.launch('r73', before.state, 'player', before.entityId)
    expect(seen).toEqual([expect.objectContaining({ kind: 'RELEASE', shooterId: before.entityId, t: 99 })])

    before.damage.structuralFailure = true
    em.update(DT, player)
    expect(em.killCount).toBe(0)
    expect(destroyedOf(seen)).toEqual([expect.objectContaining({ targetId: before.entityId, killerId: null })])

    // A hit on the session bus credits the player.
    const after = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
    session.emit(hit(LOCAL_PLAYER_SOURCE_ID, after.entityId))
    after.damage.structuralFailure = true
    em.update(DT, player)
    expect(em.killCount).toBe(1)
  })

  it('dispose detaches the credit subscriber from the session bus', () => {
    const { em } = setup()
    const session = new CombatEventBus(() => 0)
    em.setCombatEventBus(session)
    em.dispose()
    session.emit(hit(LOCAL_PLAYER_SOURCE_ID, 'aircraft_x'))
    const lastHitBy = (em as unknown as { lastHitBy: Map<string, unknown> }).lastHitBy
    expect(lastHitBy.size).toBe(0)
  })
})

it.each(['AAA', 'SAM'] as const)('attributes a resulting loss to the %s owner once', weaponClass => {
  const { player, em, events } = setup()
  const bandit = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', FAR_AWAY, [200, 0, 0])
  const shooterId = 'air_defence_site'
  em.combatEvents.emit(hit(shooterId, bandit.entityId, { weaponClass }))
  bandit.damage.structuralFailure = true
  em.update(DT, player)
  em.update(DT, player)
  expect(destroyedOf(events)).toEqual([expect.objectContaining({ killerId: shooterId, weaponClass })])
  expect(em.killCount).toBe(0)
})

it('counts an unattributed ground loss for objectives without granting a player kill', () => {
  const { em, player, announced } = setup()
  const target = em.spawnGroundTarget(T90, FAR_AWAY)
  target.applyDamage(T90.hpMax)
  em.update(DT, player)
  expect(em.groundKillCount).toBe(1)
  expect(em.playerGroundKillCount).toBe(0)
  expect(announced).toEqual([])
})

it('announces an actual wingman IR release, one gun burst and its credited kill', () => {
  const { player, em } = setup()
  player.state.positionNED = [0, 500, -5000]
  const wingman = em.spawnWingman(F16C, [], [0, 0, -5000], [250, 0, 0])
  const bandit = em.spawnEnemy(MIG29, [], 'FLY_STRAIGHT', [350, 0, -5000], [240, 0, 0])
  vi.spyOn(wingman, 'decisionRng').mockReturnValue(0.99)
  const radio = vi.fn()
  em.onWingmanRadio = radio
  bandit.missiles.launch('r73', bandit.state, player.entityId, bandit.entityId)
  expect(radio).not.toHaveBeenCalled()
  em.commandWingmen('ENGAGE')
  for (let tick = 0; tick < 4; tick++) em.update(DT, player)
  expect(radio.mock.calls).toEqual([['Two', 'Fox 2'], ['Two', 'Guns']])
  em.recordHit(bandit.entityId, wingman.entityId, 'GUN')
  bandit.damage.structuralFailure = true
  em.update(DT, player)
  em.update(DT, player)
  expect(radio.mock.calls).toEqual([['Two', 'Fox 2'], ['Two', 'Guns'], ['Two', 'Splash one']])
  em.dispose()
  expect(em.onWingmanRadio).toBeNull()
})
