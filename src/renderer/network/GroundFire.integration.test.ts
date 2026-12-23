/** Missiles and warnings of the defences one game runs, through a real server, in the other games. */
import { afterEach, expect, it, vi } from 'vitest'
import { DT, defenceGames, type Game } from '../../test/defenceGame'
import { waitFor } from '../../test/multiplayerClients'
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
