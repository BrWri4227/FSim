import { describe, expect, it } from 'vitest'
import { missionRoster } from '../data/aircraft/catalog'
import { presetsFor } from '../data/hardpoints/presets'
import { buildStationLoadout } from '../data/weapons/stationLoadout'
import { MISSION_PICKS, recommendedPicks } from './recommendations'
import { SCENARIO_CATALOG } from './scenarios'

const GROUND = ['AGM_MISSILE', 'BOMB', 'LGB', 'ROCKET_POD']
const AIR = ['IR_MISSILE', 'ARH_MISSILE']

it('covers every mission and names no other', () => {
  expect(Object.keys(MISSION_PICKS).sort()).toEqual(SCENARIO_CATALOG.map(scenario => scenario.id).sort())
})

describe.each(SCENARIO_CATALOG.map(scenario => [scenario.id, scenario] as const))('%s', (_id, scenario) => {
  const picks = recommendedPicks(scenario)
  const spawns = [scenario, ...scenario.phases ?? []]

  it('has two or three different picks, each in a jet the mission allows', () => {
    expect(picks.length).toBeGreaterThanOrEqual(2)
    expect(picks.length).toBeLessThanOrEqual(3)
    expect(new Set(picks.map(pick => pick.label)).size).toBe(picks.length)
    for (const { spec, preset } of picks) {
      expect(missionRoster(scenario)).toContain(spec)
      expect(presetsFor(spec).map(option => option.id)).toContain(preset)
    }
  })

  it('has loads that fit and suit the mission', () => {
    const ground = spawns.some(part => part.groundTargets?.length)
    const air = spawns.some(part => part.enemies?.length)
    for (const { spec, stations, label } of picks) {
      const { stores, errors } = buildStationLoadout(spec, stations)
      expect(errors, label).toEqual([])
      if (ground) expect(stores.some(store => GROUND.includes(store.category)), label).toBe(true)
      if (air) expect(stores.some(store => AIR.includes(store.category)), label).toBe(true)
    }
  })

  it('offers only whole presets where the lobby can launch it', () => {
    if (scenario.multiplayer !== 'none') expect(picks.every(pick => pick.exactPreset)).toBe(true)
  })

  it('leads with the jet and load a CAS mission opens with', () => {
    if (!scenario.cas) return
    expect({ aircraftId: picks[0]!.spec.id, preset: picks[0]!.preset }).toEqual(scenario.cas.recommended)
    expect(picks[0]!.exactPreset).toBe(true)
  })
})
