import { describe, expect, it } from 'vitest'
import { A10C } from '../aircraft/a10c'
import { AIRCRAFT_ROSTER } from '../aircraft/catalog'
import { getMissileSpec, getStoreDragPenalty } from '../weapons/catalog'
import { getLoadoutStore } from '../weapons/groundStores'
import { buildStationLoadout, parseStationSelection } from '../weapons/stationLoadout'
import type { LoadedStore } from '../../types/weapons'
import { storesForPreset, storesForSelection } from './presetStores'
import { buildPreset, LOADOUT_PRESETS, presetForAircraft, presetsFor } from './presets'

type MissileStations = readonly [infrared: string, radar: string]
type FighterLoads = readonly [dogfight: MissileStations, balanced: MissileStations, bvr: MissileStations]

const sharedFighterLoads: FighterLoads = [
  ['W1 E1 W2 E2', 'W3 W4'],
  ['W1 E1 E2', 'W2 W3 W4 CL E4 E3'],
  ['W1 E1', 'W2 E2 W3 W4 CL E4 E3'],
]

// Station assignments from the fighter lobby before A-10C selection was enabled.
const fighterLoads: Readonly<Record<string, FighterLoads>> = {
  f22: [
    ['SB-L SB-R W1 E1', 'MB1 MB2'],
    ['SB-L SB-R E1', 'W1 MB1 MB2 MB3 W2 E2'],
    ['SB-L SB-R', 'W1 E1 MB1 MB2 MB3 W2 E2'],
  ],
  f35a: [
    ['SB-L SB-R W1 E1 W2 E2', 'MB-L MB-R'],
    ['SB-L SB-R W1 E1 E2', 'W2 MB-L MB-R W3 E3'],
    ['SB-L SB-R W1 E1', 'W2 E2 MB-L MB-R W3 E3'],
  ],
  f16c: [
    ['W1 E1 W2 E2', 'W3 CL'],
    ['W1 E1 E2', 'W2 W3 CL E3 WC EC'],
    ['W1 E1', 'W2 E2 W3 CL E3 WC EC'],
  ],
  f15c: [
    ['W1 E1 W2 E2', 'W3 W4'],
    ['W1 E1 E2', 'W2 W3 W4 E4 E3'],
    ['W1 E1', 'W2 E2 W3 W4 E4 E3'],
  ],
  fa18c: sharedFighterLoads,
  fa18e: sharedFighterLoads,
  mig29: [
    ['W1 E1 W2 E2', 'CL'],
    ['W1 E1 E2', 'W2 CL'],
    ['W1 E1', 'W2 E2 CL'],
  ],
  su57: [
    ['IB-L IB-R W1 E1 W2 E2', 'MB-L MB-R'],
    ['IB-L IB-R W1 E1 E2', 'W2 MB-L MB-R W3 E3'],
    ['IB-L IB-R W1 E1', 'W2 E2 MB-L MB-R W3 E3'],
  ],
  su27: [
    ['W1 E1 W2 E2', 'W3 CL'],
    ['W1 E1 E2', 'W2 W3 CL E3'],
    ['W1 E1', 'W2 E2 W3 CL E3'],
  ],
  su35: sharedFighterLoads,
}

function legacyMissiles(stations: string, weaponId: string): LoadedStore[] {
  const spec = getMissileSpec(weaponId)!
  return stations.split(' ').map(hardpointId => ({
    hardpointId,
    weaponId,
    category: spec.category,
    massKg: spec.massKg,
    dragPenalty: getStoreDragPenalty(spec),
    remainingRounds: 1,
  }))
}

const byStation = (a: LoadedStore, b: LoadedStore): number => a.hardpointId.localeCompare(b.hardpointId)

describe('stores for lobby launches', () => {
  it('a lobby launch keeps bombs, rocket pods and Mavericks with their rounds', () => {
    const selection = { E4: 'hydra70_he', W4: 'mk82', W3: 'agm65d', W2: 'none', W1: 'aim9x' }
    const actual = storesForSelection(A10C, selection)
    expect(actual.map(store => store.hardpointId)).toEqual(['W1', 'W3', 'W4', 'E4'])
    for (const store of actual) {
      const info = getLoadoutStore(store.weaponId)!
      expect(store.category).toBe(info.category)
      expect(store.massKg).toBe(info.massKg)
      expect(store.dragPenalty).toBe(info.dragPenalty)
      expect(store.remainingRounds).toBe(info.rounds)
    }
  })

  it('every lobby preset launches exactly the stores it lists', () => {
    for (const aircraft of AIRCRAFT_ROSTER) {
      for (const { id } of presetsFor(aircraft)) {
        const label = `${aircraft.id} ${id}`
        const selection = buildPreset(aircraft, id)
        const lobby = buildStationLoadout(aircraft, selection)
        const expected = aircraft.hardpoints.flatMap(({ id: station }) => {
          const { weaponId, count } = parseStationSelection(selection[station] ?? 'none')
          if (weaponId === 'none') return []
          return [[station, weaponId, getLoadoutStore(weaponId)!.rounds * count]]
        })
        const stores = storesForPreset(aircraft, id)
        expect(lobby.errors, label).toEqual([])
        expect(stores.map(s => [s.hardpointId, s.weaponId, s.remainingRounds]), label).toEqual(expected)
        expect([...lobby.stores].sort(byStation), label).toEqual([...stores].sort(byStation))
      }
    }
  })

  it('the airliner launches clean unless asked otherwise', () => {
    const airliner = AIRCRAFT_ROSTER.find(aircraft => aircraft.id === 'b738')!
    expect(storesForPreset(airliner, presetForAircraft(airliner))).toEqual([])
  })

  it('the fighters launch with the stores they had before', () => {
    const fighters = AIRCRAFT_ROSTER.filter(aircraft => aircraft.id !== A10C.id && !aircraft.novelty)
    expect(Object.keys(fighterLoads).sort()).toEqual(fighters.map(aircraft => aircraft.id).sort())
    for (const aircraft of fighters) {
      const aircraftLoads = fighterLoads[aircraft.id]!
      const infrared = aircraft.nation === 'RUS' ? 'r73' : 'aim9x'
      const radar = aircraft.nation === 'RUS' ? 'r77' : 'aim120b'
      for (const [index, { id }] of LOADOUT_PRESETS.entries()) {
        const [irStations, radarStations] = aircraftLoads[index]!
        const expected = [...legacyMissiles(irStations, infrared), ...legacyMissiles(radarStations, radar)].sort(byStation)
        expect(storesForPreset(aircraft, id).sort(byStation), `${aircraft.id} ${id}`).toEqual(expected)
      }
    }
  })

  it('an unknown store names its weapon and station', () => {
    expect(() => storesForSelection(A10C, { W3: 'bad-loadout-id' })).toThrow(/W3.*bad-loadout-id/)
  })
})
