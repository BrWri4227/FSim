import { describe, expect, it, vi } from 'vitest'
import type { CoopPilot } from '../../test/coopCas'
import { waitFor } from '../../test/multiplayerClients'
import { scoreTeam, toNetPass } from '../mission/cas/teamDebrief'
import { OPEN_FIELD } from '../mission/scenarios'
import { coopCas, launch, until, step, TRUCK, PAR, ended, result, team, passes, win, over } from './coopCasGradeHarness'

describe('the end of a match', () => {
  it('missed in the lobby, it does not end the next flight', async () => {
    const { pilots, host } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 2 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    b.leaveCockpit()
    await until([a], () => over(a) && over(b), 'the match never ended')
    a.leaveCockpit()
    host.requestRematch()
    await waitFor(() => host.getMatchState().phase === 'LOBBY', 'the room did not go back')
    host.setMatchConfig({ ...host.getMatchConfig(), timeLimitSec: 600 })
    host.startMatch()
    await waitFor(() => b.client.getMatchState().phase === 'LIVE', 'no new match')
    const again = await launch(b.client, OPEN_FIELD)
    await step([again], 1)
    expect(again.flight.casEnd).toBeNull()
    expect(again.player.weaponsSafe).toBe(false)
  }, 15_000)

  it('the debrief may put the flight away in the middle of a step', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 1, { timeLimitSec: 2 })
    const [a] = pilots as [CoopPilot]
    // As the app does it.
    a.onComplete.mockImplementation(() => { a.flight.dispose({ preserveMultiplayer: true }) })
    const update = vi.spyOn(a.em, 'update')
    let stepsBefore = 0
    await until([a], () => {
      if (!ended(a)) stepsBefore = update.mock.calls.length
      return ended(a)
    }, 'no debrief')
    expect(team(a).score).not.toBeNull()
    // Nothing of the step went on without its flight.
    expect(update.mock.calls.length - stepsBefore).toBeLessThan(6)
    expect(a.flight.disposed).toBe(true)
  }, 15_000)
})

describe('the wait for the result', () => {
  it('a pilot who hangs does not hold up the debrief', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 4 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const told = vi.spyOn(b.client, 'sendCasPasses')
    b.release('agm65d').hit(TRUCK, 5)
    await until(pilots, () => told.mock.calls.length > 0, 'his pass was not sent')
    // Bravo's game stands still from here on.
    win(a)
    await until([a], () => over(a), 'the match never ended')
    const atMs = performance.now()
    await until([a], () => ended(a), 'Alpha got no debrief')
    const waitedMs = performance.now() - atMs
    expect(waitedMs).toBeGreaterThan(1700)
    expect(waitedMs).toBeLessThan(3000)
    expect(team(a).score).toEqual(scoreTeam([...passes(a), ...passes(b)].map(toNetPass), PAR, 'success', 0))
    // Back again, he reads the same grade.
    await until([b], () => ended(b), 'Bravo got no debrief')
    expect(team(b).score).toEqual(team(a).score)
  }, 15_000)

  it('without a result the debrief opens ungraded after five seconds', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 3 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    vi.spyOn(a.client, 'consumeCasResult').mockReturnValue(null)
    win(a)
    await until(pilots, () => pilots.every(over), 'the match never ended')
    const atMs = performance.now()
    await until(pilots, () => ended(b), 'Bravo got no debrief')
    const said = a.texts().length
    expect(ended(a)).toBe(false)
    expect(a.player.weaponsSafe).toBe(true)
    // A report still due, a call for a kill: the radio has gone quiet.
    a.release('agm65d').hit(TRUCK, 5)
    a.flight.confirmKill()
    await until(pilots, () => ended(a), 'Alpha got no debrief')
    const waitedMs = performance.now() - atMs
    expect(waitedMs).toBeGreaterThan(4800)
    expect(waitedMs).toBeLessThan(6000)
    expect(a.texts()).toHaveLength(said)
    expect(result(a).outcome).toBe('success')
    expect(team(a).score).toBeNull()
    expect(result(a).cas!.passes).toHaveLength(1)
    expect(result(a).cas!.passes[0]!.deviations).toEqual([])
    vi.mocked(a.client.consumeCasResult).mockRestore()
    await step(pilots, 1)
    for (const p of pilots) expect(p.onComplete).toHaveBeenCalledTimes(1)
  }, 20_000)

  it('the room going back to the lobby does not wait for a result', async () => {
    const { pilots, host } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 3 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    // The server is still waiting for Alpha's last word.
    vi.spyOn(a.client, 'sendCasPasses').mockImplementation(() => {})
    win(a)
    await until(pilots, () => b.flight.casEnd !== null, 'the match never ended')
    expect(ended(b)).toBe(false)
    host.requestRematch()
    const atMs = performance.now()
    await until([b], () => ended(b), 'Bravo was not taken along')
    expect(performance.now() - atMs).toBeLessThan(1000)
    // The mission was over: its outcome stands, though nobody graded it.
    expect(result(b)).toMatchObject({ outcome: 'success', fromMatchEnd: true, cas: { team: { score: null } } })
  }, 15_000)

  it('a pilot who leaves early sees his own passes ungraded', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const b = pilots[1]!
    b.release('agm65d').hit(TRUCK, 5)
    await step(pilots, 1)
    b.flight.missionAbortRequested = true
    const atMs = performance.now()
    await until(pilots, () => ended(b), 'he could not leave')
    expect(performance.now() - atMs).toBeLessThan(2000)
    expect(result(b)).toMatchObject({ outcome: 'aborted', cas: { team: { score: null }, passes: [{ passId: 1 }] } })
    expect(result(b).cas!.score).toBeUndefined()
  }, 15_000)
})
