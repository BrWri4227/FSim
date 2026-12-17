/**
 * Ground air defence (battlefield/AirDefence), moved verbatim out of
 * EntityManager.update. Pins the gating that decides when a SAM site shoots:
 * - inside engagement range, a reloaded site launches exactly one round,
 *   tagged with its own entity id;
 * - one round in the air per site, whatever the reload timer says;
 * - between engagement and detection range the site only lights up the RWR;
 * - beyond detection range it is silent;
 * - end to end through EntityManager.update, the launch reaches the session
 *   bus as a RELEASE with weaponClass SAM.
 *
 * Every test builds its own scene, player, site and missile system.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { AirDefence } from './AirDefence'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { GroundTarget } from '../entities/GroundTarget'
import { MissileSystem } from '../weapons/MissileSystem'
import { F16C } from '../data/aircraft/f16c'
import { SA10 } from '../data/groundTargets/catalog'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent } from '../combat/CombatEvents'
import type { Vec3 } from '../types/common'
import { SPAWN_FIRE_DELAY_SEC } from '../mission/spawnRules'

const DT = 1 / 60
const SITE_POS: Vec3 = [0, 0, 0]
const ALT = -5000
/** Inside SA10's 50 km engagement range. */
const IN_ENGAGEMENT: Vec3 = [30_000, 0, ALT]
/** Inside SA10's 60 km detection range, outside its engagement range. */
const DETECT_ONLY: Vec3 = [55_000, 0, ALT]
/** Beyond SA10's detection range. */
const OUT_OF_RANGE: Vec3 = [70_000, 0, ALT]

function setup(playerPos: Vec3) {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  player.state.positionNED = [...playerPos]
  player.state.velocityNED = [-250, 0, 0]
  player.state.attitudeQuat = [1, 0, 0, 0]
  const samMissiles = new MissileSystem(scene)
  const airDefence = new AirDefence(samMissiles)
  const site = new GroundTarget(SA10, scene, [...SITE_POS], 0, 'sam_site_1')
  site.update(SPAWN_FIRE_DELAY_SEC)                     // past the spawn hold-fire delay
  return { scene, player, samMissiles, airDefence, site }
}

const samThreats = (player: PlayerAircraft) => player.rwr.state.threats.filter(t => t.type === 'SAM')

describe('AirDefence SAM engagement', () => {
  it('launches exactly one round from a ready site inside engagement range', () => {
    const { player, samMissiles, airDefence, site } = setup(IN_ENGAGEMENT)
    expect(site.samReadyToFire()).toBe(true)

    airDefence.tick(DT, player, [site])

    const rounds = samMissiles.getMissiles()
    expect(rounds).toHaveLength(1)
    expect(rounds[0]!.shooterEntityId).toBe(site.entityId)
    expect(rounds[0]!.targetEntityId).toBe('player')
    expect(site.samReadyToFire()).toBe(false)           // reload started
    expect(samThreats(player)).toEqual([expect.objectContaining({ entityId: site.entityId, priority: 4 })])
  })

  it('keeps one round in the air per site, even once reloaded', () => {
    const { player, samMissiles, airDefence, site } = setup(IN_ENGAGEMENT)
    airDefence.tick(DT, player, [site])
    expect(samMissiles.getMissiles()).toHaveLength(1)

    // Reload done, but the first round is still flying: no second launch.
    site.update(SA10.samReloadSec! + 1)
    expect(site.samReadyToFire()).toBe(true)
    player.rwr.state.threats = []
    airDefence.tick(DT, player, [site])

    expect(samMissiles.getMissiles().filter(m => m.active)).toHaveLength(1)
    // Still illuminating, not engaging.
    expect(samThreats(player)).toEqual([expect.objectContaining({ entityId: site.entityId, priority: 3 })])
  })

  it('only lights up the RWR between engagement and detection range', () => {
    const { player, samMissiles, airDefence, site } = setup(DETECT_ONLY)
    airDefence.tick(DT, player, [site])

    expect(samMissiles.getMissiles()).toHaveLength(0)
    expect(site.samReadyToFire()).toBe(true)
    // priority 3 = emitter pushed with engaging false
    expect(samThreats(player)).toEqual([expect.objectContaining({ entityId: site.entityId, priority: 3 })])
  })

  it('stays silent beyond detection range', () => {
    const { player, samMissiles, airDefence, site } = setup(OUT_OF_RANGE)
    airDefence.tick(DT, player, [site])

    expect(samMissiles.getMissiles()).toHaveLength(0)
    expect(samThreats(player)).toHaveLength(0)
  })

  it('skips a destroyed site', () => {
    const { player, samMissiles, airDefence, site } = setup(IN_ENGAGEMENT)
    site.state.destroyed = true
    airDefence.tick(DT, player, [site])

    expect(samMissiles.getMissiles()).toHaveLength(0)
    expect(samThreats(player)).toHaveLength(0)
  })
})

describe('AirDefence through EntityManager.update', () => {
  it('a site spawned on the manager launches once and publishes a SAM RELEASE on the session bus', () => {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    player.state.positionNED = [...IN_ENGAGEMENT]
    player.state.velocityNED = [-250, 0, 0]
    player.state.attitudeQuat = [1, 0, 0, 0]
    const em = new EntityManager(scene, player)
    const bus = new CombatEventBus(() => 0)
    em.setCombatEventBus(bus)
    const events: CombatEvent[] = []
    bus.onAny(e => { events.push(e) })
    const site = em.spawnGroundTarget(SA10, [...SITE_POS])
    site.update(SPAWN_FIRE_DELAY_SEC)                   // past the spawn hold-fire delay

    em.update(DT, player)
    em.update(DT, player)

    const releases = events.filter((e): e is Extract<CombatEvent, { kind: 'RELEASE' }> => e.kind === 'RELEASE')
    expect(releases).toHaveLength(1)
    expect(releases[0]).toMatchObject({ shooterId: site.entityId, weaponClass: 'SAM' })
    em.dispose()
  })
})
