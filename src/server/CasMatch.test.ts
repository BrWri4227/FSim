import { describe, expect, it } from 'vitest'
import type { GroundManifestUnit, GroundSpawnRole, NetCasPass } from '../shared/network/MultiplayerTypes'
import { MAX_CAS_LOST_JETS, MAX_CAS_PASSES, MAX_CAS_PASSES_PER_PILOT } from '../shared/network/MultiplayerTypes'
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

describe('what brought the end', () => {
  it('is the targets, a friendly or the clock', () => {
    const { cas, lose } = match()
    expect(cas.reason).toBe('time')
    lose(0, 't1', 't2')
    expect(cas.reason).toBe('targets')
    lose(1, 'us')
    expect(cas.reason).toBe('friendly')
  })
})

describe('the passes for the grade', () => {
  const pass = (passId: number, overrides: Partial<NetCasPass> = {}): NetCasPass => ({
    passId, taskId: 'one', weapons: [{ weaponId: 'mk82', family: 'bomb', count: 1, onThreat: 0, exemptWp: 0 }],
    deviations: [], wrongIds: [], friendlyIds: [], ...overrides,
  })
  const counts = (cas: CasMatch) => cas.resultPasses().map(p => p.weapons[0]!.count)
  const bombs = (passId: number, count: number) => pass(passId, { weapons: [{ ...pass(1).weapons[0]!, count }] })

  it('the last version of a pass is the one that counts', () => {
    const { cas } = match()
    cas.recordPasses('a', 7, [pass(1), pass(2)])
    cas.recordPasses('a', 7, [pass(1, { deviations: ['RESTRICTED_SECTOR'] })])
    expect(cas.resultPasses().map(p => p.deviations)).toEqual([['RESTRICTED_SECTOR'], []])
  })

  it('pilots and sorties are kept apart', () => {
    const { cas } = match()
    cas.recordPasses('a', 7, [bombs(1, 1)])
    cas.recordPasses('a', 8, [bombs(1, 2)])
    cas.recordPasses('b', 7, [bombs(1, 3)])
    expect(counts(cas)).toEqual([1, 2, 3])
  })

  it('come out the same whoever flew them, in whatever order, with nothing added', () => {
    const one = pass(1, { deviations: ['WRONG_TARGET', 'DANGER_CLOSE'], wrongIds: ['z', 'them'] })
    const two = pass(2, { friendlyIds: ['us'] })
    const first = match().cas
    first.recordPasses('a', 1, [one, two])
    const second = match().cas
    second.recordPasses('b', 2, [{ ...two, passId: 9 }])
    second.recordPasses('a', 3, [{ ...one, passId: 4, callsign: 'Pilot1', startSec: 12 } as NetCasPass])
    const passes = first.resultPasses()
    expect(second.resultPasses()).toEqual(passes)
    expect(passes).toEqual([
      { taskId: 'one', weapons: one.weapons, deviations: [], wrongIds: [], friendlyIds: ['us'] },
      { taskId: 'one', weapons: one.weapons, deviations: ['DANGER_CLOSE', 'WRONG_TARGET'], wrongIds: ['them', 'z'], friendlyIds: [] },
    ].sort((x, y) => JSON.stringify(x) < JSON.stringify(y) ? -1 : 1))
  })

  it('no more are kept of a pilot, or of a match, than the limits; a kept one can still change', () => {
    const { cas } = match()
    const many = Array.from({ length: MAX_CAS_PASSES_PER_PILOT }, (_, i) => bombs(i + 1, 1))
    cas.recordPasses('a', 1, many)
    cas.recordPasses('a', 1, [bombs(65, 1)])
    cas.recordPasses('a', 2, [bombs(1, 1)])
    expect(counts(cas)).toHaveLength(64)
    for (const id of ['b', 'c', 'd', 'e']) cas.recordPasses(id, 1, many)
    expect(counts(cas)).toHaveLength(MAX_CAS_PASSES)
    cas.recordPasses('a', 1, [bombs(3, 2)])
    expect(counts(cas).filter(count => count === 2)).toHaveLength(1)
    expect([MAX_CAS_PASSES_PER_PILOT, MAX_CAS_PASSES]).toEqual([64, 256])
  })
})

describe('the lost jets', () => {
  it('are counted from none, up to what a result can hold', () => {
    const { cas } = match()
    expect(cas.lostJets).toBe(0)
    cas.jetLost()
    cas.jetLost()
    expect(cas.lostJets).toBe(2)
    for (let i = 0; i < MAX_CAS_LOST_JETS; i++) cas.jetLost()
    expect(cas.lostJets).toBe(MAX_CAS_LOST_JETS)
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
