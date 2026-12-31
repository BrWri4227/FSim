import { describe, expect, it, vi } from 'vitest'
import type { CoopPilot } from '../../test/coopCas'
import { waitFor } from '../../test/multiplayerClients'
import { CAS_DEVIATION_KINDS, type ServerMessage } from '../../shared/network/MultiplayerTypes'
import type { CasTask } from '../mission/cas/CasCatalog'
import { scoreTeam, toNetPass } from '../mission/cas/teamDebrief'
import { OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'
import { coopCas, launch, until, joinClient, TRUCK, PAR, ended, result, team, passes, win, hang, over, listenIn, results } from './coopCasGradeHarness'

describe('one grade for the team', () => {
  it('two pilots read the same team grade', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 4 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    // Bravo's one mistake is on a pass that is still open when the mission ends.
    hang(b)
    b.release('agm65d').hit(TRUCK, 5)
    win(a)
    await until(pilots, () => pilots.every(ended), 'the match never ended')
    expect(b.flight.casBda.openPassId).toBe(1)

    expect([passes(a), passes(b)].map(own => own.map(p => p.deviations.map(d => d.kind)))).toEqual([[[]], [['WRONG_TARGET']]])
    for (const p of pilots) expect(result(p)).toMatchObject({ outcome: 'success', fromMatchEnd: false })
    expect(team(a).score).toEqual(scoreTeam([...passes(a), ...passes(b)].map(toNetPass), PAR, 'success', 0))
    expect(team(b).score).toEqual(team(a).score)
    // Three Mavericks, Bravo's one, and his bomb that never came down.
    expect(team(a).score).toMatchObject({ grade: 'B', usedUnits: 5, parUnits: PAR })
    // Each has his own passes only, and no grade of his own.
    expect(result(a).cas!.passes).toEqual(passes(a))
    expect(result(b).cas!.passes).toEqual(passes(b))
    for (const p of pilots) expect(result(p).cas!.score).toBeUndefined()
  }, 15_000)

  it('the last version of a pass is the one that counts', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE, 2, { timeLimitSec: 5 })
    const [a] = pilots as [CoopPilot]
    const told = vi.spyOn(a.client, 'sendCasPasses')
    a.release('gbu12').impact(0, 0)
    await until(pilots, () => told.mock.calls.length > 0, 'the closed pass was not sent')
    expect(told.mock.calls[0]![0]).toMatchObject({ final: false, passes: [{ passId: 1, deviations: [] }] })
    // A mistake on the way out joins the pass that has been filed.
    const [{ pass }] = a.flight.attackAssessor.filed
    pass.deviations.push({ kind: 'RESTRICTED_SECTOR', t: 1, spoken: false })
    await until(pilots, () => told.mock.calls.length > 1, 'the changed pass was not sent')
    expect(told.mock.calls[1]![0]).toMatchObject({ final: false, passes: [{ passId: 1, deviations: ['RESTRICTED_SECTOR'] }] })
    await until(pilots, () => pilots.every(ended), 'the match never ended')
    // What the server has already is not told again.
    expect(told.mock.calls.slice(2).map(([sent]) => sent)).toMatchObject([{ final: true, passes: [] }])
    const once = scoreTeam(passes(a).map(toNetPass), TIMBER_EDGE.cas!.parUnits, 'failure', 0)
    for (const p of pilots) expect(team(p).score).toEqual(once)
    expect(once.restrictions).toBeLessThan(100)
    expect(once.usedUnits).toBe(1)
  }, 15_000)

  it('the result names nobody', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 4 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const heard = pilots.map(p => listenIn(p.client))
    b.release('agm65d').hit(TRUCK, 5)
    win(a)
    await until(pilots, () => pilots.every(ended), 'the match never ended')

    const [first, second] = heard.map(results)
    expect(first).toHaveLength(1)
    expect(second).toEqual(first)
    const [message] = first as [Extract<ServerMessage, { type: 'cas-result' }>]
    expect(Object.keys(message).sort()).toEqual(['lostJets', 'outcome', 'passes', 'reason', 'startedAtMs', 'type'])
    expect(message).toMatchObject({ outcome: 'success', reason: 'targets' })
    expect(message.passes).toHaveLength(2)
    for (const pass of message.passes) {
      expect(Object.keys(pass).sort()).toEqual(['deviations', 'friendlyIds', 'taskId', 'weapons', 'wrongIds'])
      for (const weapon of pass.weapons) {
        expect(Object.keys(weapon).sort()).toEqual(['count', 'exemptWp', 'family', 'onThreat', 'weaponId'])
      }
    }
    const texts = message.passes.map(pass => JSON.stringify(pass))
    expect(texts).toEqual([...texts].sort())
    for (const trace of pilots.flatMap(p => [p.id, p.client.getProfile().callsign!])) {
      expect(JSON.stringify(message)).not.toContain(trace)
    }
    // Before the end nothing was said of it, and the passes went to the server alone.
    for (const sent of heard) {
      const before = JSON.stringify(sent.slice(0, sent.findIndex(m => m.type === 'cas-result')))
      for (const kind of CAS_DEVIATION_KINDS) expect(before).not.toContain(kind)
      expect(before).not.toContain('cas-passes')
    }
  }, 15_000)

  it('a mistake in the very last step still counts', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE, 2, { timeLimitSec: 2 })
    const a = pilots[0]!
    const friendly = TIMBER_EDGE.cas!.tasks[0]!.roster.find(u => u.role === 'FRIENDLY')!
    // The end has reached his game, and his game has not yet taken it in.
    await waitFor(() => over(a), 'the match never ended')
    const [north, east] = a.unit(friendly.id)!.state.positionNED
    a.release('gbu12').impact(north, east + 100)
    await until(pilots, () => pilots.every(ended), 'no debrief')
    expect(result(a).cas!.passes.map(p => p.deviations.map(d => d.kind))).toEqual([['DANGER_CLOSE']])
    for (const p of pilots) expect(team(p).score!.collateral).toBeLessThan(100)
  }, 15_000)

  it('a team that never attacked is graded all the same', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 2 })
    await until(pilots, () => pilots.every(ended), 'the match never ended')
    for (const p of pilots) {
      expect(result(p).outcome).toBe('failure')
      expect(team(p).score).toEqual(scoreTeam([], PAR, 'failure', 0))
      expect(team(p).score!.grade).toBe('F')
    }
  }, 15_000)

  it('the destroyed and remaining targets are the team\'s, for a pilot who joined late as well', async () => {
    const [treeline, column] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]
    const { pilots, server } = await coopCas(TIMBER_EDGE, 2, { timeLimitSec: 8 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bomb(treeline.targetIds)
    await until(pilots, () => pilots.every(p => p.unit(column.targetIds[0]!)), 'the second task did not open')
    b.bomb([column.targetIds[0]!])
    const everyone = [...pilots, await launch(await joinClient(server.port, 'Charlie', 'a10c'), TIMBER_EDGE)]
    await until(everyone, () => everyone.every(ended), 'the match never ended')
    const count = (tallies: readonly { count: number }[]) => tallies.reduce((n, t) => n + t.count, 0)
    for (const p of everyone) {
      const { destroyed, remaining } = result(p).cas!
      expect(count(destroyed)).toBe(treeline.targetIds.length + 1)
      expect(count(remaining)).toBe(column.targetIds.length - 1)
      expect([destroyed, remaining]).toEqual([result(a).cas!.destroyed, result(a).cas!.remaining])
    }
    expect(everyone.map(p => team(p).groundKills)).toEqual([treeline.targetIds.length, 1, 0])
  }, 20_000)
})
