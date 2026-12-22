import type { AircraftSpec, WeaponCategory } from '../../types/aircraft'
import type { LoadedStore } from '../../types/weapons'
import { ROCKET_SPECS } from './rockets'

// Capacity, rack mass and drag are deliberately fictional gameplay values.
export function rackLimit(spec: AircraftSpec, stationId: string, weaponId: string, category: WeaponCategory): number {
  if (spec.id !== 'a10c') return 1
  if (category === 'IR_MISSILE' && (stationId === 'W1' || stationId === 'E1')) return 2
  if (category === 'AGM_MISSILE' && (stationId === 'W3' || stationId === 'E3')) return 3
  if (weaponId === 'mk82' && !['W1', 'W2', 'E2', 'E1'].includes(stationId)) return 3
  return 1
}

/** Attach the amount ordered for this station. A rocket pod includes its own casing. */
export function configureStoreMount(store: LoadedStore, count: number): void {
  const rocket = store.category === 'ROCKET_POD' ? ROCKET_SPECS[store.weaponId] : undefined
  if (rocket) {
    store.mount = {
      capacity: rocket.podRounds, emptyMassKg: rocket.podEmptyMassKg, emptyDrag: rocket.podDragPenalty,
      roundMassKg: rocket.massKg, roundDrag: 0,
    }
  } else if (count > 1) {
    store.mount = {
      capacity: count, emptyMassKg: 24, emptyDrag: 0.001,
      roundMassKg: store.massKg, roundDrag: store.dragPenalty,
    }
  }
  if (store.mount) setMountedRounds(store, store.mount.capacity)
}

export function isStoreAttached(store: LoadedStore): boolean {
  return store.category !== 'EMPTY' && !store.jettisoned && (store.remainingRounds > 0 || store.mount !== undefined)
}

function setMountedRounds(store: LoadedStore, count: number): void {
  const mount = store.mount!
  store.remainingRounds = count
  store.massKg = mount.emptyMassKg + count * mount.roundMassKg
  store.dragPenalty = mount.emptyDrag + count * mount.roundDrag
}

/** Apply a known count to a validated attached station, including an empty adapter. */
export function restoreMountedRounds(store: LoadedStore, count: number): boolean {
  if (!store.mount || !Number.isSafeInteger(count) || count < 0 || count > store.mount.capacity) return false
  setMountedRounds(store, count)
  return true
}

export function spendStoreRound(store: LoadedStore): void {
  if (store.remainingRounds <= 0) return
  if (!store.mount && store.category === 'ROCKET_POD') {
    const remaining = store.remainingRounds
    configureStoreMount(store, 1)
    store.remainingRounds = remaining
  }
  if (store.mount) setMountedRounds(store, store.remainingRounds - 1)
  else store.remainingRounds--
}

export function detachStore(store: LoadedStore): void {
  store.remainingRounds = 0
  store.jettisoned = true
}

export function reloadStore(store: LoadedStore): void {
  store.jettisoned = false
  if (store.category === 'ROCKET_POD' && !store.mount) configureStoreMount(store, 1)
  if (store.mount) setMountedRounds(store, store.mount.capacity)
  else if (store.category !== 'EMPTY') store.remainingRounds = 1
}
