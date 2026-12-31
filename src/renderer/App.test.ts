/** Which personal best a debrief records and shows, through App's own routing and storage. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const showDebrief = vi.hoisted(() => vi.fn())
vi.mock('./ui/DebriefScreen', () => ({
  DebriefScreen: class {
    constructor(...args: unknown[]) { showDebrief(...args) }
    dispose(): void {}
  },
}))
vi.mock('./FlightSession', () => ({ FlightSession: class {} }))

import { App } from './App'
import type { FlightSession } from './FlightSession'
import type { CasDebrief } from './mission/cas/casDebrief'
import type { CasGrade } from './mission/cas/CasScore'
import { DEFAULT_SCENARIO, getScenarioById } from './mission/scenarios'
import { createMemoryBackend, loadLogbook, readJSON, setStorageBackend, type KVBackend } from './persistence'
import type { FlightResult, ScenarioDescriptor } from './types/mission'
import type { DebriefScreen } from './ui/DebriefScreen'

const OPEN_FIELD = getScenarioById('cas_open_field')!
const CAS_KEY = `${OPEN_FIELD.id}|A-10C`

function result(patch: Partial<FlightResult> = {}): FlightResult {
  return {
    kills: 0, groundKills: 3, deaths: 0, flightTimeSec: 600,
    aircraftName: 'A-10C', missionName: OPEN_FIELD.name,
    outcome: 'success', objectivesCompleted: 1, objectivesTotal: 1,
    objectiveLabels: [], ...patch,
  }
}

/** Only the two fields App reads. */
const cas = (grade: CasGrade, verdictTimeSec: number) =>
  ({ score: { grade }, verdictTimeSec }) as CasDebrief

function newApp(scenario: ScenarioDescriptor = OPEN_FIELD): App {
  const app = new App()
  app['selectedScenario'] = scenario
  return app
}

const shown = () => showDebrief.mock.calls.at(-1)! as ConstructorParameters<typeof DebriefScreen>

describe('the personal best a debrief records', () => {
  let backend: KVBackend
  beforeEach(() => {
    showDebrief.mockClear()
    vi.stubGlobal('document', { getElementById: () => ({}) })
    backend = createMemoryBackend()
    setStorageBackend(backend)
  })
  afterEach(() => {
    setStorageBackend(null)
    vi.unstubAllGlobals()
  })

  it('a CAS win is ranked by grade at its verdict time, and the saved times stay as they were', () => {
    const oldBests = `{ "${CAS_KEY}": 250, "other|F-16C": 99 }`
    backend.setItem('fsim.v1.bests', oldBests)

    newApp()['enterDebrief'](result({ cas: cas('A', 300), flightTimeSec: 800 }))

    expect(readJSON('casBests', {})).toEqual({ [CAS_KEY]: { grade: 'A', seconds: 300 } })
    expect(backend.getItem('fsim.v1.bests')).toBe(oldBests)
    expect(shown()[3]?.casBest).toEqual({ previous: null, improved: true })
    expect(shown()[3]?.personalBest).toBeNull()
  })

  it('a sortie flown on shows its best again without recording a second one', () => {
    const app = newApp()
    const session = { dispose: vi.fn(), continueFlying: vi.fn() }
    app['flightSession'] = session as unknown as FlightSession
    app['enterLoadout'] = vi.fn()
    const record = cas('B', 350)

    app['enterDebrief'](result({ cas: record, canContinue: true }))
    expect(shown()[3]?.casBest).toEqual({ previous: null, improved: true })
    shown()[3]!.onContinue!()
    const setItem = vi.spyOn(backend, 'setItem')
    // Later, with more time on the clock and the same frozen verdict.
    app['enterDebrief'](result({ cas: record, canContinue: true, flightTimeSec: 900 }))

    expect(shown()[3]?.casBest).toEqual({ previous: { grade: 'B', seconds: 350 }, improved: false })
    expect(setItem).not.toHaveBeenCalled()
    expect(loadLogbook()).toEqual([])
    shown()[2]()
    expect(loadLogbook()).toHaveLength(1)
  })

  it('a mission without a grade keeps its time-only best', () => {
    const key = `${DEFAULT_SCENARIO.id}|F-16C`
    backend.setItem('fsim.v1.bests', JSON.stringify({ [key]: 400 }))

    newApp(DEFAULT_SCENARIO)['enterDebrief'](result({ aircraftName: 'F-16C', flightTimeSec: 250 }))

    expect(readJSON('bests', {})).toEqual({ [key]: 250 })
    expect(backend.getItem('fsim.v1.casBests')).toBeNull()
    expect(shown()[3]?.personalBest).toEqual({ previousSec: 400, improved: true })
    expect(shown()[3]?.casBest).toBeNull()
  })

  it('logs the grade of a CAS sortie, won or lost, and none for other missions', () => {
    const app = newApp()
    app['enterDebrief'](result({ cas: cas('B', 300) }))
    app['enterDebrief'](result({ outcome: 'killed', cas: cas('F', 300) }))
    app['enterDebrief'](result())

    expect(loadLogbook().map(r => r.casGrade)).toEqual(['B', 'F', undefined])
    expect('casGrade' in loadLogbook()[2]!).toBe(false)
  })

  it('a co-op CAS win sets no personal best and logs no grade', () => {
    const app = newApp()
    app['inMultiplayer'] = true
    // Even one that came with a grade in the place of a solo pilot's.
    const flown = { ...cas('A', 300), team: { score: { grade: 'A' }, groundKills: 3 } } as CasDebrief
    app['enterDebrief'](result({ cas: flown, deaths: 2 }))

    expect(backend.getItem('fsim.v1.casBests')).toBeNull()
    expect(backend.getItem('fsim.v1.bests')).toBeNull()
    expect(shown()[3]).toMatchObject({ casBest: null, personalBest: null })
    expect(loadLogbook()).toHaveLength(1)
    expect(loadLogbook()[0]).toMatchObject({ outcome: 'success', flightTimeSec: 600, groundKills: 3, deaths: 2 })
    expect('casGrade' in loadLogbook()[0]!).toBe(false)
  })

  it.each([[true, 'B'], [false, 'B'], [true, null]] as const)('takes nothing from a team\'s grade (in a session: %s, %s)', (inMultiplayer, grade) => {
    const app = newApp()
    app['inMultiplayer'] = inMultiplayer
    const flown = { team: { score: grade && { grade }, groundKills: 1 }, verdictTimeSec: 300 } as CasDebrief
    app['enterDebrief'](result({ cas: flown }))

    expect(backend.getItem('fsim.v1.casBests')).toBeNull()
    expect(backend.getItem('fsim.v1.bests')).toBeNull()
    expect(shown()[3]).toMatchObject({ casBest: null, personalBest: null })
    expect(loadLogbook()).toHaveLength(1)
    expect('casGrade' in loadLogbook()[0]!).toBe(false)
  })

  it('an incomplete sortie is logged without a grade or a best', () => {
    const app = newApp()
    app['inMultiplayer'] = true
    const flown = { ...cas('A', 300), team: { score: null, groundKills: 3 } } as CasDebrief
    app['enterDebrief'](result({ outcome: 'aborted', incomplete: true, sessionNotice: 'The host ended the session.', cas: flown }))
    app['enterDebrief'](result({ outcome: 'aborted' }))

    expect(backend.getItem('fsim.v1.casBests')).toBeNull()
    expect(backend.getItem('fsim.v1.bests')).toBeNull()
    expect(shown()[3]).toMatchObject({ casBest: null, personalBest: null })
    const [cutShort, left] = loadLogbook()
    expect(cutShort).toMatchObject({ incomplete: true, flightTimeSec: 600, groundKills: 3 })
    expect('casGrade' in cutShort!).toBe(false)
    expect('incomplete' in left!).toBe(false)
  })

  it.each([
    ['a failure', { outcome: 'failure' }, false],
    ['an abort', { outcome: 'aborted' }, false],
    ['an ejection', { outcome: 'ejected' }, false],
    ['a death', { outcome: 'killed' }, false],
    ['a match end', { fromMatchEnd: true }, false],
    ['a multiplayer win', {}, true],
  ] as const)('records no best for %s', (_name, patch, inMultiplayer) => {
    const app = newApp()
    app['inMultiplayer'] = inMultiplayer
    app['enterDebrief'](result({ ...patch, cas: cas('A', 300) }))
    app['enterDebrief'](result(patch))

    expect(backend.getItem('fsim.v1.casBests')).toBeNull()
    expect(backend.getItem('fsim.v1.bests')).toBeNull()
    expect(shown()[3]).toMatchObject({ casBest: null, personalBest: null })
  })
})

it.each([true, false])('a co-op CAS debrief leads back to the lobby (still connected: %s)', connected => {
  showDebrief.mockClear()
  vi.stubGlobal('document', { getElementById: () => ({}) })
  setStorageBackend(createMemoryBackend())
  const app = newApp()
  app['inMultiplayer'] = true
  const bundle = connected ? { client: { isConnected: () => true } } : undefined
  app['flightSession'] = { dispose: vi.fn(() => bundle) } as unknown as FlightSession
  app['enterLobby'] = vi.fn()
  app['enterLoadout'] = vi.fn()

  app['enterDebrief'](result({ outcome: 'failure', fromMatchEnd: false }))
  expect(shown()[3]?.primaryButtonLabel).toBe('RETURN TO LOBBY')
  expect(shown()[3]?.onRetry).toBeUndefined()
  shown()[2]()
  expect(app['enterLobby']).toHaveBeenCalledTimes(1)
  expect(app['enterLoadout']).not.toHaveBeenCalled()
  setStorageBackend(null)
  vi.unstubAllGlobals()
})
