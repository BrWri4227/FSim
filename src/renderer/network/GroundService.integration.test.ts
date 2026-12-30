/** A pilot lands and is rearmed in a live match: real clients, server and session sync. */
import { afterEach, expect, it, vi } from 'vitest'
import { coopGame } from '../../test/coopGame'
import type { Game } from '../../test/defenceGame'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import { isStoreAttached, spendStoreRound } from '../data/weapons/racks'
import { SESSION_SERVICE } from '../mission/GroundService'

const { startServer, joinClient } = multiplayerClients()
const games: Game[] = []
afterEach(() => { for (const g of games.splice(0)) g.dispose() })

it('serves a landed pilot in session time, shows the stores to the others, and starts over after a respawn', async () => {
  const server = await startServer()
  const host = await joinClient(server.port, 'Host', 'f16c', 'BLUE')
  const guest = await joinClient(server.port, 'Guest', 'f16c', 'RED')
  host.startMatch()
  await waitFor(() => [host, guest].every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
  const a = await coopGame(host), b = await coopGame(guest)
  games.push(a, b)
  const seen = () => b.manager.getRemotePlayers()[0]?.state.loadedStores.filter(isStoreAttached).length
  const until = (predicate: () => boolean, message: string) => waitFor(() => {
    for (const g of games) { g.tick(); g.manager.updateMeshes() }
    return predicate()
  }, message)

  const { player, session } = a
  // Peers are shown one store to a station.
  const full = new Set(player.state.loadedStores.map(store => store.hardpointId)).size
  expect(full).toBeGreaterThan(0)
  await until(() => seen() === full, 'the guest never saw the full load')
  for (const store of player.state.loadedStores) while (store.remainingRounds > 0) spendStoreRound(store)
  player.state.fuelKg = 100
  player.cmds.flareCount -= 6
  await until(() => seen() === 0, 'the guest never saw the empty rails')

  const showCaption = vi.fn()
  Object.assign(session, {
    hud: { ...a.hud, showCaption }, landingRecord: { last: undefined, goArounds: 0 },
    completionScheduled: false, missionAbortRequested: false, respawning: false, matchEndScreen: null, casWon: false,
  })
  const service = (sec: number) => session['updateGroundService'](sec)
  const touchdown = () => ({ offsetM: 0, thresholdM: 500, bounces: 0, goArounds: 0, sinkMS: 1, gearIntact: true })
  const land = () => {
    service(0.1) // In the air, where the match put him.
    Object.assign(player.state, { positionNED: [0, 0, -52], velocityNED: [0, 0, 0], onGround: true })
    session['landingRecord'].last = touchdown()
    session['landedSafely'] = true
  }
  land()
  service(SESSION_SERVICE.rearmSec)
  expect(showCaption).toHaveBeenLastCalledWith('REARMED', 1)
  service(SESSION_SERVICE.refuelSec)
  expect(showCaption).toHaveBeenLastCalledWith('REFUELED', 1)
  expect(player.totalFuelKg).toBeCloseTo(player.launchFuelKg, 6)
  await until(() => seen() === full, 'the guest never saw the new stores')

  // Shot down half way through the next service.
  Object.assign(player.state, { positionNED: [0, 0, -3000], onGround: false })
  land()
  service(SESSION_SERVICE.rearmSec / 2)
  expect(session['groundService']!.line).toMatch(/^REARMING/)
  session['respawning'] = true
  service(SESSION_SERVICE.rearmSec)
  expect(showCaption).toHaveBeenCalledTimes(2)
  Object.assign(session, { feedback: null, seenInboundMissileIds: new Set(), clearPilotOut() {}, respawnOverlay: null })
  Object.assign(session['hud'], { acknowledgeDamage() {} })
  session['completeRespawn']()
  expect(session['groundService']!.line).toBeNull()
  expect(session['expended']().flaresUsed).toBe(6)
  service(SESSION_SERVICE.rearmSec)
  expect(showCaption).toHaveBeenCalledTimes(2)

  // Nothing after the buzzer.
  land()
  session['matchEndScreen'] = {} as never
  service(SESSION_SERVICE.rearmSec)
  expect(showCaption).toHaveBeenCalledTimes(2)
})
