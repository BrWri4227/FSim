import { describe, expect, it } from 'vitest'
import { OPEN_FIELD, TIMBER_EDGE } from '../scenarios'
import type { DeviationKind, PassRecord, PassWeapon } from './casDebrief'
import { scoreSortie } from './CasScore'
import { LOST_JET_POINTS, scoreTeam, teamTargets, toNetPass } from './teamDebrief'

const weapon = (family: PassWeapon['family'], count: number, onThreat = 0, exemptWp = 0): PassWeapon =>
  ({ weaponId: family, family, count, onThreat, exemptWp })
const pass = (overrides: Partial<PassRecord> = {}): PassRecord => ({
  passId: 1, taskId: 'armour', startSec: 10, weapons: [], deviations: [], wrongIds: [], friendlyIds: [], report: null, ...overrides,
})
const listed = (...kinds: DeviationKind[]) => kinds.map(kind => ({ kind, t: 10, spoken: true }))
/** As it goes over the wire, and back. */
const sent = (...passes: PassRecord[]): ReturnType<typeof toNetPass>[] => JSON.parse(JSON.stringify(passes.map(toNetPass)))

describe('what is sent of a pass', () => {
  it('has the facts the grade is made of, and no time, report or call', () => {
    const record = pass({
      passId: 3, weapons: [{ ...weapon('gun', 40), weaponId: 'gau8a' }, { ...weapon('maverick', 1, 1), weaponId: 'agm65d' }],
      deviations: listed('DANGER_CLOSE'), wrongIds: ['truck'], friendlyIds: ['ours'],
    })
    expect(toNetPass(record)).toEqual({
      passId: 3, taskId: 'armour',
      // A gun's own id would tell which jet fired it.
      weapons: [
        { weaponId: 'gun', family: 'gun', count: 40, onThreat: 0, exemptWp: 0 },
        { weaponId: 'agm65d', family: 'maverick', count: 1, onThreat: 1, exemptWp: 0 },
      ],
      deviations: ['DANGER_CLOSE'], wrongIds: ['truck'], friendlyIds: ['ours'],
    })
  })
})

describe('the team grade', () => {
  it('one pilot\'s records give his solo grade', () => {
    const sorties: PassRecord[][] = [
      [],
      [pass({ weapons: [weapon('maverick', 3), weapon('gun', 158)] })],
      [
        pass({ weapons: [weapon('bomb', 2, 1), weapon('rocket_wp', 3, 0, 2)], deviations: listed('ATTACK_HEADING', 'WRONG_ORDNANCE') }),
        pass({ passId: 2, weapons: [weapon('lgb', 6)], deviations: listed('WRONG_TARGET', 'DANGER_CLOSE'), wrongIds: ['a', 'b'] }),
        pass({ passId: 3, weapons: [weapon('gun', 77)], deviations: listed('FRIENDLY_DAMAGED'), friendlyIds: ['us'] }),
      ],
    ]
    for (const passes of sorties) for (const outcome of ['success', 'failure'] as const) {
      expect(scoreTeam(sent(...passes), 5, outcome, 0)).toEqual({ ...scoreSortie(passes, 5, outcome), lostJets: 0 })
    }
  })

  it('the team is charged for everybody\'s ordnance against one par', () => {
    const three = pass({ weapons: [weapon('maverick', 3)] })
    expect(scoreTeam(sent(three, three), 5, 'success', 0)).toMatchObject({ usedUnits: 6, parUnits: 5, ordnance: 80 })
  })

  it('a vehicle hit by two pilots counts once', () => {
    const wrong = pass({ wrongIds: ['truck'] })
    const friendly = pass({ friendlyIds: ['ours'] })
    const collateral = (...passes: PassRecord[]) => scoreTeam(sent(...passes), 5, 'success', 0).collateral
    expect(collateral(wrong)).toBeLessThan(100)
    expect(collateral(wrong, wrong)).toBe(collateral(wrong))
    expect(collateral(friendly, friendly)).toBe(collateral(friendly))
    expect(collateral(wrong, pass({ wrongIds: ['other truck'] }))).toBeLessThan(collateral(wrong))
  })

  it('the order of the records does not change the grade', () => {
    const passes = sent(
      pass({ weapons: [weapon('gun', 33), weapon('rocket', 7)], deviations: listed('MIN_ALTITUDE') }),
      pass({ weapons: [weapon('bomb', 2)], wrongIds: ['a'] }),
      pass({ weapons: [weapon('gun', 158)], deviations: listed('DANGER_CLOSE'), wrongIds: ['a', 'b'] }),
    )
    const [a, b, c] = passes as [typeof passes[0], typeof passes[0], typeof passes[0]]
    const scores = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]].map(p => scoreTeam(p, 4, 'success', 1))
    for (const score of scores) expect(score).toEqual(scores[0])
  })

  it('is lettered by the solo limits and caps', () => {
    const gun = (rounds: number, overrides: Partial<PassRecord> = {}) => pass({ weapons: [weapon('gun', rounds)], ...overrides })
    const team = (outcome: 'success' | 'failure', ...passes: PassRecord[]) => scoreTeam(sent(...passes), 100, outcome, 0)
    // With a par of 100 each further unit takes one point off the ordnance part.
    expect(team('success', gun(7500), gun(7500))).toMatchObject({ overall: 90, grade: 'A' })
    expect(team('success', gun(7500), gun(8000))).toMatchObject({ overall: 89, grade: 'B' })
    // One mistake by anyone; a friendly hurt by anyone; a mission lost, attacked or not.
    expect(team('success', gun(1), gun(1, { deviations: listed('WRONG_TARGET') })).grade).toBe('B')
    expect(team('success', gun(1), gun(1, { friendlyIds: ['ours'] })).grade).toBe('C')
    expect(team('failure', gun(1), gun(1)).grade).toBe('F')
    expect(team('failure')).toMatchObject({ overall: 100, grade: 'F' })
  })

  it('each lost jet takes five points off the team score', () => {
    // 45 units over a par of 100: 55 for ordnance, 91 in all.
    const flown = sent(pass({ weapons: [weapon('gun', 14_500)] }))
    const after = (lostJets: number, passes = flown) => scoreTeam(passes, 100, 'success', lostJets)
    expect(LOST_JET_POINTS).toBe(5)
    expect(after(0)).toMatchObject({ overall: 91, grade: 'A', lostJets: 0 })
    expect(after(1)).toEqual({ ...after(0), overall: 86, grade: 'B', lostJets: 1 })
    expect(after(14)).toMatchObject({ overall: 21, grade: 'F' })
    // Nothing but the ordnance part is left, and the score stops at 0.
    const poor = sent(
      pass({ deviations: listed('ATTACK_HEADING', 'MIN_ALTITUDE', 'RELEASED_AFTER_ABORT'), friendlyIds: ['a', 'b'] }),
      pass({ deviations: listed('ATTACK_HEADING') }))
    expect([0, 3, 4, 5].map(lost => after(lost, poor).overall)).toEqual([20, 5, 0, 0])
  })

  it('the caps still hold after the lost jets are charged', () => {
    const letter = (lostJets: number, overrides: Partial<PassRecord>, outcome: 'success' | 'failure' = 'success') => {
      const { overall, grade } = scoreTeam(sent(pass(overrides)), 100, outcome, lostJets)
      return [overall, grade]
    }
    expect(letter(1, { deviations: listed('WRONG_TARGET') })).toEqual([95, 'B'])
    expect(letter(0, { friendlyIds: ['ours'] })).toEqual([80, 'C'])
    expect(letter(3, { friendlyIds: ['ours'] })).toEqual([65, 'D'])
    expect(letter(1, {}, 'failure')).toEqual([95, 'F'])
  })
})

describe('the team\'s targets', () => {
  const [treeline, column] = TIMBER_EDGE.cas!.tasks

  it('are those of the taskings given, whoever destroyed them', () => {
    const total = (tallies: readonly { count: number }[]) => tallies.reduce((n, t) => n + t.count, 0)
    const { destroyed, remaining } = teamTargets([treeline!, column!], [...treeline!.targetIds, column!.targetIds[0]!])
    expect(total(destroyed)).toBe(treeline!.targetIds.length + 1)
    expect(total(remaining)).toBe(column!.targetIds.length - 1)
    expect(total(teamTargets([treeline!], []).remaining)).toBe(treeline!.targetIds.length)
  })

  it('leave out what was no target', () => {
    const [task] = OPEN_FIELD.cas!.tasks
    expect(teamTargets([task!], task!.roster.map(u => u.id))).toEqual({
      destroyed: [{ targetId: 't90', count: 2 }, { targetId: 'ural', count: 1 }], remaining: [],
    })
  })
})
