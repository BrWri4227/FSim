/** The JTAC's one mark for a team: asked for by any pilot, granted by the server, seen by all. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
import { waitFor } from '../../test/multiplayerClients'
import { CAS_MARK_BURN_SEC, CAS_MARK_TRANSIT_SEC } from '../../shared/combat/groundRules'
import { JTAC_LASER_SOURCE } from '../battlefield/CasMarks'
import { POD_LASER_SOURCE } from '../battlefield/Marks'
import { A10C } from '../data/aircraft/a10c'
import { buildPreset } from '../data/hardpoints/presets'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { buildStationLoadout } from '../data/weapons/stationLoadout'
import { bearingDeg } from '../mission/cas/Brief'
import type { CasTask } from '../mission/cas/CasCatalog'
import { DEPOT_RIDGE, OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'
import { getTrailFields } from '../scene/TrailSmoke'
import type { Vec3 } from '../types/common'
import type { ScenarioDescriptor } from '../types/mission'

const { coopCas, launch, until, step, joinClient } = coopCasGames()

const LIFE_SEC = CAS_MARK_TRANSIT_SEC + CAS_MARK_BURN_SEC
const ON_THE_WAY = 'Axe 21: Mark on the way'
const [TREELINE, COLUMN] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]

/** Both clocks a mark is timed by run on by this much, in the server and in every game. */
let skewMs = 0
beforeEach(() => {
  skewMs = 0
  const wall = Date.now.bind(Date)
  const uptime = performance.now.bind(performance)
  vi.spyOn(Date, 'now').mockImplementation(() => wall() + skewMs)
  vi.spyOn(performance, 'now').mockImplementation(() => uptime() + skewMs)
})
afterEach(() => { vi.restoreAllMocks() })

/** Seconds go by for everyone. The sim runs the last of them. */
const wait = async (pilots: readonly CoopPilot[], seconds: number, flownSec = Math.min(seconds, 1)) => {
  skewMs += (seconds - flownSec) * 1000
  for (let left = flownSec; left > 1e-6; left -= 0.1) {
    skewMs += 100
    await step(pilots, 0.1)
  }
}

/** Over the IP, this far off the bearing to the target. */
function pose(pilot: CoopPilot, { brief }: CasTask, offDeg = 0) {
  pilot.over(brief.ip.north, brief.ip.east)
  const rad = (bearingDeg(brief.ip, brief.target) + offDeg) * Math.PI / 180
  pilot.player.state.velocityNED = [Math.cos(rad) * 150, Math.sin(rad) * 150, 0]
}

const smokes = new WeakMap<CoopPilot, () => { north: number; east: number }[]>()
/** Where this pilot's game has laid coloured smoke, one entry for each place. */
const smoke = (pilot: CoopPilot) => {
  const seen = new Map(smokes.get(pilot)!().map(at => [`${at.north},${at.east}`, at]))
  return [...seen.values()]
}
function watch(pilot: CoopPilot) {
  const spawn = vi.spyOn(getTrailFields(pilot.scene).smoke, 'spawn')
  smokes.set(pilot, () => spawn.mock.calls.map(([p]) => p)
    .filter(p => p.r > 0.8 && (p.g < 0.1 || p.g > 0.94))
    .map(p => ({ north: -p.z, east: p.x })))
}
const laid = (pilot: CoopPilot) => smokes.get(pilot)!().length
const markCalls = (p: CoopPilot) => p.texts().filter(text => text.includes('Mark on'))
/** Every pilot has been told of this many marks landing. News takes real time, so no count of sim seconds will do. */
const landed = (pilots: readonly CoopPilot[], marks: number) => until(pilots,
  () => pilots.every(p => markCalls(p).length === 2 * marks), `mark ${marks} was not called to everyone`)
const spot = (p: CoopPilot) => p.player.marks['spots'].get(JTAC_LASER_SOURCE)

/** A team over the IP that has heard its brief, crossing: nobody is heading in yet. */
async function team(scenario: ScenarioDescriptor, count = 2, options: Parameters<typeof coopCas>[2] = {}) {
  const game = await coopCas(scenario, count, options)
  const task = scenario.cas!.tasks[0]!
  for (const pilot of game.pilots) {
    pilot.flight.briefing.takeAsRead(task.brief)
    pose(pilot, task, 90)
    // The air start faces the target; that run is not the one on trial.
    pilot.flight.casMarks['requested'] = false
    watch(pilot)
  }
  await step(game.pilots, 0.1)
  const mark = () => game.host.getMatchState().mission!.mark
  return { ...game, task, mark }
}

describe('one mark for the team', () => {
  it('one mark stands at the same point for both pilots', async () => {
    const { pilots, task } = await team(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    pose(a, task)
    await landed(pilots, 1)
    await step(pilots, 1)
    expect(markCalls(a)[0]).toBe(ON_THE_WAY)
    expect(markCalls(a)[1]).toContain('Mark on top. From mark, ')
    expect(markCalls(b)).toEqual(markCalls(a))
    expect(smoke(a)).toHaveLength(1)
    expect(smoke(b)).toEqual(smoke(a))
  }, 20_000)

  it('two pilots heading in together get one mark', async () => {
    const { pilots, task, mark } = await team(OPEN_FIELD)
    for (const pilot of pilots) pose(pilot, task)
    await landed(pilots, 1)
    await wait(pilots, 3, 3)
    for (const pilot of pilots) {
      expect(markCalls(pilot)).toHaveLength(2)
      expect(smoke(pilot)).toEqual(smoke(pilots[0]!))
    }
    expect(smoke(pilots[0]!)).toHaveLength(1)
    expect(mark()).toMatchObject({ seq: 1 })
  }, 20_000)

  it('a faded mark is renewed for the team by any pilot', async () => {
    const { pilots, task, mark } = await team(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    pose(a, task)
    await landed(pilots, 1)
    pose(a, task, 90)
    pose(b, task)
    await wait(pilots, 3, 3)
    expect(mark()).toMatchObject({ seq: 1 })
    pose(b, task, 90)
    await wait(pilots, LIFE_SEC, 0.5)
    const burnt = pilots.map(laid)
    await wait(pilots, 1)
    expect(pilots.map(laid)).toEqual(burnt)

    pose(b, task)
    await landed(pilots, 2)
    await step(pilots, 0.5)
    expect(mark()).toMatchObject({ seq: 2 })
    for (const pilot of pilots) {
      expect(smoke(pilot)).toHaveLength(2)
      expect(smoke(pilot)).toEqual(smoke(a))
    }
  }, 30_000)

  it('both pilots can use the JTAC laser', async () => {
    const stores = buildStationLoadout(A10C, buildPreset(A10C, 'MIXED_CAS')).stores
    const { pilots, task, mark } = await team(TIMBER_EDGE, 2, { stores })
    const code = task.brief.laserCode
    pose(pilots[1]!, task)
    await until(pilots, () => pilots.every(p => spot(p)), 'the laser is not on for both')
    for (const pilot of pilots) {
      expect(markCalls(pilot)).toEqual([ON_THE_WAY, 'Axe 21: Mark on top'])
      const { positionNED } = pilot.unit(mark()!.aimId)!.state
      // The spot search of a pod straight above the tank, on the code its own game loaded.
      expect(pilot.player.targetingPod!.state.laserCode).toBe(code)
      expect(pilot.player.marks.visibleLaser({
        code: pilot.player.targetingPod!.state.laserCode, axisNED: [0, 0, 1], halfFovDeg: 5, maxRangeM: 10_000,
        positionNED: [positionNED[0], positionNED[1], positionNED[2] - 3000], ignoreSourceId: POD_LASER_SOURCE,
      })?.positionNED).toEqual(positionNED)
    }
  }, 20_000)

  it('a mark request that does not fit the task is ignored', async () => {
    const { pilots, task, host, mark } = await team(TIMBER_EDGE)
    const [gone, stands] = task.targetIds as [string, string]
    const threat = task.roster.find(u => u.role !== 'TARGET')!.id
    pilots[0]!.bomb([gone])
    await until(pilots, () => pilots.every(p => p.wrecks().includes(gone)), 'the tank did not fall')
    const { startedAtMs } = host.getMatchState()
    const good = { type: 'cas-mark-request' as const, startedAtMs, task: 0, aimId: stands }
    for (const bad of [
      { aimId: 'nobody' }, { aimId: threat }, { aimId: gone }, { aimId: COLUMN.targetIds[0]! }, { aimId: 7 },
      { task: 1 }, { task: -1 }, { task: 1, aimId: COLUMN.targetIds[0]! }, { startedAtMs: startedAtMs - 1 },
    ]) host['send']({ ...good, ...bad } as never)
    await wait(pilots, 0.5)
    expect(mark()).toBeUndefined()
    expect(pilots.flatMap(markCalls)).toEqual([])
    host['send'](good)
    await until(pilots, () => mark()?.aimId === stands, 'the good one was not granted')
  }, 20_000)

  it('Depot Ridge has no mark to ask for', async () => {
    const { pilots, task, host, mark } = await team(DEPOT_RIDGE)
    for (const pilot of pilots) pose(pilot, task)
    host.sendCasMarkRequest(0, task.targetIds[0]!)
    await wait(pilots, 2, 2)
    expect(mark()).toBeUndefined()
    expect(pilots.flatMap(markCalls)).toEqual([])
  }, 20_000)
})

describe('a mark as targets fall and pilots come and go', () => {
  it('a mark whose target dies on the way is replaced for the team', async () => {
    const { pilots, task, mark } = await team(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    pose(a, task)
    await until(pilots, () => pilots.every(p => markCalls(p).length === 1), 'no mark was granted')
    const first = mark()!.aimId
    b.bomb([first])
    await until(pilots, () => mark()?.seq === 2, 'no other mark was granted')
    expect(mark()!.aimId).not.toBe(first)
    await until(pilots, () => pilots.every(p => markCalls(p).some(text => text.includes('on top'))), 'it never landed')
    await step(pilots, 0.5)
    for (const pilot of pilots) {
      expect(markCalls(pilot).slice(0, 2)).toEqual([ON_THE_WAY, ON_THE_WAY])
      expect(markCalls(pilot)).toHaveLength(3)
      expect(smoke(pilot)).toHaveLength(1)
      expect(smoke(pilot)).toEqual(smoke(a))
    }
  }, 20_000)

  it('the JTAC laser goes out for everyone with its target', async () => {
    const { pilots, task, mark } = await team(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    pose(a, task)
    await until(pilots, () => pilots.every(p => spot(p)), 'the laser is not on for both')
    const first = mark()!.aimId
    pose(a, task, 90)
    b.bomb([first])
    await until(pilots, () => pilots.every(p => !spot(p)), 'the laser is still on')
    await wait(pilots, 2, 2)
    expect(mark()).toBeUndefined()
    // The next run gets the tank that stands.
    pose(b, task)
    await until(pilots, () => pilots.every(p => spot(p)), 'the laser did not come back')
    expect(mark()!.aimId).not.toBe(first)
  }, 20_000)

  it('smoke on the ground burns on when its target dies', async () => {
    const { pilots, task, mark } = await team(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    pose(a, task)
    await landed(pilots, 1)
    await wait(pilots, 5)
    pose(a, task, 90)
    b.bomb([mark()!.aimId])
    await until(pilots, () => pilots.every(p => p.wrecks().length === 1), 'the target did not fall')
    const before = pilots.map(laid)
    await wait(pilots, 2, 2)
    for (const [i, pilot] of pilots.entries()) {
      expect(laid(pilot)).toBeGreaterThan(before[i]!)
      expect(markCalls(pilot)).toHaveLength(2)
      expect(smoke(pilot)).toHaveLength(1)
    }
  }, 20_000)

  it('a late pilot sees the rest of the mark and hears no call', async () => {
    const { pilots, task, server, mark } = await team(OPEN_FIELD)
    const [a] = pilots as [CoopPilot]
    pose(a, task)
    await landed(pilots, 1)
    pose(a, task, 90)
    await wait(pilots, 30)
    const client = await joinClient(server.port, 'Charlie', 'a10c')
    expect(client.getMatchState().mission!.mark!.ageSec).toBeGreaterThanOrEqual(30)
    // Time in the lobby counts too.
    await wait(pilots, 10)
    const charlie = await launch(client, OPEN_FIELD)
    watch(charlie)
    const everyone = [...pilots, charlie]
    await wait(everyone, 1)
    expect(smoke(charlie)).toEqual(smoke(a))
    expect(smoke(charlie)).toHaveLength(1)
    await wait(everyone, LIFE_SEC - 50)
    const burning = laid(charlie)
    await wait(everyone, 1)
    expect(laid(charlie)).toBeGreaterThan(burning)
    await wait(everyone, 12)
    const burnt = laid(charlie)
    await wait(everyone, 1)
    expect(laid(charlie)).toBe(burnt)
    expect(markCalls(charlie)).toEqual([])
    expect(mark()).toMatchObject({ seq: 1 })
  }, 30_000)

  it('a pilot back in a new jet sees the mark that is there', async () => {
    const { pilots, task } = await team(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    b.player.state.ejected = true
    await step([b], 0.1)
    expect(b.flight.respawning).toBe(true)
    pose(a, task)
    await until(pilots, () => !!spot(a), 'the laser is not on')
    await wait(pilots, 5)
    expect(spot(b)).toBeUndefined()
    b.flight.completeRespawn()
    await step(pilots, 0.2)
    expect(spot(b)).toEqual(spot(a))
    expect(markCalls(b)).toEqual([])
  }, 20_000)

  it('a new task clears the old mark, and a pilot still on the old one sees neither until he takes it', async () => {
    const { pilots, task, host, mark } = await team(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    pose(a, task)
    await until(pilots, () => pilots.every(p => spot(p)), 'the laser is not on for both')
    b.bomb(TREELINE.targetIds)
    await until(pilots, () => host.getMatchState().mission!.leg === 1, 'the second task did not open')
    await step(pilots, 0.1)
    expect(mark()).toBeUndefined()
    expect(pilots.map(spot)).toEqual([undefined, undefined])

    // Alpha takes the column; Bravo is still waiting for his last report.
    const hold = vi.spyOn(b.flight, 'readyForTasking').mockReturnValue(false)
    await until(pilots, () => {
      a.radio.finish()
      return a.flight.casSync.task === 1
    }, 'he never got the second task')
    a.flight.briefing.takeAsRead(COLUMN.brief)
    pose(a, COLUMN)
    await until(pilots, () => smoke(a).length === 1, 'the column was not marked')
    const calls = markCalls(b).length
    expect(b.flight.casSync.task).toBe(0)
    expect(smoke(b)).toEqual([])
    await wait(pilots, 5)

    hold.mockRestore()
    await until(pilots, () => {
      b.radio.finish()
      return b.flight.casSync.task === 1
    }, 'he never got it either')
    await step(pilots, 1)
    expect(smoke(b)).toEqual(smoke(a))
    expect(markCalls(b)).toHaveLength(calls)
  }, 30_000)

  it('a handover changes nothing about a burning mark', async () => {
    const { pilots, task, clients } = await team(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    pose(a, task)
    await landed(pilots, 1)
    await wait(pilots, 5)
    a.leaveCockpit()
    await waitFor(() => clients[1]!.isSimulator(), 'the battlefield was not handed over')
    const before = laid(b)
    await wait([b], 2, 2)
    expect(laid(b)).toBeGreaterThan(before)
    expect(smoke(b)).toHaveLength(1)
    expect(markCalls(b)).toHaveLength(2)
    expect(clients[1]!.getMatchState().mission!.mark).toMatchObject({ seq: 1 })
  }, 20_000)

  it('a laser bomb never follows a teammate\'s laser', async () => {
    const stores = buildStationLoadout(A10C, buildPreset(A10C, 'MIXED_CAS')).stores
    const { pilots, task } = await team(TIMBER_EDGE, 2, { stores, weapons: true })
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const [first] = task.targetIds as [string]
    const [north, east, down] = a.unit(first)!.state.positionNED
    /** Both jets held south of the tank with it in view, everything aboard working. */
    const hold = async (seconds: number) => {
      const position: Vec3 = [north - 900, east, down - 400]
      const velocity: Vec3 = [0, 150, 0] // Not a run in: the JTAC's laser stays off.
      for (let i = 0; i < seconds * 60; i++) {
        for (const { player, flight } of pilots) {
          Object.assign(player.state, {
            positionNED: position, velocityNED: velocity, attitudeQuat: [1, 0, 0, 0], onGround: false,
            sv: [...position, ...velocity, 1, 0, 0, 0, 0, 0, 0],
          })
          flight.tick(DT)
        }
        if (i % 6 === 0) await settle()
      }
    }
    const lase = (pilot: CoopPilot) => {
      const pod = pilot.player.targetingPod!
      pod.state.active = true
      expect(pod.lockEntity(first, pilot.units())).toBe(true)
      pod.state.laserOn = true
    }
    const spots = (pilot: CoopPilot) => [...pilot.player.marks['spots'].keys()]
    /** Bravo's bomb, let go high over a point 60 m short of the tank. */
    const drop = () => b.player.bombs.drop(BOMB_SPECS['gbu12']!, [north - 60, east, down - 600], [0, 0, 0], [1, 0, 0, 0])

    expect(a.player.targetingPod!.state.laserCode).toBe(b.player.targetingPod!.state.laserCode)
    lase(a)
    await hold(0.5)
    expect([spots(a), spots(b)]).toEqual([[POD_LASER_SOURCE], []])
    drop()
    await hold(14)
    expect(b.player.bombs.outstandingCount).toBe(0)
    expect(b.unit(first)).toBeDefined()

    lase(b)
    await hold(0.5)
    expect(spots(b)).toEqual([POD_LASER_SOURCE])
    drop()
    await hold(14)
    await until(pilots, () => pilots.every(p => p.wrecks().includes(first)), 'his own laser did not guide it')
  }, 40_000)
})
