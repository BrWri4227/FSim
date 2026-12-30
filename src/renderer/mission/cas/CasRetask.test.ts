/**
 * Timber Edge's second tasking: it follows the first one's damage report and a
 * short pause, on the real launch, spawn, tick, weapons, report and mission
 * verdict. The radio is a stand-in that holds each call until the test ends it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

import { casSortie } from '../../../test/casOpenField'
import { fakeRadio, settle, stubBrowser } from '../../../test/casSession'
import { A10C } from '../../data/aircraft/a10c'
import { buildPreset } from '../../data/hardpoints/presets'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import type { FlightResult } from '../../types/mission'
import type { Vec3 } from '../../types/common'
import { JTAC_LASER_SOURCE, MARK_TRANSIT_SEC, MAX_MARK_OFFSET_M } from '../../battlefield/CasMarks'
import { getGroundClearance } from '../../scene/PlaceholderMeshes'
import { HOME } from '../../scene/Fields'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import { getTrailFields } from '../../scene/TrailSmoke'
import type { CasStart } from '../../ui/CasBriefingScreen'
import { getScenarioById } from '../scenarios'
import { briefLines, distanceM } from './Brief'
import { END_PAUSE_SEC } from './CasBda'
import { TIMBER_EDGE_CAS } from './CasCatalog'
import { SOLO_SERVICE } from '../GroundService'
import { CasRetask, RETASK_PAUSE_SEC } from './CasRetask'
import { MissionTracker, type MissionTickState } from '../MissionTracker'

const FIRST = () => TIMBER_EDGE_CAS.tasks[0]!
const SECOND = () => TIMBER_EDGE_CAS.tasks[1]!
const lineOne = () => briefLines(SECOND().brief)[0]!.text

beforeEach(() => {
  stubBrowser()
  // Only the timers: a settle is then immediate, and the end of mission can be run out.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A radio whose calls each take `durationSec` to play, ended by the test. */
function heldRadio(durationSec = 30) {
  const radio = fakeRadio()
  const voice = {
    play: (request: Parameters<typeof radio.play>[0]) => radio.play({
      ...request, onStart: start => request.onStart?.({ ...start, durationSec }),
    }),
    whenIdle: radio.whenIdle,
  }
  return { radio, voice }
}

/** The real Timber Edge sortie with the Mixed CAS load. */
async function timber(start: CasStart = 'air') {
  const { radio, voice } = heldRadio()
  const stores = buildStationLoadout(A10C, buildPreset(A10C, 'MIXED_CAS')).stores
  const s = await casSortie(getScenarioById('cas_timber_edge')!, { judged: true, stores, voice, start })
  const first = s.units.filter(u => u.role === 'TARGET')
  const ground = () => s.em.getGroundTargets()
  /** The second tasking's units that are in the world. */
  const spawned = () => {
    const ids = new Set(SECOND().roster.map(u => u.id))
    return ground().filter(u => ids.has(u.entityId))
  }
  const heard = () => radio.calls.map(call => call.text)
  /** Every call on the air is heard to its end, and any that follows it. */
  const hearAll = async () => {
    for (let i = 0; i < 40; i++) {
      radio.finish()
      await settle()
    }
  }
  /** A real gun pass, the first set destroyed, and the pass closed: the report is now playing. */
  const report = async () => {
    await s.burst(s.clear)
    s.kill(...first)
    await s.quiet()
  }
  /** Put the jet somewhere on a heading, level, and let the tick carry it. */
  const turn = (headingDeg: number, north = 9000, east = 4000) => {
    const rad = (headingDeg * Math.PI) / 180
    const half = rad / 2
    const q: [number, number, number, number] = [Math.cos(half), 0, 0, Math.sin(half)]
    const velocity: Vec3 = [Math.cos(rad) * 150, Math.sin(rad) * 150, 0]
    const position: Vec3 = [north, east, -1500]
    Object.assign(s.player.state, {
      positionNED: position, velocityNED: velocity, attitudeQuat: q, onGround: false,
      sv: [...position, ...velocity, ...q, 0, 0, 0],
    })
  }
  const runSec = (sec: number) => s.run(Math.round(sec * 60))
  const results = () => s.onComplete.mock.calls.map(c => (c[0] as FlightResult).outcome)
  return { ...s, radio, first, ground, spawned, heard, hearAll, report, turn, runSec, results }
}

/** The report heard and the pause over. */
async function retasked() {
  const s = await timber()
  await s.report()
  await s.hearAll()
  await s.runSec(RETASK_PAUSE_SEC + 0.1)
  expect(s.spawned()).toHaveLength(SECOND().roster.length)
  return s
}

describe('the pause after a report', () => {
  const report = (generation: number, taskReported: boolean) => ({ generation, taskReported })

  it('runs two sim seconds from the report, afresh for each one', () => {
    const retask = new CasRetask()
    expect(retask.due(10, report(1, false))).toBe(false)
    expect(retask.due(20, report(1, true))).toBe(false)
    expect(retask.due(20 + RETASK_PAUSE_SEC - 0.1, report(1, true))).toBe(false)
    expect(retask.due(20 + RETASK_PAUSE_SEC, report(1, true))).toBe(true)
    // A new tasking starts over, whatever time the last one was reported at.
    expect(retask.due(30, report(2, false))).toBe(false)
    expect(retask.due(40, report(2, true))).toBe(false)
    expect(retask.due(40 + RETASK_PAUSE_SEC, report(2, true))).toBe(true)
  })

  it('is what releases a CAS mission\'s next leg, not the clock', () => {
    const scenario = getScenarioById('cas_timber_edge')!
    const tracker = new MissionTracker(scenario, { enemies: 0, groundTargets: 9 })
    for (const id of FIRST().targetIds) tracker.recordGroundDestroyed(id)
    const state = (over: Partial<MissionTickState>): MissionTickState => ({
      elapsedSec: 0, enemyKills: 0, groundKills: 2, enemiesRemaining: 0, groundRemaining: 7,
      playerEjected: false, playerKilled: false, ...over,
    })
    expect(tracker.evaluate(state({})).phaseToStart).toBeNull()
    const late = tracker.evaluate(state({ elapsedSec: 600 }))
    expect([late.phaseToStart, late.outcome]).toEqual([null, null])
    expect(tracker.evaluate(state({ elapsedSec: 600, nextTaskReady: true })).phaseToStart).toBe(1)
  })
})

describe('the first brief', () => {
  it('does not start once its targets are gone', async () => {
    const s = await timber('runway')
    s.kill(...s.first)
    s.turn(0, FIRST().brief.ip.north, FIRST().brief.ip.east)
    await s.runSec(1)
    expect(s.heard()).not.toContain(briefLines(FIRST().brief)[0]!.text)
  })
})

describe('the second tasking', () => {
  it('continues with the same required column after its non-briefed trucks are lost', async () => {
    const s = await retasked()
    const neutral = s.spawned().filter(u => u.role === 'NEUTRAL')
    const required = s.spawned().filter(u => u.role === 'TARGET')
    expect(neutral).toHaveLength(2)
    s.impact()
    s.kill(...neutral)
    await s.quiet()
    expect(s.results()).toEqual([])
    expect(s.spawned().filter(u => u.role === 'TARGET')).toEqual(required)
    expect(s.spawned().filter(u => u.role === 'NEUTRAL')).toEqual([])
  })

  it('is about three kilometres off, with its own units, IP and a white WP mark', () => {
    const [first, second] = [FIRST(), SECOND()]
    const apart = distanceM(first.brief.target, second.brief.target)
    expect(apart).toBeGreaterThan(2500)
    expect(apart).toBeLessThan(3500)
    expect(second.brief.ip.name).not.toBe(first.brief.ip.name)
    expect(second.brief.mark).toBe('white WP')
    expect(briefLines(second.brief)[6]!.phrase).toBe('Line 7. Mark is white WP')
    expect(second.targetIds).toHaveLength(3)
    expect(second.roster.slice(-2).map(u => [u.id, u.role])).toEqual([
      ['gt:cas_timber_edge:column:4', 'NEUTRAL'], ['gt:cas_timber_edge:column:5', 'NEUTRAL'],
    ])
    expect(second.roster.filter(u => u.role === 'FRIENDLY')).toEqual([])
    expect(second.targetIds.filter(id => first.targetIds.includes(id))).toEqual([])
  })

  it('waits for the report to play out, then two sim seconds, whatever the jet is doing', async () => {
    const s = await timber()
    await s.report()
    expect(s.flight.casBda.history).toHaveLength(1)
    s.turn(270)
    await s.runSec(6) // longer than an ordinary mission's next leg waits
    expect(s.spawned()).toEqual([])
    expect(s.flight.briefing.brief).toBe(FIRST().brief)

    await s.hearAll()
    await s.runSec(RETASK_PAUSE_SEC - 0.1)
    expect(s.spawned()).toEqual([])
    const before = { at: [...s.player.state.positionNED], stores: s.player.state.loadedStores }
    const calls = s.heard().length
    await s.runSec(0.2)

    expect(s.spawned().map(u => [u.entityId, u.role, ...u.state.positionNED.map(Math.round)])).toEqual(
      SECOND().roster.map(u => [u.id, u.role, ...u.positionNED.map(Math.round)]))
    // Read at once, with no wait for the new IP.
    expect(s.flight.briefing.brief).toBe(SECOND().brief)
    expect(s.flight.briefing.started).toBe(true)
    expect(s.heard().slice(calls)).toEqual([lineOne()])
    expect(s.flight.briefing.delivered.map((l: { number: number }) => l.number)).toEqual([1])

    const { target, ip } = SECOND().brief
    expect(s.nav.route.map(p => p.name)).toEqual([`IP ${ip.name}`, 'TGT'])
    expect(s.nav.route[1]).toMatchObject({ north: target.north, east: target.east })
    expect(s.desk.setTasking.mock.lastCall![0]).toMatchObject({ ip, target: { north: target.north, east: target.east } })
    expect(s.player.podCueNED!.slice(0, 2)).toEqual([target.north, target.east])
    expect(s.hud.notifyPhase).toHaveBeenCalledTimes(2)
    expect(s.audioManager.speakUtterance).not.toHaveBeenCalled()
    // The first report is kept, and the jet and its load carry on as they were.
    expect(s.flight.casBda.history.map((r: { taskId: string }) => r.taskId)).toEqual(['treeline'])
    expect(s.flight.casBda.generation).toBe(2)
    expect(s.player.state.loadedStores).toBe(before.stores)
    expect(distanceM(
      { north: before.at[0]!, east: before.at[1]! },
      { north: s.player.state.positionNED[0], east: s.player.state.positionNED[1] })).toBeLessThan(40)
    expect(s.results()).toEqual([])
  })

  it('comes once, through Say Again and long after', async () => {
    const s = await retasked()
    const units = s.ground().length
    s.controls.sayAgain = true
    await s.fly(1)
    s.controls.sayAgain = false
    await s.hearAll()
    await s.flySec(10)
    expect(s.ground()).toHaveLength(units)
    expect(s.flight.casBda.generation).toBe(2)
    expect(s.hud.notifyPhase).toHaveBeenCalledTimes(2)
  })

  it('still comes when the report is never heard out', async () => {
    const stores = buildStationLoadout(A10C, buildPreset(A10C, 'MIXED_CAS')).stores
    const s = await casSortie(getScenarioById('cas_timber_edge')!, { judged: true, stores })
    await s.burst(s.clear)
    s.kill(...s.units.filter(u => u.role === 'TARGET'))
    await s.quiet()
    await s.flySec(10) // the radio never ends the call
    expect(s.flight.briefing.brief).toBe(SECOND().brief)
  })

  it('leaves the first tanks alive to be counted only once both are gone', async () => {
    const s = await timber()
    await s.burst(s.clear)
    s.kill(s.first[0]!)
    await s.quiet()
    await s.hearAll()
    await s.flySec(RETASK_PAUSE_SEC + 2)
    expect(s.spawned()).toEqual([])
  })

  it.each<[string, (s: Awaited<ReturnType<typeof timber>>) => void, string[]]>([
    ['a friendly truck is destroyed', s => s.kill(s.units.find(u => u.role === 'FRIENDLY')!), ['failure']],
    ['the pilot is killed', s => { s.player.state.invincible = false; s.player.eject(false) }, ['killed']],
    ['the pilot ejects', s => { s.player.eject(true) }, ['ejected']],
    ['the pilot leaves the mission', s => { s.flight.missionAbortRequested = true }, ['aborted']],
  ])('is never sent when %s during the pause', async (_case, end, outcome) => {
    const s = await timber()
    await s.report()
    await s.hearAll()
    await s.flySec(RETASK_PAUSE_SEC / 2)
    end(s)
    // Past the pause, and as long as an ejection takes to reach the ground.
    for (let sec = 0; sec < 90 && (sec < RETASK_PAUSE_SEC || !s.results().length); sec++) {
      await s.runSec(1)
      await vi.advanceTimersByTimeAsync(5000)
    }
    expect(s.spawned()).toEqual([])
    expect(s.results()).toEqual(outcome)
    expect(s.heard()).not.toContain(lineOne())
  })

  it('is never sent by a sortie that has been closed, and a new one starts at the first', async () => {
    const s = await timber()
    await s.report()
    s.flight.dispose()
    const calls = s.heard().length
    await s.hearAll()
    expect(s.heard()).toHaveLength(calls)

    const again = await timber()
    expect(again.flight.briefing.brief).toBe(FIRST().brief)
    expect(again.flight.casBda.generation).toBe(1)
    await again.flySec(RETASK_PAUSE_SEC + 2)
    expect(again.spawned()).toEqual([])
  })

  it('is not disturbed by the first report ending late', async () => {
    const s = await timber()
    await s.report()
    await s.flySec(35) // past the report's own limit, with the call still open
    expect(s.flight.briefing.brief).toBe(SECOND().brief)
    await s.hearAll()
    await s.flySec(RETASK_PAUSE_SEC + 2)
    expect(s.flight.casBda.generation).toBe(2)
    expect(s.flight.casBda.history).toHaveLength(1)
    expect(s.spawned()).toHaveLength(SECOND().roster.length)
  })
})

describe('what was in the air at the handoff', () => {
  it('lands without being reported on the second tasking, and leaves the pod laser as it was', async () => {
    const s = await timber()
    await s.report()
    await s.hearAll()
    const pod = s.player.targetingPod!
    pod.state.active = true
    pod.state.laserOn = true
    s.bomb('mk82', s.clear, 1200)
    await s.flySec(RETASK_PAUSE_SEC + 0.1)
    expect(s.spawned()).toHaveLength(SECOND().roster.length)
    expect(s.player.bombs.outstandingCount).toBe(1)
    expect([pod.state.laserCode, pod.state.laserOn]).toEqual([FIRST().brief.laserCode, true])

    await s.flySec(20)
    expect(s.player.bombs.outstandingCount).toBe(0)
    await s.quiet()
    expect(s.flight.casBda.history).toHaveLength(1)

    // The next pass on the new tasking is reported as usual.
    await s.burst(s.clear)
    await s.quiet()
    expect(s.flight.casBda.history.map((r: { taskId: string; effect: string }) => [r.taskId, r.effect]))
      .toEqual([['treeline', 'destroyed'], ['column', 'none']])
  })

  it('keeps the point a JDAM was released with', async () => {
    const s = await timber()
    await s.report()
    await s.hearAll()
    const { north, east } = FIRST().brief.target
    s.bomb('gbu38', s.clear, 1500, [...s.player.podCueNED!])
    await s.flySec(RETASK_PAUSE_SEC + 0.1)
    expect(s.player.podCueNED![1]).toBe(SECOND().brief.target.east)
    expect(s.player.bombs['bombs'].map(b => b.aimNED!.slice(0, 2))).toEqual([[north, east]])
  })
})

describe('after the handoff', () => {
  it('does not call destroying a defence of the first tasking No effect', async () => {
    const s = await retasked()
    const zsu = s.ground().find(u => u.spec.id === 'zsu234')!
    s.impact()
    s.kill(zsu)
    await s.quiet()
    await s.hearAll()
    expect(s.heard().filter(text => /remaining/.test(text)).at(-1)).toMatch(/^Axe 21: No targets destroyed\./)
  })

  it('still fails the mission for a friendly of the first tasking', async () => {
    const s = await retasked()
    s.kill(s.units.find(u => u.role === 'FRIENDLY')!)
    await s.flySec(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(s.results()).toEqual(['failure'])
  })

  it('is won by the second set, with its own report and one debrief', async () => {
    const s = await retasked()
    await s.hearAll()
    await s.burst(s.clear)
    s.kill(...s.spawned().filter(u => u.role === 'TARGET'))
    await s.quiet()
    expect(s.results()).toEqual([])
    await s.hearAll()
    await s.flySec(END_PAUSE_SEC + RETASK_PAUSE_SEC + 1)
    await vi.advanceTimersByTimeAsync(5000)

    expect(s.results()).toEqual(['success'])
    expect(s.onComplete.mock.calls[0]![0]).toMatchObject({ objectivesCompleted: 2, objectivesTotal: 2 })
    expect(s.flight.casBda.history.map((r: { taskId: string; final: boolean }) => [r.taskId, r.final]))
      .toEqual([['treeline', true], ['column', true]])
    expect(s.flight.casBda.history[1].call.text)
      .toBe('Axe 21: One tank, two trucks destroyed, no targets remaining')
    expect(s.hud.notifyPhase).toHaveBeenCalledTimes(2)
  })
})

type Timber = Awaited<ReturnType<typeof timber>>

/** Hold the jet heading north at a point while every call on the air is heard out. */
async function listen(s: Timber, at: { north: number; east: number }, sec: number) {
  for (let t = 0; t < sec; t += 0.5) {
    s.turn(0, at.north, at.east)
    await s.runSec(0.5)
    s.radio.finish()
    await settle()
  }
}

/** White puffs on the ground round a point, as map positions. */
function watchWhite(s: Timber) {
  const spawn = vi.spyOn(getTrailFields(s.scene).smoke, 'spawn')
  return (near: { north: number; east: number }) => spawn.mock.calls.map(call => call[0])
    .filter(p => p.r > 0.8 && p.g > 0.8 && p.b > 0.8)
    .map(p => ({ north: -p.z, east: p.x }))
    .filter(p => distanceM(p, near) <= MAX_MARK_OFFSET_M + 100)
}

const onTheWay = (s: Timber) => s.heard().filter(text => text === 'Axe 21: Mark on the way').length
/** Six kilometres short of the second target and outside its IP's reach, on the run-in line. */
const runIn = () => ({ north: SECOND().brief.ip.north, east: SECOND().brief.target.east })

describe.each(['air', 'runway'] as const)('the WP replacement from the %s start', start => {
  it('flies both taskings on one load: laser, report, white WP, report, one debrief', async () => {
    const s = await timber(start)
    const stores = s.player.state.loadedStores
    const white = watchWhite(s)
    const spot = () => s.player.marks['spots'].get(JTAC_LASER_SOURCE)
    // Over IP Flint, nose north: the brief, then the laser.
    await listen(s, FIRST().brief.ip, 12)
    expect(spot()?.code).toBe(FIRST().brief.laserCode)
    expect(white(SECOND().brief.target)).toEqual([])

    await s.report()
    expect(spot()).toBeUndefined() // the lased tank is a wreck
    await s.hearAll()
    await s.runSec(RETASK_PAUSE_SEC + 0.1)
    expect(s.spawned()).toHaveLength(SECOND().roster.length)

    const calls = onTheWay(s)
    await listen(s, SECOND().brief.ip, 12)
    expect(onTheWay(s)).toBe(calls + 1)
    expect(white(SECOND().brief.target).length).toBeGreaterThan(20)
    expect(spot()).toBeUndefined()

    await s.burst(s.clear)
    s.kill(...s.spawned().filter(u => u.role === 'TARGET'))
    await s.quiet()
    await s.hearAll()
    await s.flySec(END_PAUSE_SEC + 1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(s.results()).toEqual(['success'])
    expect(s.flight.casBda.history.map((r: { taskId: string }) => r.taskId)).toEqual(['treeline', 'column'])
    expect(s.player.state.loadedStores).toBe(stores)
  })
})

describe('a run already under way when the tasking changes', () => {
  it('gets its WP once Line 7 is out, without going by the new IP', async () => {
    const s = await timber()
    const white = watchWhite(s)
    await s.report()
    const calls = onTheWay(s)
    s.turn(0, 8000, runIn().east)
    await s.hearAll()
    await listen(s, { north: 8000, east: runIn().east }, RETASK_PAUSE_SEC + MARK_TRANSIT_SEC + 8)
    expect(onTheWay(s)).toBe(calls + 1)
    expect(white(SECOND().brief.target).length).toBeGreaterThan(20)
  })

  it('gets none on the way out, until it has been to the new IP', async () => {
    const s = await retasked() // the jet was running on the first tasking, far from the column
    s.turn(180, 8000, runIn().east)
    for (let t = 0; t < 12; t += 0.5) {
      s.turn(180, 8000, runIn().east)
      await s.runSec(0.5)
      s.radio.finish()
      await settle()
    }
    expect(onTheWay(s)).toBe(0)
    await listen(s, SECOND().brief.ip, MARK_TRANSIT_SEC + 2)
    expect(onTheWay(s)).toBe(1)
  })
})

describe('a rearm already counting at the handoff', () => {
  /** Stopped on the home runway after a flight and a safe landing. */
  const park = (s: Timber) => {
    const height = getTerrainHeightAtNED([HOME.north, HOME.east, 0]) + getGroundClearance(A10C.id, true)
    const position: Vec3 = [HOME.north, HOME.east, -height]
    Object.assign(s.player.state, {
      positionNED: position, velocityNED: [0, 0, 0], attitudeQuat: [1, 0, 0, 0], angularRateBody: [0, 0, 0],
      sv: [...position, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0], onGround: true, gearDown: true, gearPosition: 1,
      iasKts: 0, lastTouchdownSinkMS: 1,
    })
    // The record the airfield code keeps of that landing.
    s.flight.landingRecord = { last: {
      offsetM: 0, runwayLengthM: HOME.half * 2, thresholdM: HOME.half,
      bounces: 0, goArounds: 0, sinkMS: 1, gearIntact: true,
    } }
    ;(s.controls as { brakeHeld?: boolean }).brakeHeld = true
  }

  it('runs out and restores the launch load', async () => {
    const s = await timber()
    const rearm = s.flight.groundService
    await s.report()
    expect(s.player.gun.getRoundsRemaining()).toBeLessThan(A10C.gunSpec!.totalRounds)
    park(s)
    await s.hearAll()
    await s.runSec(1)
    expect(rearm.line).toMatch(/^REARMING/)

    await s.runSec(RETASK_PAUSE_SEC + 0.1)
    expect(s.spawned()).toHaveLength(SECOND().roster.length)
    expect(s.flight.groundService).toBe(rearm)
    expect(rearm.line).toMatch(/^REARMING/)
    await s.runSec(SOLO_SERVICE.rearmSec)
    expect(s.hud.showCaption).toHaveBeenCalledWith('REARMED', 1)
    expect(s.player.gun.getRoundsRemaining()).toBe(A10C.gunSpec!.totalRounds)
    expect(s.flight.casBda.generation).toBe(2)
  })
})
