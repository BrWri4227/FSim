import { expect, it } from 'vitest'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'

const { startServer, joinClient } = multiplayerClients()

it('a downed pilot returns to the same live match with the same id and score', async () => {
  const server = await startServer()
  const shooter = await joinClient(server.port, 'Shooter', 'f16c', 'BLUE')
  const victim = await joinClient(server.port, 'Victim', 'f16c', 'RED')
  const shooterId = shooter.getLocalPlayerId()!
  const victimId = victim.getLocalPlayerId()!
  const victimSnapshot = () => shooter.getRemoteSnapshots().find(peer => peer.playerId === victimId)

  shooter.startMatch()
  await waitFor(() => shooter.getMatchState().phase === 'LIVE' && victim.getMatchState().phase === 'LIVE', 'match did not start')
  const matchStartedAt = shooter.getMatchState().startedAtMs

  pushState(victim, [500, 0, -5000])
  await waitFor(() => victimSnapshot()?.state?.structuralFailure === false, 'victim did not enter flight')
  victim.sendDeath(shooterId)
  pushState(victim, [500, 0, -5000], { structuralFailure: true })
  await waitFor(() => victimSnapshot()?.state?.structuralFailure === true &&
    shooter.getScore(shooterId).kills === 1 && victim.getScore(victimId).deaths === 1, 'death was not shared')

  pushState(victim, [15000, 0, -5000])
  await waitFor(() => victimSnapshot()?.state?.structuralFailure === false &&
    victimSnapshot()?.state?.positionNED[0] === 15000, 'victim did not return to flight')

  expect(victim.getLocalPlayerId()).toBe(victimId)
  for (const client of [shooter, victim]) {
    expect(client.getMatchState().phase).toBe('LIVE')
    expect(client.getMatchState().startedAtMs).toBe(matchStartedAt)
    expect(client.getScore(shooterId).kills).toBe(1)
    expect(client.getScore(victimId).deaths).toBe(1)
  }
})
