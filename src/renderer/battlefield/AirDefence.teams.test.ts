/**
 * Air defences with pilots on both sides: every unit engages enemy pilots only,
 * whoever they are, and only one machine runs them.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { AirDefence, TARGET_SWITCH_RATIO, type AirTarget } from './AirDefence'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { EntityManager } from '../entities/EntityManager'
import { NetworkAircraft } from '../entities/NetworkAircraft'
import { GroundTarget } from '../entities/GroundTarget'
import { MissileSystem } from '../weapons/MissileSystem'
import { F16C } from '../data/aircraft/f16c'
import { SA13, SA8, URAL, ZSU234 } from '../data/groundTargets/catalog'
import type { CombatEvent } from '../combat/CombatEvents'
import { createSeededRng } from '../combat/rng'
import type { Vec3 } from '../types/common'
import type { GroundTargetSpec, GroundTeam } from '../types/groundTarget'
import { SPAWN_FIRE_DELAY_SEC } from '../mission/spawnRules'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { groundGame } from '../../test/groundGame'
import { multiplayerClients, playerState, pushState, waitFor } from '../../test/multiplayerClients'
import { hasTerrainLOS, type HeightAt } from './TerrainLOS'

vi.mock('./TerrainLOS', async importOriginal => {
  const real = await importOriginal<typeof import('./TerrainLOS')>()
  return { ...real, hasTerrainLOS: vi.fn(real.hasTerrainLOS) }
})

const { startServer, joinClient } = multiplayerClients()

const DT = 1 / 60
const BASE = getTerrainHeightAtNED([0, 0, 0])
const flat: HeightAt = () => BASE
const agl = (h: number): number => -(BASE + h)
/** A point 500 m up whose slant range from a sensor at the origin is `rangeM`, north (+1) or south (-1). */
const atRange = (rangeM: number, north: 1 | -1 = 1): Vec3 => [north * Math.sqrt(rangeM ** 2 - 497 ** 2), 0, agl(500)]
/** A 600 m ridge running east-west, 2 km north of the origin. */
const ridge: HeightAt = p => BASE + (Math.abs(p[0] - 2000) < 150 ? 600 : 0)

type Hit = Extract<CombatEvent, { kind: 'HIT' }>

/** A battlefield on flat ground with a seeded air defence and whoever is put into it. */
function field(heightAt: HeightAt = flat) {
  const scene = new THREE.Scene()
  const events: CombatEvent[] = []
  const sink = (e: unknown) => { events.push(e as CombatEvent) }
  const samMissiles = new MissileSystem(scene)
  samMissiles.setCombatEventSink(sink, { weaponClass: 'SAM' })
  const decoyed = vi.fn()
  samMissiles.setOnDecoySuccess(decoyed)
  const airDefence = new AirDefence(samMissiles, {
    rng: createSeededRng(7), heightAt, eventSink: () => sink,
  })
  const targets: AirTarget[] = []
  const units: GroundTarget[] = []

  return {
    scene, samMissiles, airDefence, events, decoyed, targets, units,
    local(position: Vec3, side: GroundTeam = 'BLUE') {
      const player = new PlayerAircraft(F16C, [], scene, true, false)
      player.state.positionNED = [...position]
      player.state.velocityNED = [-200, 0, 0]
      player.state.attitudeQuat = [1, 0, 0, 0]
      player.state.onGround = false
      player.state.invincible = true
      targets.push({ entityId: player.entityId, side, aircraft: player, isLocal: true })
      return player
    },
    remote(id: string, position: Vec3, side: GroundTeam = 'RED') {
      const jet = new NetworkAircraft(F16C, scene, id)
      jet.state.positionNED = [...position]
      jet.state.velocityNED = [200, 0, 0]
      jet.state.attitudeQuat = [1, 0, 0, 0]
      targets.push({ entityId: id, side, aircraft: jet, isLocal: false })
      return jet
    },
    unit(spec: GroundTargetSpec, side: GroundTeam, position: Vec3, id: string) {
      const gt = new GroundTarget(spec, scene, [position[0], position[1], -BASE], 0, id)
      gt.team = side
      gt.update(SPAWN_FIRE_DELAY_SEC)
      units.push(gt)
      return gt
    },
    run(sec: number, each?: () => void) {
      for (let i = 0; i < Math.round(sec / DT); i++) {
        each?.()
        airDefence.tick(DT, targets, units)
      }
    },
    hits: () => events.filter((e): e is Hit => e.kind === 'HIT'),
  }
}

describe('AirDefence with pilots on both sides', () => {
  it("both sides' units fire only at the other side", () => {
    const sams = field()
    sams.local([6000, 0, agl(2000)])
    sams.remote('red_pilot', [-6000, 0, agl(2000)])
    sams.unit(SA8, 'RED', [0, 300, 0], 'red_sam')
    sams.unit(SA8, 'BLUE', [0, -300, 0], 'blue_sam')
    sams.run(SA8.samReactionSec! + 0.5)
    expect(Object.fromEntries(sams.samMissiles.getMissiles().map(m => [m.shooterEntityId, m.targetEntityId])))
      .toEqual({ red_sam: 'player', blue_sam: 'red_pilot' })

    const guns = field()
    guns.local([1200, 0, agl(500)]).state.velocityNED = [0, 0, 0]
    guns.remote('red_pilot', [-1200, 0, agl(500)]).state.velocityNED = [0, 0, 0]
    guns.unit(ZSU234, 'RED', [0, 100, 0], 'red_gun')
    guns.unit(ZSU234, 'BLUE', [0, -100, 0], 'blue_gun')
    guns.run(8)
    expect(new Set(guns.hits().map(h => `${h.shooterId}>${h.targetId}`)))
      .toEqual(new Set(['red_gun>player', 'blue_gun>red_pilot']))
  })

  it('a site can launch at a remote pilot', () => {
    const w = field()
    w.local([-20_000, 0, agl(3000)])
    const jet = w.remote('red_pilot', [3000, 0, agl(800)])
    w.unit(SA13, 'BLUE', [0, 0, 0], 'blue_sam')
    w.run(SA13.samReactionSec! + 0.5)
    expect(w.samMissiles.getMissiles().map(m => m.targetEntityId)).toEqual(['red_pilot'])
    w.run(15)
    expect(w.hits()).toEqual([expect.objectContaining({
      shooterId: 'blue_sam', targetId: 'red_pilot', targetKind: 'AIR', weaponClass: 'SAM',
    })])
    // A remote jet takes no damage here; his own game applies the hit.
    expect(jet.damage.zones.FUSELAGE).toBe(0)
  })

  it('a SAM chasing a remote pilot is lost to the flares he drops', () => {
    const w = field()
    w.samMissiles.setRng(() => 0)
    w.local([-20_000, 0, agl(3000)])
    const jet = w.remote('red_pilot', [3000, 0, agl(800)])
    w.unit(SA13, 'BLUE', [0, 0, 0], 'blue_sam')
    w.run(SA13.samReactionSec! + 0.5)
    // He drops them late, with the missile 900 m out.
    const missile = w.samMissiles.getMissiles()[0]!
    for (let i = 0; i < 900 && Math.abs(3000 - missile.positionNED[0]) > 900; i++) w.run(DT)
    jet.applyNetworkState(playerState([3000, 0, agl(800)], {
      countermeasures: {
        flares: [{ positionNED: [3000, 250, agl(700)], velocityNED: [0, 80, 20], heatSignatureKW: 1e6, ageSec: 0 }],
        chaffClouds: [],
      },
    }))
    w.run(15)
    expect(w.decoyed).toHaveBeenCalledWith('FLARE', 'red_pilot')
    expect(w.hits()).toEqual([])
  })

  it('a SAM that falls beside a shared vehicle does not damage it', () => {
    const strike = (serverOwned: boolean) => {
      const w = field()
      w.local([6000, 0, agl(2000)])
      w.unit(SA8, 'RED', [0, 0, 0], 'red_sam')
      const truck = w.unit(URAL, 'BLUE', [30_000, 0, 0], 'truck')
      truck.serverOwned = serverOwned
      w.run(SA8.samReactionSec! + 1.5)
      expect(w.samMissiles.getMissiles()).toHaveLength(1)
      // Put the vehicle where the missile is.
      truck.state.positionNED = [...w.samMissiles.getMissiles()[0]!.positionNED]
      w.run(DT)
      return { hits: w.hits().filter(h => h.targetKind === 'GROUND'), flying: w.samMissiles.getMissiles().length }
    }
    expect(strike(false)).toMatchObject({ hits: [{ targetId: 'truck' }], flying: 0 })
    expect(strike(true)).toEqual({ hits: [], flying: 1 })
  })

  it('no unit fires on a machine that does not run the battlefield', async () => {
    const server = await startServer()
    const blue = await joinClient(server.port, 'Blue', 'f16c', 'BLUE')
    const red = await joinClient(server.port, 'Red', 'f16c', 'RED')
    blue.setMatchConfig({ ...blue.getMatchConfig(), mode: 'TDM', scenarioId: GROUND_WAR.id })
    await waitFor(() => red.getMatchConfig().scenarioId === GROUND_WAR.id, 'the scenario did not reach the guest')
    blue.startMatch()
    await waitFor(() => red.getMatchState().phase === 'LIVE', 'Ground War did not start')
    pushState(blue, [-15000, 0, -5000])
    pushState(red, [15000, 0, -5000])
    await waitFor(() => blue.isSimulator(), 'the host never got the battlefield')

    // Each pilot sits over an enemy SAM, where it would certainly shoot him.
    const overEnemySam = (game: ReturnType<typeof groundGame>, enemy: GroundTeam) => {
      const site = groundPlacements(GROUND_WAR).find(u => u.team === enemy && u.unitType === 'sa8')!
      const unit = game.manager.getGroundTargets().find(u => u.entityId === site.id)!
      const player = game.manager['player']
      const [n, e] = unit.state.positionNED
      player.state.positionNED = [n + 4000, e, -(getTerrainHeightAtNED(unit.state.positionNED) + 2500)]
      player.state.velocityNED = [-200, 0, 0]
      player.state.onGround = false
      player.state.invincible = true
    }
    const host = groundGame(blue)
    const guest = groundGame(red)
    try {
      overEnemySam(host, 'RED')
      overEnemySam(guest, 'BLUE')
      const released = [host, guest].map(game => {
        const shooters: string[] = []
        game.manager.combatEvents.on('RELEASE', e => { shooters.push(e.shooterId) })
        return shooters
      })
      const guestTicks = vi.spyOn(guest.manager.airDefence, 'tick')
      for (let i = 0; i < 900; i++) {
        host.tick()
        guest.tick()
      }
      expect(released[0]!.length).toBeGreaterThan(0)
      expect(released[1]).toEqual([])
      expect(guestTicks).not.toHaveBeenCalled()
      expect(guest.manager.airDefence.getRounds()).toHaveLength(0)
    } finally {
      host.dispose()
      guest.dispose()
    }
  })
})

describe('AirDefence choosing among enemy pilots', () => {
  it('a site takes the nearest enemy and keeps him until another is clearly closer', () => {
    expect(TARGET_SWITCH_RATIO).toBe(0.8)
    const w = field()
    const second = w.remote('second', atRange(6000, -1), 'BLUE')
    w.remote('first', atRange(4000), 'BLUE')
    w.unit(SA8, 'RED', [0, 0, 0], 'sam')
    w.run(1)
    expect(w.airDefence.getTargetId('sam')).toBe('first')

    second.state.positionNED = atRange(3500, -1)
    w.run(1)
    expect(w.airDefence.getTargetId('sam')).toBe('first')
    expect(w.airDefence.getTrackSec('sam')).toBeCloseTo(2, 5)

    second.state.positionNED = atRange(3100, -1)
    w.run(0.5)
    expect(w.airDefence.getTargetId('sam')).toBe('second')
    expect(w.airDefence.getTrackSec('sam')).toBeLessThanOrEqual(0.5)
  })

  it('changing targets restarts the reaction time', () => {
    const reaction = SA8.samReactionSec!
    const w = field()
    w.remote('first', atRange(5000), 'BLUE')
    const second = w.remote('second', atRange(8000, -1), 'BLUE')
    w.unit(SA8, 'RED', [0, 0, 0], 'sam')
    w.run(reaction - 0.5)
    expect(w.samMissiles.getMissiles()).toEqual([])

    second.state.positionNED = atRange(3000, -1)
    w.run(reaction - 0.5)
    expect(w.airDefence.getTargetId('sam')).toBe('second')
    expect(w.samMissiles.getMissiles()).toEqual([])
    w.run(1)
    expect(w.samMissiles.getMissiles().map(m => m.targetEntityId)).toEqual(['second'])
  })

  it('a target behind a ridge is dropped once its track has decayed, for one the site can see', () => {
    const reaction = SA8.samReactionSec!
    const w = field(ridge)
    const first = w.remote('first', [4000, 0, agl(2500)], 'BLUE')
    w.remote('second', [-8000, 0, agl(2500)], 'BLUE')
    w.unit(SA8, 'RED', [0, 0, 0], 'sam')
    w.airDefence.holdFire(1000)
    w.run(20)
    expect(w.airDefence.getTargetId('sam')).toBe('first')

    first.state.positionNED = [4000, 0, agl(100)]
    w.run(reaction / 2 - 0.3)
    expect(w.airDefence.getTargetId('sam')).toBe('first')
    w.run(1)
    expect(w.airDefence.getTargetId('sam')).toBe('second')
    expect(w.airDefence.getTrackSec('sam')).toBeLessThanOrEqual(1)
  })

  it('equal distances are settled the same way every time', () => {
    for (const ids of [['a_pilot', 'b_pilot'], ['b_pilot', 'a_pilot']]) {
      const w = field()
      for (const id of ids) w.remote(id, [4000, id === 'a_pilot' ? 1000 : -1000, agl(500)], 'BLUE')
      w.unit(SA8, 'RED', [0, 0, 0], 'sam')
      w.unit(ZSU234, 'RED', [0, 0, 0], 'gun')
      w.run(SA8.samReactionSec! + 1)
      expect(w.airDefence.getTargetId('sam')).toBe('a_pilot')
      expect(w.airDefence.getTargetId('gun')).toBe('a_pilot')
      expect(w.samMissiles.getMissiles().map(m => m.targetEntityId)).toEqual(['a_pilot'])
    }
  })

  it('pilots on the ground or out of the jet are left alone', () => {
    const w = field()
    const parked = w.local([1000, 0, agl(500)])
    parked.state.onGround = true
    w.remote('rolling', [1200, 0, agl(2)], 'BLUE')
    const bailed = w.remote('bailed', [1400, 0, agl(500)], 'BLUE')
    bailed.state.ejected = true
    const wreck = w.remote('wreck', [1600, 0, agl(500)], 'BLUE')
    wreck.damage.structuralFailure = true
    w.unit(SA8, 'RED', [0, 0, 0], 'sam')
    w.unit(ZSU234, 'RED', [0, 100, 0], 'gun')
    w.run(SA8.samReactionSec! + 2)
    expect(w.airDefence.getTargetId('sam')).toBeNull()
    expect(w.airDefence.getTargetId('gun')).toBeNull()
    expect(w.samMissiles.getMissiles()).toEqual([])
    expect(w.airDefence.getRounds()).toEqual([])

    // The one flying is taken, though he is farther off than all of them.
    w.remote('flying', [3000, 0, agl(500)], 'BLUE')
    const next = w.remote('next', [-6000, 0, agl(500)], 'BLUE')
    w.run(1)
    expect(w.airDefence.getTargetId('sam')).toBe('flying')
    // He leaves for the lobby: the site moves on at once.
    w.targets.splice(w.targets.findIndex(t => t.entityId === 'flying'), 1)
    w.run(0.5)
    expect(w.airDefence.getTargetId('sam')).toBe('next')
    next.state.ejected = true
    w.run(SA8.samReactionSec! + 1)
    expect(w.samMissiles.getMissiles()).toEqual([])
  })

  it('a burst aimed at one pilot can hit another enemy in its way, and passes through friends', () => {
    const w = field()
    w.local([1500, 0, agl(600)]).state.velocityNED = [0, 0, 0]
    w.unit(ZSU234, 'RED', [0, 0, 0], 'gun')
    for (let i = 0; i < 600 && w.airDefence.getRounds().length === 0; i++) w.run(DT)
    expect(w.airDefence.getTargetId('gun')).toBe('player')
    w.airDefence.holdFire(1000)
    // Put jets on the first round's path through the next tick, `alongM` from where it is now.
    const inPath = (jet: NetworkAircraft, alongM: number) => {
      const { positionNED: p, velocityNED: v } = w.airDefence.getRounds()[0]!
      const speed = Math.hypot(...v)
      jet.state.positionNED = [p[0] + v[0] / speed * alongM, p[1] + v[1] / speed * alongM, p[2] + v[2] / speed * alongM]
      jet.state.velocityNED = [0, 0, 0]
    }

    const friend = w.remote('friend', [0, 0, 0], 'RED')
    inPath(friend, 8)
    const inFlight = w.airDefence.getRounds().length
    w.run(DT)
    expect(w.hits()).toEqual([])
    expect(w.airDefence.getRounds()).toHaveLength(inFlight)

    // The farther one is listed first: the round meets the nearer one.
    const far = w.remote('far', [0, 0, 0], 'BLUE')
    const near = w.remote('near', [0, 0, 0], 'BLUE')
    inPath(far, 13)
    inPath(near, 3)
    w.run(DT)
    expect(w.hits()[0]).toMatchObject({ shooterId: 'gun', targetId: 'near', targetKind: 'AIR', weaponClass: 'AAA' })
  })

  it('more pilots do not multiply the terrain checks', () => {
    const crowd = (pilots: number) => {
      const w = field(ridge)
      w.remote('seen', [-6000, 0, agl(2500)], 'BLUE')
      // Nearer than him, but masked behind the ridge; the rest are farther off.
      for (let i = 1; i < pilots; i++) {
        w.remote(`other_${i}`, i <= 4 ? [3000 + i * 200, 0, agl(100)] : [-7000 - i * 200, 0, agl(2500)], 'BLUE')
      }
      for (let i = 0; i < 30; i++) w.unit(i % 2 ? ZSU234 : SA8, 'RED', [0, i * 10, 0], `unit_${i}`)
      w.airDefence.holdFire(1000)
      const perTick: number[] = []
      for (let i = 0; i < 600; i++) {
        vi.mocked(hasTerrainLOS).mockClear()
        w.run(DT)
        perTick.push(vi.mocked(hasTerrainLOS).mock.calls.length)
      }
      return { w, perTick }
    }
    const one = crowd(1)
    const eight = crowd(8)
    expect(Math.max(...one.perTick)).toBe(30)
    expect(eight.perTick.filter((n, i) => n > one.perTick[i]!)).toEqual([])
    expect(eight.w.airDefence.getTargetId('unit_0')).toBe('seen')
  })
})

describe('AirDefence on a fresh field', () => {
  it('units of a new match start with full magazines and no old track or fire', () => {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    player.state.positionNED = [1500, 0, -(BASE + 500)]
    player.state.velocityNED = [0, 0, 0]
    player.state.onGround = false
    player.state.invincible = true
    const manager = new EntityManager(scene, player)
    const gun = { ...ZSU234, aaa: { ...ZSU234.aaa!, magazine: 10 } }
    // Every match lists its units under the same ids.
    const spawn = () => manager.spawnGroundTarget(gun, [0, 0, -BASE], 0, 'gun').update(SPAWN_FIRE_DELAY_SEC)
    const fire = () => {
      let most = 0
      for (let i = 0; i < 1800; i++) {
        manager.update(DT, player)
        most = Math.max(most, manager.airDefence.getRounds().length)
      }
      return most
    }
    try {
      spawn()
      expect(fire()).toBe(10)
      // The magazine is empty.
      expect(fire()).toBe(0)
      expect(manager.airDefence.getTargetId('gun')).toBe('player')

      manager.clearGroundUnits()
      expect(manager.airDefence.getTargetId('gun')).toBeNull()
      expect(manager.airDefence.getTrackSec('gun')).toBe(0)
      spawn()
      expect(fire()).toBe(10)

      // Rounds in the air go with the old field.
      manager.clearGroundUnits()
      spawn()
      for (let i = 0; i < 1800 && manager.airDefence.getRounds().length === 0; i++) manager.update(DT, player)
      expect(manager.airDefence.getRounds().length).toBeGreaterThan(0)
      manager.clearGroundUnits()
      expect(manager.airDefence.getRounds()).toEqual([])
    } finally {
      manager.dispose()
      player.dispose()
    }
  })
})
