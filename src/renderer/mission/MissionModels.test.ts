import { describe, expect, it } from 'vitest'
import { missionAircraftIds, missionGroundIds, missionModels } from './MissionModels'
import { getScenarioById } from './scenarios'

describe('mission models', () => {
  it('covers the jets of later waves, the wingman\'s own type and the other players', () => {
    const ids = missionAircraftIds(getScenarioById('base_defense')!, 'f16c', ['f22', 'f16c'])
    expect([...ids].sort()).toEqual(['f16c', 'f22', 'mig29', 'su27', 'su57'])
  })

  it('covers ground units that only arrive with a later phase', () => {
    const scenario = getScenarioById('op_long_reach')!
    const later = scenario.phases!.flatMap(p => p.groundTargets ?? []).map(g => g.targetId)
    expect(later.length).toBeGreaterThan(0)
    expect(missionGroundIds(scenario)).toEqual(expect.arrayContaining(later))
  })

  it('builds a near and a distant model per jet and one per ground unit', () => {
    expect(missionModels(['mig29'], ['sa8'])).toHaveLength(3)
  })

  it('ignores types it does not know', () => {
    expect(missionAircraftIds(getScenarioById('free_flight')!, 'f16c', ['nonsense'])).toEqual(['f16c'])
  })
})
