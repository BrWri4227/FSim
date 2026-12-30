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
