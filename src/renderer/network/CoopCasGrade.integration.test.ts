/** The end of a co-op CAS mission: one grade for the team, worked out in every game from everybody's passes. */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))
vi.mock('../ui/RespawnOverlay', () => ({ RespawnOverlay: class { dispose = vi.fn() } }))

import { coopCasGames, type CoopPilot } from '../../test/coopCas'
import { waitFor } from '../../test/multiplayerClients'
import { CAS_DEVIATION_KINDS, type ServerMessage } from '../../shared/network/MultiplayerTypes'
import { BOMB_SPECS } from '../data/weapons/bombs'
import type { CasTask } from '../mission/cas/CasCatalog'
import type { PassRecord } from '../mission/cas/casDebrief'
import { scoreTeam, toNetPass } from '../mission/cas/teamDebrief'
import { OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'
import type { FlightResult } from '../types/mission'
import type { MultiplayerClient } from './MultiplayerClient'

const { coopCas, launch, until, step, joinClient } = coopCasGames()
afterEach(() => { vi.restoreAllMocks() })

const [ARMOUR] = OPEN_FIELD.cas!.tasks as [CasTask]
const TRUCK = ARMOUR.roster.find(u => u.role === 'NEUTRAL')!.id
const PAR = OPEN_FIELD.cas!.parUnits
const ended = (p: CoopPilot) => p.onComplete.mock.calls.length > 0
const result = (p: CoopPilot): FlightResult => p.onComplete.mock.calls[0]![0]
const team = (p: CoopPilot) => result(p).cas!.team!
const passes = (p: CoopPilot): PassRecord[] => p.flight.attackAssessor.buildDebrief().passes
/** One Maverick for each target: a pass without a mistake that wins the mission. */
const win = (p: CoopPilot) => { for (const id of ARMOUR.targetIds) p.release('agm65d').hit(id, 187) }
/** His pass stays open: something of his is in the air for good. */
const hang = (p: CoopPilot) => p.player.bombs.drop(BOMB_SPECS['mk82']!, [0, 0, -3000], [0, 0, 0], [1, 0, 0, 0])
const over = (p: CoopPilot) => p.client.getMatchState().phase === 'ENDED'
/** Everything this game is sent from now on. */
function listenIn(client: MultiplayerClient): ServerMessage[] {
  const heard: ServerMessage[] = []
  client['ws']!.addEventListener('message', event => { heard.push(JSON.parse(String(event.data))) })
  return heard
}
/** He loses his jet, and the wait for the next one begins. */
async function lose(pilots: readonly CoopPilot[], pilot: CoopPilot, ejected = false) {
  pilot.player.voluntaryEject = ejected
  pilot.player.state.ejected = true
  await until(pilots, () => pilot.flight.respawning, 'his loss was not noticed')
}
/** Out through the pause menu, and from the debrief to the lobby. */
async function leave(pilots: readonly CoopPilot[], pilot: CoopPilot): Promise<PassRecord[]> {
  pilot.flight.missionAbortRequested = true
  await until(pilots, () => ended(pilot), 'he could not leave')
  pilot.leaveCockpit()
  return [...result(pilot).cas!.passes]
}
const results = (sent: ServerMessage[]) => sent.filter(m => m.type === 'cas-result')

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
