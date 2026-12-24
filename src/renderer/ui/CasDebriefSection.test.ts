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

import { createAttackRun } from '../../test/casAttackRun'
import { launchSortie, stubBrowser } from '../../test/casSession'
import { A10C } from '../data/aircraft/a10c'
import { buildStationLoadout } from '../data/weapons/stationLoadout'
import { OPEN_FIELD, getScenarioById } from '../mission/scenarios'
import type { FlightResult } from '../types/mission'
import { casDebriefRows } from './CasDebriefSection'
import { DebriefScreen } from './DebriefScreen'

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
}

/** The sliver of DOM the debrief screen builds itself from. */
function render(result: FlightResult): string[] {
  const element = (): FakeElement => {
    const el: FakeElement = { textContent: '', style: {}, children: [], appendChild: child => el.children.push(child) }
    return el
  }
  const body = element()
  vi.stubGlobal('document', { createElement: element, body })
  new DebriefScreen(null as unknown as HTMLElement, result, () => {})
  const texts = (el: FakeElement): string[] => [el.textContent, ...el.children.flatMap(texts)]
  return texts(body).filter(Boolean)
}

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

describe('the CAS passes on the debrief', () => {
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
    expect(s.wrong()).toEqual([])
  })

  it('says so when nothing was released', async () => {
    const s = await sortie()

    const result = await s.leave()

    expect(result.cas!.passes).toEqual([])
    expect(render(result)).toContain('No attack passes')
  })

  it('leaves other missions as they were', async () => {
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
