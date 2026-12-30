/**
 * External (drop) fuel tanks.
 *
 * A tank is a store like any other — it hangs on a FUEL_TANK-capable station,
 * its mass and drag go into the flight model, and emergency jettison throws it
 * off — but it also carries fuel. The engines feed from the tanks first, so the
 * internal load is untouched until they run dry, and the store gets lighter as
 * it empties. Its drag does not: an empty tank costs as much as a full one,
 * which is why pilots punch them off before the merge.
 */
import type { LoadedStore } from '../../types/weapons'

export interface FuelTankSpec {
  id: string
  displayName: string
  nation: 'USA' | 'RUS'
  /** Structure alone, kg. */
  emptyMassKg: number
  /** Usable fuel when full, kg. */
  fuelKg: number
  /** Additive CD increment — about twice a medium-range missile's. */
  dragPenalty: number
}

export const FUEL_TANK_SPECS: Record<string, FuelTankSpec> = {
  // 370 US gal ≈ 1400 L of JP-8.
  tank370: { id: 'tank370', displayName: '370 gal drop tank', nation: 'USA', emptyMassKg: 140, fuelKg: 1100, dragPenalty: 0.006 },
  // PTB-1150: 1150 L of TS-1.
  ptb1150: { id: 'ptb1150', displayName: 'PTB-1150 drop tank', nation: 'RUS', emptyMassKg: 120, fuelKg: 900, dragPenalty: 0.006 },
}

export function getFuelTankSpec(id: string): FuelTankSpec | undefined {
  return Object.hasOwn(FUEL_TANK_SPECS, id) ? FUEL_TANK_SPECS[id] : undefined
}

export function isFuelTank(id: string): boolean {
  return id in FUEL_TANK_SPECS
}

/** The drop tank each side flies with. */
export function fuelTankFor(nation: 'USA' | 'RUS'): FuelTankSpec {
  return nation === 'RUS' ? FUEL_TANK_SPECS['ptb1150']! : FUEL_TANK_SPECS['tank370']!
}

/** A full tank, ready to hang on `hardpointId`. */
export function buildTankStore(hardpointId: string, tankId: string): LoadedStore | null {
  const tank = FUEL_TANK_SPECS[tankId]
  if (!tank) return null
  return {
    hardpointId,
    weaponId: tank.id,
    category: 'FUEL_TANK',
    massKg: tank.emptyMassKg + tank.fuelKg,
    dragPenalty: tank.dragPenalty,
    remainingRounds: 1,
    fuelKg: tank.fuelKg,
    fuelCapacityKg: tank.fuelKg,
  }
}

/** Fuel still in tanks that are on the jet. */
export function externalFuelKg(stores: readonly LoadedStore[]): number {
  let kg = 0
  for (const s of stores) {
    if (s.remainingRounds > 0 && s.fuelKg) kg += s.fuelKg
  }
  return kg
}

/**
 * Take up to `kg` of fuel from the tanks, emptying one before starting the
 * next (symmetric pairs drain in station order, close enough at this scale).
 * Each tank's mass drops with its fuel. Returns what was actually drawn.
 */
export function drawExternalFuel(stores: LoadedStore[], kg: number): number {
  let drawn = 0
  for (const s of stores) {
    if (drawn >= kg) break
    if (s.remainingRounds <= 0 || !s.fuelKg) continue
    const take = Math.min(s.fuelKg, kg - drawn)
    s.fuelKg -= take
    s.massKg -= take
    drawn += take
  }
  return drawn
}

/** What the tanks on the jet hold when full. */
export function externalCapacityKg(stores: readonly LoadedStore[]): number {
  let kg = 0
  for (const s of stores) if (s.remainingRounds > 0) kg += s.fuelCapacityKg ?? 0
  return kg
}

/** Pump up to `kg` into the tanks on the jet, one after the other. */
export function fillExternalTanks(stores: LoadedStore[], kg: number): void {
  for (const s of stores) {
    if (s.remainingRounds <= 0 || s.fuelCapacityKg === undefined) continue
    const put = Math.min(kg, s.fuelCapacityKg - (s.fuelKg ?? 0))
    s.fuelKg = (s.fuelKg ?? 0) + put
    s.massKg += put
    kg -= put
  }
}

/** Top every tank back up (respawn / reload). */
export function refillExternalTanks(stores: LoadedStore[]): void {
  for (const s of stores) {
    if (s.fuelCapacityKg === undefined) continue
    const missing = s.fuelCapacityKg - (s.fuelKg ?? 0)
    s.fuelKg = s.fuelCapacityKg
    s.massKg += missing
  }
}
