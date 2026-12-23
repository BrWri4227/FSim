import type { AircraftSpec } from '../../types/aircraft'
import type { LoadedStore } from '../../types/weapons'
import { A10C_GAME_LOAD_LIMIT_KG } from '../hardpoints/a10c_hardpoints'
import { buildTankStore, getFuelTankSpec } from './fuelTanks'
import { getLoadoutStore } from './groundStores'
import { configureStoreMount, rackLimit } from './racks'

export interface StationChoice {
  weaponId: string
  count?: number
}

export type StationSelection = Readonly<Record<string, string | StationChoice>>

/** Keep ordinary saved station IDs readable, and keep rack size on the same station. */
export function parseStationSelection(choice: string | StationChoice): Required<StationChoice> {
  if (typeof choice !== 'string') return { weaponId: choice.weaponId, count: choice.count ?? 1 }
  const separator = choice.indexOf('*')
  if (separator < 0) return { weaponId: choice, count: 1 }
  const rawCount = choice.slice(separator + 1)
  return { weaponId: choice.slice(0, separator), count: /^[1-9]\d*$/.test(rawCount) ? Number(rawCount) : NaN }
}

export function encodeStationSelection(weaponId: string, count: number): string {
  return count === 1 ? weaponId : `${weaponId}*${count}`
}

export function stationStore(
  spec: AircraftSpec, hardpointId: string, choice: string | StationChoice,
): { store: LoadedStore | null; error: string | null } {
  const refusal = (reason: string) => ({ store: null, error: `${hardpointId}: ${reason}` })
  const hp = spec.hardpoints.find(point => point.id === hardpointId)
  if (!hp) return refusal('Unknown station')

  const { weaponId, count } = parseStationSelection(choice)
  if (!Number.isSafeInteger(count) || count < 1) return refusal('Invalid store count')
  if (weaponId === 'none' && count === 1) return { store: null, error: null }
  const tank = getFuelTankSpec(weaponId)
  const info = getLoadoutStore(weaponId)
  const category = tank ? 'FUEL_TANK' : info?.category
  if (!category) return refusal(`Unknown store ${weaponId}`)
  const label = tank?.displayName ?? info?.label ?? weaponId
  const nation = tank?.nation ?? info?.nation
  if (!hp.compatibleTypes.includes(category) || (nation && nation !== spec.nation)) {
    return refusal(`${label} does not fit`)
  }
  const capacity = rackLimit(spec, hp.id, weaponId, category)
  if (count > capacity) return refusal(`${label} allows up to ${capacity} at this station`)
  const store = tank ? buildTankStore(hardpointId, weaponId)! : {
    hardpointId, weaponId, category, massKg: info!.massKg, dragPenalty: info!.dragPenalty, remainingRounds: info!.rounds,
  }
  configureStoreMount(store, count)
  if (spec.id === 'a10c' && store.massKg > hp.maxStoreKg) return refusal(`${label} exceeds the station weight limit`)
  return { store, error: null }
}

export function maxStationCount(spec: AircraftSpec, hardpointId: string, weaponId: string): number {
  const { store } = stationStore(spec, hardpointId, weaponId)
  if (!store) return 0
  for (let count = rackLimit(spec, hardpointId, weaponId, store.category); count > 1; count--) {
    if (stationStore(spec, hardpointId, { weaponId, count }).store) return count
  }
  return 1
}

export function buildStationLoadout(
  spec: AircraftSpec, selection: StationSelection,
): { stores: LoadedStore[]; massKg: number; maxMassKg: number | null; errors: string[] } {
  const stores: LoadedStore[] = []
  const errors: string[] = []
  for (const [hardpointId, choice] of Object.entries(selection)) {
    const result = stationStore(spec, hardpointId, choice)
    if (result.error) errors.push(result.error)
    if (result.store) stores.push(result.store)
  }
  const massKg = stores.reduce((total, store) => total + store.massKg, 0)
  const maxMassKg = spec.id === 'a10c' ? A10C_GAME_LOAD_LIMIT_KG : null
  if (maxMassKg !== null && massKg > maxMassKg) errors.push(`Loadout exceeds the ${maxMassKg.toLocaleString('en-US')} kg limit`)
  return { stores, massKg, maxMassKg, errors }
}
