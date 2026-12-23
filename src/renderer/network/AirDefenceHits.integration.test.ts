/** A ground unit's hit, from the game that runs the battlefield through a real server to the pilot it struck. */
import { Scene } from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { DT, defenceGames, type Game, type Hit } from '../../test/defenceGame'
import { MAX_HIT_SEVERITY } from '../../shared/network/validation'
import { F16C } from '../data/aircraft/f16c'
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { NetworkAircraft } from '../entities/NetworkAircraft'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { isAirframeLost } from '../types/damage'
import { MissileSystem } from '../weapons/MissileSystem'
import type { AirHit } from './MultiplayerTypes'

vi.mock('../ui/RespawnOverlay', () => ({
  RespawnOverlay: vi.fn(class {
    dispose = vi.fn()
  }),
}))

const { game, groundWar, unit, onlyUnits, place, arrive, engage, sendBatches, tickUntil } = defenceGames()

/** What a jet looks like after taking these hits as the one flying on the defences' own machine does. */
function damageFrom(hits: Hit[]) {
  const jet = new PlayerAircraft(F16C, [], new Scene(), true, false)
  for (const hit of hits) {
    jet.applyIncomingHit(hit.zone!, hit.damage)
    for (const [zone, severity] of hit.extraHits ?? []) {
      if (isAirframeLost(jet.damage)) break
      jet.applyIncomingHit(zone, severity, false)
    }
  }
  const { zones, wingLeftLost, wingRightLost, tailLost } = jet.damage
  jet.dispose()
  return { zones, wingLeftLost, wingRightLost, tailLost }
}

const inbound = (pilot: Game) => vi.spyOn(pilot.session as unknown as {
  applyInboundAirHit(hit: AirHit): void
}, 'applyInboundAirHit')

it('a SAM fired on one machine hurts the pilot on another', async () => {
  const { host, guest } = await groundWar()
  const site = unit(host, 'RED', 'sa8')
  const guestId = guest.client.getLocalPlayerId()!
  // Inside the SA-8's reach and outside every other unit's.
  place(guest, site, -6000, 2500)
  await arrive(host, guest)
  const received = inbound(guest)
  const aimedAt = new Set<string>()

  const hits = engage(host, sofar => {
    for (const m of host.manager['samMissiles'].getMissiles()) aimedAt.add(m.targetEntityId)
    return sofar.length > 0
  })
  expect(hits).toEqual([expect.objectContaining({ shooterId: site.entityId, targetId: guestId, weaponClass: 'SAM' })])
  expect([...aimedAt]).toEqual([guestId])
  sendBatches(host)
  await tickUntil([guest], () => received.mock.calls.length > 0, 'the hit did not reach the guest')

  expect(received.mock.calls[0]![0]).toMatchObject({ sourceId: site.entityId, targetId: guestId, weapon: 'SAM' })
  expect(guest.player.damage).toMatchObject(damageFrom(hits))
  expect(guest.manager.getKillCredit(guest.player.entityId)).toEqual({ killerId: site.entityId, weaponClass: 'SAM' })
  expect(host.player.damage).toMatchObject(damageFrom([]))
})

it('a flak burst hurts a remote pilot like a local one', async () => {
  const { host, guest } = await groundWar()
  const gun = unit(host, 'RED', 'zsu234')
  onlyUnits(host, gun)
  place(guest, gun, -1500, 600)
  await arrive(host, guest)
  const received = inbound(guest)

  const hits = engage(host, sofar => sofar.length >= 5)
  expect(hits.length).toBeGreaterThanOrEqual(5)
  expect(new Set(hits.map(h => h.weaponClass))).toEqual(new Set(['AAA']))
  sendBatches(host)
  const rounds = () => received.mock.calls.flatMap(([hit]) => hit.parts).reduce((sum, [, , n]) => sum + n, 0)
  await tickUntil([guest], () => rounds() === hits.length, 'the burst did not reach the guest')

  // One entry for the burst, not a message a round.
  expect(received.mock.calls.map(([hit]) => [hit.sourceId, hit.weapon])).toEqual([[gun.entityId, 'AAA']])
  expect(guest.player.damage).toMatchObject(damageFrom(hits))
})

/** Every severity one SAM deals when it bursts on the jet itself, from the game's own warhead code. */
function deadCentre(missileId: string): number[] {
  const scene = new Scene()
  const target = new NetworkAircraft(F16C, scene, 'target')
  const launcher = new NetworkAircraft(F16C, scene, 'launcher')
  const missiles = new MissileSystem(scene)
  const severities: number[] = []
  missiles.setCombatEventSink(e => {
    if (e.kind === 'HIT') severities.push(e.damage, ...(e.extraHits ?? []).map(([, severity]) => severity))
  })
  missiles.launch(missileId, launcher.state, 'target', 'site', target.state.positionNED, [0, 0, 0])
  const missile = missiles.getMissiles()[0]!
  missile.positionNED = [...target.state.positionNED]
  missile.velocityNED = [-1000, 0, 0]
  missile.ageSec = 2
  missile.burnActive = false
  missiles.update(1 / 60, launcher.state, [target], undefined, () => target.state)
  missiles.dispose()
  target.dispose()
  launcher.dispose()
  return severities
}

it('no ground weapon in the catalog exceeds its accepted severity', () => {
  const specs = Object.values(GROUND_TARGET_SPECS)
  const rounds = specs.flatMap(spec => spec.aaa ? [spec.aaa.roundSeverity] : [])
  expect(Math.max(...rounds)).toBe(MAX_HIT_SEVERITY.AAA)
  const blasts = [...new Set(specs.flatMap(spec => spec.samMissileId ?? []))].flatMap(deadCentre)
  expect(Math.max(...blasts)).toBeCloseTo(MAX_HIT_SEVERITY.SAM)
  for (const severity of blasts) expect(severity).toBeLessThanOrEqual(MAX_HIT_SEVERITY.SAM)
})

/** The guest goes down, as his own session reports it; the respawn itself is not waited for. */
function goDown(pilot: Game): void {
  pilot.session['beginRespawn']('killed')
  clearTimeout(pilot.session['respawnTimer']!)
}

/** The host, as a pilot, hits the guest's jet, and the guest's game takes it. */
async function hitByHost(host: Game, guest: Game, zone: 'FUSELAGE' | 'WING_LEFT', severity: number) {
  const received = inbound(guest)
  host.session['creditAndReplicateLocalHit'](guest.client.getLocalPlayerId()!, zone, severity, 'MISSILE')
  sendBatches(host)
  await tickUntil([guest], () => received.mock.calls.length > 0, 'the pilot\'s hit did not arrive')
  received.mockClear()
  return received
}

it('a jet lost to a SAM is a loss and nothing else', async () => {
  const { host, guest } = await groundWar()
  const [hostId, guestId] = [host, guest].map(pilot => pilot.client.getLocalPlayerId()!)
  const site = unit(host, 'RED', 'sa8')
  place(guest, site, -6000, 2500)
  await arrive(host, guest)
  // Badly holed, but flying: the SAM finishes it.
  const received = await hitByHost(host, guest, 'FUSELAGE', 0.8)
  expect(isAirframeLost(guest.player.damage)).toBe(false)

  engage(host, hits => hits.length > 0)
  sendBatches(host)
  await tickUntil([guest], () => received.mock.calls.length > 0, 'the SAM hit did not arrive')
  expect(isAirframeLost(guest.player.damage)).toBe(true)
  goDown(guest)

  await tickUntil([], () => host.client.getScore(guestId!).deaths === 1, 'the loss was not counted')
  expect(host.client.getScore(hostId!).kills).toBe(0)
  expect(host.client.getMatchState().teamScores).toEqual({ BLUE: 0, RED: 0 })
})

it('a crippled jet still counts for the pilot after ground fire', async () => {
  const { host, guest } = await groundWar()
  const hostId = host.client.getLocalPlayerId()!
  const gun = unit(host, 'RED', 'zsu234')
  onlyUnits(host, gun)
  place(guest, gun, -1500, 600)
  await arrive(host, guest)
  const received = await hitByHost(host, guest, 'WING_LEFT', 1)

  engage(host, hits => hits.length > 0)
  sendBatches(host)
  await tickUntil([guest], () => received.mock.calls.length > 0, 'the flak did not arrive')
  goDown(guest)

  await tickUntil([], () => host.client.getMatchState().teamScores.RED === 3, 'the kill scored nothing')
  expect(host.client.getScore(hostId).kills).toBe(1)
})

it('a hit on the running player is applied once', async () => {
  const { host, guest } = await groundWar()
  const gun = unit(host, 'BLUE', 'zsu234')
  onlyUnits(host, gun)
  place(host, gun, 1500, 600)
  const sent = vi.spyOn(host.client, 'sendCombatBatch')
  const received = inbound(host)

  const hits = engage(host, sofar => sofar.length >= 1)
  expect(hits[0]).toMatchObject({ targetId: LOCAL_PLAYER_SOURCE_ID, weaponClass: 'AAA' })
  sendBatches(host)
  await tickUntil([host, guest], () => guest.client.getRemoteSnapshots()[0]?.state !== null, 'no state from the host')

  expect(sent).not.toHaveBeenCalled()
  expect(received).not.toHaveBeenCalled()
  expect(host.player.damage).toMatchObject(damageFrom(hits))
})
