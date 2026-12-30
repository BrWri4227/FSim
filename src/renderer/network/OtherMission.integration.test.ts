/** A flight that outlives its match, or never belonged to one: real clients, server and session sync. */
import { expect, it, vi } from 'vitest'
import { defenceGames, type Game } from '../../test/defenceGame'
import { waitFor } from '../../test/multiplayerClients'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import type { MultiplayerClient } from './MultiplayerClient'

const field = defenceGames()
const SITE = groundPlacements(GROUND_WAR).find(u => u.team === 'RED' && u.unitType === 'sa8')!.id

async function pair() {
  const server = await field.startServer()
  const host = await field.joinClient(server.port, 'Host', 'f16c', 'BLUE')
  const guest = await field.joinClient(server.port, 'Guest', 'f16c', 'RED')
  return { host, guest }
}

async function setScenario(host: MultiplayerClient, guest: MultiplayerClient, scenarioId: string): Promise<void> {
  host.setMatchConfig({ ...host.getMatchConfig(), mode: 'TDM', scenarioId })
  await waitFor(() => [host, guest].every(c => c.getMatchConfig().scenarioId === scenarioId), 'the scenario did not reach everyone')
}

async function start(host: MultiplayerClient, guest: MultiplayerClient): Promise<void> {
  host.startMatch()
  await waitFor(() => [host, guest].every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
}

/** Let the end of the sortie tear the flight down, as the app does. */
function endsInLobby(pilot: Game) {
  const onComplete = vi.fn(() => pilot.leaveCockpit())
  Object.assign(pilot.session, {
    onComplete, simTimeSec: 0, landingRecord: { goArounds: 0, last: null }, nav: { distance: 0 },
    sortieStats: { finalize: () => ({}) }, exitPodControl() {}, endTasking() {},
    replay: { mark() {}, recording: () => null, landing: null, snapshot: () => null, marks: () => [], weapons: { shots: () => ({ paths: [], hits: [] }) } },
  })
  return onComplete
}

it('a flight from another mission leaves the battlefield to the new match', async () => {
  const { host, guest } = await pair()
  await setScenario(host, guest, 'dogfight')
  const left = await field.game(guest)
  await field.tickUntil([left], () => guest.isSimulator(), 'the guest never got the battlefield')
  const onComplete = endsInLobby(left)

  await setScenario(host, guest, GROUND_WAR.id)
  expect(left.session['leaveOtherMission']()).toBe(false)
  await start(host, guest)
  left.session['tick'](1 / 60)
  expect(onComplete).toHaveBeenCalledOnce()

  const flying = await field.game(host)
  Object.assign(flying.session, { transmit() {}, confirmKill() {} })
  await field.tickUntil([flying], () => host.isSimulator(), 'the host never got the battlefield')
  expect(flying.session['leaveOtherMission']()).toBe(false)
  host.sendCombatBatch({ ground: [{ targetId: SITE, kind: 'BOMB', raw: 150, rounds: 1 }] })
  await field.tickUntil([flying], () => flying.manager.getGroundTargets().find(u => u.entityId === SITE)!.state.destroyed,
    'the unit could not be destroyed')
})

it('air defences are quiet outside a live match', async () => {
  const { host, guest } = await pair()
  await setScenario(host, guest, GROUND_WAR.id)
  const pilot = await field.game(host)
  await field.tickUntil([pilot], () => host.isSimulator(), 'the host never got the battlefield')
  field.place(pilot, field.unit(pilot, 'RED', 'sa8'), -3000, 1500)
  expect(field.engage(pilot, hits => hits.length > 0, 20)).toEqual([])

  await start(host, guest)
  pilot.tick()
  // The new match has a fresh field.
  field.place(pilot, field.unit(pilot, 'RED', 'sa8'), -3000, 1500)
  expect(field.engage(pilot, hits => hits.length > 0).length).toBeGreaterThan(0)
})

it('gun fire from the time in the lobby is not drawn at the next launch', async () => {
  const { host, guest } = await pair()
  await setScenario(host, guest, GROUND_WAR.id)
  await start(host, guest)
  const pilot = await field.game(host)
  await field.tickUntil([pilot], () => host.isSimulator(), 'the host never got the battlefield')
  const gun = field.unit(pilot, 'RED', 'zsu234').entityId
  host.sendGroundFire({ missiles: [], tracks: [], bursts: [{ unitId: gun, direction: [1, 0, 0], rounds: 20 }] })
  await waitFor(() => guest['inboundGroundFire'] !== null, 'the fire did not arrive')

  const late = await field.game(guest)
  late.tick()
  expect(late.manager.remoteGroundFire.getRounds()).toEqual([])
})

it('a launch is told though a later frame arrives with it', async () => {
  const { host, guest } = await pair()
  await setScenario(host, guest, GROUND_WAR.id)
  await start(host, guest)
  const pilot = await field.game(host)
  await field.tickUntil([pilot], () => host.isSimulator(), 'the host never got the battlefield')
  const track = { unitId: SITE, targetId: guest.getLocalPlayerId()! }
  const burst = { unitId: SITE, direction: [1, 0, 0] as [number, number, number], rounds: 1 }
  host.sendGroundFire({ missiles: [], tracks: [{ ...track, engaging: true }], bursts: [burst] })
  host.sendGroundFire({ missiles: [], tracks: [{ ...track, engaging: false }], bursts: [burst] })
  await waitFor(() => guest['inboundGroundFire']?.bursts.length === 2, 'both frames did not arrive')
  expect(guest.consumeGroundFire()!.tracks).toEqual([{ ...track, engaging: true }])
})
