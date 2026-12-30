import { describe, expect, it } from 'vitest'
import { lobbyMatchState, type MatchState } from './MultiplayerTypes'
import { OPEN_FIELD } from '../mission/scenarios'
import { CasSync, LATE_JOIN_SEC, teamReport } from './CasSync'

const TWO = [['t1', 't2'], ['c1', 'c2']]
const NONE: readonly string[] = []

const live = (leg = 0, startedAtMs = 1000): MatchState => ({
  ...lobbyMatchState(), phase: 'LIVE', startedAtMs,
  mission: { leg, done: [], bandits: 0, airKills: 0, groundKills: 0, landed: [], landByMs: null },
})

/** A pilot who has flown from the start of the match. */
function flying(tasks = TWO) {
  const sync = new CasSync(tasks)
  expect(sync.launch(live(), 0, NONE)).toEqual({ task: 0, late: false })
  return sync
}

describe('the team moves on', () => {
  it('puts the next units up at once, and gives the tasking when this pilot is ready', () => {
    const sync = flying()
    expect(sync.update(live(), true)).toEqual({ spawn: [], begin: null })
    expect(sync.update(live(1), false)).toEqual({ spawn: [1], begin: null })
    expect(sync.task).toBe(0)
    expect(sync.update(live(1), false)).toEqual({ spawn: [], begin: null })
    expect(sync.update(live(1), true)).toEqual({ spawn: [], begin: 1 })
    expect(sync.task).toBe(1)
    expect(sync.update(live(1), true)).toEqual({ spawn: [], begin: null })
  })

  it('never goes past the mission\'s own taskings, nor back', () => {
    const sync = flying()
    expect(sync.update(live(7), true)).toEqual({ spawn: [1], begin: 1 })
    expect(sync.update(live(0), true)).toEqual({ spawn: [], begin: null })
    expect(sync.task).toBe(1)
  })

  it('a mission with one task never announces a second', () => {
    expect(flying([['t1']]).update(live(1), true)).toEqual({ spawn: [], begin: null })
  })
})

describe('the team\'s mark', () => {
  const marked = (leg = 0) => {
    const match = live(leg)
    return { ...match, mission: { ...match.mission!, mark: { seq: 3, aimId: 'c1', ageSec: 5 } } }
  }

  it('ages from when the message came', () => {
    const sync = flying()
    expect(sync.mark(live(), 2)).toBeNull()
    expect(sync.mark(marked(), 2.5)).toEqual({ seq: 3, aimId: 'c1', ageSec: 7.5 })
  })

  it('belongs to the open task, so a pilot still on the last one has none', () => {
    const sync = flying()
    sync.update(marked(1), false)
    expect(sync.mark(marked(1), 0)).toBeNull()
    sync.update(marked(1), true)
    expect(sync.mark(marked(1), 0)).toMatchObject({ seq: 3 })
    expect(sync.mark(lobbyMatchState(), 0)).toBeNull()
  })
})

describe('joining', () => {
  it('late begins 120 seconds after the start or at the first loss', () => {
    expect(LATE_JOIN_SEC).toBe(120)
    const late = (sec: number, lost = NONE) => new CasSync(TWO).launch(live(), sec, lost).late
    expect([0, 119, 120, 121].map(sec => late(sec))).toEqual([false, false, false, true])
    expect(late(5, ['t1'])).toBe(true)
    // The defences are not the task.
    expect(late(5, ['aaa'])).toBe(false)
  })

  it('takes the present task, with the units of every one before it', () => {
    const sync = new CasSync(TWO)
    expect(sync.launch(live(1), 30, ['t1', 't2'])).toEqual({ task: 1, late: true })
    expect(sync.update(live(1), true)).toEqual({ spawn: [1], begin: null })
  })
})

describe('one flight, one match', () => {
  it('is over when the match goes back to the lobby or another one starts', () => {
    const sync = flying()
    expect(sync.over(live())).toBe(false)
    expect(sync.over({ ...live(), phase: 'ENDED' })).toBe(false)
    expect(sync.over(lobbyMatchState())).toBe(true)
    expect(sync.over(live(0, 2000))).toBe(true)
    expect(sync.update(live(1, 2000), true)).toEqual({ spawn: [], begin: null })
  })

  it('a flight that was up before the match belongs to the one that starts', () => {
    const sync = new CasSync(TWO)
    expect(sync.launch(lobbyMatchState(), 0, NONE)).toEqual({ task: 0, late: false })
    expect(sync.over(lobbyMatchState())).toBe(false)
    expect(sync.over(live())).toBe(false)
    sync.update(live(), false)
    expect(sync.over(live(0, 2000))).toBe(true)
  })
})

describe('a teammate\'s damage report', () => {
  const task = OPEN_FIELD.cas!.tasks[0]!
  const tank = { targetId: 't90', count: 1 }

  it('is put together from the facts, behind his callsign', () => {
    const report = teamReport(task, 'Viper', { task: 0, effect: 'destroyed', destroyed: [tank], remaining: [tank] })
    expect(report).toMatchObject({ taskId: task.id, final: false, corrected: false })
    expect(report.call(null)).toEqual({
      text: 'Viper, Axe 21: One tank destroyed, one tank remaining',
      clips: ['jtac.count_1', 'jtac.unit_tank', 'jtac.destroyed', 'jtac.count_1', 'jtac.unit_tank', 'jtac.remaining'],
    })
    expect(report.call({ phrase: 'From the smoke, west fifty', parts: null }).text).toMatch(/remaining\. From the smoke, west fifty$/)
  })

  it('carries the correction, and is the last with nothing remaining', () => {
    const report = teamReport(task, 'Viper', { task: 0, effect: 'none', correction: { direction: 'north', metres: 100 } })
    expect(report).toMatchObject({ final: true, corrected: true })
    expect(report.call(null).text).toBe('Viper, Axe 21: No effect. From hits, north one hundred. No targets remaining')
  })
})
