/**
 * The server's damage limits against the weapon catalogs. It lives here, not
 * beside groundRules, because src/shared is also checked without the DOM.
 */
import { Scene } from 'three'
import { describe, expect, it } from 'vitest'
import { MAX_RAW_DAMAGE } from '../../shared/combat/groundRules'
import type { CombatEventDraft } from '../combat/CombatEvents'
import { gunGroundDamageKind, gunRoundGroundDamage } from '../combat/DamageTable'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { F16C } from '../data/aircraft/f16c'
import { T90 } from '../data/groundTargets/catalog'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import { ROCKET_SPECS } from '../data/weapons/rockets'
import { GroundTarget } from '../entities/GroundTarget'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { BombSystem } from './BombSystem'
import { MissileSystem } from './MissileSystem'
import { RocketSystem } from './RocketSystem'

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
      Math.max(...guns.filter(filter).map(gun => gunRoundGroundDamage(gun.roundDiameterM)))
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
      GUN_API: rounds(gun => (gun.apiPerHei ?? 0) > 0 && gunGroundDamageKind(gun.roundDiameterM) === 'GUN_API'),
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
