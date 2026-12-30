/** Close air support flown by a team: one server, a real sortie for each pilot. */
import { describe, expect, it, vi } from 'vitest'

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
import { GroundLedger } from '../../server/GroundLedger'
import { DT, settle } from '../../test/casSession'
import { waitFor } from '../../test/multiplayerClients'
import { matchConfigForScenario } from '../../shared/combat/groundRules'
import { A10C } from '../data/aircraft/a10c'
import { briefLines } from '../mission/cas/Brief'
import type { CasTask } from '../mission/cas/CasCatalog'
import type { CasReport } from '../mission/cas/CasBda'
import { SESSION_SERVICE } from '../mission/GroundService'
import { DEPOT_RIDGE, OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'
import { HOME } from '../scene/Fields'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'

const { coopCas, launch, until, step, startServer, joinClient } = coopCasGames()

const field = ({ units }: CoopPilot) => units().map(u =>
  ({ id: u.entityId, role: u.role, north: u.state.positionNED[0], east: u.state.positionNED[1] }))
const lines = ({ flight }: CoopPilot) => flight.briefing.lines.map((l: { text: string }) => l.text)

describe('one mission for the team', () => {
  it('two pilots get the same nine lines and the same targets', async () => {
    for (const scenario of [OPEN_FIELD, TIMBER_EDGE, DEPOT_RIDGE]) {
      const [a, b] = (await coopCas(scenario)).pilots as [CoopPilot, CoopPilot]
      expect(lines(a)).toHaveLength(9)
      expect(lines(b)).toEqual(lines(a))
      const roster = scenario.cas!.tasks[0]!.roster
      expect(field(a)).toEqual(roster.map(u => ({ id: u.id, role: u.role, north: u.positionNED[0], east: u.positionNED[1] })))
      expect(field(b)).toEqual(field(a))
      expect([a, b].map(p => p.client.getProfile().team)).toEqual(['BLUE', 'BLUE'])
    }
  })

  it('Say Again replays only for the pilot who pressed it', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const a = pilots[0]!
    const { ip } = OPEN_FIELD.cas!.tasks[0]!.brief
    for (const pilot of pilots) pilot.over(ip.north, ip.east)
    for (let line = 0; line < 9; line++) {
      await until(pilots, () => pilots.every(p => p.texts().length > line), `line ${line + 1} was not read`)
      for (const pilot of pilots) pilot.radio.finish()
      await settle()
    }
    const openings = (p: CoopPilot) => p.texts().filter(text => text === lines(a)[0]).length
    expect(pilots.map(openings)).toEqual([1, 1])
    a.controls.sayAgain = true
    a.flight.tick(DT)
    a.controls.sayAgain = false
    await step(pilots, 1)
    expect(pilots.map(openings)).toEqual([2, 1])
  })

  it('no bandit waves fly in a CAS match', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    await step(pilots, 20)
    for (const pilot of pilots) expect(pilot.em.getEnemyCount()).toBe(0)
  })

  it('a target destroyed by one pilot is a wreck for both', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const [target] = OPEN_FIELD.cas!.tasks[0]!.targetIds
    b.bomb([target!])
    await until(pilots, () => pilots.every(p => p.wrecks().includes(target!)), 'the wreck did not reach both')
    expect(a.unit(target!)).toBeUndefined()
    // Only the shooter reports on it as his own.
    await step(pilots, 6)
    expect(b.flight.casBda.history).toMatchObject([{ effect: 'destroyed' }])
    expect(a.flight.casBda.history).toEqual([])
  })
})

describe('one side for the team', () => {
  const choose = (host: Awaited<ReturnType<typeof joinClient>>, id: string) =>
    host.setMatchConfig(matchConfigForScenario(host.getMatchConfig(), id))
  type Client = Parameters<typeof choose>[0]
  /** Every side as every machine has it. */
  const sides = (clients: Client[]) => clients.flatMap(c =>
    [c.getProfile().team, ...c.getRemoteSnapshots().map(p => p.profile.team)])
  const allBlue = (clients: Client[]) => () => sides(clients).length === clients.length ** 2 && sides(clients).every(t => t === 'BLUE')

  it('choosing a CAS mission moves RED pilots to BLUE on every machine', async () => {
    const { port } = await startServer()
    const host = await joinClient(port, 'Host', 'a10c', 'RED')
    const guest = await joinClient(port, 'Guest', 'a10c', 'RED')
    host.setMatchConfig({ ...host.getMatchConfig(), mode: 'FFA' })
    choose(host, 'cas_depot_ridge')
    await waitFor(allBlue([host, guest]), 'somebody is still RED')
    expect(guest.getMatchConfig()).toMatchObject({ mode: 'TDM', timeLimitSec: 45 * 60 })
    // Another mission gives the choice back.
    choose(host, 'dogfight')
    await waitFor(() => guest.getMatchConfig().scenarioId === 'dogfight', 'the mission did not change')
    guest.updateProfile({ team: 'RED' })
    await waitFor(() => host.getRemoteSnapshots()[0]!.profile.team === 'RED', 'the guest cannot pick a side again')
  })

  it('every pilot of a CAS match flies for BLUE', async () => {
    const { port } = await startServer()
    const host = await joinClient(port, 'Host', 'a10c', 'RED')
    choose(host, 'cas_open_field')
    const guest = await joinClient(port, 'Guest', 'a10c', 'RED')
    await waitFor(allBlue([host, guest]), 'a RED pilot joined')
    guest.updateProfile({ team: 'RED' })
    await waitFor(() => guest.getProfile().team === 'BLUE', 'the guest changed sides')
    expect(sides([host, guest])).toEqual(['BLUE', 'BLUE', 'BLUE', 'BLUE'])
  })

  it('a CAS match is never auto-balanced', async () => {
    const { port } = await startServer()
    const host = await joinClient(port, 'Host', 'a10c')
    choose(host, 'cas_timber_edge')
    const others = [
      await joinClient(port, 'Second', 'a10c', 'BLUE', { autoTeam: true }),
      await joinClient(port, 'Third', 'a10c', 'RED', { autoTeam: true }),
    ]
    await waitFor(allBlue([host, ...others]), 'the sides were balanced')
  })
})

describe('one ending for the team', () => {
  it('the server knows the role and task of every CAS unit', async () => {
    const load = vi.spyOn(GroundLedger.prototype, 'load')
    for (const scenario of [OPEN_FIELD, TIMBER_EDGE, DEPOT_RIDGE]) {
      load.mockClear()
      await coopCas(scenario)
      expect(load).toHaveBeenCalledTimes(1)
      const ledger = load.mock.contexts[0] as GroundLedger
      for (const task of scenario.cas!.tasks) for (const { id, role } of task.roster) {
        expect(ledger.get(id), id).toMatchObject({ role, phaseId: task.id })
      }
    }
    load.mockRestore()
  })

  const ended = (p: CoopPilot) => p.onComplete.mock.calls.length > 0
  const result = (p: CoopPilot) => p.onComplete.mock.calls[0]![0]

  it('both pilots reach the debrief at the same moment with the same result', async () => {
    // The clock cuts the fifteen seconds after the last target short; the win stands.
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 5 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bomb(OPEN_FIELD.cas!.tasks[0]!.targetIds)
    await until(pilots, () => pilots.some(ended), 'the match never ended')
    await step(pilots, 0.1)
    for (const p of pilots) {
      expect(p.onComplete).toHaveBeenCalledTimes(1)
      expect(result(p)).toMatchObject({ outcome: 'success', objectivesCompleted: 1, objectivesTotal: 1, fromMatchEnd: false })
      expect(p.flight.matchEndScreen).toBeNull()
    }
    expect([result(a).groundKills, result(b).groundKills]).toEqual([OPEN_FIELD.cas!.tasks[0]!.targetIds.length, 0])
  }, 15_000)

  it('the debrief shows no personal grade, and the pilot\'s record is kept', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 5 })
    const a = pilots[0]!
    for (const id of OPEN_FIELD.cas!.tasks[0]!.targetIds) a.release('agm65d').hit(id, 187)
    await until(pilots, () => pilots.every(ended), 'the match never ended')
    // With no grade of his own, nothing is saved as a solo best or logged as one.
    for (const p of pilots) {
      expect(result(p).outcome).toBe('success')
      expect(result(p).cas.team.score.grade).toBe('A')
      expect(result(p).cas.score).toBeUndefined()
    }
    expect(pilots.map(p => p.flight.attackAssessor.buildDebrief().passes.length)).toEqual([1, 0])
  }, 15_000)

  it('a lost friendly ends the mission for everyone', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const friendly = TIMBER_EDGE.cas!.tasks[0]!.roster.find(u => u.role === 'FRIENDLY')!
    pilots[1]!.bomb([friendly.id])
    await until(pilots, () => pilots.every(ended), 'not everybody was told')
    for (const p of pilots) expect(result(p)).toMatchObject({ outcome: 'failure', objectivesCompleted: 0 })
  }, 15_000)

  it('a pilot waiting to respawn is taken to the debrief too', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { timeLimitSec: 3 })
    const down = pilots[1]!
    down.flight.beginRespawn('killed')
    const respawn = vi.spyOn(down.flight, 'completeRespawn')
    await until(pilots, () => pilots.every(ended), 'not everybody was told')
    expect(result(down)).toMatchObject({ outcome: 'failure', deaths: 1 })
    expect(down.flight.respawnOverlay).toBeNull()
    expect(down.flight.respawnTimer).toBeNull()
    expect(respawn).not.toHaveBeenCalled()
  }, 15_000)
})

const [TREELINE, COLUMN] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]
const linesOf = (task: CasTask) => briefLines(task.brief).map(l => l.text)
const ids = (pilot: CoopPilot) => pilot.units().map(u => u.entityId).sort()
const rosterIds = (...tasks: CasTask[]) => tasks.flatMap(t => t.roster.map(u => u.id)).sort()
/** Everyone hears out what is on the air as time passes, until it holds. */
const listen = (pilots: readonly CoopPilot[], predicate: () => boolean, message: string) => until(pilots, () => {
  for (const pilot of pilots) pilot.radio.finish()
  return predicate()
}, message)
const count = (tallies: CasReport['remaining']) => tallies.reduce((n, t) => n + t.count, 0)

/** Timber Edge with its first task done and its units gone in every world. */
async function secondTask(pilotCount = 2, options?: Parameters<typeof coopCas>[2]) {
  const game = await coopCas(TIMBER_EDGE, pilotCount, options)
  game.pilots[0]!.bomb(TREELINE.targetIds)
  await until(game.pilots, () => game.pilots.every(p => TREELINE.targetIds.every(id => p.wrecks().includes(id))),
    'the first task was not done')
  return game
}

describe('the second task', () => {
  it('both pilots get the second task with its own nine lines', async () => {
    const { pilots } = await secondTask()
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    await until(pilots, () => pilots.every(p => p.unit(COLUMN.roster[0]!.id)), 'the second units did not appear')
    const standing = rosterIds(TREELINE, COLUMN).filter(id => !TREELINE.targetIds.includes(id))
    for (const p of pilots) {
      expect(ids(p)).toEqual(standing)
      expect(lines(p)).toEqual(linesOf(TREELINE))
    }
    await listen(pilots, () => pilots.every(p => p.texts().includes(linesOf(COLUMN)[8]!)), 'the second brief was not read')
    for (const p of pilots) {
      expect(lines(p)).toEqual(linesOf(COLUMN))
      expect(p.flight.taskingPoints[0].name).toContain(COLUMN.brief.ip.name)
      expect(ids(p)).toEqual(standing)
      const heard = p.texts()
      const report = heard.findIndex(text => text.endsWith('no targets remaining'))
      expect(report).toBeGreaterThanOrEqual(0)
      expect(heard.indexOf(linesOf(COLUMN)[0]!)).toBeGreaterThan(report)
      expect(heard.filter(text => text === linesOf(COLUMN)[0])).toHaveLength(1)
    }
    // Bravo heard Alpha's: he had no pass of his own.
    expect([a, b].map(p => p.flight.casBda.history.length)).toEqual([1, 0])
  }, 20_000)

  it('the mission ends after the last task, not the first', async () => {
    const { pilots, host } = await secondTask(2, { timeLimitSec: 6 })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    await until(pilots, () => pilots.every(p => p.unit(COLUMN.targetIds[0]!)), 'the second units did not appear')
    expect(host.getMatchState()).toMatchObject({ phase: 'LIVE', mission: { leg: 1 } })
    b.bomb(COLUMN.targetIds)
    await until(pilots, () => pilots.every(p => p.onComplete.mock.calls.length > 0), 'the mission did not end')
    for (const p of [a, b]) {
      expect(p.onComplete.mock.calls[0]![0]).toMatchObject({ outcome: 'success', objectivesCompleted: 2, objectivesTotal: 2 })
    }
  }, 20_000)

  it('a unit of a later task that falls early does not open or finish that task', async () => {
    const { pilots, host } = await coopCas(TIMBER_EDGE)
    const a = pilots[0]!
    host.sendCombatBatch({ ground: COLUMN.targetIds.map(targetId => ({ targetId, kind: 'BOMB', raw: 187, rounds: 1 })) })
    a.bomb(TREELINE.targetIds.slice(0, 1))
    await until(pilots, () => pilots.every(p => p.wrecks().length === 1), 'the tank did not fall')
    expect(host.getMatchState().mission).toMatchObject({ leg: 0, done: [] })
    a.bomb(TREELINE.targetIds.slice(1))
    await until(pilots, () => pilots.every(p => COLUMN.targetIds.every(id => p.unit(id))), 'the column does not stand')
    await step(pilots, 1)
    expect(host.getMatchState()).toMatchObject({ phase: 'LIVE', mission: { leg: 1, done: ['cas_timber_edge_treeline'] } })
    expect(COLUMN.targetIds.every(id => a.unit(id))).toBe(true)
  }, 20_000)

  it('a pilot who was down when the task changed gets it with his new jet', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    b.player.state.ejected = true
    await step([b], 0.1)
    expect(b.flight.respawning).toBe(true)
    a.bomb(TREELINE.targetIds)
    await until(pilots, () => !!b.unit(COLUMN.targetIds[0]!), 'his world did not keep up')
    expect(b.flight.briefing.brief).toBeNull()
    b.flight.completeRespawn()
    await until(pilots, () => b.texts().includes(linesOf(COLUMN)[0]!), 'he never got the second task')
  }, 20_000)
})

describe('joining late', () => {
  /** A third pilot in the second task, with one of its targets already gone. */
  async function lateJoin() {
    const game = await secondTask()
    const [gone, next] = COLUMN.targetIds as [string, string]
    await until(game.pilots, () => game.pilots.every(p => p.unit(gone)), 'the second units did not appear')
    game.pilots[1]!.bomb([gone])
    await until(game.pilots, () => game.pilots.every(p => p.wrecks().includes(gone)), 'the target did not fall')
    const charlie = await launch(await joinClient(game.server.port, 'Charlie', 'a10c'), TIMBER_EDGE)
    return { ...game, charlie, gone, next, everyone: [...game.pilots, charlie] }
  }

  it('a late pilot reads the current task and hears nothing', async () => {
    const { charlie, gone, everyone, pilots } = await lateJoin()
    expect(lines(charlie)).toEqual(linesOf(COLUMN))
    expect(charlie.flight.briefing.delivered).toHaveLength(9)
    expect(charlie.flight.taskingPoints[0].name).toContain(COLUMN.brief.ip.name)
    const lost = [...TREELINE.targetIds, gone].sort()
    expect(charlie.wrecks()).toEqual(lost)
    expect(ids(charlie)).toEqual(rosterIds(TREELINE, COLUMN).filter(id => !lost.includes(id)))
    expect(charlie.flight.missionTracker.currentPhaseIndex).toBe(1)
    charlie.over(COLUMN.brief.ip.north, COLUMN.brief.ip.east)
    await step(everyone, 8)
    expect(charlie.texts().filter(text => linesOf(COLUMN).includes(text))).toEqual([])
    expect(charlie.flight.casBda.history).toEqual([])
    expect(charlie.wrecks()).toEqual(pilots[0]!.wrecks())
  }, 20_000)

  it('Say Again works for a pilot who joined late', async () => {
    const { charlie, pilots, everyone } = await lateJoin()
    const before = pilots.map(p => p.texts().length)
    charlie.controls.sayAgain = true
    charlie.flight.tick(DT)
    charlie.controls.sayAgain = false
    await settle()
    expect(charlie.texts()).toEqual([linesOf(COLUMN)[0]])
    await step(everyone, 0.5)
    expect(pilots.map(p => p.texts().length)).toEqual(before)
  }, 20_000)

  it('a late pilot\'s reports count the targets that were already gone', async () => {
    const { charlie, next, everyone } = await lateJoin()
    charlie.bomb([next])
    await until(everyone, () => charlie.flight.casBda.history.length > 0, 'his pass was not reported')
    const [report] = charlie.flight.casBda.history as CasReport[]
    expect([count(report!.destroyed), count(report!.remaining)]).toEqual([1, COLUMN.targetIds.length - 2])
    // The friendlies of the task he never flew are still not to be hit.
    charlie.bomb([TREELINE.roster.find(u => u.role === 'FRIENDLY')!.id], 1)
    await listen([charlie], () => charlie.texts().some(text => /check fire/i.test(text)), 'he was not warned')
  }, 20_000)

  it('a late pilot is judged with what the team did and must not hit', async () => {
    const { charlie, everyone } = await lateJoin()
    const { remaining } = charlie.flight.attackAssessor.buildDebrief()
    expect(count(remaining)).toBe(COLUMN.targetIds.length - 1)
    const [north, east] = charlie.unit(TREELINE.roster.find(u => u.role === 'FRIENDLY')!.id)!.state.positionNED
    charlie.release().impact(north, east + 100)
    await listen(everyone, () => charlie.texts().some(text => /Check fire! Friendlies/.test(text)), 'he was not warned')
  }, 20_000)

  it('a loss between his launch and his first step is still counted', async () => {
    const { charlie, next, pilots, everyone } = await lateJoin()
    pilots[0]!.bomb([next])
    await until(pilots, () => pilots.every(p => p.wrecks().includes(next)), 'the target did not fall')
    await waitFor(() => charlie.client.getGroundSnapshot().some(([id, , down]) => id === next && down), 'he was not told')
    charlie.bomb(COLUMN.targetIds.slice(2))
    await until(everyone, () => charlie.flight.casBda.history.length > 0, 'his pass was not reported')
    expect(count(charlie.flight.casBda.history[0].remaining)).toBe(0)
  }, 20_000)
})

it('a co-op pilot can land and rearm', async () => {
  const { pilots } = await coopCas(OPEN_FIELD)
  const b = pilots[1]!
  await step(pilots, 0.2)
  b.player.gun['remainingRounds'] = 100
  Object.assign(b.player.state, {
    positionNED: [HOME.north, HOME.east, -(getTerrainHeightAtNED([HOME.north, HOME.east, 0]) + 2)], velocityNED: [0, 0, 0],
    onGround: true, gearDown: true, gearPosition: 1, iasKts: 0, lastTouchdownSinkMS: 1,
  })
  b.flight.landingRecord = { last: {
    offsetM: 0, runwayLengthM: HOME.half * 2, thresholdM: HOME.half, bounces: 0, goArounds: 0, sinkMS: 1, gearIntact: true,
  } }
  await step(pilots, SESSION_SERVICE.rearmSec + 0.5)
  expect(b.hud.showCaption).toHaveBeenCalledWith('REARMED', 1)
  expect(b.player.gun.getRoundsRemaining()).toBe(A10C.gunSpec!.totalRounds)
})
