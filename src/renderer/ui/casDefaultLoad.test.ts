import { describe, expect, it } from 'vitest'
import { getAircraftById } from '../data/aircraft/catalog'
import type { LoadoutPreset } from '../data/hardpoints/presets'
import { DEPOT_RIDGE, MULTIPLAYER_SCENARIOS, OPEN_FIELD } from '../mission/scenarios'
import { CasDefaultLoad } from './casDefaultLoad'

const load = (id: string, preset: LoadoutPreset) => ({ spec: getAircraftById(id)!, preset })
const DOGFIGHT = { id: 'dogfight' }
const RAPTOR = load('f22', 'BALANCED')

describe('the load a CAS mission starts with', () => {
  it('replaces air-to-air loads with the first recommended one in every CAS mission', () => {
    const missions = MULTIPLAYER_SCENARIOS.filter(s => s.cas)
    expect(missions).toHaveLength(3)
    for (const mission of missions) {
      const { aircraftId, preset } = mission.cas!.recommended
      for (const own of [RAPTOR, load('f16c', 'BVR'), load('a10c', 'AIR_TO_AIR')]) {
        expect(new CasDefaultLoad().forMission(mission, own)).toEqual(load(aircraftId, preset))
      }
    }
  })

  it('leaves a load with ground weapons alone', () => {
    for (const own of [load('f16c', 'STRIKE'), load('f16c', 'BOMBS'), load('a10c', 'MIXED_CAS')]) {
      expect(new CasDefaultLoad().forMission(OPEN_FIELD, own)).toBe(own)
    }
  })

  it('acts once, so a later choice stands', () => {
    const loads = new CasDefaultLoad()
    loads.forMission(OPEN_FIELD, RAPTOR)
    expect(loads.forMission(OPEN_FIELD, RAPTOR)).toBe(RAPTOR)
  })

  it('follows the host through CAS missions and gives the own jet back after them', () => {
    const loads = new CasDefaultLoad()
    const first = loads.forMission(OPEN_FIELD, RAPTOR)
    const second = loads.forMission(DEPOT_RIDGE, first)
    expect(second).toEqual(load('a10c', 'BOMBS'))
    expect(loads.forMission(DOGFIGHT, second)).toBe(RAPTOR)
  })

  it('keeps a jet the pilot chose himself when the mission changes', () => {
    const loads = new CasDefaultLoad()
    loads.forMission(OPEN_FIELD, RAPTOR)
    const chosen = load('f16c', 'STRIKE')
    expect(loads.forMission(DOGFIGHT, chosen)).toBe(chosen)
  })
})
