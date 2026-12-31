import { describe, expect, it, vi } from 'vitest'
import type { CoopPilot } from '../../test/coopCas'
import { waitFor } from '../../test/multiplayerClients'
import { scoreTeam, toNetPass } from '../mission/cas/teamDebrief'
import { OPEN_FIELD } from '../mission/scenarios'
import { coopCas, launch, until, step, TRUCK, PAR, ended, team, passes, win, hang, over, listenIn, lose, leave, results } from './coopCasGradeHarness'

describe('the lost jets', () => {
  it('cost the team, whoever lost them', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 9 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    win(a)
    await lose(pilots, a)
    await lose(pilots, b, true)
    await until(pilots, () => !a.flight.respawning, 'he never got a new jet')
    await lose(pilots, a)
    await until(pilots, () => pilots.every(ended), 'the match never ended')
    const without = scoreTeam(passes(a).map(toNetPass), PAR, 'success', 0)
    for (const p of pilots) expect(team(p).score).toMatchObject({ lostJets: 3, overall: without.overall - 15 })
    expect(team(b).score).toEqual(team(a).score)
  }, 20_000)

  it('are not those of pilots who leave alive, but of one who is lost on his way out', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 3, { timeLimitSec: 5 })
    const [a, b, c] = pilots as [CoopPilot, CoopPilot, CoopPilot]
    await leave(pilots, b)
    c.flight.missionAbortRequested = true
    await until(pilots, () => c.flight.completionScheduled, 'he could not leave')
    c.player.state.ejected = true
    await leave(pilots, c)
    win(a)
    await until(pilots, () => ended(a), 'the match never ended')
    expect(team(a).score!.lostJets).toBe(1)
  }, 15_000)
})

describe('a pilot who is gone', () => {
  it('a pilot who left still counts in the team grade', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 4 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const heard = listenIn(a.client)
    // His pass is still open when he goes, so the server has not heard of it.
    hang(b)
    b.release('agm65d').hit(TRUCK, 5)
    const left = await leave(pilots, b)
    expect(left.map(p => p.wrongIds)).toEqual([[TRUCK]])
    win(a)
    await until(pilots, () => ended(a), 'the match never ended')
    expect(team(a).score).toEqual(scoreTeam([...passes(a), ...left].map(toNetPass), PAR, 'success', 0))
    expect(team(a).score!.collateral).toBeLessThan(100)
    expect(JSON.stringify(results(heard))).not.toContain(b.id)
  }, 15_000)

  it('the result does not wait for a pilot who is gone', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 4 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const told = vi.spyOn(b.client, 'sendCasPasses')
    b.release('agm65d').hit(TRUCK, 5)
    await until(pilots, () => told.mock.calls.length > 0, 'his pass was not sent')
    const gone = passes(b)
    b.client.disconnect()
    win(a)
    await until([a], () => over(a), 'the match never ended')
    const atMs = performance.now()
    await until([a], () => ended(a), 'Alpha got no debrief')
    expect(performance.now() - atMs).toBeLessThan(1000)
    expect(team(a).score).toEqual(scoreTeam([...passes(a), ...gone].map(toNetPass), PAR, 'success', 0))
  }, 15_000)

  it('a second sortie adds to the first', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 6 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    b.release('agm65d').hit(TRUCK, 5)
    const first = await leave(pilots, b)
    const again = await launch(b.client, OPEN_FIELD)
    again.release().impact(0, 0)
    win(a)
    await until([a, again], () => ended(a) && ended(again), 'the match never ended')
    expect([first, passes(again)].map(own => own.map(p => p.passId))).toEqual([[1], [1]])
    for (const p of [a, again]) {
      expect(team(p).score).toEqual(scoreTeam([...passes(a), ...first, ...passes(again)].map(toNetPass), PAR, 'success', 0))
    }
    expect(team(a).score!.usedUnits).toBe(5)
  }, 15_000)

  it('a flight left up from the last match tells the next one nothing', async () => {
    const { pilots, host } = await coopCas(OPEN_FIELD)
    const b = pilots[1]!
    hang(b)
    b.release('agm65d').hit(TRUCK, 5)
    await step(pilots, 1)
    const { startedAtMs } = b.client.getMatchState()
    host.requestRematch()
    await waitFor(() => host.getMatchState().phase === 'LOBBY', 'the room did not go back')
    host.startMatch()
    await waitFor(() => b.client.getMatchState().phase === 'LIVE' && b.client.getMatchState().startedAtMs !== startedAtMs, 'no new match')
    const told = vi.spyOn(b.client, 'sendCasPasses')
    await until([b], () => ended(b), 'he was not taken out')
    b.leaveCockpit()
    expect(told).not.toHaveBeenCalled()
  }, 15_000)
})
