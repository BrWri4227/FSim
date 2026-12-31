/**
 * The CAS passes on the debrief: the same attack seen on the radio, in the
 * session's result and in the rows of the real debrief screen. The sortie runs
 * the real tick, weapons, reports and end of mission.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('./BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))
vi.mock('./ReplayViewer', async importOriginal => ({
  ...await importOriginal<typeof import('./ReplayViewer')>(),
  viewReplay: vi.fn(),
}))

import { createAttackRun } from '../../test/casAttackRun'
import { DT, launchSortie, stubBrowser } from '../../test/casSession'
import { A10C } from '../data/aircraft/a10c'
import { buildStationLoadout } from '../data/weapons/stationLoadout'
import { GroundService, SOLO_SERVICE } from '../mission/GroundService'
import { Navigator } from '../mission/Excursion'
import { LandingRecord } from '../mission/Practice'
import { Replay, type ReplayFrame } from '../mission/Replay'
import { OPEN_FIELD, getScenarioById } from '../mission/scenarios'
import type { FlightResult } from '../types/mission'
import { DEVIATION_LABELS, casDebriefRows } from './CasDebriefSection'
import { DebriefScreen } from './DebriefScreen'
import { viewReplay } from './ReplayViewer'

beforeEach(() => stubBrowser())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

interface FakeElement {
  textContent: string
  style: Record<string, string>
  children: FakeElement[]
  appendChild: (child: FakeElement) => void
  onclick?: () => void
  title?: string
}

/** The sliver of DOM the debrief screen builds itself from. */
function screenElements(result: FlightResult, options?: ConstructorParameters<typeof DebriefScreen>[3]): FakeElement[] {
  const element = (): FakeElement => {
    const el: FakeElement = { textContent: '', style: {}, children: [], appendChild: child => el.children.push(child) }
    return el
  }
  const body = element()
  vi.stubGlobal('document', { createElement: element, body })
  new DebriefScreen(null as unknown as HTMLElement, result, () => {}, options)
  const elements = (el: FakeElement): FakeElement[] => [el, ...el.children.flatMap(elements)]
  return elements(body)
}

const render = (result: FlightResult): string[] => screenElements(result).map(el => el.textContent).filter(Boolean)
/** The lines straight under the CAS heading. */
const leading = (screen: string[], count: number) => screen.slice(screen.indexOf('CAS DEBRIEF') + 1).slice(0, count)
/** The CAS rows' own buttons; the damage inspection has some too. */
const viewButtons = (result: FlightResult): FakeElement[] =>
  screenElements(result).filter(el => el.title === 'Open the replay at the first release of this pass')

const load = () => buildStationLoadout(A10C, { W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3' }).stores

async function sortie() {
  const s = await createAttackRun(OPEN_FIELD, { stores: load(), judged: true })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const [tank] = s.tanksOf()
  /** Leave the mission and take the result the session hands over. */
  const leave = async (): Promise<FlightResult> => {
    s.flight.missionAbortRequested = true
    await s.fly(1)
    await vi.advanceTimersByTimeAsync(1000)
    return s.onComplete.mock.calls.at(-1)![0] as FlightResult
  }
  const wrong = () => s.radio.calls.filter(call => /wrong ordnance/i.test(call.text))
  return { ...s, tank: tank!, leave, wrong }
}

/**
 * Timber Edge, both taskings: a miss, a rearm, a pass with two mistakes, a kill,
 * the re-task, a pass on a threat, then the pilot lost with a bomb in the air.
 * The session's own replay recorder runs.
 */
async function twoTaskSortie() {
  const stores = buildStationLoadout(A10C, { W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3' }).stores
  const s = await createAttackRun(getScenarioById('cas_timber_edge')!, { stores, judged: true })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  delete s.flight.updatePractice
  Object.assign(s.flight, {
    replay: new Replay('a10c', 'DAY'), landingRecord: new LandingRecord(), nav: new Navigator(),
    towerCalls: new Set<string>(),
  })
  const first = s.units.filter(u => u.role === 'TARGET')
  const [tank, tank2] = s.tanksOf()
  const dive = { heightM: 700, diveDeg: 30 }

  await s.drop('mk82', s.clear)
  await s.quiet()
  const rearm = s.flight.groundService as GroundService
  const jet = { velocityNED: [0, 0, 0] as [number, number, number], ejected: false }
  const touchdown = { offsetM: 0, thresholdM: 500, bounces: 0, goArounds: 0, sinkMS: 1, gearIntact: true }
  rearm.update(DT, {
    jet: { ...jet, positionNED: [0, 0, -300], onGround: false }, aglM: 250, safe: false, touchdown: undefined, open: true,
  })
  expect(rearm.update(SOLO_SERVICE.rearmSec, {
    jet: { ...jet, positionNED: [0, 0, -52], onGround: true }, aglM: 2, safe: true, touchdown, open: true,
  })).toBe('REARMED')
  await s.drop('mk82', tank!, { ...dive, headingDeg: 90 })
  await s.quiet()
  await s.maverick('agm65d', tank2!)
  await s.quiet()
  s.kill(...first.filter(u => !u.state.destroyed))
  await s.flySec(40)

  const column = s.em.getGroundTargets().filter(u => !first.includes(u))
  await s.maverick('agm65d', column.find(u => u.role === 'THREAT')!)
  await s.quiet()
  await s.drop('mk82', column.find(u => u.role === 'TARGET')!, { ...dive, wait: false })
  s.player.state.ejected = true
  await s.fly(1)
  await vi.advanceTimersByTimeAsync(10_000)

  const result = s.onComplete.mock.calls.at(-1)![0] as FlightResult
  // The missile teams launch too; only the jet's own releases are passes.
  return { result, releases: s.of('RELEASE').filter(e => e.shooterId === 'player').map(e => e.t) }
}

const FLOWN = [
  { task: 'Attack', weapons: 'Mk-82 (500 lb) x1', mistakes: ['No mistakes'] },
  { task: 'Attack', weapons: 'Mk-82 (500 lb) x1', mistakes: ['Off heading', 'Wrong ordnance'] },
  { task: 'Attack', weapons: 'AGM-65D Maverick x1', mistakes: ['No mistakes'] },
  { task: 'New tasking', weapons: 'AGM-65D Maverick x1 (1 on air defences)', mistakes: ['No mistakes'] },
  { task: 'New tasking', weapons: 'Mk-82 (500 lb) x1', mistakes: ['No mistakes'] },
]

/** m:ss */
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec) % 60).padStart(2, '0')}`

describe('the CAS passes on the debrief', () => {
  it('lists every pass in order with weapons, mistakes and the spoken report', async () => {
    const { result, releases } = await twoTaskSortie()
    const recordingStart = result.recording![0]!.time

    expect(result.cas!.passes).toHaveLength(FLOWN.length)
    const reports = result.cas!.passes.map(pass => pass.report!.call.text)
    const expected = FLOWN.flatMap((pass, i) => [
      `Pass ${i + 1}   ${pass.task}   ${clock(releases[i]! - recordingStart)}   ${pass.weapons}`,
      'VIEW', ...pass.mistakes, reports[i]!,
    ])
    const screen = render(result)
    const from = screen.indexOf(expected[0]!)
    expect(screen.slice(from, from + expected.length)).toEqual(expected)
    expect(screen[from + expected.length]).toBe('COMBAT')
  })

  it('opens the replay at the first release of the pass', async () => {
    const { result, releases } = await twoTaskSortie()

    const buttons = viewButtons(result)
    expect(buttons).toHaveLength(FLOWN.length)
    buttons.forEach((button, i) => {
      button.onclick!()
      expect(vi.mocked(viewReplay)).toHaveBeenLastCalledWith(
        result.recording, undefined, { marks: result.marks, shots: result.shots, startTime: releases[i] })
    })
    // The releases are on the recording's clock, which does not start at zero.
    expect(result.recording![0]!.time).toBeGreaterThan(0)
    for (const t of releases) {
      expect(Math.min(...result.recording!.map(frame => Math.abs(frame.time - t)))).toBeLessThan(0.1)
    }

    // A recording that began later counts the time from its own start.
    const [frame] = result.recording!
    const late: ReplayFrame[] = [
      { ...frame!, time: releases[0]! - 65 }, { ...frame!, time: releases.at(-1)! },
    ]
    expect(render({ ...result, recording: late }))
      .toContain('Pass 1   Attack   1:05   Mk-82 (500 lb) x1')

    for (const recording of [undefined, [], [frame!]]) {
      expect(viewButtons({ ...result, recording })).toEqual([])
    }
  })

  it('names each mistake', () => {
    expect(DEVIATION_LABELS).toEqual({
      ATTACK_HEADING: 'Off heading', MIN_ALTITUDE: 'Below minimum', MAX_ALTITUDE: 'Above maximum',
      RESTRICTED_SECTOR: 'Restricted area', WRONG_ORDNANCE: 'Wrong ordnance', WRONG_TARGET: 'Wrong target',
      DANGER_CLOSE: 'Danger close', FRIENDLY_DAMAGED: 'Friendly damaged', RELEASED_AFTER_ABORT: 'Released after abort',
    })
  })

  it('a wrong Open Field drop produces one request and one debrief row', async () => {
    const s = await sortie()

    await s.drop('mk82', s.tank, { heightM: 700, diveDeg: 30 })
    await s.quiet()
    const result = await s.leave()

    expect(s.wrong()).toHaveLength(1)
    expect(result.cas?.passes.length).toBe(1)
    const rows = casDebriefRows(result.cas!)
    expect(rows).toEqual([{
      passId: 1, timeSec: s.of('RELEASE')[0]!.t,
      heading: 'Pass 1   0:00   Mk-82 (500 lb) x1', mistakes: ['Wrong ordnance'],
      report: result.cas!.passes[0]!.report!.call.text,
    }])
    const screen = render(result)
    const at = (text: string) => screen.indexOf(text)
    expect(screen.filter(text => text === rows[0]!.heading)).toHaveLength(1)
    expect(screen.filter(text => text === 'Wrong ordnance')).toHaveLength(1)
    expect(at('CAS DEBRIEF')).toBeGreaterThan(-1)
    expect(at('CAS DEBRIEF')).toBeLessThan(at('COMBAT'))
  })

  it('lists released after abort first, ahead of the mistake that drew the abort', async () => {
    const s = await sortie()
    const [first, second] = s.tanksOf()
    // A bomb aimed at a dead tank would pass for one aimed at the guns behind it.
    const truck = s.units.find(u => u.spec.id === 'ural' && u.role === 'TARGET')!
    const aborted = () => s.radio.calls.some(call => /abort/i.test(call.text))
    await s.drop('mk82', first!, { heightM: 700, diveDeg: 30 })
    await s.quiet()

    // The same mistake again is called as an abort, and the pilot drops through it.
    await s.drop('mk82', second!, { heightM: 700, diveDeg: 30 })
    for (let i = 0; i < 40 && !aborted(); i++) await s.flySec(0.25)
    expect(aborted()).toBe(true)
    await s.flySec(2)
    await s.drop('mk82', truck, { heightM: 700, diveDeg: 30 })
    await s.quiet()
    const result = await s.leave()

    expect(casDebriefRows(result.cas!).map(row => row.mistakes))
      .toEqual([['Wrong ordnance'], ['Released after abort', 'Wrong ordnance']])
    const screen = render(result)
    expect(screen.indexOf('Released after abort')).toBeGreaterThan(-1)
    expect(screen.indexOf('Released after abort')).toBeLessThan(screen.lastIndexOf('Wrong ordnance'))
  })

  it('shows a requested Maverick pass with no mistakes', async () => {
    const s = await sortie()

    await s.maverick('agm65d', s.tank)
    await s.quiet()
    const result = await s.leave()

    expect(s.wrong()).toEqual([])
    expect(casDebriefRows(result.cas!)).toMatchObject([{ mistakes: [] }])
    expect(render(result)).toContain('No mistakes')
  })

  it('keeps a pass still open when the sortie is cut short', async () => {
    const s = await sortie()

    await s.drop('mk82', s.tank, { heightM: 700, diveDeg: 30, wait: false })
    const result = await s.leave()

    expect(result.outcome).toBe('aborted')
    expect(casDebriefRows(result.cas!)).toMatchObject([{ mistakes: [] }])
    expect(render(result)).toContain('No report')
    expect(s.wrong()).toEqual([])
  })

  it('a sortie without an attack says so', async () => {
    const s = await sortie()

    const result = await s.leave()

    expect(result.cas!.passes).toEqual([])
    expect(render(result)).toContain('No attack passes')
  })

  it('a mission without a CAS task has no CAS block', async () => {
    const s = await launchSortie(getScenarioById('free_flight')!)

    s.flight.finishMission('aborted')
    const result = s.onComplete.mock.calls.at(-1)![0] as FlightResult

    expect(result.cas).toBeUndefined()
    expect(render(result)).not.toContain('CAS DEBRIEF')
  })

  it('Open Field counts the required ural and excludes both neutral urals', async () => {
    const untouched = await (await sortie()).leave()
    const s = await sortie()
    const truck = s.units.find(u => u.spec.id === 'ural' && u.role === 'TARGET')!
    for (const parked of s.units.filter(u => u.role === 'NEUTRAL')) await s.maverick('agm65d', parked)
    await s.maverick('agm65d', truck)
    await s.quiet()
    const result = await s.leave()
    // Rendering swaps the document out, so it waits until both sorties are flown.
    const before = render(untouched)
    expect(before).toContain('Destroyed: none')
    expect(before).toContain('Remaining: two tanks, one truck')
    expect(before).toContain('Weapons used: none')
    const after = render(result)

    expect(after).toContain('Destroyed: one truck')
    expect(after).toContain('Remaining: two tanks')
    expect(after).toContain('Weapons used: AGM-65D Maverick x3')
  })

  it('marks what was spent on a listed threat', async () => {
    const s = await sortie()
    await s.maverick('agm65d', s.units.find(u => u.spec.id === 'zu232')!)
    await s.quiet()
    const screen = render(await s.leave())

    expect(screen).toContain('Weapons used: AGM-65D Maverick x1 (1 on air defences)')
    expect(screen).toContain('Pass 1   0:00   AGM-65D Maverick x1 (1 on air defences)')
  })
})

describe('the grade on the debrief', () => {
  it('failed grades retain parts, target totals and every pass', async () => {
    const { result } = await twoTaskSortie()

    expect(result.outcome).toBe('killed')
    const screen = render(result)
    expect(leading(screen, 7).join(' | ')).toBe([
      'GRADE F',
      'Restrictions: 60/100',
      'Ordnance: 100/100 (4 used / 8 par)',
      'Collateral: 100/100',
      'Destroyed: two tanks',
      'Remaining: one tank, two trucks',
      'Weapons used: Mk-82 (500 lb) x3, AGM-65D Maverick x2 (1 on air defences)',
    ].join(' | '))
    for (const row of casDebriefRows(result.cas!, result.recording![0]!.time)) {
      expect(screen).toContain(row.heading)
      expect(screen).toContain(row.report)
    }
    expect(viewButtons(result)).toHaveLength(FLOWN.length)
  })

  it('leads the block with the grade and parts of the frozen record, whatever the letter', async () => {
    const s = await sortie()
    const result = await s.leave()

    for (const grade of ['A', 'B', 'C', 'D', 'F'] as const) {
      const score = { ...result.cas!.score!, grade, restrictions: 80, ordnance: 45, collateral: 25, usedUnits: 7.75 }
      expect(leading(render({ ...result, cas: { ...result.cas!, score } }), 4)).toEqual([
        `GRADE ${grade}`, 'Restrictions: 80/100', 'Ordnance: 45/100 (7.75 used / 5 par)', 'Collateral: 25/100',
      ])
    }
  })

  it('grades a sortie left without an attack F, with its parts untouched', async () => {
    const s = await sortie()

    const screen = render(await s.leave())

    expect(leading(screen, 4)).toEqual([
      'GRADE F', 'Restrictions: 100/100', 'Ordnance: 100/100 (0 used / 5 par)', 'Collateral: 100/100',
    ])
    expect(screen).toContain('No attack passes')
  })
})

describe('the CAS block of a co-op debrief', () => {
  /** A solo sortie's result as a team's: his own passes under a grade that is not his. */
  async function flown(graded: boolean, lostJets = 0) {
    const s = await sortie()
    await s.drop('mk82', s.tank, { heightM: 700, diveDeg: 30 })
    await s.quiet()
    const result = await s.leave()
    const { score, ...own } = result.cas!
    const team = { score: graded ? { ...score!, grade: 'B' as const, ordnance: 45, usedUnits: 7.75, lostJets } : null, groundKills: 2 }
    const cas = { ...own, destroyed: [{ targetId: 't90', count: 2 }], remaining: [{ targetId: 'ural', count: 1 }], team }
    return { cas, screen: render({ ...result, cas }) }
  }
  const ownPart = (cas: Parameters<typeof casDebriefRows>[0]) => [
    'YOUR PASSES', 'Your ground kills: 2', 'Weapons used: Mk-82 (500 lb) x1',
    'Pass 1   0:00   Mk-82 (500 lb) x1', 'Wrong ordnance', cas.passes[0]!.report!.call.text,
  ]

  it('shows the team grade above the pilot\'s own passes', async () => {
    const { cas, screen } = await flown(true)
    const parts = cas.team.score!
    expect(leading(screen, 13)).toEqual([
      'TEAM GRADE B', `Restrictions: ${parts.restrictions}/100`, 'Ordnance: 45/100 (7.75 used / 5 par)',
      `Collateral: ${parts.collateral}/100`, 'Team jets lost: 0', 'Destroyed: two tanks', 'Remaining: one truck', ...ownPart(cas),
    ])
    expect(screen.filter(text => /^GRADE/.test(text))).toEqual([])
  })

  it('the debrief gives the number of lost jets and names nobody', async () => {
    const { screen } = await flown(true, 3)
    expect(screen.filter(text => /jets?/i.test(text))).toEqual(['Team jets lost: 3 (-15)'])
  })

  it('says NOT GRADED when there is no team grade', async () => {
    const { cas, screen } = await flown(false)
    expect(leading(screen, 9)).toEqual(['NOT GRADED', 'Destroyed: two tanks', 'Remaining: one truck', ...ownPart(cas)])
    expect(screen.filter(text => /GRADE [A-F]/.test(text))).toEqual([])
  })

  it('a solo debrief still leads with its own grade', async () => {
    const s = await sortie()
    const screen = render(await s.leave())
    expect(leading(screen, 8)).toEqual([
      'GRADE F', 'Restrictions: 100/100', 'Ordnance: 100/100 (0 used / 5 par)', 'Collateral: 100/100',
      'Destroyed: none', 'Remaining: two tanks, one truck', 'Weapons used: none', 'No attack passes',
    ])
    expect(screen.filter(text => /TEAM|YOUR|NOT GRADED|jets lost/.test(text))).toEqual([])
  })
})

describe('the CAS best on the debrief', () => {
  it('shows the grade beside the best at the verdict time, in place of the time-only line', async () => {
    const s = await sortie()
    const flown = await s.leave()
    // Left long after the verdict: the line reads the verdict's time.
    const result: FlightResult = {
      ...flown, outcome: 'success', flightTimeSec: 600,
      cas: { ...flown.cas!, verdictTimeSec: 372, score: { ...flown.cas!.score!, grade: 'A' } },
    }
    const line = (casBest: { previous: { grade: 'A' | 'B'; seconds: number } | null; improved: boolean }) =>
      screenElements(result, { casBest }).map(el => el.textContent)
        .filter(text => /First grade|NEW BEST|This run/.test(text))

    expect(line({ previous: null, improved: true })).toEqual(['First grade: A in 6:12.0'])
    expect(line({ previous: { grade: 'B', seconds: 422 }, improved: true }))
      .toEqual(['NEW BEST GRADE A in 6:12.0 (was B in 7:02.0)'])
    expect(line({ previous: { grade: 'A', seconds: 300 }, improved: false }))
      .toEqual(['This run A in 6:12.0   Personal best A in 5:00.0'])
  })
})
