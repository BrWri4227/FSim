/** Missiles, gun rounds and warnings of the defences one game runs, through a real server, in the other games. */
import { afterEach, expect, it, vi } from 'vitest'
import { DT, defenceGames, type Game } from '../../test/defenceGame'
import { waitFor } from '../../test/multiplayerClients'
import { FlightSession } from '../FlightSession'
import { ExplosionManager } from '../scene/ExplosionEffect'
import { setNearMissListener, type NearMissEvent } from '../weapons/NearMiss'
import { isValidGroundFire } from '../../shared/network/validation'
import type { MultiplayerClient } from './MultiplayerClient'
import type { NetGroundFire, ServerMessage } from './MultiplayerTypes'

vi.mock('../ui/RespawnOverlay', () => ({
  RespawnOverlay: vi.fn(class {
    dispose = vi.fn()
  }),
}))

const { joinClient, game, groundWar, unit, onlyUnits, place, arrive, engage } = defenceGames()

afterEach(() => {
  vi.restoreAllMocks()
  setNearMissListener(null)
})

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
  bursts: [],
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

/** The harness leaves the session deaf to the link; give it back its ears. The debrief that follows is SessionEnd's to test. */
function hearTheLink({ session }: Game): void {
  Object.assign(session, { finishMission() {} })
  FlightSession.prototype['watchForDisconnect'].call(session)
}

it('a new match, the end of the sortie and a lost link take the copies with them', async () => {
  const { server, guest, third } = await underFire()
  const held = replicas(guest)[0]!

  guest.manager.clearGroundUnits()
  expect(replicas(guest)).toEqual([])

  guest.manager.remoteGroundFire.apply({
    missiles: [{ ...frameOf(held.id).missiles[0]!, targetEntityId: held.targetEntityId }], tracks: [], bursts: [],
  }, id => id)
  guest.leaveCockpit()
  expect(replicas(guest)).toEqual([])

  hearTheLink(third)
  await server.close()
  await waitFor(() => !third.client.isConnected(), 'the link never dropped')
  expect(replicas(third)).toEqual([])
})

const drawn = (pilot: Game) => pilot.manager.remoteGroundFire.getRounds()

/**
 * A RED towed gun and a BLUE guest 800 m from it, with a RED wingman well clear.
 * The gun has no radar, so its frames carry bursts and nothing else, and the
 * running machine aims it without error.
 */
async function underGunfire() {
  const { server, host, guest } = await groundWar()
  const third = await game(await joinClient(server.port, 'Wing', 'f16c', 'RED'))
  const gun = unit(host, 'RED', 'zu232')
  onlyUnits(host, gun)
  place(guest, gun, -700, 400)
  place(third, gun, 3000, 800)
  await arrive(host, guest)
  for (const pilot of [host, guest, third]) listen(pilot)
  Object.assign(host.manager.airDefence, { rng: () => 0.25 })
  return { server, host, guest, third, gun }
}

/** One step of a game with its own ears on: the listener is one to a machine. */
function hearingStep(pilot: Game, heard: NearMissEvent[]): void {
  setNearMissListener({ position: () => pilot.player.state.positionNED, onNearMiss: e => { heard.push(e) } })
  step(pilot)
  setNearMissListener(null)
}

const direction = (v: number[]) => v.map(x => x / Math.hypot(...v))

it('gun bursts are drawn on every machine and hurt nobody by themselves', async () => {
  const { host, guest, third, gun } = await underGunfire()
  // Without the combat batch only the drawing is left to hurt him.
  vi.spyOn(host.client, 'sendCombatBatch').mockImplementation(() => {})
  const hurt = vi.spyOn(guest.player, 'applyIncomingHit')
  const hits = vi.fn()
  for (const pilot of [guest, third]) pilot.manager.combatEvents.on('HIT', hits)
  engage(host, () => host.manager.airDefence.getRounds().length > 0)
  const aim = direction(host.manager.airDefence.getRounds()[0]!.velocityNED)

  await stepUntil([host, guest, third], () => [guest, third].every(p => drawn(p).length > 0),
    'the others never saw the gun fire')

  const [n, e, down] = gun.state.positionNED
  for (const pilot of [guest, third]) {
    for (const round of drawn(pilot)) {
      const from = [round.positionNED[0] - n, round.positionNED[1] - e, round.positionNED[2] - (down - 3)]
      const along = direction(round.velocityNED)
      // It has come from that gun, going the same way as the real ones.
      expect(Math.hypot(...direction(from).map((x, i) => x - along[i]!))).toBeLessThan(0.05)
      expect(Math.hypot(...along.map((x, i) => x - aim[i]!))).toBeLessThan(0.05)
    }
    expect(drawn(pilot).map(r => r.tracer)).toEqual(drawn(pilot).map((_, i) => i % 3 === 0))
  }

  const passed: NearMissEvent[] = []
  await waitFor(() => {
    step(host)
    hearingStep(guest, passed)
    return passed.some(event => event.distanceM < 5)
  }, 'no drawn round reached the guest')
  expect(hurt).not.toHaveBeenCalled()
  expect(hits).not.toHaveBeenCalled()
  expect(replicas(guest)).toEqual([])
})

it('a pilot hears rounds that pass close to him', async () => {
  const { host, guest, third } = await underGunfire()
  const byTarget: NearMissEvent[] = []
  const byBystander: NearMissEvent[] = []
  engage(host, () => host.manager.airDefence.getRounds().length > 0)

  await waitFor(() => {
    step(host)
    hearingStep(guest, byTarget)
    hearingStep(third, byBystander)
    return byTarget.length > 0 && drawn(third).length > 0
  }, 'the guest heard nothing')

  expect(byTarget.every(event => event.kind === 'round' && event.distanceM <= 22)).toBe(true)
  expect(byBystander).toEqual([])
})

it('a change of owner, a new match and a lost link take the drawn rounds with them', async () => {
  const { server, host, guest, third } = await underGunfire()
  engage(host, () => host.manager.airDefence.getRounds().length > 0)
  await stepUntil([host, guest, third], () => [guest, third].every(p => drawn(p).length > 0),
    'the others never saw the gun fire')

  guest.manager.clearGroundUnits()
  expect(drawn(guest)).toEqual([])

  host.client.returnToLobby()
  await waitFor(() => guest.client.isSimulator() && third.client.getSimEpoch() === guest.client.getSimEpoch(),
    'the battlefield did not change hands')
  step(third)
  expect(drawn(third)).toEqual([])

  third.manager.remoteGroundFire.apply(
    { missiles: [], tracks: [], bursts: [{ unitId: unit(third, 'RED', 'zu232').entityId, direction: [0, 0, -1], rounds: 3 }] },
    id => id,
  )
  expect(drawn(third)).toHaveLength(3)
  hearTheLink(third)
  await server.close()
  await waitFor(() => !third.client.isConnected(), 'the link never dropped')
  expect(drawn(third)).toEqual([])
})

it('bursts of frames that arrive together are all kept', async () => {
  const { host, guest } = await groundWar()
  const frame = (rounds: number): NetGroundFire =>
    ({ missiles: [], tracks: [], bursts: [{ unitId: 'gt:gun', direction: [0, 0, -1], rounds }] })
  guest.client.consumeGroundFire()

  host.client.sendGroundFire(frame(2))
  host.client.sendGroundFire(frame(3))
  host.client.sendGroundFire({ missiles: [], tracks: [], bursts: [] })
  await answered(host.client)
  await answered(guest.client)

  expect(guest.client.consumeGroundFire()!.bursts.map(b => b.rounds)).toEqual([2, 3])
  expect(guest.client.consumeGroundFire()).toBeNull()
})

it('bursts not yet sent go with the rounds in the air', async () => {
  const { host, guest } = await groundWar()
  const gun = unit(host, 'RED', 'zu232')
  onlyUnits(host, gun)
  place(guest, gun, -700, 400)
  await arrive(host, guest)
  const fire = () => engage(host, () => host.manager.airDefence.getRounds().length > 0)

  fire()
  expect(host.manager.takeGroundFire().bursts).toEqual([
    { unitId: gun.entityId, direction: expect.any(Array), rounds: host.manager.airDefence.getRounds().length },
  ])
  expect(host.manager.takeGroundFire().bursts).toEqual([])

  host.manager.airDefence.clearInFlight()
  fire()
  host.manager.airDefence.clearInFlight()
  expect(host.manager.takeGroundFire().bursts).toEqual([])
  fire()
  host.manager.airDefence.reset()
  expect(host.manager.takeGroundFire().bursts).toEqual([])
})

it('a frame with more than the limits is cut and not refused', async () => {
  const { host } = await groundWar()
  const site = unit(host, 'RED', 'sa8')
  const at: [number, number, number] = [0, 0, -3000]
  for (let i = 0; i < 40; i++) {
    host.manager.airDefence['launchSam'](site, 'peer', { positionNED: at, velocityNED: [0, 0, 0] } as never)
  }
  const many = <T>(entry: T) => Array.from({ length: 70 }, () => entry)
  vi.spyOn(host.manager.airDefence, 'takeTracks').mockReturnValue(many({ unitId: 'u', targetId: 'peer', engaging: false }))
  vi.spyOn(host.manager.airDefence, 'takeBursts').mockReturnValue(many({ unitId: 'u', direction: [0, 0, -1], rounds: 1 }))

  const frame = host.manager.takeGroundFire()

  expect([frame.missiles.length, frame.tracks.length, frame.bursts.length]).toEqual([32, 64, 64])
  expect(isValidGroundFire(frame)).toBe(true)
})
