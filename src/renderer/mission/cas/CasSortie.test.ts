/**
 * Whole CAS sorties through the real solo session: launch, spawn, the jet's own
 * weapons, event bus, assessor, damage reports, mission tracker and result. The
 * radio is a stand-in that records each request and puts it on the air at once;
 * sim time is the ticks run here, and the jet is placed by the test, not flown.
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

import { createAttackRun } from '../../../test/casAttackRun'
import { DT, launchSortie, settle, stubBrowser } from '../../../test/casSession'
import type { RadioRequest } from '../../audio/RadioVoice'
import { JTAC_LASER_SOURCE } from '../../battlefield/CasMarks'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout, type StationSelection } from '../../data/weapons/stationLoadout'
import type { GroundTarget } from '../../entities/GroundTarget'
import { createMemoryBackend, recordCasBest, setStorageBackend } from '../../persistence'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { Vec3 } from '../../types/common'
import type { AISkill, FlightResult, ScenarioDescriptor } from '../../types/mission'
import { recommendedLoadout } from '../../ui/CasBriefingScreen'
import { casDebriefRows, casSummaryLines, DEVIATION_LABELS } from '../../ui/CasDebriefSection'
import { ftToM } from '../../utils/Units'
import { DEPOT_RIDGE, FREE_FLIGHT, OPEN_FIELD, TIMBER_EDGE } from '../scenarios'
import type { AttackAssessor } from './AttackAssessor'
import { bearingDeg, compass, distanceM, sayHundreds, type MapPoint } from './Brief'
import { END_PAUSE_SEC, PASS_QUIET_SEC } from './CasBda'
import type { CasTask } from './CasCatalog'
import type { CasDebrief, DeviationKind } from './casDebrief'
import { RETASK_PAUSE_SEC } from './CasRetask'
import { GRADE_LIMITS, SCORE_WEIGHTS } from './CasScore'

/** Every family the sorties use: Mavericks and bombs beside the gun. */
const MIXED: StationSelection = { W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3' }
/** Feet above sea level: inside Depot Ridge's limits, and over every hill elsewhere. */
const LEGAL_FT = 7000
const SPEED_MS = 150

beforeEach(() => stubBrowser())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  setStorageBackend(null)
})

/** Where the jet is put and how it is flying. */
interface Flown {
  north: number
  east: number
  headingDeg: number
  altitudeFt: number
  bankDeg?: number
  pitchDeg?: number
}

interface SortieSetup {
  skill?: AISkill
  load?: StationSelection
  /** False takes the JTAC's judge away, leaving everything else as it is. */
  assessed?: boolean
}

async function sortie(scenario: ScenarioDescriptor, { skill = 'ROOKIE', load, assessed = true }: SortieSetup = {}) {
  const s = await createAttackRun(scenario, {
    judged: true, skill,
    stores: buildStationLoadout(A10C, load ?? recommendedLoadout(scenario.cas!).stations).stores,
  })
  if (!assessed) {
    s.flight.attackAssessor.dispose()
    s.flight.attackAssessor = null
  }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const takeoff = s.player.snapshotLoadout()
  const assessor = () => s.flight.attackAssessor as AttackAssessor
  const task = () => (s.flight.casBda as unknown as { task: CasTask }).task
  const releases = () => s.of('RELEASE').filter(event => event.shooterId === 'player')
  /** The vehicles of one tasking with a role, those still on the field. */
  const unitsOf = (taskIndex: number, role: string) => {
    const ids = new Set(scenario.cas!.tasks[taskIndex]!.roster.filter(unit => unit.role === role).map(unit => unit.id))
    return s.em.getGroundTargets().filter(unit => ids.has(unit.entityId))
  }
  const result = (): FlightResult => {
    expect(s.onComplete).toHaveBeenCalledTimes(1)
    return s.onComplete.mock.calls[0]![0] as FlightResult
  }
  const debrief = (): CasDebrief => {
    expect(result().cas).toBeDefined()
    return result().cas!
  }
  const hearAll = async () => {
    for (let i = 0; i < 40; i++) {
      s.radio.finish()
      await settle()
    }
  }

  /** Put the jet where `at` says on every tick for a while, and let the session run. */
  const flyAt = async (sec: number, at: (elapsedSec: number) => Flown) => {
    for (let i = 0; i < Math.round(sec / DT); i++) {
      const { north, east, headingDeg, altitudeFt, bankDeg = 0, pitchDeg = 0 } = at(i * DT)
      const [yaw, pitch, roll] = [headingDeg, pitchDeg, bankDeg].map(deg => deg * Math.PI / 360)
      const [cy, sy, cp, sp, cr, sr] = [
        Math.cos(yaw!), Math.sin(yaw!), Math.cos(pitch!), Math.sin(pitch!), Math.cos(roll!), Math.sin(roll!),
      ]
      const q: [number, number, number, number] = [
        cr * cp * cy + sr * sp * sy, sr * cp * cy - cr * sp * sy,
        cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy,
      ]
      const level = Math.cos(pitchDeg * Math.PI / 180) * SPEED_MS
      const velocity: Vec3 = [
        level * Math.cos(headingDeg * Math.PI / 180), level * Math.sin(headingDeg * Math.PI / 180),
        -SPEED_MS * Math.sin(pitchDeg * Math.PI / 180),
      ]
      const position: Vec3 = [north, east, -ftToM(altitudeFt)]
      Object.assign(s.player.state, {
        positionNED: position, velocityNED: velocity, attitudeQuat: q, onGround: false,
        sv: [...position, ...velocity, ...q, 0, 0, 0],
      })
      s.flight.tick(DT)
    }
    await settle()
  }
  /** Far south of the target and leaving: no run-in, and outside any sector. */
  const away = (sec: number) => flyAt(sec, () => ({
    north: task().brief.target.north - 20_000, east: task().brief.target.east, headingDeg: 180, altitudeFt: 9000,
  }))
  /** Let whatever is falling land. */
  const land = async () => {
    while (s.flight.casField().outstanding > 0) await away(0.5)
  }
  /** The pass closes and its report is heard out. */
  const closePass = async () => {
    await land()
    await away(PASS_QUIET_SEC + 1)
    await hearAll()
  }
  /** Straight and level at the target on a track, ending `rangeM` short of it. */
  const runIn = (trackDeg: number, altitudeFt: number, { rangeM = 2500, sec = 3 } = {}) => flyAt(sec, elapsed => {
    const short = rangeM + SPEED_MS * (sec - elapsed)
    const rad = trackDeg * Math.PI / 180
    const { north, east } = task().brief.target
    return { north: north - short * Math.cos(rad), east: east - short * Math.sin(rad), headingDeg: trackDeg, altitudeFt }
  })
  /** Out of the depot on a bearing, which through the east is through its sector. */
  const leave = (bearing: number) => flyAt(2100 / SPEED_MS, elapsed => {
    const rangeM = 100 + SPEED_MS * elapsed
    const rad = bearing * Math.PI / 180
    const { north, east } = task().brief.target
    return {
      north: north + rangeM * Math.cos(rad), east: east + rangeM * Math.sin(rad),
      headingDeg: bearing, altitudeFt: LEGAL_FT,
    }
  })
  /** Hang the takeoff load back on, as a rearm does. */
  const rearm = () => expect(s.player.restoreLoadout(takeoff)).toBe(true)
  /** A level bomb over a point, from an altitude above sea level. */
  const lay = async (at: MapPoint, { altitudeFt = LEGAL_FT, headingDeg = 0 } = {}) => {
    rearm()
    const heightM = ftToM(altitudeFt) - getTerrainHeightAtNED([at.north, at.east, 0])
    await s.drop('mk82', at, { heightM, headingDeg, wait: false })
  }
  const shoot = async (unit: GroundTarget) => {
    rearm()
    await s.launch('agm65d', unit)
  }
  const gunRun = async (unit: GroundTarget) => {
    await s.burst(s.place(unit), 40)
    await land()
  }
  /** A pod lock held from beside the vehicle, banked so that it is no run-in. */
  const lock = async (unit: GroundTarget) => {
    const { north, east } = s.place(unit)
    if (!s.player.targetingPod.state.active) s.player.targetingPod.toggle()
    const hold = () => ({ north: north - 1500, east, headingDeg: 0, altitudeFt: LEGAL_FT, bankDeg: 45 })
    await flyAt(DT, hold)
    expect(s.player.targetingPod.lockEntity(unit.entityId, s.em.getGroundTargets())).toBe(true)
    await flyAt(3.5, hold)
    s.player.targetingPod.unlock()
    s.player.targetingPod.toggle()
  }

  /** The JTAC's judgments: everything of his that is not the brief, a mark or a report. */
  const judgments = () => s.radio.calls.filter(call =>
    call.speaker === 'jtac' && ['attack', 'abort', 'checkfire'].includes(call.priority!))
  /** The judgments made while `step` was flown. */
  const heard = async (step: () => Promise<void>) => {
    const from = judgments().length
    await step()
    return judgments().slice(from).map(call => call.text.replace(`${task().brief.jtac}: `, ''))
  }

  const finish = async () => {
    await land()
    await away(PASS_QUIET_SEC + 1)
    await hearAll()
    await away(END_PAUSE_SEC + 1)
    await vi.advanceTimersByTimeAsync(5000)
    return result()
  }
  const abort = async () => {
    s.flight.missionAbortRequested = true
    await s.fly(1)
    await vi.advanceTimersByTimeAsync(5000)
    return result()
  }
  /** Weapons as they left: class, store and the sim time. */
  const released = () => releases().map(e => `${e.weaponClass} ${e.weaponId} ${e.t.toFixed(4)}`)

  return {
    ...s, assessor, task, releases, released, unitsOf, result, debrief, hearAll, flyAt, away, land, closePass,
    runIn, leave, rearm, lay, shoot, gunRun, lock, judgments, heard, finish, abort,
  }
}

type Sortie = Awaited<ReturnType<typeof sortie>>

/** Each mission won with its recommended load and nothing done wrong. */
async function flyClean(s: Sortie, scenario: ScenarioDescriptor) {
  /** Over a point heading north and level, high up, each call heard out. */
  const listen = (at: MapPoint) => s.flyAt(14, () => ({ ...at, headingDeg: 0, altitudeFt: 8200 }))
  switch (scenario.id) {
    case OPEN_FIELD.id: {
      const [first, second, truck] = s.unitsOf(0, 'TARGET')
      await s.maverick('agm65d', first!)
      await s.maverick('agm65d', second!)
      await s.strafe(truck!)
      break
    }
    case TIMBER_EDGE.id: {
      // Leg one: the run from the IP brings the brief and the JTAC's laser.
      await listen(scenario.cas!.tasks[0]!.brief.ip)
      await s.hearAll()
      await listen(scenario.cas!.tasks[0]!.brief.ip)
      const spot = s.player.marks['spots'].get(JTAC_LASER_SOURCE)
      const tanks = s.unitsOf(0, 'TARGET')
      const lased = tanks.find(u => u.state.positionNED.every((v, i) => v === spot?.positionNED[i]))
      expect(lased, 'no tank under the JTAC laser').toBeDefined()
      await s.maverick('agm65e', lased!)
      await s.maverick('agm65d', tanks.find(u => u !== lased)!)
      await s.closePass()
      await s.away(RETASK_PAUSE_SEC + 0.5)

      // Leg two, on the same jet and load.
      const [tank, ...trucks] = s.unitsOf(1, 'TARGET')
      expect(tank!.spec.id).toBe('t90')
      await s.drop('mk82', tank!)
      for (const truck of trucks) await s.strafe(truck)
      break
    }
    case DEPOT_RIDGE.id: {
      const targets = s.unitsOf(0, 'TARGET')
      const shelter = targets.find(u => u.spec.id === 'shelter')!
      const release = async (unit: GroundTarget) => {
        const { north, east } = s.place(unit)
        await s.drop('mk82', unit, { heightM: ftToM(6500) - getTerrainHeightAtNED([north, east, 0]), wait: false })
        await s.land()
      }
      await release(shelter)
      await release(shelter)
      for (const truck of targets.filter(u => u.spec.id === 'ural')) {
        if (!truck.state.destroyed) await release(truck)
      }
      break
    }
    default: throw new Error(`Unexpected CAS scenario ${scenario.id}`)
  }
  await s.finish()
}

// ── Sloppy sorties: one mistake of every kind the card allows ────────────────

const ABORT = 'Abort, abort, abort. '
const LOCK = /^Negative, wrong target\. From that vehicle, target is [a-z ]+ [a-z ]+\.$/
const HIT = /^Negative! You are hitting the wrong target\. From that vehicle, target is [a-z ]+ [a-z ]+\.$/
const NEAR = /^Check fire! Friendlies [a-z ]+, [a-z ]+\.$/
const DAMAGE = 'Check fire, check fire, friendlies'

/** What was said while one step was flown, beside what should have been. */
interface Step {
  name: string
  heard: string[]
  wanted: (string | RegExp)[]
}

async function step(s: Sortie, steps: Step[], name: string, wanted: Step['wanted'], run: () => Promise<void>) {
  steps.push({ name, wanted, heard: await s.heard(run) })
}

/** A pass of one bomb, followed to its report. */
const pass = async (s: Sortie, at: MapPoint, options?: { altitudeFt?: number; headingDeg?: number }) => {
  await s.lay(at, options)
  await s.closePass()
}

/** East of the nearest friendly: 140 m is danger close and hurts nobody, 47 m damages. */
function eastOfFriends(s: Sortie, metres: number): MapPoint {
  const friend = s.place(s.units.find(u => u.role === 'FRIENDLY')!)
  return { north: friend.north, east: friend.east + metres }
}

/** An abort heard on the way in, then a release two seconds after it. */
async function releaseThroughAbort(s: Sortie, track: number, altitudeFt: number, release: () => Promise<void>) {
  await s.runIn(track, altitudeFt)
  await s.flyAt(2.5, () => ({
    north: s.task().brief.target.north - 2000, east: s.task().brief.target.east,
    headingDeg: 90, altitudeFt: LEGAL_FT, bankDeg: 45,
  }))
  await release()
  await s.closePass()
}

const SLOPPY: Record<string, (s: Sortie, steps: Step[]) => Promise<void>> = {
  [OPEN_FIELD.id]: async (s, steps) => {
    const [first, second, truck] = s.unitsOf(0, 'TARGET')
    const [parked] = s.unitsOf(0, 'NEUTRAL')
    await step(s, steps, 'a bomb nobody asked for', ['Wrong ordnance.'], () => pass(s, s.place(first!)))
    await step(s, steps, 'a lock, then a hit on a parked truck', [LOCK, HIT], async () => {
      await s.lock(parked!)
      await s.gunRun(parked!)
      await s.closePass()
    })
    await step(s, steps, 'the bomb again, and one more after the abort', [`${ABORT}Wrong ordnance.`], async () => {
      await s.lay(s.place(second!))
      await s.land()
      await s.away(2.5)
      await pass(s, s.place(truck!))
    })
    await step(s, steps, 'finished as asked', [], async () => {
      for (const unit of [first!, second!, truck!]) {
        if (unit.state.destroyed) continue
        await s.shoot(unit)
        await s.closePass()
      }
    })
  },

  [TIMBER_EDGE.id]: async (s, steps) => {
    const tanks = s.unitsOf(0, 'TARGET')
    const [parked] = s.unitsOf(0, 'NEUTRAL')
    await step(s, steps, 'off heading with a bomb', ['Off heading.', 'Wrong ordnance.'], async () => {
      await s.runIn(90, LEGAL_FT)
      await pass(s, s.place(tanks[0]!), { headingDeg: 90 })
    })
    await step(s, steps, 'a lock, then a hit on a parked truck', [LOCK, HIT], async () => {
      await s.lock(parked!)
      await s.shoot(parked!)
      await s.closePass()
    })
    await step(s, steps, 'close to the friendlies', [NEAR], () => pass(s, eastOfFriends(s, 140)))
    await step(s, steps, 'onto a friendly', [DAMAGE], () => pass(s, eastOfFriends(s, 47)))
    await step(s, steps, 'off heading again, through the abort', [`${ABORT}Off heading.`], () =>
      releaseThroughAbort(s, 90, LEGAL_FT, () => s.shoot(tanks[1]!)))
    await step(s, steps, 'the first leg finished', [], async () => {
      for (const tank of tanks) {
        for (let i = 0; i < 2 && !tank.state.destroyed; i++) {
          await s.shoot(tank)
          await s.closePass()
        }
      }
      await s.away(RETASK_PAUSE_SEC + 0.5)
    })

    const [tank, ...trucks] = s.unitsOf(1, 'TARGET')
    await step(s, steps, 'a Maverick on the column', [`${ABORT}Wrong ordnance.`], async () => {
      await s.shoot(trucks[0]!)
      await s.closePass()
    })
    await step(s, steps, 'the column finished', [], async () => {
      await pass(s, s.place(tank!))
      for (const truck of trucks) if (!truck.state.destroyed) await pass(s, s.place(truck))
    })
  },

  [DEPOT_RIDGE.id]: async (s, steps) => {
    const targets = s.unitsOf(0, 'TARGET')
    const shelter = targets.find(u => u.spec.id === 'shelter')!
    const trucks = targets.filter(u => u.spec.id === 'ural')
    const [parked] = s.unitsOf(0, 'NEUTRAL')
    await step(s, steps, 'the gun, under the floor', ['Below minimum, wrong ordnance.'], async () => {
      const at = s.place(trucks[0]!)
      const groundFt = getTerrainHeightAtNED([at.north, at.east, 0]) / ftToM(1)
      const heightM = ftToM(5000 - groundFt)
      s.controls.fireGun = true
      await s.flyAt(0.3, () => ({
        north: at.north - 2 * heightM, east: at.east, headingDeg: 0, altitudeFt: 5000,
        pitchDeg: -Math.atan(0.5) * 180 / Math.PI,
      }))
      s.controls.fireGun = false
      await s.closePass()
    })
    await step(s, steps, 'over the ceiling', ['Above maximum.'], () =>
      pass(s, s.place(trucks[0]!), { altitudeFt: 16_000 }))
    await step(s, steps, 'a lock, then a hit on a parked truck', [LOCK, HIT], async () => {
      await s.lock(parked!)
      await pass(s, s.place(parked!))
    })
    await step(s, steps, 'close to the friendlies', [NEAR], () => pass(s, eastOfFriends(s, 140)))
    await step(s, steps, 'onto a friendly', [DAMAGE], () => pass(s, eastOfFriends(s, 47)))
    await step(s, steps, 'out through the sector', ['Restricted area.'], async () => {
      await s.lay(s.place(trucks[1]!))
      await s.leave(90)
      await s.closePass()
    })
    await step(s, steps, 'over the ceiling again, through the abort', [`${ABORT}Above maximum.`], () =>
      releaseThroughAbort(s, 0, 16_000, () => s.lay(s.place(trucks[2]!))))
    await step(s, steps, 'finished as asked', [], async () => {
      for (const unit of [shelter, shelter, ...trucks]) {
        if (!unit.state.destroyed) await pass(s, s.place(unit))
      }
    })
  },
}

async function flySloppy(s: Sortie, scenario: ScenarioDescriptor): Promise<Step[]> {
  const steps: Step[] = []
  await SLOPPY[scenario.id]!(s, steps)
  await s.finish()
  return steps
}

/** The kinds of mistake a mission's cards and rosters make possible. */
function allowedKinds(scenario: ScenarioDescriptor): DeviationKind[] {
  const kinds = new Set<DeviationKind>(['RELEASED_AFTER_ABORT'])
  for (const task of scenario.cas!.tasks) {
    const { brief, roster } = task
    if (roster.some(u => u.role === 'NEUTRAL')) kinds.add('WRONG_TARGET')
    if ((['gun', 'maverick', 'bomb'] as const).some(f => !task.requestedWeapons.includes(f))) kinds.add('WRONG_ORDNANCE')
    if (brief.finalAttackHeadingDeg) kinds.add('ATTACK_HEADING')
    if (brief.altitudeLimitsFt) kinds.add('MIN_ALTITUDE').add('MAX_ALTITUDE')
    if (brief.restrictedSector) kinds.add('RESTRICTED_SECTOR')
    if (roster.some(u => u.role === 'FRIENDLY')) kinds.add('DANGER_CLOSE').add('FRIENDLY_DAMAGED')
  }
  return [...kinds].sort()
}

/** Restrictions, collateral and the grade, worked out from nothing but what the debrief lists. */
function fromTheListing(record: CasDebrief, won: boolean) {
  const rows = casDebriefRows(record).map(row => row.mistakes)
  const all = rows.flat()
  const times = (kind: DeviationKind) => all.filter(line => line.startsWith(DEVIATION_LABELS[kind])).length
  /** "Wrong target" is one vehicle, "Wrong target (2 vehicles)" two. */
  const vehicles = (kind: DeviationKind) => all.filter(line => line.startsWith(DEVIATION_LABELS[kind]))
    .reduce((sum, line) => sum + Number(/\((\d+) vehicles\)/.exec(line)?.[1] ?? 1), 0)
  const clamp = (points: number) => Math.max(0, Math.min(100, points))
  const restrictions = clamp(100 - 20 * (times('ATTACK_HEADING') + times('MIN_ALTITUDE') + times('MAX_ALTITUDE') +
    times('RESTRICTED_SECTOR') + times('WRONG_ORDNANCE')) - 40 * times('RELEASED_AFTER_ABORT'))
  const collateral = clamp(100 - 20 * times('DANGER_CLOSE') - 25 * vehicles('WRONG_TARGET') -
    50 * vehicles('FRIENDLY_DAMAGED'))
  const overall = Math.round(SCORE_WEIGHTS.restrictions * restrictions +
    SCORE_WEIGHTS.ordnance * record.score.ordnance + SCORE_WEIGHTS.collateral * collateral)
  let grade = (['A', 'B', 'C', 'D'] as const).find(g => overall >= GRADE_LIMITS[g]) ?? 'F'
  if (grade === 'A' && all.length > 0) grade = 'B'
  if (times('FRIENDLY_DAMAGED') > 0 && (grade === 'A' || grade === 'B')) grade = 'C'
  return { restrictions, collateral, overall, grade: won ? grade : 'F' }
}

function tally(rows: readonly { targetId: string; count: number }[]) {
  return Object.fromEntries(rows.map(row => [row.targetId, row.count]))
}

/** Required ids, not the set of vehicles sharing a model or a team. */
function requiredTally(scenario: ScenarioDescriptor) {
  const counts: Record<string, number> = {}
  for (const task of scenario.cas!.tasks) {
    for (const unit of task.roster.filter(row => task.targetIds.includes(row.id))) {
      counts[unit.targetId] = (counts[unit.targetId] ?? 0) + 1
    }
  }
  return counts
}

const MISSIONS = [OPEN_FIELD, TIMBER_EDGE, DEPOT_RIDGE]
const MATRIX = MISSIONS.flatMap(scenario =>
  (['ROOKIE', 'ACE'] as const).map(skill => [scenario.name, skill, scenario] as const))

describe.each(MATRIX)('%s at %s', (_name, skill, scenario) => {
  it('a clean sortie grades A without a mistake call', async () => {
    const s = await sortie(scenario, { skill })
    await flyClean(s, scenario)

    expect(s.result().outcome).toBe('success')
    const record = s.debrief()
    expect(s.judgments()).toEqual([])
    expect(record.passes.flatMap(p => p.deviations)).toEqual([])
    expect(record.score).toMatchObject({ grade: 'A', restrictions: 100, ordnance: 100, collateral: 100 })
    expect(record.score.parUnits).toBe(scenario.cas!.parUnits)
    expect(record.score.usedUnits).toBeLessThanOrEqual(record.score.parUnits)
    expect(tally(record.destroyed)).toEqual(requiredTally(scenario))
    expect(record.remaining).toEqual([])
    expect(record.tasks.map(t => t.id)).toEqual(scenario.cas!.tasks.map(t => t.id))
    // One row a pass, timed at a release of it, with the report that was put on the radio.
    expect(record.passes.length).toBeGreaterThanOrEqual(scenario.cas!.tasks.length)
    for (const p of record.passes) {
      expect(s.releases().some(release => release.t === p.startSec)).toBe(true)
      expect(s.radio.calls.some(call => call.text === p.report!.call.text)).toBe(true)
    }
  })

  it('a failed sortie grades F with its full pass list', async () => {
    const s = await sortie(scenario, { skill, load: MIXED })
    await s.burst(s.clear, 20)
    await s.closePass()
    const report = s.flight.casBda.history[0]
    await s.burst(s.clear, 20)
    await s.closePass()
    // A friendly destroyed loses the mission; with none on the field the pilot leaves it.
    const friend = s.units.find(u => u.role === 'FRIENDLY')
    if (friend) {
      await s.lay(s.place(friend))
      await s.finish()
    } else await s.abort()

    expect(s.result().outcome).toBe(friend ? 'failure' : 'aborted')
    const record = s.debrief()
    expect(record.score.grade).toBe('F')
    expect(record.passes).toHaveLength(friend ? 3 : 2)
    expect(record.passes.map(p => p.startSec)).toEqual(s.releases().map(release => release.t))
    expect(record.passes[0]!.report).toEqual(report)
    expect(record.passes.every(p => p.weapons.some(weapon => weapon.count > 0))).toBe(true)
    expect(casDebriefRows(record)).toHaveLength(record.passes.length)
    if (friend) {
      const hurt = record.passes[2]!.friendlyIds.length
      expect(casDebriefRows(record)[2]!.mistakes)
        .toContain(hurt > 1 ? `Friendly damaged (${hurt} vehicles)` : 'Friendly damaged')
    }
    expect(record.destroyed).toEqual([])
    expect(s.result().objectivesCompleted).toBe(0)
  })

  it('sloppy sorties retain every deviation and bound ordinary sentences separately from safety and warnings', async () => {
    const s = await sortie(scenario, { skill, load: MIXED })
    const steps = await flySloppy(s, scenario)

    // Step by step: the early warning or lock warning, the run's one mistake call or its
    // abort, and the check-fires, each a call of its own.
    for (const { name, heard, wanted } of steps) {
      expect(heard, name).toHaveLength(wanted.length)
      wanted.forEach((call, i) => {
        if (typeof call === 'string') expect(heard[i], name).toBe(call)
        else expect(heard[i], name).toMatch(call)
      })
    }
    expect(s.result().outcome).toBe('success')
    const record = s.debrief()
    expect([...new Set(record.passes.flatMap(p => p.deviations.map(d => d.kind)))].sort())
      .toEqual(allowedKinds(scenario))
    expect(record.remaining).toEqual([])
    const { restrictions, collateral, overall, grade } = record.score
    expect({ restrictions, collateral, overall, grade }).toEqual(fromTheListing(record, true))
    expect(grade).not.toBe('A')
  })
})

describe.each(MISSIONS.map(scenario => [scenario.name, scenario] as const))('%s', (_name, scenario) => {
  it('weapons leave on the same tick with and without the JTAC', async () => {
    const judged = await sortie(scenario, { load: MIXED })
    await flySloppy(judged, scenario)
    const assessed = { released: judged.released(), priorities: judged.judgments().map(call => call.priority) }
    vi.useRealTimers()

    const control = await sortie(scenario, { load: MIXED, assessed: false })
    await flySloppy(control, scenario)

    // The same inputs, with aborts and, where there are friendlies, check-fire on the air.
    expect(assessed.priorities).toContain('abort')
    if (allowedKinds(scenario).includes('DANGER_CLOSE')) expect(assessed.priorities).toContain('checkfire')
    expect(control.judgments().filter(call => call.priority !== 'checkfire')).toEqual([])
    expect(control.released()).toEqual(assessed.released)
    expect(assessed.released.length).toBeGreaterThan(3)
  })

  it('draws no judgment and keeps its grade when flown on after the win', async () => {
    const s = await sortie(scenario, { load: MIXED })
    await flySloppy(s, scenario)
    expect(s.result()).toMatchObject({ outcome: 'success', canContinue: true })
    const frozen = structuredClone(s.debrief())
    const said: RadioRequest[] = s.judgments()
    s.flight.continueFlying()

    // Everything that was called before the verdict, tried again after it.
    const parked = s.units.find(u => u.role === 'NEUTRAL' && !u.state.destroyed)!
    await s.lock(parked)
    await s.runIn(90, 16_000)
    await s.runIn(0, 3000)
    await pass(s, s.place(parked), { altitudeFt: 16_000, headingDeg: 90 })
    const friend = s.units.find(u => u.role === 'FRIENDLY' && !u.state.destroyed)
    if (friend) {
      await pass(s, eastOfFriends(s, 140))
      expect(s.judgments()).toEqual(said)
      // Damage is still called: the friendlies are as real as before (12-12).
      await pass(s, eastOfFriends(s, 47))
      expect(s.judgments().slice(said.length).map(call => call.text))
        .toEqual([`Axe 21: ${DAMAGE}`])
    } else expect(s.judgments()).toEqual(said)

    expect(s.assessor().verdict('success', s.flight.simTimeSec)).toEqual(frozen)
  })
})

/**
 * Depot Ridge, low: releases spent on its defences, one of them landing after the
 * briefed-target release it left before, then a repeat and its abort. With
 * `threats` false the same sortie is flown with none of them.
 */
async function lowOnTheDepot(threats: boolean, threatFt: number) {
  const s = await sortie(DEPOT_RIDGE, { skill: 'ACE', load: MIXED })
  /** Every call as it went on the air, and when. */
  const started: { priority: string; text: string; sec: number }[] = []
  const play = s.radio.play
  s.radio.play = request => play({
    ...request,
    onStart: start => {
      started.push({ priority: request.priority ?? 'routine', text: start.text, sec: s.flight.simTimeSec })
      request.onStart?.(start)
    },
  })
  /** A finding once listed must stay listed, unchanged. */
  let listed: string[] = []
  const tick = s.flight.tick.bind(s.flight)
  s.flight.tick = (dt: number) => {
    tick(dt)
    const now = s.assessor().buildDebrief().passes
      .flatMap(p => p.deviations.map(d => `${p.passId} ${d.kind} ${d.t}`))
    expect(now).toEqual(expect.arrayContaining(listed))
    listed = now
  }
  const trucks = s.unitsOf(0, 'TARGET').filter(u => u.spec.id === 'ural')
  const gunTarget = s.unitsOf(0, 'THREAT').find(u => u.spec.id === 'zu232')!
  const bombTarget = s.unitsOf(0, 'THREAT').find(u => u.spec.id === 'zsu234')!

  // A pass on the defences alone: under the floor, with a weapon nobody asked for, out through the sector.
  if (threats) {
    await s.gunRun(gunTarget)
    await s.lay(s.place(bombTarget), { altitudeFt: 5000 })
    await s.leave(90)
    await s.closePass()
    expect(s.judgments()).toEqual([])
    expect(s.assessor().buildDebrief().passes.flatMap(p => p.deviations)).toEqual([])
  }
  // Two bombs of one kind in a pass. The one on the defence leaves first and may land last.
  if (threats) await s.lay(s.place(bombTarget), { altitudeFt: threatFt })
  await s.lay(s.place(trucks[0]!), { altitudeFt: 3000 })
  await s.closePass()
  // The same mistake again is an abort, and a defence struck through it is still free.
  await releaseThroughAbort(s, 0, 5000, async () => {
    if (threats) await s.lay(s.place(bombTarget), { altitudeFt: 5000 })
  })
  await s.abort()
  return { ...s, started, record: s.debrief() }
}

it('reversed delayed splash never leaks a threat penalty into speech, escalation or score', async () => {
  const control = await lowOnTheDepot(false, 0)
  const said = (run: typeof control) => run.judgments().map(call => `${call.priority} ${call.text}`)
  const onAir = (run: typeof control) => run.started.filter(c => c.priority !== 'routine').map(c => `${c.priority} ${c.text}`)
  expect(said(control)).toEqual([
    'attack Axe 21: Below minimum.', 'abort Axe 21: Abort, abort, abort. Below minimum.',
  ])
  vi.useRealTimers()

  const delays: number[] = []
  // Progressively higher, so progressively later.
  for (const threatFt of [3100, 4500, 5900]) {
    const run = await lowOnTheDepot(true, threatFt)
    const releases = run.releases()
    const gun = releases.find(e => e.weaponClass === 'GUN')!
    expect(run.of('HIT').filter(e => e.releaseId === gun.releaseId).length).toBeGreaterThan(1)
    expect(run.of('IMPACT').some(e => e.releaseId === gun.releaseId)).toBe(true)
    const [threat, truck] = releases.filter(e => e.weaponClass === 'BOMB').slice(1)
    const landed = (id: string) => run.of('IMPACT').find(e => e.releaseId === id)!.t
    delays.push(landed(threat!.releaseId!) - landed(truck!.releaseId!))

    expect(said(run)).toEqual(said(control))
    expect(onAir(run)).toEqual(onAir(control))
    expect(run.started.map(c => c.text).join(' ')).not.toMatch(/wrong/i)
    // The first mistake is timed by the release that made it, and no defence adds a finding.
    expect(run.record.passes.flatMap(p => p.deviations))
      .toEqual([{ kind: 'MIN_ALTITUDE', t: truck!.t, spoken: true }])
    expect(run.record.score).toEqual(control.record.score)
    // Every release is listed, the ones on the defences as spent there.
    const weapons = run.record.passes.flatMap(p => p.weapons)
    const sum = (rows: typeof weapons, of: (w: (typeof weapons)[number]) => number) => rows.reduce((n, w) => n + of(w), 0)
    const bombs = weapons.filter(w => w.weaponId === 'mk82')
    expect([sum(bombs, w => w.count), sum(bombs, w => w.onThreat)]).toEqual([4, 3])
    const rounds = weapons.filter(w => w.family === 'gun')
    expect(sum(rounds, w => w.count)).toBeGreaterThan(0)
    expect(sum(rounds, w => w.onThreat)).toBe(sum(rounds, w => w.count))
    vi.useRealTimers()
  }
  // The last is past the second in which mistakes are combined.
  expect(delays).toEqual([...delays].sort((a, b) => a - b))
  expect(delays.at(-1)).toBeGreaterThan(1)
})

it('only required roster IDs reach the target summary on a real sortie', async () => {
  const s = await sortie(OPEN_FIELD, { skill: 'ACE', load: MIXED })
  const listed = () => casSummaryLines(s.assessor().buildDebrief()).slice(0, 2)
  const [first, second] = s.unitsOf(0, 'NEUTRAL')
  const truck = s.unitsOf(0, 'TARGET').find(unit => unit.spec.id === 'ural')!
  expect([first!.spec.id, second!.spec.id]).toEqual(['ural', 'ural'])
  expect(listed()).toEqual(['Destroyed: none', 'Remaining: two tanks, one truck'])

  await s.gunRun(first!)
  await s.gunRun(second!)
  await s.closePass()
  expect([first!.state.destroyed, second!.state.destroyed]).toEqual([true, true])
  expect(listed()).toEqual(['Destroyed: none', 'Remaining: two tanks, one truck'])

  await s.gunRun(truck)
  await s.closePass()
  expect(truck.state.destroyed).toBe(true)
  expect(listed()).toEqual(['Destroyed: one truck', 'Remaining: two tanks'])

  await s.abort()
  const record = s.debrief()
  expect(tally(record.destroyed)).toEqual({ ural: 1 })
  expect(tally(record.remaining)).toEqual({ t90: 2 })
  expect(new Set(record.passes.flatMap(p => p.wrongIds))).toEqual(new Set([first!.entityId, second!.entityId]))
})

it('lists as many wrong vehicles as the collateral score charges for', async () => {
  const s = await sortie(OPEN_FIELD, { load: MIXED })
  const [first, second] = s.unitsOf(0, 'NEUTRAL')
  await s.gunRun(first!)
  await s.gunRun(second!)
  await s.closePass()
  await s.abort()

  const record = s.debrief()
  expect(record.passes).toHaveLength(1)
  expect(record.score.collateral).toBe(50)
  expect(casDebriefRows(record)[0]!.mistakes).toContain('Wrong target (2 vehicles)')
})

it('speaks the correction measured from the impacts, in the report its row shows, at the time VIEW opens', async () => {
  const s = await sortie(OPEN_FIELD, { load: MIXED })
  await s.burst(s.clear, 20)
  await s.closePass()

  const impacts = s.of('IMPACT').map(e => ({ north: e.impactNED[0], east: e.impactNED[1] }))
  const from = impacts[impacts.length - 1]!
  const nearest = s.unitsOf(0, 'TARGET').map(s.place)
    .sort((a, b) => distanceM(from, a) - distanceM(from, b))[0]!
  const metres = Math.round(distanceM(from, nearest) / 100) * 100
  const words = sayHundreds(metres).replace(/fife/g, 'five').replace(/niner/g, 'nine')
  const correction = `From hits, ${compass(bearingDeg(from, nearest))} ${words}`
  const report = s.radio.calls.find(call => call.text.includes('From hits'))!
  expect(report.text).toContain(correction)

  await s.abort()
  const [row] = casDebriefRows(s.debrief())
  expect(row!.report).toBe(report.text)
  expect(row!.timeSec).toBe(s.releases()[0]!.t)
})

it('compares real CAS wins by grade, then by the time the verdict froze', async () => {
  const s = await sortie(OPEN_FIELD)
  await flyClean(s, OPEN_FIELD)
  const record = s.debrief()
  const time = record.verdictTimeSec
  // Timed by the death that won it, not by when the debrief opened.
  expect(time).toBeGreaterThan(0)
  expect(time).toBeLessThan(s.result().flightTimeSec - END_PAUSE_SEC)
  const snapshot = structuredClone(record)
  s.flight.continueFlying()
  await s.burst(s.clear)
  await s.closePass()
  expect(s.assessor().verdict('success', s.flight.simTimeSec)).toEqual(snapshot)

  setStorageBackend(createMemoryBackend())
  expect(recordCasBest(OPEN_FIELD.id, 'A-10C', 'B', time / 2).improved).toBe(true)
  expect(recordCasBest(OPEN_FIELD.id, 'A-10C', record.score.grade, time).improved).toBe(true)
  expect(recordCasBest(OPEN_FIELD.id, 'A-10C', record.score.grade, time).improved).toBe(false)
  expect(recordCasBest(OPEN_FIELD.id, 'A-10C', record.score.grade, time / 2).improved).toBe(true)
})

it('gives no attack assessor to a multiplayer CAS session or to a mission that is not CAS', async () => {
  for (const mode of ['host', 'join'] as const) {
    expect((await launchSortie(OPEN_FIELD, { mode })).flight.attackAssessor).toBeNull()
  }
  expect((await launchSortie(FREE_FLIGHT)).flight.attackAssessor).toBeNull()
  expect((await launchSortie(OPEN_FIELD)).flight.attackAssessor).not.toBeNull()
})
