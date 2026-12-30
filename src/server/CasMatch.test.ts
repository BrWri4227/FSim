import { describe, expect, it } from 'vitest'
import type { GroundManifestUnit, GroundSpawnRole } from '../shared/network/MultiplayerTypes'
import { CasMatch, FAILURE_HOLD_MS, SUCCESS_HOLD_MS } from './CasMatch'

const unit = (id: string, role: GroundSpawnRole, phaseId = 'one'): GroundManifestUnit => ({
  id, role, phaseId, unitType: 'ural', team: role === 'FRIENDLY' ? 'BLUE' : 'RED', positionNED: [0, 0, 0],
})
const ONE = [{ id: 'one', mark: 'smoke' as const }]
const TWO = [...ONE, { id: 'two', mark: 'laser' as const }]
const UNITS = [unit('t1', 'TARGET'), unit('t2', 'TARGET'), unit('aaa', 'THREAT'), unit('us', 'FRIENDLY'), unit('them', 'NEUTRAL')]

function match(tasks: ConstructorParameters<typeof CasMatch>[1] = ONE, units = UNITS) {
  const cas = new CasMatch('cas', tasks)
  if (units.length > 0) cas.load(units)
  /** One batch of losses, judged as the server does. */
  const lose = (nowMs: number, ...ids: string[]) => {
    for (const id of ids) cas.lost(id)
    return cas.judge(nowMs)
  }
  return { cas, lose }
}

describe('the verdict', () => {
  it('all briefed targets destroyed is a success after fifteen seconds', () => {
    const { cas, lose } = match()
    lose(0, 't1')
    expect(cas.due(1e9)).toBeNull()
    expect(lose(1000, 't2')).toBe(true)
    expect(cas.progress.done).toEqual(['cas_one'])
    expect(SUCCESS_HOLD_MS).toBe(15_000)
    expect(cas.due(1000 + SUCCESS_HOLD_MS - 1)).toBeNull()
    expect(cas.due(1000 + SUCCESS_HOLD_MS)).toBe('success')
  })

  it('a destroyed friendly is a failure after four seconds, whatever falls with it', () => {
    expect(FAILURE_HOLD_MS).toBe(4000)
    for (const batch of [['us'], ['t1', 't2', 'us'], ['us', 't2', 't1']]) {
      const { cas, lose } = match()
      lose(0, ...batch)
      lose(100, 't1', 't2')
      expect(cas.due(3999)).toBeNull()
      expect(cas.due(4000)).toBe('failure')
      expect(cas.due(60_000)).toBe('failure')
    }
  })

  it('a friendly lost during the success hold turns it into a failure', () => {
    const { cas, lose } = match()
    lose(0, 't1', 't2')
    lose(14_000, 'us')
    expect(cas.due(15_000)).toBeNull()
    expect(cas.due(18_000)).toBe('failure')
  })

  it('threats and neutrals decide nothing', () => {
    const { cas, lose } = match()
    expect(lose(0, 'aaa', 'them')).toBe(false)
    expect(cas.due(1e9)).toBeNull()
  })

  it('the time limit fails it, but not during the success hold', () => {
    const { cas, lose } = match()
    expect(cas.timeUp()).toBe('failure')
    lose(0, 't1', 't2')
    expect(cas.timeUp()).toBe('success')
    lose(1, 'us')
    expect(cas.timeUp()).toBe('failure')
  })

  it('a match without units is never judged', () => {
    const { cas, lose } = match(ONE, [])
    expect(lose(0)).toBe(false)
    expect(cas.due(1e9)).toBeNull()
    expect(cas.progress).toMatchObject({ leg: 0, done: [] })
  })
})

describe('two tasks', () => {
  const BOTH = [...UNITS, unit('c1', 'TARGET', 'two'), unit('c2', 'TARGET', 'two'), unit('us2', 'FRIENDLY', 'two')]

  it('the second opens when the first is done, and only the last one ends the mission', () => {
    const { cas, lose } = match(TWO, BOTH)
    lose(0, 't1', 't2')
    expect(cas.progress).toMatchObject({ leg: 1, done: ['cas_one'] })
    expect(cas.due(1e9)).toBeNull()
    lose(20_000, 'c1', 'c2')
    expect(cas.progress).toMatchObject({ leg: 1, done: ['cas_one', 'cas_two'] })
    expect(cas.due(35_000)).toBe('success')
  })

  it('a unit of a later task cannot be hit before it is open; an earlier task\'s friendlies stay protected', () => {
    const { cas, lose } = match(TWO, BOTH)
    expect(cas.isOpen('two')).toBe(false)
    expect(cas.isOpen('one')).toBe(true)
    lose(0, 't1', 't2')
    expect(cas.isOpen('two')).toBe(true)
    expect(cas.isOpen('one')).toBe(true)
    lose(1, 'us')
    expect(cas.due(4001)).toBe('failure')
  })
})

describe('the mark', () => {
  const BOTH = [...UNITS, unit('c1', 'TARGET', 'two'), unit('c2', 'TARGET', 'two')]
  const LASER_FIRST = [{ id: 'one', mark: 'laser' as const }, { id: 'two', mark: 'smoke' as const }]

  it('the first request gets it, and its age is that of the moment', () => {
    const { cas } = match()
    expect(cas.markAt(0)).toBeNull()
    expect(cas.requestMark(0, 't1', 1000)).toBe(true)
    expect(cas.requestMark(0, 't2', 1000)).toBe(false)
    expect(cas.markAt(1000)).toEqual({ seq: 1, aimId: 't1', ageSec: 0 })
    expect(cas.markAt(31_500)).toEqual({ seq: 1, aimId: 't1', ageSec: 30.5 })
  })

  it('is renewed after sixty-four seconds and not before', () => {
    const { cas } = match()
    cas.requestMark(0, 't1', 0)
    expect(cas.requestMark(0, 't2', 63_900)).toBe(false)
    expect(cas.requestMark(0, 't2', 64_000)).toBe(true)
    expect(cas.markAt(64_000)).toEqual({ seq: 2, aimId: 't2', ageSec: 0 })
  })

  it('is only for a target of the open task that stands', () => {
    const { cas, lose } = match(TWO, BOTH)
    lose(0, 't1')
    for (const [task, id] of [[0, 't1'], [0, 'aaa'], [0, 'us'], [0, 'x'], [0, 'c1'], [1, 'c1'], [1, 't2'], [7, 't2']] as const) {
      expect(cas.requestMark(task, id, 0), `${task} ${id}`).toBe(false)
    }
    lose(0, 't2')
    expect(cas.requestMark(0, 't2', 0)).toBe(false)
    expect(cas.requestMark(1, 'c1', 0)).toBe(true)
    expect(match([{ id: 'one', mark: 'none' }]).cas.requestMark(0, 't1', 0)).toBe(false)
    expect(match(ONE, []).cas.requestMark(0, 't1', 0)).toBe(false)
  })

  it('smoke whose target dies on the way is withdrawn; once down it burns on', () => {
    for (const [atMs, stays] of [[3999, false], [4000, true]] as const) {
      const { cas, lose } = match()
      cas.requestMark(0, 't1', 0)
      expect(lose(atMs, 't1')).toBe(!stays)
      expect(cas.markAt(atMs) !== null).toBe(stays)
      expect(cas.requestMark(0, 't2', atMs)).toBe(!stays)
    }
  })

  it('a laser goes out with its target at any time', () => {
    const { cas, lose } = match(LASER_FIRST, BOTH)
    cas.requestMark(0, 't1', 0)
    expect(lose(30_000, 'aaa')).toBe(false)
    expect(cas.markAt(30_000)).not.toBeNull()
    expect(lose(30_000, 't1')).toBe(true)
    expect(cas.markAt(30_000)).toBeNull()
    expect(cas.requestMark(0, 't2', 30_000)).toBe(true)
    expect(cas.markAt(30_000)).toMatchObject({ seq: 2 })
  })

  it('goes with its task, and with a friendly lost in the same batch', () => {
    const { cas, lose } = match(TWO, BOTH)
    cas.requestMark(0, 't1', 0)
    lose(10_000, 't1', 't2')
    expect(cas.markAt(10_000)).toBeNull()
    cas.requestMark(1, 'c1', 10_000)
    expect(cas.markAt(10_000)).toMatchObject({ seq: 2 })
    expect(lose(11_000, 'c1', 'us')).toBe(true)
    expect(cas.markAt(11_000)).toBeNull()
  })
})
