import { expect, it } from 'vitest'
import { matchConfigForScenario } from '../../shared/combat/groundRules'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import type { MultiplayerClient } from './MultiplayerClient'
import type { GroundHit, MatchConfig, NetScore, TeamScores } from './MultiplayerTypes'

const { startServer, joinClient } = multiplayerClients()
const UNITS = groundPlacements(GROUND_WAR)

function unitId(side: 'BLUE' | 'RED', unitType: string, nth = 0): string {
  return UNITS.filter(unit => unit.team === side && unit.unitType === unitType)[nth]!.id
}

/** One bomb, enough to destroy a truck, a tank or an air-defence vehicle. */
const bombHit = (targetId: string, raw = 150): GroundHit => ({ targetId, kind: 'BOMB', raw, rounds: 1 })

async function startLive(scenarioId: string, limits: Partial<MatchConfig> = {}) {
  const server = await startServer()
  const blue = await joinClient(server.port, 'Blue', 'f16c', 'BLUE')
  const red = await joinClient(server.port, 'Red', 'f16c', 'RED')
  const config = { ...matchConfigForScenario(blue.getMatchConfig(), scenarioId), ...limits }
  blue.setMatchConfig(config)
  await waitFor(() => {
    const seen = red.getMatchConfig()
    return seen.scenarioId === scenarioId && seen.scoreLimit === config.scoreLimit &&
      seen.timeLimitSec === config.timeLimitSec
  }, 'the rules did not reach the guest')
  blue.startMatch()
  await waitFor(() => [blue, red].every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
  pushState(blue, [-15000, 0, -5000])
  pushState(red, [15000, 0, -5000])
  return { server, blue, red, blueId: blue.getLocalPlayerId()!, redId: red.getLocalPlayerId()! }
}

async function teamScores(clients: MultiplayerClient[], expected: TeamScores): Promise<void> {
  await waitFor(() => clients.every(client => {
    const { BLUE, RED } = client.getMatchState().teamScores
    return BLUE === expected.BLUE && RED === expected.RED
  }), `the team score never read ${expected.BLUE} to ${expected.RED}`)
}

const score = (kills: number, deaths: number, groundKills: number): NetScore => ({ kills, deaths, groundKills })

it('ground units and aircraft score their points in Ground War', async () => {
  const { blue, red, blueId, redId } = await startLive('ground_war')
  blue.sendGroundManifest(UNITS)
  blue.sendCombatBatch({ ground: [
    bombHit(unitId('RED', 'ural')), bombHit(unitId('RED', 't90')), bombHit(unitId('RED', 'sa8')),
    // Damage that destroys nothing is worth nothing.
    bombHit(unitId('RED', 'ural', 1), 1),
  ] })
  await teamScores([blue, red], { BLUE: 6, RED: 0 })
  for (const client of [blue, red]) expect(client.getScore(blueId)).toEqual(score(0, 0, 3))

  red.sendDeath(blueId)
  await teamScores([blue, red], { BLUE: 9, RED: 0 })
  for (const client of [blue, red]) {
    expect(client.getScore(blueId)).toEqual(score(1, 0, 3))
    expect(client.getScore(redId)).toEqual(score(0, 1, 0))
  }
})

it('Dogfight still scores one point per aircraft', async () => {
  const { blue, red, blueId } = await startLive('dogfight')
  red.sendDeath(blueId)
  await teamScores([blue, red], { BLUE: 1, RED: 0 })
  for (const client of [blue, red]) expect(client.getScore(blueId)).toEqual(score(1, 0, 0))
})

it('a crash gives nobody points', async () => {
  const { blue, red, redId } = await startLive('ground_war')
  blue.sendGroundManifest(UNITS)
  red.sendDeath(null)
  await waitFor(() => [blue, red].every(c => c.getScore(redId).deaths === 1), 'the loss was not counted')
  // The truck's point arrives after the crash, so it would show anything the crash added.
  blue.sendCombatBatch({ ground: [bombHit(unitId('RED', 'ural'))] })
  await teamScores([blue, red], { BLUE: 1, RED: 0 })
})
