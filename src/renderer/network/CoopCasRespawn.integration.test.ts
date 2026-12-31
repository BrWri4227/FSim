/** A pilot of a CAS team who loses his jet: where he comes back, and how he picks the tasking up again. */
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
import { DT, settle } from '../../test/casSession'
import { A10C } from '../data/aircraft/a10c'
import { buildPreset } from '../data/hardpoints/presets'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { buildStationLoadout } from '../data/weapons/stationLoadout'
import { bearingDeg, briefLines, distanceM, type MapPoint } from '../mission/cas/Brief'
import type { CasTask } from '../mission/cas/CasCatalog'
import { DEPOT_RIDGE, OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { ScenarioDescriptor } from '../types/mission'
import { casStartScenario } from '../ui/CasBriefingScreen'

const { coopCas, until, step } = coopCasGames()
afterEach(() => { vi.restoreAllMocks() })

const [ARMOUR] = OPEN_FIELD.cas!.tasks as [CasTask]
const [TANK_A, TANK_B, TRUCK] = ARMOUR.targetIds as [string, string, string]
const [TREELINE, COLUMN] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]
const linesOf = (task: CasTask) => briefLines(task.brief).map(l => l.text)
const reports = (p: CoopPilot) => p.texts().filter(text => /remaining/.test(text))
const spot = (p: CoopPilot): MapPoint => ({ north: p.player.state.positionNED[0], east: p.player.state.positionNED[1] })
const passes = (p: CoopPilot) => p.flight.attackAssessor.buildDebrief().passes
const tasksOf = (p: CoopPilot) => p.flight.attackAssessor.buildDebrief().tasks.map((t: { id: string }) => t.id)
/** Everyone hears out what is on the air as time passes, until it holds. */
const listen = (pilots: readonly CoopPilot[], predicate: () => boolean, message: string) => until(pilots, () => {
  for (const pilot of pilots) pilot.radio.finish()
  return predicate()
}, message)
const fell = (pilots: readonly CoopPilot[], ...ids: string[]) =>
  until(pilots, () => pilots.every(p => ids.every(id => p.wrecks().includes(id))), 'the targets did not fall')

/** He loses his jet, and the wait for the next one begins. */
async function lose(pilots: readonly CoopPilot[], pilot: CoopPilot, ejected = false) {
  pilot.player.voluntaryEject = ejected
  pilot.player.state.ejected = true
  await until(pilots, () => pilot.flight.respawning, 'his loss was not noticed')
}
/** Their brief has begun: a pilot lost before that has it read in his next jet. */
const briefed = (pilots: readonly CoopPilot[]) =>
  until(pilots, () => pilots.every(p => p.flight.briefing.delivered.length > 0), 'the brief was not read')
/** The wait is over, without waiting for it. */
function back(pilot: CoopPilot) {
  pilot.flight.completeRespawn()
  pilot.player.state.invincible = true
}
/** In the air and flying, near this tasking's IP, facing its target. */
function expectNearIP(pilot: CoopPilot, { brief }: CasTask) {
  const { state } = pilot.player
  expect(state).toMatchObject({ ejected: false, onGround: false, gearDown: false, gearPosition: 0, flaps: 0 })
  expect(distanceM(spot(pilot), brief.ip)).toBeLessThan(4500)
  const [north, east] = state.velocityNED
  const course = bearingDeg({ north: 0, east: 0 }, { north, east })
  expect(Math.abs(((course - bearingDeg(spot(pilot), brief.target) + 540) % 360) - 180)).toBeLessThan(0.1)
  expect(Math.hypot(...state.velocityNED)).toBeGreaterThan(100)
  expect(-state.positionNED[2] - getTerrainHeightAtNED(state.positionNED)).toBeGreaterThan(1000)
}

describe('a new jet', () => {
  it('a pilot who started on the runway comes back in the air with a full load', async () => {
    const stores = buildStationLoadout(A10C, buildPreset(A10C, DEPOT_RIDGE.cas!.recommended.preset)).stores
    const { pilots } = await coopCas(casStartScenario(DEPOT_RIDGE, 'runway'), 2, { stores })
    const [a] = pilots as [CoopPilot]
    const { state, gun } = a.player
    const full = { fuelKg: state.fuelKg, rounds: state.loadedStores.map(s => s.remainingRounds) }
    expect(a.flight.startedOnRunway).toBe(true)
    gun['remainingRounds'] = 3
    state.fuelKg = 100
    for (const store of state.loadedStores) store.remainingRounds = 0

    const downAtMs = performance.now()
    await lose(pilots, a)
    await until(pilots, () => !a.flight.respawning, 'he never got a new jet')
    const waitedMs = performance.now() - downAtMs
    expect(waitedMs).toBeGreaterThan(4900)
    expect(waitedMs).toBeLessThan(6500)

    const [task] = DEPOT_RIDGE.cas!.tasks as [CasTask]
    expectNearIP(a, task)
    const sa8 = task.roster.find(u => u.targetId === 'sa8')!
    expect(distanceM(spot(a), { north: sa8.positionNED[0], east: sa8.positionNED[1] })).toBeGreaterThanOrEqual(12_000)
    expect(a.player.enginesStarted).toBe(true)
    expect(state.fuelKg).toBe(full.fuelKg)
    expect(state.loadedStores.map(s => s.remainingRounds)).toEqual(full.rounds)
    expect(gun.getRoundsRemaining()).toBe(A10C.gunSpec!.totalRounds)
  }, 20_000)

  it('a pilot can come back any number of times', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const a = pilots[0]!
    const first: number[][] = []
    for (let loss = 1; loss <= 5; loss++) {
      await lose(pilots, a, loss % 2 === 0)
      expect(a.flight.sessionDeaths).toBe(loss)
      back(a)
      expectNearIP(a, ARMOUR)
      first.push([...a.player.state.positionNED])
      expect(first.at(-1)).toEqual(first[0])
      await step(pilots, 0.2)
      expect(a.flight.respawning).toBe(false)
      expect(a.flight.briefing.brief).toBe(ARMOUR.brief)
    }
  }, 20_000)

  it('two pilots lost together come back apart', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    for (const p of pilots) await lose(pilots, p)
    pilots.forEach(back)
    const [a, b] = pilots.map(spot) as [MapPoint, MapPoint]
    expect(distanceM(a, b)).toBeCloseTo(800, 6)
  }, 20_000)
})

describe('the same tasking again', () => {
  it('a respawned pilot has the current tasking without a spoken brief', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    await briefed(pilots)
    a.bomb([TANK_A])
    await fell(pilots, TANK_A)
    await lose(pilots, a)
    await listen(pilots, () => reports(b).length > 0, 'the team did not get his last report')
    expect(reports(b)[0]).toMatch(/^Pilot1, Axe 21: One tank destroyed, one tank, one truck remaining/)
    expect(a.flight.briefing.brief).toBeNull()
    a.flight.nav.route = []

    const before = a.texts().length
    back(a)
    await step(pilots, 8)
    expect(a.flight.briefing.lines.map((l: { text: string }) => l.text)).toEqual(linesOf(ARMOUR))
    expect(a.flight.briefing.delivered).toHaveLength(9)
    expect(a.flight.kneeboard.update.mock.lastCall[0].delivered).toHaveLength(9)
    expect(a.flight.nav.route.map((p: { name: string }) => p.name)[0]).toContain(ARMOUR.brief.ip.name)
    expect(a.player.podCueNED!.slice(0, 2)).toEqual([ARMOUR.brief.target.north, ARMOUR.brief.target.east])
    expect(a.texts().slice(before).filter(text => linesOf(ARMOUR).includes(text) || /remaining/.test(text))).toEqual([])
    a.controls.sayAgain = true
    a.flight.tick(DT)
    a.controls.sayAgain = false
    await listen(pilots, () => a.texts().slice(before).includes(linesOf(ARMOUR)[0]!), 'Say Again is dead')
  }, 20_000)

  it('a respawned pilot can ask for a mark, and sees the one that is up', async () => {
    const { pilots, host } = await coopCas(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const mark = () => host.getMatchState().mission!.mark
    await briefed(pilots)
    await lose(pilots, a)
    back(a)
    // He comes back heading in: that run gets its mark.
    await until(pilots, () => a.texts().some(text => /Mark on top/.test(text)), 'he got no mark')
    expect(mark()).toMatchObject({ seq: 1 })
    // The clocks a mark is timed by, in the server and in every game: it is down by the time he is back.
    for (const clock of [Date, performance]) {
      const now = clock.now.bind(clock)
      vi.spyOn(clock, 'now').mockImplementation(() => now() + 6000)
    }
    await lose(pilots, a)
    back(a)
    await step(pilots, 0.5)
    expect(a.flight.casMarks.mark.originNED).toEqual(b.flight.casMarks.mark.originNED)
    expect(a.flight.casMarks.mark.transitSec).toBe(0)
    expect(a.texts().filter(text => /Mark on the way/.test(text))).toHaveLength(1)
    expect(mark()).toMatchObject({ seq: 1 })
  }, 20_000)

  it('passes after a respawn are numbered, reported and judged', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.release('gbu12').impact(0, 0)
    await lose(pilots, a)
    // The team works on while he is out.
    b.bomb([TREELINE.targetIds[0]!])
    await fell(pilots, TREELINE.targetIds[0]!)
    await listen(pilots, () => reports(b).length === 2, 'the team missed a report')
    back(a)
    await step(pilots, 0.2)

    // From the west, where only a northbound attack is allowed, with a weapon nobody asked for.
    const { north, east } = TREELINE.brief.target
    const [target] = TREELINE.targetIds.slice(1) as [string]
    const down = a.unit(target)!.state.positionNED[2]
    a.release('mk82', { positionNED: [north, east - 500, down - 300], velocityNED: [0, 150, 90] }).impact(north, east)
    await listen(pilots, () => reports(b).length === 3, 'his pass was not reported to the team')
    expect(reports(b)[2]).toMatch(/^Pilot1, Axe 21: No effect\. One tank remaining/)
    expect(a.texts()).toContain('Axe 21: Off heading, wrong ordnance.')
    expect(a.flight.casBda.history.map((r: { passId: number }) => r.passId)).toEqual([1, 2])
    expect(passes(a).map((p: { passId: number; deviations: unknown[] }) => [p.passId, p.deviations.length])).toEqual([[1, 0], [2, 2]])
  }, 20_000)

  it('a target the team destroyed while he was out can be the last but one', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    await lose(pilots, a)
    b.bomb([TREELINE.targetIds[0]!])
    await fell(pilots, TREELINE.targetIds[0]!)
    back(a)
    a.bomb([TREELINE.targetIds[1]!])
    await listen(pilots, () => pilots.every(p => p.flight.casSync.task === 1), 'the task was not closed')
    expect(reports(b).at(-1)).toMatch(/^Pilot1, Axe 21: One tank destroyed, no targets remaining$/)
  }, 20_000)

  it('a bomb he dropped before the loss counts for the team and opens no pass', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 2, { weapons: true })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const [north, east, down] = a.unit(TRUCK)!.state.positionNED
    a.player.bombs.drop(BOMB_SPECS['mk82']!, [north, east, down - 1500], [0, 0, 0], [1, 0, 0, 0])
    await step(pilots, 1)
    await lose(pilots, a)
    back(a)
    expect(a.player.bombs.outstandingCount).toBe(1)
    const reported = a.flight.casBda.history.length
    await fell(pilots, TRUCK)
    await step(pilots, 7)
    expect(b.client.getScore(a.id).groundKills).toBe(1)
    expect(a.flight.casBda.history).toHaveLength(reported)
    expect(a.flight.casBda.openPassId).toBeNull()
    a.bomb([TANK_B])
    await listen(pilots, () => reports(b).some(text => /One tank destroyed, one tank remaining/.test(text)), 'his next pass miscounts')
  }, 30_000)

  it('a lost pilot\'s task is listed once in his record', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    for (let loss = 0; loss < 2; loss++) {
      await lose(pilots, a)
      back(a)
      await step(pilots, 0.1)
    }
    expect(tasksOf(a)).toEqual(['treeline'])
    await lose(pilots, a)
    b.bomb(TREELINE.targetIds)
    await until(pilots, () => !!a.unit(COLUMN.targetIds[0]!), 'his world did not keep up')
    back(a)
    await step(pilots, 0.1)
    await lose(pilots, a)
    back(a)
    await step(pilots, 0.1)
    expect(tasksOf(a)).toEqual(['treeline', 'column'])
  }, 20_000)
})

describe('another tasking', () => {
  it('a task that changed during the respawn is taken up at its own IP', async () => {
    const runway: ScenarioDescriptor = casStartScenario(TIMBER_EDGE, 'runway')
    const { pilots } = await coopCas(runway)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    await lose(pilots, a)
    b.bomb(TREELINE.targetIds)
    await until(pilots, () => !!a.unit(COLUMN.targetIds[0]!), 'his world did not keep up')
    const before = a.texts().length
    back(a)
    expectNearIP(a, COLUMN)
    expect(a.flight.briefing.brief).toBe(COLUMN.brief)
    expect(a.flight.casSync.task).toBe(1)
    // It is news to him, so it is read, and once.
    await listen(pilots, () => a.texts().includes(linesOf(COLUMN)[8]!), 'the new brief was not read')
    await settle()
    const said = a.texts().slice(before)
    expect(said.filter(text => text === linesOf(COLUMN)[0])).toHaveLength(1)
    expect(said.filter(text => linesOf(TREELINE).includes(text) && !linesOf(COLUMN).includes(text))).toEqual([])
    a.bomb([COLUMN.targetIds[0]!])
    await listen(pilots, () => reports(b).some(text => /^Pilot1, Axe 21: .*two trucks remaining/.test(text)), 'his pass was not reported')
  }, 20_000)
})
