/** Two Hornets on one ship: real clients, server and session sync. */
import { afterEach, expect, it } from 'vitest'
import type { Game } from '../../test/defenceGame'
import { coopGame } from '../../test/coopGame'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import { FA18C } from '../data/aircraft/fa18c'
import { FA18E } from '../data/aircraft/fa18e'
import { neutralControls } from '../input/neutralControls'
import { CARRIER, CATAPULTS, overDeck } from '../scene/Carrier'
import { catapultInReach, deckInUse, noseGearM } from '../physics/CarrierOps'

const { startServer, joinClient } = multiplayerClients()
const games: Game[] = []
afterEach(() => { for (const g of games.splice(0)) g.dispose() })

const DT = 1 / 60
/** Fly one tick of a game as the session does. */
function fly(g: Game, input: Parameters<typeof neutralControls>[0] = {}): void {
  g.player.deckInUse = deckInUse(g.manager.getRemotePlayers())
  g.player.update(DT, neutralControls({ throttle: 0, ...input }), [])
}
const until = (predicate: () => boolean, message: string) => waitFor(() => {
  for (const g of games) { g.tick(); g.manager.updateMeshes() }
  return predicate()
}, message)

it('shares hook, launch bar, catapult and wire, and one catapult takes one jet', async () => {
  const server = await startServer()
  const host = await joinClient(server.port, 'Host', 'fa18c')
  const guest = await joinClient(server.port, 'Guest', 'fa18e')
  host.setMatchConfig({ ...host.getMatchConfig(), mode: 'TDM', scenarioId: 'carrier_qual' })
  await waitFor(() => guest.getMatchConfig().scenarioId === 'carrier_qual', 'the mission did not reach the guest')
  host.startMatch()
  await waitFor(() => [host, guest].every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
  const a = await coopGame(host, FA18C), b = await coopGame(guest, FA18E)
  games.push(a, b)

  // Each on the deck, on their own spot.
  const [pa, pb] = [a.player.state.positionNED, b.player.state.positionNED]
  for (const [n, e] of [pa, pb]) expect(overDeck(n, e)).toBe(true)
  expect(Math.hypot(pa[0] - pb[0], pa[1] - pb[1])).toBeGreaterThan(12)

  // The host rolls onto catapult 1.
  fly(a, { catapultAction: true })
  for (let i = 0; i < 3600 && a.player.state.deck!.cat?.phase !== 'ready'; i++) {
    fly(a, { throttle: !a.player.state.deck!.cat && Math.hypot(...a.player.state.velocityNED) < 2.5 ? 0.35 : 0 })
  }
  expect(a.player.state.deck!.cat).toMatchObject({ index: 0, phase: 'ready' })
  await until(() => b.manager.getRemotePlayers()[0]?.state.deck?.cat?.phase === 'ready', 'the guest never saw the jet hooked up')
  const seen = b.manager.getRemotePlayers()[0]!
  expect(seen.state.deck).toMatchObject({ barDown: true, hookDown: false, cat: { index: 0 } })
  await until(() => seen.state.deck!.bar === 1, 'the launch bar never came down')
  expect(seen.state.deck!.cat!.along).toBeCloseTo(0, 0)

  // The guest cannot take the same catapult, until it is free.
  const g = b.player.state
  g.positionNED = [CARRIER.north + CATAPULTS[0]!.fwd - noseGearM('fa18e'), CARRIER.east + CATAPULTS[0]!.right, g.positionNED[2]]
  g.sv[0] = g.positionNED[0]
  g.sv[1] = g.positionNED[1]
  fly(b, { catapultAction: true })
  for (let i = 0; i < 120; i++) fly(b)
  expect(catapultInReach(g, noseGearM('fa18e'))).toBe(0)
  expect(g.deck!.bar).toBe(1)
  expect(g.deck!.cat).toBeNull()

  // The host fires, and the guest sees it leave.
  fly(a, { throttle: 1, catapultAction: true })
  await until(() => seen.state.deck!.cat?.phase === 'stroke', 'the guest never saw the launch')
  for (let i = 0; i < 300; i++) fly(a, { throttle: 1 })
  await until(() => seen.state.deck!.cat === null, 'the catapult never came free')
  fly(b)
  expect(g.deck!.cat).toMatchObject({ index: 0 })

  // Hook and wire.
  a.player.state.deck!.hookDown = true
  a.player.state.deck!.wire = { index: 2, speedMS: 0, decel: 0, backM: 0, dirN: 1, dirE: 0 }
  await until(() => seen.state.deck!.wire?.index === 2 && seen.state.deck!.hook === 1, 'the guest never saw the trap')
  expect([...deckInUse(b.manager.getRemotePlayers()).wires]).toEqual([2])
}, 30000)
