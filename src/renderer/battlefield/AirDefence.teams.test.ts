/**
 * Air defences with pilots on both sides: every unit engages enemy pilots only,
 * whoever they are, and only one machine runs them.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { AirDefence, type AirTarget } from './AirDefence'
import { PlayerAircraft } from '../entities/PlayerAircraft'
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
import type { HeightAt } from './TerrainLOS'

const { startServer, joinClient } = multiplayerClients()

const DT = 1 / 60
const BASE = getTerrainHeightAtNED([0, 0, 0])
const flat: HeightAt = () => BASE
const agl = (h: number): number => -(BASE + h)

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
