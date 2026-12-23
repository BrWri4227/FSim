/** A ground unit's hit, from the game that runs the battlefield through a real server to the pilot it struck. */
import { Scene } from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { coopGame } from '../../test/coopGame'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import { MAX_HIT_SEVERITY } from '../../shared/network/validation'
import type { CombatEvent } from '../combat/CombatEvents'
import { F16C } from '../data/aircraft/f16c'
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { NetworkAircraft } from '../entities/NetworkAircraft'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { isAirframeLost } from '../types/damage'
import { MissileSystem } from '../weapons/MissileSystem'
import type { MultiplayerClient } from './MultiplayerClient'
import type { AirHit, Team } from './MultiplayerTypes'

vi.mock('../ui/RespawnOverlay', () => ({
  RespawnOverlay: vi.fn(class {
    dispose = vi.fn()
  }),
}))

const { startServer, joinClient } = multiplayerClients()
const UNITS = groundPlacements(GROUND_WAR)
const DT = 1 / 60

type Game = Awaited<ReturnType<typeof coopGame>>
type Hit = Extract<CombatEvent, { kind: 'HIT' }>

const games: Game[] = []

afterEach(() => {
  for (const pilot of games.splice(0)) pilot.dispose()
})

async function game(client: MultiplayerClient): Promise<Game> {
  const pilot = await coopGame(client)
  // What the session's constructor does.
  Object.assign(pilot.session, { combatEvents: pilot.manager.combatEvents })
  pilot.session['wireHitReports']()
  games.push(pilot)
  return pilot
}

const tickUntil = (flying: Game[], predicate: () => boolean, message: string) => waitFor(() => {
  for (const pilot of flying) {
    pilot.tick()
    // A remote jet moves as it is drawn.
    pilot.manager.updateMeshes()
  }
  return predicate()
}, message)

/** A live Ground War. The RED pilot flies first, so his machine runs the air defences. */
async function groundWar() {
  const server = await startServer()
  const red = await joinClient(server.port, 'Host', 'f16c', 'RED')
  const blue = await joinClient(server.port, 'Guest', 'f16c', 'BLUE')
  red.setMatchConfig({ ...red.getMatchConfig(), mode: 'TDM', scenarioId: GROUND_WAR.id, scoreLimit: 500 })
  await waitFor(() => blue.getMatchConfig().scoreLimit === 500, 'the rules did not reach the guest')
  red.startMatch()
  await waitFor(() => [red, blue].every(c => c.getMatchState().phase === 'LIVE'), 'Ground War did not start')
  const host = await game(red)
  await tickUntil([host], () => red.isSimulator(), 'the host never got the battlefield')
  const guest = await game(blue)
  return { server, host, guest }
}

/** The unit of this side and type, as this game has it. */
function unit(pilot: Game, side: Team, unitType: string) {
  const { id } = UNITS.find(u => u.team === side && u.unitType === unitType)!
  return pilot.manager.getGroundTargets().find(u => u.entityId === id)!
}

/** Leave the pilot's game only these units, so that no other joins the fight. */
function onlyUnits(pilot: Game, ...keep: ReturnType<typeof unit>[]): void {
  const all = pilot.manager['groundTargets']
  all.splice(0, all.length, ...keep)
}

/** Hold a jet in the air, this far north of a unit and above its ground. */
function place(pilot: Game, site: ReturnType<typeof unit>, northM: number, aglM: number): void {
  const [n, e] = site.state.positionNED
  const state = pilot.player.state
  state.positionNED = [n + northM, e, -(getTerrainHeightAtNED(site.state.positionNED) + aglM)]
  state.velocityNED = [0, 0, 0]
  state.attitudeQuat = [1, 0, 0, 0]
  state.onGround = false
}

/** Until the host's game shows the guest where he now is. */
async function arrive(host: Game, guest: Game): Promise<void> {
  const id = guest.client.getLocalPlayerId()!
  const [n, e] = guest.player.state.positionNED
  await tickUntil([host, guest], () => {
    const shown = host.manager.getAllAircraft().find(a => a.entityId === id)?.state.positionNED
    return shown !== undefined && Math.hypot(shown[0] - n, shown[1] - e) < 1
  }, 'the guest did not arrive in the host\'s game')
}

/** Run the battlefield, with no network traffic, until `done` or the time is up; every hit on a pilot. */
function engage(host: Game, done: (hits: Hit[]) => boolean, seconds = 60): Hit[] {
  const hits: Hit[] = []
  const off = host.manager.combatEvents.on('HIT', e => { if (e.targetKind === 'AIR') hits.push(e) })
  for (let step = 0; step < seconds / DT && !done(hits); step++) host.manager.update(DT, host.player)
  off()
  return hits
}

/** Long enough for the combat batch to leave. */
function sendBatches(host: Game): void {
  for (let step = 0; step < 12; step++) host.session['syncSessionEvents'](DT)
}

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
