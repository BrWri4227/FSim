import { describe, expect, it } from 'vitest'
import { Scene } from 'three'
import { groundUnitId } from '../battlefield/groundIds'
import { F22 } from '../data/aircraft/f22'
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { DEEP_STRIKE, FREE_FLIGHT, SCENARIO_CATALOG, STRIKE_PACKAGE } from './scenarios'
import { spawnPhase, spawnScenario } from './ScenarioSpawner'

function session() {
  const scene = new Scene()
  const player = new PlayerAircraft(F22, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  return { manager, player, ids: () => manager.getGroundTargets().map(unit => unit.entityId) }
}

describe('scenario ground IDs', () => {
  it('uses authored positions in fresh sessions, including after a debug spawn', () => {
    for (const debug of [false, true]) {
      const { manager, player, ids } = session()
      if (debug) manager.spawnGroundTarget(GROUND_TARGET_SPECS.sa10!, [0, 0, 0])
      spawnScenario(STRIKE_PACKAGE, manager, player)
      expect(ids().slice(Number(debug))).toEqual(STRIKE_PACKAGE.groundTargets.map((_, i) =>
        groundUnitId(STRIKE_PACKAGE.id, 'main', i)))
    }
  })

  it('preserves each group of IDs when phases start in reverse order', () => {
    const ground = STRIKE_PACKAGE.groundTargets
    const phases = DEEP_STRIKE.phases!.map(phase => ({ ...phase, groundTargets: ground }))
    for (const order of [phases, [...phases].reverse()]) {
      const { manager, player, ids } = session()
      spawnScenario({ ...STRIKE_PACKAGE, id: DEEP_STRIKE.id }, manager, player)
      for (const phase of order) {
        const start = ids().length
        spawnPhase(phase, manager, player, DEEP_STRIKE.id)
        expect(ids().slice(start)).toEqual(ground.map((_, i) => groundUnitId(DEEP_STRIKE.id, phase.id, i)))
      }
      expect(new Set(ids()).size).toBe(ids().length)
    }
    const { manager, player, ids } = session()
    spawnScenario({ ...DEEP_STRIKE, phases }, manager, player)
    expect(ids()[0]).toBe(groundUnitId(DEEP_STRIKE.id, phases[0]!.id, 0))
  })

  it('handles empty lists and preserves the index after an unknown spec', () => {
    const { manager, player, ids } = session()
    spawnScenario(FREE_FLIGHT, manager, player)
    expect(ids()).toEqual([])
    const known = STRIKE_PACKAGE.groundTargets[0]!
    spawnScenario({ ...FREE_FLIGHT, groundTargets: [{ ...known, targetId: 'unknown' }, known] }, manager, player)
    expect(ids()).toEqual([groundUnitId(FREE_FLIGHT.id, 'main', 1)])
  })

  it('rejects ambiguous components and invalid indices', () => {
    for (const invalid of ['', 'a:b']) {
      expect(() => groundUnitId(invalid, 'group', 0)).toThrow()
      expect(() => groundUnitId('scenario', invalid, 0)).toThrow()
    }
    for (const index of [-1, 1.5]) expect(() => groundUnitId('scenario', 'group', index)).toThrow()
    for (const scenario of SCENARIO_CATALOG) {
      const groups = ['main', ...(scenario.phases ?? []).map(p => p.id)]
      expect(new Set(groups).size).toBe(groups.length)
      for (const group of groups) expect(() => groundUnitId(scenario.id, group, 0)).not.toThrow()
    }
  })
})
