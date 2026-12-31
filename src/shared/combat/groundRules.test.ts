import { describe, expect, expectTypeOf, it } from 'vitest'
import * as damageTable from '../../renderer/combat/DamageTable'
import { GROUND_TARGET_SPECS } from '../../renderer/data/groundTargets/catalog'
import { armourOf, type ArmourClass as CatalogArmourClass } from '../../renderer/types/groundTarget'
import { DEFAULT_MATCH_CONFIG, type MatchConfig } from '../network/MultiplayerTypes'
import {
  armouredDamage, groundDamageMultiplier, GROUND_UNIT_RULES, GROUND_WAR_POINTS, matchConfigForScenario, scenarioRules,
  type ArmourClass,
} from './groundRules'

const freeForAll: MatchConfig = { ...DEFAULT_MATCH_CONFIG, mode: 'FFA' }

describe('scenario rules', () => {
  it('Ground War is always a team match', () => {
    expect(scenarioRules('ground_war')).toMatchObject({
      kind: 'GROUND_WAR', teamsRequired: true, friendlyGroundHits: false,
    })
    expect(matchConfigForScenario(freeForAll, 'ground_war').mode).toBe('TDM')
  })

  it('each scenario brings its own default limits', () => {
    const ground = matchConfigForScenario(DEFAULT_MATCH_CONFIG, 'ground_war')
    expect(ground).toMatchObject({ scenarioId: 'ground_war', scoreLimit: 40, timeLimitSec: 20 * 60 })
    expect(matchConfigForScenario(ground, 'dogfight'))
      .toEqual({ ...DEFAULT_MATCH_CONFIG, scoreLimit: 25, timeLimitSec: 12 * 60 })
  })

  it('a changed limit survives until the scenario changes', () => {
    const changed = { ...matchConfigForScenario(DEFAULT_MATCH_CONFIG, 'ground_war'), scoreLimit: 60, timeLimitSec: 300 }
    expect(matchConfigForScenario(changed, 'ground_war')).toBe(changed)
    expect(matchConfigForScenario(changed, 'dogfight')).toMatchObject({ scoreLimit: 25, timeLimitSec: 720 })
    const older: MatchConfig = { mode: 'TDM', scoreLimit: 7, timeLimitSec: 60 }
    expect(matchConfigForScenario(older, 'dogfight')).toBe(older)
  })

  it('an unknown scenario id counts as STANDARD and keeps its mode', () => {
    for (const id of ['nowhere', 'toString', '__proto__']) {
      expect(scenarioRules(id)).toMatchObject({ kind: 'STANDARD', teamsRequired: false, friendlyGroundHits: true })
      expect(matchConfigForScenario(freeForAll, id)).toMatchObject({ mode: 'FFA', scoreLimit: 25, timeLimitSec: 720 })
    }
  })
})

describe('close air support rules', () => {
  it('the three missions are flown by BLUE as a team for 45 minutes', () => {
    for (const id of ['cas_open_field', 'cas_timber_edge', 'cas_depot_ridge']) {
      expect(scenarioRules(id)).toMatchObject({
        kind: 'CAS', soleSide: 'BLUE', teamsRequired: false, friendlyGroundHits: true, timeLimitSec: 45 * 60,
      })
    }
    expect(scenarioRules('iron_hand').casTasks).toBeUndefined()
  })
})

describe('ground unit rules', () => {
  it('the shared rules match the ground unit catalog', () => {
    expectTypeOf<ArmourClass>().toEqualTypeOf<CatalogArmourClass>()
    expect(Object.keys(GROUND_UNIT_RULES).sort()).toEqual(Object.keys(GROUND_TARGET_SPECS).sort())
    for (const [id, spec] of Object.entries(GROUND_TARGET_SPECS)) {
      const worth = spec.samMissileId || spec.category === 'AAA' ? 'airDefence'
        : spec.category === 'SOFT_VEHICLE' ? 'truck' : 'armour'
      const reaches = [
        spec.samDetectionRangeM, spec.samEngagementRangeM, spec.aaa?.detectionRangeM, spec.aaa?.maxEngageRangeM,
      ].filter(range => range !== undefined)
      const reachM = reaches.length > 0 ? Math.max(...reaches) : undefined
      expect(GROUND_UNIT_RULES[id as keyof typeof GROUND_UNIT_RULES], id)
        .toEqual({ hpMax: spec.hpMax, armour: armourOf(spec), worth, samRounds: spec.samRounds, reachM })
    }
  })

  it('a truck is worth 1 point, armour 2, air defence and aircraft 3', () => {
    expect(GROUND_WAR_POINTS).toEqual({ truck: 1, armour: 2, airDefence: 3, aircraft: 3 })
  })

  it('every armour multiplier is the same as before', () => {
    const armour = ['SOFT', 'LIGHT', 'HEAVY', 'STRUCTURE', 'SHIP'] as const
    const before = {
      GUN_HEI: [1.0, 0.35, 0.02, 0.05, 0.05],
      GUN_API: [1.0, 1.0, 0.3, 0.1, 0.15],
      AAM_FRAG: [1.0, 0.5, 0.15, 0.2, 0.3],
      AGM: [1.5, 1.6, 2.0, 1.2, 1.0],
      BOMB: [1.5, 1.2, 1.0, 1.0, 1.0],
      CLUSTER: [1.5, 1.3, 1.0, 0.3, 0.3],
      ROCKET: [1.5, 1.0, 0.3, 0.4, 0.4],
    } as const
    for (const kind of Object.keys(before) as (keyof typeof before)[]) {
      expect(armour.map(cls => groundDamageMultiplier(kind, cls)), kind).toEqual(before[kind])
    }
    expect(armouredDamage(10, 'GUN_HEI', 'LIGHT')).toBeCloseTo(3.5, 9)
    expect(armouredDamage(10, undefined, 'HEAVY')).toBe(10)
    expect(damageTable.groundDamageMultiplier).toBe(groundDamageMultiplier)
    expect(damageTable.armouredDamage).toBe(armouredDamage)
  })
})
