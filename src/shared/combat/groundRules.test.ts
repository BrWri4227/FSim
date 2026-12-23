import { Scene } from 'three'
import { describe, expect, expectTypeOf, it } from 'vitest'
import type { CombatEventDraft } from '../../renderer/combat/CombatEvents'
import * as damageTable from '../../renderer/combat/DamageTable'
import { AIRCRAFT_ROSTER } from '../../renderer/data/aircraft/catalog'
import { F16C } from '../../renderer/data/aircraft/f16c'
import { GROUND_TARGET_SPECS, T90 } from '../../renderer/data/groundTargets/catalog'
import { BOMB_SPECS } from '../../renderer/data/weapons/bombs'
import { MISSILE_SPECS } from '../../renderer/data/weapons/catalog'
import { ROCKET_SPECS } from '../../renderer/data/weapons/rockets'
import { GroundTarget } from '../../renderer/entities/GroundTarget'
import { PlayerAircraft } from '../../renderer/entities/PlayerAircraft'
import { getTerrainHeightAtNED } from '../../renderer/scene/TerrainHeight'
import { armourOf, type ArmourClass as CatalogArmourClass } from '../../renderer/types/groundTarget'
import { BombSystem } from '../../renderer/weapons/BombSystem'
import { MissileSystem } from '../../renderer/weapons/MissileSystem'
import { RocketSystem } from '../../renderer/weapons/RocketSystem'
import { DEFAULT_MATCH_CONFIG, type MatchConfig } from '../network/MultiplayerTypes'
import {
  armouredDamage, groundDamageMultiplier, GROUND_UNIT_RULES, matchConfigForScenario, MAX_RAW_DAMAGE, scenarioRules,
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

describe('ground unit rules', () => {
  it('the shared rules match the ground unit catalog', () => {
    expectTypeOf<ArmourClass>().toEqualTypeOf<CatalogArmourClass>()
    expect(Object.keys(GROUND_UNIT_RULES).sort()).toEqual(Object.keys(GROUND_TARGET_SPECS).sort())
    for (const [id, spec] of Object.entries(GROUND_TARGET_SPECS)) {
      expect(GROUND_UNIT_RULES[id as keyof typeof GROUND_UNIT_RULES], id)
        .toEqual({ hpMax: spec.hpMax, armour: armourOf(spec), samRounds: spec.samRounds })
    }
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

/** The raw damage the real weapon reports for one hit dead on a unit. */
function pointBlank(shoot: (at: [number, number, number], sink: (e: CombatEventDraft) => void, unit: GroundTarget) => void): number {
  const unit = new GroundTarget(T90, new Scene(), [3000, 0, 0], 0, 'unit')
  const [n, e] = unit.state.positionNED
  let raw = 0
  shoot([n, e, -getTerrainHeightAtNED([n, e, 0]) - 0.2], event => {
    if (event.kind === 'HIT') raw = Math.max(raw, event.rawDamage ?? 0)
  }, unit)
  return raw
}

describe('ground hit limits', () => {
  it('the limits cover the strongest weapon of each kind', () => {
    const guns = AIRCRAFT_ROSTER.map(spec => spec.gunSpec).filter(gun => gun !== null && gun !== undefined)
    const rounds = (filter: (gun: (typeof guns)[number]) => boolean) =>
      Math.max(...guns.filter(filter).map(gun => damageTable.gunRoundGroundDamage(gun.roundDiameterM)))
    const missiles = (agm: boolean) => Math.max(...Object.values(MISSILE_SPECS)
      .filter(spec => (spec.category === 'AGM_MISSILE') === agm)
      .map(spec => pointBlank((at, sink, unit) => {
        const system = new MissileSystem(new Scene())
        system.setCombatEventSink(sink)
        system.launch(spec.id, new PlayerAircraft(F16C, [], new Scene(), true, false).state, 'none', 'player')
        Object.assign(system.getMissiles()[0]!, { ageSec: 1, burnActive: false, positionNED: at, velocityNED: [0, 0, 30] })
        system.update(1 / 60, new PlayerAircraft(F16C, [], new Scene(), true, false).state, [], undefined, undefined, [unit])
      })))
    const bombs = Object.values(BOMB_SPECS)
    const dropped = bombs.filter(spec => !spec.cluster).map(spec => pointBlank((at, sink, unit) => {
      const system = new BombSystem(new Scene())
      system.setCombatEventSink(sink, 'player')
      system.drop({ ...spec, armingSec: 0 }, at, [0, 0, 30], [1, 0, 0, 0])
      system.update(1 / 60, [unit])
    }))
    const rockets = Object.values(ROCKET_SPECS).map(spec => pointBlank(([n, e, d], sink, unit) => {
      const system = new RocketSystem(new Scene())
      system.setCombatEventSink(sink, 'player')
      system.fire(spec, [n, e, d - 300], [0, 0, 0], [0, 0, 1])
      for (let t = 0; t < 25 && system.getRockets().length > 0; t += 1 / 60) system.update(1 / 60, [unit])
    }))

    const expected = {
      GUN_HEI: rounds(() => true),
      GUN_API: rounds(gun => (gun.apiPerHei ?? 0) > 0 && damageTable.gunGroundDamageKind(gun.roundDiameterM) === 'GUN_API'),
      AAM_FRAG: missiles(false),
      AGM: missiles(true),
      BOMB: Math.max(...dropped),
      // A whole dispenser on one unit.
      CLUSTER: Math.max(...bombs.map(spec => (spec.cluster ? spec.cluster.bomblets * spec.cluster.bombletDamage : 0))),
      ROCKET: Math.max(...rockets),
    }
    expect(MAX_RAW_DAMAGE).toEqual(Object.fromEntries(
      Object.entries(expected).map(([kind, raw]) => [kind, expect.closeTo(raw, 9)])))
  })
})
