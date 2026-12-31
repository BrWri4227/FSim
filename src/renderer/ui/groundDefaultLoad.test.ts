import { describe, expect, it } from 'vitest'
import { getAircraftById } from '../data/aircraft/catalog'
import type { LoadoutPreset } from '../data/hardpoints/presets'
import { DEPOT_RIDGE, MULTIPLAYER_SCENARIOS, OPEN_FIELD } from '../mission/scenarios'
import { GroundDefaultLoad } from './groundDefaultLoad'

const load = (id: string, preset: LoadoutPreset) => ({ spec: getAircraftById(id)!, preset })
const DOGFIGHT = { id: 'dogfight' }
const RAPTOR = load('f22', 'BALANCED')

describe('the load a ground-attack mission starts with', () => {
  it('replaces air-to-air loads with the first recommended one in every CAS mission', () => {
    const missions = MULTIPLAYER_SCENARIOS.filter(s => s.cas)
    expect(missions).toHaveLength(3)
    for (const mission of missions) {
      const { aircraftId, preset } = mission.cas!.recommended
      for (const own of [RAPTOR, load('f16c', 'BVR'), load('a10c', 'AIR_TO_AIR')]) {
        expect(new GroundDefaultLoad().forMission(mission, own)).toEqual(load(aircraftId, preset))
      }
    }
  })

  it('does the same in exactly the other missions with ground targets to destroy', () => {
    const changed = MULTIPLAYER_SCENARIOS.filter(s => !s.cas)
      .map(s => ({ id: s.id, given: new GroundDefaultLoad().forMission(s, RAPTOR) }))
      .filter(({ given }) => given !== RAPTOR)
    expect(Object.fromEntries(changed.map(({ id, given }) => [id, `${given.spec.id} ${given.preset}`]))).toEqual({
      strike_package: 'f16c STRIKE',
      op_long_reach: 'f16c STRIKE',
      iron_hand: 'f16c STRIKE',
      sea_lane: 'f16c STRIKE',
      ground_war: 'a10c MIXED_CAS',
      valley_shield: 'a10c MIXED_CAS',
    })
  })

  it('every mission with a destroy-ground objective is covered', () => {
    const needGround = MULTIPLAYER_SCENARIOS.filter(s => JSON.stringify(s).includes('"destroy_ground"'))
    expect(needGround.length).toBeGreaterThan(4)
    for (const s of needGround) expect(new GroundDefaultLoad().forMission(s, RAPTOR), s.id).not.toBe(RAPTOR)
  })

  it('leaves a load with ground weapons alone', () => {
    for (const own of [load('f16c', 'STRIKE'), load('f16c', 'BOMBS'), load('a10c', 'MIXED_CAS')]) {
      expect(new GroundDefaultLoad().forMission(OPEN_FIELD, own)).toBe(own)
    }
  })

  it('acts once, so a later choice stands', () => {
    const loads = new GroundDefaultLoad()
    loads.forMission(OPEN_FIELD, RAPTOR)
    expect(loads.forMission(OPEN_FIELD, RAPTOR)).toBe(RAPTOR)
  })

  it('follows the host through CAS missions and gives the own jet back after them', () => {
    const loads = new GroundDefaultLoad()
    const first = loads.forMission(OPEN_FIELD, RAPTOR)
    const second = loads.forMission(DEPOT_RIDGE, first)
    expect(second).toEqual(load('a10c', 'BOMBS'))
    expect(loads.forMission(DOGFIGHT, second)).toBe(RAPTOR)
  })

  it('keeps a jet the pilot chose himself when the mission changes', () => {
    const loads = new GroundDefaultLoad()
    loads.forMission(OPEN_FIELD, RAPTOR)
    const chosen = load('f16c', 'STRIKE')
    expect(loads.forMission(DOGFIGHT, chosen)).toBe(chosen)
  })
})
