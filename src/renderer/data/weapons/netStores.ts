import type { AircraftSpec, WeaponCategory } from '../../types/aircraft'
import type { LoadedStore } from '../../types/weapons'
import type { NetStore } from '../../../shared/network/MultiplayerTypes'
import { isStoreAttached, restoreMountedRounds } from './racks'
import { stationStore } from './stationLoadout'

const CATEGORIES = new Set(Object.keys({
  IR_MISSILE: true, ARH_MISSILE: true, AGM_MISSILE: true, LGB: true, BOMB: true,
  ROCKET_POD: true, TGP_POD: true, GUN_POD: true, FUEL_TANK: true, EMPTY: true,
} satisfies Record<WeaponCategory, true>))

export function isWeaponCategory(v: string): v is WeaponCategory {
  return CATEGORIES.has(v)
}

/** Stores still on a rail, in wire form, so peers draw the jet as loaded. */
export function netStores(stores: readonly LoadedStore[]): NetStore[] {
  const out: NetStore[] = []
  for (const s of stores) {
    if (!isStoreAttached(s)) continue
    out.push([s.hardpointId, s.weaponId, s.category])
    // Older renderers ignore EMPTY rows. Keep the existing three-string wire format.
    if (s.mount) out.push([s.hardpointId, `rounds:${s.remainingRounds}/${s.mount.capacity}`, 'EMPTY'])
  }
  return out
}

export function decodeNetStores(spec: AircraftSpec, stores: readonly NetStore[]): LoadedStore[] {
  const counts = new Map<string, { remaining: number; capacity: number }>()
  for (const [stationId, token, category] of stores) {
    if (category !== 'EMPTY') continue
    const match = /^rounds:([0-9])\/([1-9])$/.exec(token)
    if (!match) continue
    const remaining = Number(match[1]), capacity = Number(match[2])
    if (remaining <= capacity) counts.set(stationId, { remaining, capacity })
  }
  const result = new Map<string, LoadedStore>()
  for (const [hardpointId, weaponId, category] of stores) {
    if (!isWeaponCategory(category) || category === 'EMPTY' || result.has(hardpointId)) continue
    if (!spec.hardpoints.some(hp => hp.id === hardpointId)) continue

    const count = counts.get(hardpointId)
    const loadCount = category === 'ROCKET_POD' ? 1 : count?.capacity ?? 1
    const { store } = stationStore(spec, hardpointId, { weaponId, count: loadCount })
    if (store?.category === category && count && count.capacity === store.mount?.capacity &&
        restoreMountedRounds(store, count.remaining)) {
      result.set(hardpointId, store)
      continue
    }
    // A legacy tuple still represents one visible store, including roster types
    // whose visuals are handled by the generic category mesh.
    const legacy = stationStore(spec, hardpointId, weaponId).store
    if (legacy?.category === category) result.set(hardpointId, legacy)
    else if (!count) result.set(hardpointId, { hardpointId, weaponId, category, massKg: 0, dragPenalty: 0, remainingRounds: 1 })
  }
  return [...result.values()]
}
