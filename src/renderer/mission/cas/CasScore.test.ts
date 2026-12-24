import { describe, expect, it } from 'vitest'
import { casGradeLines } from '../../ui/CasDebriefSection'
import type { MissionOutcome } from '../../types/mission'
import { OPEN_FIELD_CAS } from './CasCatalog'
import type { DeviationKind, PassRecord, PassWeapon } from './casDebrief'
import { scoreSortie } from './CasScore'

function weapon(family: PassWeapon['family'], count: number, onThreat = 0, exemptWp = 0): PassWeapon {
  return { weaponId: family, family, count, onThreat, exemptWp }
}

function pass(overrides: Partial<PassRecord> = {}): PassRecord {
  return {
    passId: 1, taskId: 'armour', startSec: 10, weapons: [], deviations: [], wrongIds: [], friendlyIds: [],
    report: null, ...overrides,
  }
}

const listed = (...kinds: DeviationKind[]) => kinds.map(kind => ({ kind, t: 10, spoken: true }))

/** Rounds of the gun are hundredths of an ordnance unit, so they set the ordnance part to the point. */
const gunPass = (rounds: number, overrides: Partial<PassRecord> = {}) =>
  pass({ weapons: [weapon('gun', rounds)], ...overrides })

describe('CAS sortie score', () => {
  it('the real Open Field grade row reads A at par', () => {
    const [task] = OPEN_FIELD_CAS.tasks
    const roles = (role: string) => task!.roster.filter(unit => unit.role === role).map(unit => unit.targetId)
    expect(roles('TARGET')).toEqual(['t90', 't90', 'ural'])
    expect(roles('NEUTRAL')).toEqual(['ural', 'ural'])

    const attack = pass({ taskId: task!.id, weapons: [weapon('maverick', 4), weapon('gun', 100)] })

    expect(casGradeLines(scoreSortie([attack], OPEN_FIELD_CAS.parUnits, 'success'))).toEqual([
      'GRADE A', 'Restrictions: 100/100', 'Ordnance: 100/100 (5 used / 5 par)', 'Collateral: 100/100',
    ])
  })

  it('scores 100 for ordnance at par and under, and 0 at twice par', () => {
    const ordnance = (rounds: number) => scoreSortie([gunPass(rounds)], 5, 'success').ordnance
    expect([0, 400, 500, 600, 1000, 1500].map(ordnance)).toEqual([100, 100, 100, 80, 0, 0])
  })

  it('counts stores whole, rockets by fours and gun rounds by hundreds, over every pass', () => {
    const passes = [
      pass({ weapons: [weapon('maverick', 1), weapon('bomb', 1), weapon('lgb', 1), weapon('jdam', 1)] }),
      pass({ passId: 2, weapons: [weapon('cluster', 1), weapon('rocket', 3), weapon('rocket_wp', 2), weapon('gun', 8)] }),
      pass({ passId: 3, weapons: [weapon('aam', 2)] }),
    ]
    expect(scoreSortie(passes, 8, 'success')).toMatchObject({ usedUnits: 6.33, parUnits: 8 })
  })

  it('rounds each part once, a half up, before the total', () => {
    // 100 x (2 - 4.58 / 4) is 85.5.
    expect(scoreSortie([gunPass(458)], 4, 'success'))
      .toMatchObject({ usedUnits: 4.58, ordnance: 86, overall: 97 })
  })

  it('includes each grade limit and drops one point below it', () => {
    // With a par of 100 each further unit takes one point off the ordnance part.
    const heading = { deviations: listed('ATTACK_HEADING') }
    const one = { wrongIds: ['one'] }
    const two = { wrongIds: ['one', 'two'] }
    const table = [
      [150, {}, 90, 'A'], [155, {}, 89, 'B'],
      [200, {}, 80, 'B'], [165, heading, 79, 'C'],
      [200, one, 70, 'C'], [165, { ...one, ...heading }, 69, 'D'],
      [200, two, 60, 'D'], [165, { ...two, ...heading }, 59, 'F'],
    ] as const
    for (const [units, overrides, overall, grade] of table) {
      expect(scoreSortie([gunPass(units * 100, overrides)], 100, 'success')).toMatchObject({ overall, grade })
    }
  })

  it('takes 20 off restrictions for each limit or ordnance mistake and 40 for a release after an abort', () => {
    const restrictions = (...passes: PassRecord[]) => scoreSortie(passes, 5, 'success').restrictions
    for (const kind of ['ATTACK_HEADING', 'MIN_ALTITUDE', 'MAX_ALTITUDE', 'RESTRICTED_SECTOR', 'WRONG_ORDNANCE'] as const) {
      expect(restrictions(pass({ deviations: listed(kind) }))).toBe(80)
    }
    expect(restrictions(pass({ deviations: listed('RELEASED_AFTER_ABORT') }))).toBe(60)
    // These are collateral's.
    expect(restrictions(pass({ deviations: listed('WRONG_TARGET', 'DANGER_CLOSE', 'FRIENDLY_DAMAGED') }))).toBe(100)
    const late = pass({ deviations: listed('ATTACK_HEADING', 'WRONG_ORDNANCE', 'RELEASED_AFTER_ABORT') })
    expect(restrictions(late, { ...late, passId: 2 })).toBe(0)
  })

  it('keeps a sortie with any mistake at B at the most', () => {
    for (const kind of ['ATTACK_HEADING', 'WRONG_ORDNANCE', 'DANGER_CLOSE'] as const) {
      expect(scoreSortie([pass({ deviations: listed(kind) })], 5, 'success'))
        .toMatchObject({ overall: 92, grade: 'B' })
    }
  })

  it('takes 20 for a danger-close pass, 25 for a wrong vehicle and 50 for a friendly, each vehicle once', () => {
    const collateral = (...passes: PassRecord[]) => scoreSortie(passes, 5, 'success').collateral
    const close = { deviations: listed('DANGER_CLOSE') }
    const wrong = pass({ wrongIds: ['truck'], deviations: listed('WRONG_TARGET') })
    const friend = pass({ friendlyIds: ['friend'], deviations: listed('FRIENDLY_DAMAGED') })

    expect(collateral(pass(close), pass({ passId: 2, ...close }))).toBe(60)
    expect(collateral(wrong, { ...wrong, passId: 2 })).toBe(75)
    expect(collateral(friend, { ...friend, passId: 2 })).toBe(50)
    // A near miss and a hit on one pass are two releases' doing, and both are charged.
    expect(collateral(pass({ friendlyIds: ['friend'], deviations: listed('DANGER_CLOSE', 'FRIENDLY_DAMAGED') }))).toBe(30)
    expect(collateral(pass({ friendlyIds: ['friend', 'second'], wrongIds: ['truck'], ...close }))).toBe(0)
  })

  it('caps a sortie with a damaged friendly at C', () => {
    const hit = pass({ friendlyIds: ['friend'], deviations: listed('FRIENDLY_DAMAGED') })
    expect(scoreSortie([hit], 5, 'success'))
      .toMatchObject({ restrictions: 100, ordnance: 100, collateral: 50, overall: 80, grade: 'C' })
    // The cap never raises a worse sortie.
    expect(scoreSortie([{ ...hit, friendlyIds: ['friend', 'second'] }], 5, 'success'))
      .toMatchObject({ collateral: 0, overall: 60, grade: 'D' })
  })

  it('grades every outcome except success F and keeps the part scores', () => {
    for (const outcome of ['failure', 'aborted', 'ejected', 'killed'] satisfies MissionOutcome[]) {
      expect(scoreSortie([gunPass(600)], 5, outcome))
        .toMatchObject({ grade: 'F', restrictions: 100, ordnance: 80, collateral: 100, overall: 96 })
    }
    expect(scoreSortie([], 5, 'aborted')).toMatchObject({ grade: 'F', usedUnits: 0, overall: 100 })
  })

  it('weapons spent on air defences and WP markers cost nothing', () => {
    const attack = pass({ weapons: [
      weapon('maverick', 3, 2), weapon('bomb', 1, 1), weapon('rocket', 8, 4),
      weapon('rocket_wp', 12, 4, 4), weapon('gun', 300, 200),
    ] })
    expect(scoreSortie([attack], 4, 'success')).toMatchObject({ usedUnits: 4, ordnance: 100, grade: 'A' })
    const nothing = pass({ weapons: [weapon('rocket_wp', 4, 0, 4), weapon('maverick', 2, 2)] })
    expect(scoreSortie([nothing], 1, 'success').usedUnits).toBe(0)
  })

  it('refuses a par that cannot be scored against', () => {
    for (const par of [0, -1, Infinity, NaN]) expect(() => scoreSortie([], par, 'success')).toThrow(/par/i)
  })
})
