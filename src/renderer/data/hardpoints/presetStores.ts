import type { AircraftSpec } from '../../types/aircraft'
import type { LoadedStore } from '../../types/weapons'
import { buildStationLoadout, type StationSelection } from '../weapons/stationLoadout'
import { buildPreset, type LoadoutPreset } from './presets'

export function storesForSelection(spec: AircraftSpec, selection: StationSelection): LoadedStore[] {
  const { stores, errors } = buildStationLoadout(spec, selection)
  if (errors.length > 0) throw new Error(errors.join('\n'))

  const byStation = new Map(stores.map(store => [store.hardpointId, store]))
  return spec.hardpoints.flatMap(({ id }) => byStation.get(id) ?? [])
}

export function storesForPreset(spec: AircraftSpec, preset: LoadoutPreset): LoadedStore[] {
  return storesForSelection(spec, buildPreset(spec, preset))
}
