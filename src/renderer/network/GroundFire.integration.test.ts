/** Missiles and warnings of the defences one game runs, through a real server, in the other games. */
import { afterEach, expect, it, vi } from 'vitest'
import { DT, defenceGames, type Game } from '../../test/defenceGame'
import { waitFor } from '../../test/multiplayerClients'
import { FlightSession } from '../FlightSession'
import { ExplosionManager } from '../scene/ExplosionEffect'
import type { MultiplayerClient } from './MultiplayerClient'
import type { NetGroundFire, ServerMessage } from './MultiplayerTypes'

vi.mock('../ui/RespawnOverlay', () => ({
  RespawnOverlay: vi.fn(class {
    dispose = vi.fn()
  }),
}))

const { joinClient, game, groundWar, unit, onlyUnits, place, arrive, engage } = defenceGames()

afterEach(() => vi.restoreAllMocks())

/** Listen to what the warning step tells this pilot and his countermeasure program. */
function listen(pilot: Game) {
  const notified = vi.spyOn(pilot.player.cmdsProgrammer, 'notifyThreats')
  const counted = vi.fn()
  const pictured = vi.fn<(missiles: Array<{ id: string }>) => void>()
  const hud = pilot.session['hud']
  Object.assign(pilot.session, {
    hud: { ...hud, setInboundPicture: pictured },
    seenInboundMissileIds: new Set<string>(), transmit() {}, sortieStats: { onIncomingMissile: counted },
  })
  return {
    counted,
    /** Every missile id the countermeasure program was ever shown. */
    programmed: () => notified.mock.calls.flatMap(([threats]) => threats.map(t => t.id)),
    inbound: () => pictured.mock.lastCall?.[0] ?? [],
  }
}

/** The parts of the session's fixed step that matter here, in its order; nobody's jet moves. */
function step(pilot: Game): void {
  pilot.player.rwr.update(pilot.manager.getHostiles(), pilot.player.state)
  pilot.player.cmds.update(DT)
  pilot.tick()
  pilot.manager.update(DT, pilot.player)
  pilot.manager.updateMeshes()
  pilot.session['updateThreatWarnings']()
}

const stepUntil = (flying: Game[], predicate: () => boolean, message: string) => waitFor(() => {
  flying.forEach(step)
  return predicate()
}, message)

const threats = (pilot: Game, type: 'SAM' | 'MISSILE') => pilot.player.rwr.state.threats.filter(t => t.type === type)
const samMissiles = (pilot: Game) => pilot.manager['samMissiles'].getMissiles()
const replicas = (pilot: Game) => pilot.manager.remoteGroundFire.getMissiles()

it('a tracked pilot sees the site and the missile on another machine', async () => {
  const { server, host, guest } = await groundWar()
  const site = unit(host, 'RED', 'sa8')
  onlyUnits(host, site)
  place(guest, site, -6000, 2500)
  await arrive(host, guest)
  const warned = listen(guest)
  listen(host)
  // A second tick of the site's radar, short of its reaction time.
  engage(host, () => host.manager.airDefence.getTrackSec(site.entityId) > 0.5)

  await stepUntil([host, guest], () => threats(guest, 'SAM').length > 0, 'the radar site did not show')
  expect(threats(guest, 'SAM')).toEqual([expect.objectContaining({ entityId: site.entityId, priority: 3 })])
  expect(warned.inbound()).toEqual([])

  engage(host, () => samMissiles(host).length > 0)
  const priorities: number[] = []
  await stepUntil([host, guest], () => {
    priorities.push(...threats(guest, 'SAM').map(t => t.priority))
    return warned.inbound().length > 0
  }, 'the missile warning did not come')

  const id = samMissiles(host)[0]!.id
  expect(priorities).toContain(4)
  expect(warned.inbound().map(m => m.id)).toEqual([id])
  expect(threats(guest, 'MISSILE')).toEqual([expect.objectContaining({ entityId: id })])
  expect(warned.programmed()).toContain(id)
  expect(warned.counted).toHaveBeenCalledTimes(1)
  // It left from the unit that fired it.
  const [n, e] = replicas(guest)[0]!.positionNED
  expect(Math.hypot(n - site.state.positionNED[0], e - site.state.positionNED[1])).toBeLessThan(300)
  expect(server.playerCount()).toBe(2)
})

it('a bystander sees the missile without a warning', async () => {
  const { server, host, guest } = await groundWar()
  const third = await game(await joinClient(server.port, 'Wing', 'f16c', 'RED'))
  const site = unit(host, 'RED', 'sa8')
  onlyUnits(host, site)
  place(guest, site, -6000, 2500)
  place(third, site, -3000, 2000)
  await arrive(host, guest)
  const bystander = listen(third)
  listen(guest)
  listen(host)
  engage(host, () => samMissiles(host).length > 0)

  await stepUntil([host, guest, third], () => replicas(third).length > 0, 'the bystander never saw the missile')
  for (let i = 0; i < 6; i++) [host, guest, third].forEach(step)

  expect(replicas(third).map(m => m.id)).toEqual([samMissiles(host)[0]!.id])
  expect(bystander.inbound()).toEqual([])
  expect(bystander.programmed()).toEqual([])
  expect(threats(third, 'MISSILE')).toEqual([])
  expect(threats(third, 'SAM')).toEqual([])
  expect(bystander.counted).not.toHaveBeenCalled()
})

it('the running player\'s own warnings appear once', async () => {
  const { host, guest } = await groundWar()
  const site = unit(host, 'BLUE', 'sa8')
  onlyUnits(host, site)
  place(host, site, 6000, 2500)
  const warned = listen(host)
  const other = listen(guest)
  engage(host, () => samMissiles(host).length > 0)
  const id = samMissiles(host)[0]!.id

  await stepUntil([host, guest], () => replicas(guest).length > 0, 'the guest never saw the missile')
  for (let i = 0; i < 12; i++) {
    [host, guest].forEach(step)
    expect(threats(host, 'SAM').map(t => t.entityId)).toEqual([site.entityId])
    expect(threats(host, 'MISSILE').map(t => t.entityId)).toEqual([id])
    expect(warned.inbound().map(m => m.id)).toEqual([id])
  }

  expect(replicas(host)).toEqual([])
  expect(warned.counted).toHaveBeenCalledTimes(1)
  // The guest, on the site's own side, is told nothing.
  expect(other.inbound()).toEqual([])
})

/** Resolves once the server has dealt with everything this client sent before. */
function answered(client: MultiplayerClient): Promise<void> {
  const socket = client['ws']!
  const t = -Math.random()
  return new Promise(resolve => {
    function onMessage(event: MessageEvent): void {
      const message = JSON.parse(String(event.data)) as ServerMessage
      if (message.type !== 'pong' || message.t !== t) return
      socket.removeEventListener('message', onMessage)
      resolve()
    }
    socket.addEventListener('message', onMessage)
    client['send']({ type: 'ping', t })
  })
}

const frameOf = (id: string): NetGroundFire => ({
  missiles: [{
    id, shooterId: 'gt:site', positionNED: [0, 0, -3000], velocityNED: [500, 0, 0],
    targetEntityId: 'peer_2', active: true, weaponId: 'sam_radar',
  }],
  tracks: [{ unitId: 'gt:site', targetId: 'peer_2', engaging: false }],
})

it('ground fire from anyone but the running player is ignored', async () => {
  const { server, host, guest } = await groundWar()
  const third = await joinClient(server.port, 'Wing', 'f16c', 'RED')
  const heard: string[] = []
  third['ws']!.addEventListener('message', event => {
    const message = JSON.parse(String(event.data)) as ServerMessage
    if (message.type === 'ground-fire') heard.push(message.missiles[0]!.id)
  })
  const epoch = host.client.getSimEpoch()

  guest.client['send']({ type: 'ground-fire', epoch, ...frameOf('from_the_guest') })
  await answered(guest.client)
  host.client['send']({ type: 'ground-fire', epoch: epoch - 1, ...frameOf('from_before_the_handover') })
  // A number too large to be finite.
  host.client['ws']!.send(JSON.stringify({ type: 'ground-fire', epoch, ...frameOf('not_finite') })
    .replace('-3000', '1e999'))
  const tooMany = frameOf('too_many')
  tooMany.missiles = Array.from({ length: 33 }, () => tooMany.missiles[0]!)
  host.client['send']({ type: 'ground-fire', epoch, ...tooMany })
  await answered(host.client)

  host.client.sendGroundFire(frameOf('from_the_running_player'))
  await waitFor(() => heard.includes('from_the_running_player'), 'the running player was not relayed')
  expect(heard).toEqual(['from_the_running_player'])
})

it('rounding changes the message and not the missile', async () => {
  const { host, guest } = await groundWar()
  const site = unit(host, 'RED', 'sa8')
  onlyUnits(host, site)
  place(guest, site, -6000, 2500)
  await arrive(host, guest)
  let steps = 0
  engage(host, () => samMissiles(host).length > 0 && ++steps > 30)
  const missile = samMissiles(host)[0]!
  const exact = { positionNED: [...missile.positionNED], velocityNED: [...missile.velocityNED] }
  const tenths = (v: number[]) => v.map(x => Math.round(x * 10) / 10)
  guest.client.consumeGroundFire()

  host.session['publishAI'](1)
  let frame: NetGroundFire | null = null
  await waitFor(() => (frame ??= guest.client.consumeGroundFire()) !== null, 'no ground fire arrived')

  expect(frame!.missiles[0]).toMatchObject({
    positionNED: tenths(exact.positionNED), velocityNED: tenths(exact.velocityNED),
  })
  expect(frame!.missiles[0]!.positionNED).not.toEqual(exact.positionNED)
  expect(missile.positionNED).toEqual(exact.positionNED)
  expect(missile.velocityNED).toEqual(exact.velocityNED)
})

it('a remote pilot\'s flares can defeat the missile', async () => {
  const { host, guest } = await groundWar()
  const site = unit(host, 'RED', 'sa13')
  onlyUnits(host, site)
  place(guest, site, -3000, 800)
  await arrive(host, guest)
  const warned = listen(guest)
  listen(host)
  const decoyed = vi.fn()
  host.manager.onAIMissileDecoyed = decoyed
  host.manager['samMissiles'].setRng(() => 0)
  // Dropped late, with the missile about 900 m out.
  const [north, east, down] = guest.player.state.positionNED
  const range = () => Math.min(...samMissiles(host).map(m => Math.hypot(m.positionNED[0] - north, m.positionNED[1] - east)))
  const hits = engage(host, () => range() < 900)
  await stepUntil([host, guest], () => warned.inbound().length > 0, 'the missile warning did not come')

  guest.player.cmds.dispenseFlare([north, east + 250, down + 100], [0, 80, 20])
  const off = host.manager.combatEvents.on('HIT', e => { hits.push(e as typeof hits[number]) })
  await stepUntil([host, guest], () => decoyed.mock.calls.length > 0, 'the flare did not take the missile')
  // It goes by the jet; a missile is called inbound until it is 200 m clear.
  hits.push(...engage(host, () => range() < 200))
  hits.push(...engage(host, () => range() > 300))
  await stepUntil([host, guest], () => warned.inbound().length === 0, 'the warning did not end')
  for (let i = 0; i < 60; i++) [host, guest].forEach(step)
  off()

  expect(decoyed).toHaveBeenCalledWith('FLARE', guest.client.getLocalPlayerId())
  expect(hits).toEqual([])
  expect(warned.inbound()).toEqual([])
  expect(threats(guest, 'MISSILE')).toEqual([])
})

/** A RED host runs the battlefield, a BLUE guest is under fire and a RED wingman watches. */
async function underFire() {
  const { server, host, guest } = await groundWar()
  const third = await game(await joinClient(server.port, 'Wing', 'f16c', 'RED'))
  const site = unit(host, 'RED', 'sa8')
  onlyUnits(host, site)
  place(guest, site, -6000, 2500)
  place(third, site, -3000, 2000)
  await arrive(host, guest)
  for (const pilot of [host, guest, third]) listen(pilot)
  engage(host, () => samMissiles(host).length > 0)
  await stepUntil([host, guest, third], () => [guest, third].every(p => replicas(p).length > 0),
    'the others never saw the missile')
  return { server, host, guest, third }
}

it('a change of owner takes the copies with it', async () => {
  const { host, guest, third } = await underFire()
  // Frames the others have not yet taken in when the role moves.
  for (let i = 0; i < 6; i++) step(host)
  const bursts = vi.spyOn(ExplosionManager.prototype, 'spawn')

  host.client.returnToLobby()
  await waitFor(() => guest.client.isSimulator() && third.client.getSimEpoch() === guest.client.getSimEpoch(),
    'the battlefield did not change hands')
  step(guest)
  step(third)

  expect(replicas(guest)).toEqual([])
  expect(replicas(third)).toEqual([])
  expect(threats(guest, 'MISSILE')).toEqual([])
  expect(bursts).not.toHaveBeenCalled()
})

it('a new match, the end of the sortie and a lost link take the copies with them', async () => {
  const { server, guest, third } = await underFire()
  const held = replicas(guest)[0]!

  guest.manager.clearGroundUnits()
  expect(replicas(guest)).toEqual([])

  guest.manager.remoteGroundFire.apply({
    missiles: [{ ...frameOf(held.id).missiles[0]!, targetEntityId: held.targetEntityId }], tracks: [],
  }, id => id)
  guest.leaveCockpit()
  expect(replicas(guest)).toEqual([])

  // The harness leaves the session deaf to the link; give it back its ears.
  FlightSession.prototype['watchForDisconnect'].call(third.session)
  await server.close()
  await waitFor(() => !third.client.isConnected(), 'the link never dropped')
  expect(replicas(third)).toEqual([])
})
