/**
 * Loadout presets — turning a configuration screen into a decision.
 *
 * Nine per-pylon dropdowns is not a choice: each station holds one missile and
 * nothing stopped you filling every one, so the answer was always "everything".
 * These three presets give the pilot a real trade instead, and because store
 * mass and drag are already modelled per-store the cost is real too — a BVR
 * load genuinely bleeds turn performance against a Dogfight load.
 *
 * The per-pylon dropdowns still exist underneath for anyone who wants them.
 */
import type { AircraftSpec, WeaponCategory } from '../../types/aircraft'
import { getFuelTankSpec } from '../weapons/fuelTanks'
import { A10_POD_ID, getLoadoutStore } from '../weapons/groundStores'
import { encodeStationSelection } from '../weapons/stationLoadout'

type FighterPreset = 'DOGFIGHT' | 'BALANCED' | 'BVR'
type CASPreset = 'TANK_KILLER' | 'BOMBS' | 'MIXED_CAS' | 'AIR_TO_AIR'
type F16GroundPreset = 'STRIKE' | 'BOMBS'
type AirlinerPreset = 'PASSENGERS'
export type LoadoutPreset = FighterPreset | CASPreset | F16GroundPreset | AirlinerPreset

interface PresetDefinition {
  id: LoadoutPreset
  label: string
  hint: string
}

export const LOADOUT_PRESETS: readonly PresetDefinition[] = [
  { id: 'DOGFIGHT', label: 'DOGFIGHT', hint: 'Short-range IR, stations left empty. Lightest — best acceleration and turn.' },
  { id: 'BALANCED', label: 'BALANCED', hint: 'Full rack, mixed IR and radar. No strong preference.' },
  { id: 'BVR',      label: 'BVR',      hint: 'Full rack, radar-heavy. Reaches furthest, costs you in the merge.' },
]

const CAS_PRESETS: readonly PresetDefinition[] = [
  { id: 'TANK_KILLER', label: 'Tank killer', hint: 'Mavericks, targeting pod, and internal gun.' },
  { id: 'BOMBS', label: 'Bombs', hint: 'Unguided and guided bombs with the targeting pod.' },
  { id: 'MIXED_CAS', label: 'Mixed CAS', hint: 'Mavericks, bombs, marking rockets, and the targeting pod.' },
  { id: 'AIR_TO_AIR', label: 'Air-to-air', hint: 'Short-range missiles and the internal gun.' },
]

/** The F-16C is the only fighter with ground-attack stations. */
const F16_GROUND_PRESETS: readonly PresetDefinition[] = [
  { id: 'STRIKE', label: 'STRIKE', hint: 'Four Mavericks, two AIM-120s and two AIM-9Xs. Hits ground targets and can still fight.' },
  { id: 'BOMBS', label: 'BOMBS', hint: 'Three GBU-38s, two Mk-82s, two AIM-120s and two AIM-9Xs. GBU-38s need a JTAC 9-line; Mk-82s drop anywhere.' },
]
const F16_PRESETS: readonly PresetDefinition[] = [...LOADOUT_PRESETS, ...F16_GROUND_PRESETS]

/** The airliner flies clean unless asked otherwise. */
const AIRLINER_PRESETS: readonly PresetDefinition[] = [
  { id: 'PASSENGERS', label: 'PASSENGERS', hint: 'No weapons. 189 passengers and their bags.' },
  ...LOADOUT_PRESETS,
]

export const LOADOUT_PRESET_IDS: readonly LoadoutPreset[] =
  [...new Set([...F16_PRESETS, ...CAS_PRESETS, ...AIRLINER_PRESETS].map(preset => preset.id))]

const CAS_LOADOUTS: Record<CASPreset, Record<string, string>> = {
  TANK_KILLER: { W2: A10_POD_ID, W3: encodeStationSelection('agm65d', 3), E3: encodeStationSelection('agm65h', 3) },
  BOMBS: {
    W2: A10_POD_ID, W3: encodeStationSelection('mk82', 3), E3: encodeStationSelection('mk82', 3),
    'CL-L': 'gbu12', CL: 'gbu38', 'CL-R': 'gbu12',
  },
  MIXED_CAS: {
    W2: A10_POD_ID, W3: 'agm65d', E3: 'agm65e', W4: 'mk82', E4: 'hydra70_wp',
    'CL-L': 'gbu12', 'CL-R': 'gbu38',
  },
  AIR_TO_AIR: { W1: encodeStationSelection('aim9x', 2), E1: encodeStationSelection('aim9x', 2) },
}

const F16_AIR_TO_AIR = { W1: 'aim9x', E1: 'aim9x', WC: 'aim120b', EC: 'aim120b' }
const F16_LOADOUTS: Record<F16GroundPreset, Record<string, string>> = {
  STRIKE: { ...F16_AIR_TO_AIR, W2: 'agm65', W3: 'agm65', E3: 'agm65', E2: 'agm65' },
  BOMBS: { ...F16_AIR_TO_AIR, W2: 'gbu38', CL: 'gbu38', E2: 'gbu38', W3: 'mk82', E3: 'mk82' },
}

/** Presets written out station by station; the rest are worked out from what each station accepts. */
const STATION_LOADOUTS: Readonly<Record<string, Partial<Record<LoadoutPreset, Record<string, string>>>>> = {
  a10c: CAS_LOADOUTS,
  f16c: F16_LOADOUTS,
  b738: { PASSENGERS: {} },
}

export function presetsFor(spec: AircraftSpec): readonly PresetDefinition[] {
  if (spec.id === 'a10c') return CAS_PRESETS
  if (spec.id === 'b738') return AIRLINER_PRESETS
  return spec.id === 'f16c' ? F16_PRESETS : LOADOUT_PRESETS
}

export function presetForAircraft(spec: AircraftSpec, preset?: LoadoutPreset): LoadoutPreset {
  if (preset && presetsFor(spec).some(option => option.id === preset)) return preset
  if (spec.id === 'b738') return 'PASSENGERS'
  return spec.id === 'a10c' ? 'MIXED_CAS' : 'BALANCED'
}

/** Fraction of the flexible stations that go to radar missiles. Rest go to IR. */
const RADAR_SHARE: Record<FighterPreset, number> = {
  DOGFIGHT: 0,
  BALANCED: 0.5,
  BVR: 1,
}

/**
 * How many radar missiles each preset will carry at most.
 *
 * This is what makes the presets a real decision rather than three arrangements
 * of the same weight. Every airframe on the roster has only two stations that
 * accept *either* missile — the rest are type-fixed — so swapping which weapon
 * goes where moves barely a tenth of the load. Leaving stations **empty**
 * instead is the lever that actually exists: a radar missile is 152 kg against
 * an IR missile's 85, and a Dogfight load flies several hundred kilos lighter
 * for it.
 *
 * The cap of two also gives the Dogfight preset the thing its name promises —
 * you cannot bring a full BVR rack to a mode built around the merge.
 */
const MAX_RADAR_MISSILES: Record<FighterPreset, number> = {
  DOGFIGHT: 2,
  BALANCED: Infinity,
  BVR: Infinity,
}

interface NationWeapons {
  ir: string
  radar: string
}

function weaponsFor(spec: AircraftSpec): NationWeapons {
  return spec.nation === 'RUS'
    ? { ir: 'r73', radar: 'r77' }
    : { ir: 'aim9x', radar: 'aim120b' }
}

function accepts(types: WeaponCategory[], category: WeaponCategory): boolean {
  return types.includes(category)
}

/**
 * Build a hardpointId → weaponId map for one preset.
 *
 * IR-capable stations are always filled — they are the cheap ones and every
 * preset wants them. Radar stations are filled up to the preset's cap, so a
 * Dogfight load simply leaves the surplus bays empty rather than hauling
 * missiles it does not intend to use.
 */
export function buildPreset(spec: AircraftSpec, preset: LoadoutPreset): Record<string, string> {
  const resolved = presetForAircraft(spec, preset)
  const selection = STATION_LOADOUTS[spec.id]?.[resolved]
  if (selection) {
    return Object.fromEntries(spec.hardpoints.map(hp => [hp.id, selection[hp.id] ?? 'none']))
  }
  const role = resolved as FighterPreset
  const { ir, radar } = weaponsFor(spec)
  const out: Record<string, string> = {}
  const flexible: string[] = []
  const radarOnly: string[] = []

  for (const hp of spec.hardpoints) {
    const canIR = accepts(hp.compatibleTypes, 'IR_MISSILE')
    const canRadar = accepts(hp.compatibleTypes, 'ARH_MISSILE')
    if (canIR && canRadar) {
      flexible.push(hp.id)
    } else if (canIR) {
      out[hp.id] = ir
    } else if (canRadar) {
      radarOnly.push(hp.id)
    } else {
      // Bomb / AGM / fuel-only stations stay empty: air-to-air presets have no
      // business filling them, and a store the pilot did not ask for is drag.
      out[hp.id] = 'none'
    }
  }

  // Flexible stations first, since those are the ones the preset is really
  // choosing between; radar-only bays then take whatever cap is left.
  const budget = MAX_RADAR_MISSILES[role]
  let radarUsed = 0
  const flexRadarWanted = Math.round(flexible.length * RADAR_SHARE[role])
  flexible.forEach((hpId, i) => {
    if (i < flexRadarWanted && radarUsed < budget) {
      out[hpId] = radar
      radarUsed++
    } else {
      out[hpId] = ir
    }
  })
  for (const hpId of radarOnly) {
    if (radarUsed < budget) {
      out[hpId] = radar
      radarUsed++
    } else {
      out[hpId] = 'none'
    }
  }

  return out
}

export function comparePresetStation(equipped: string, preview: string): 'Added' | 'Removed' | 'Replaced' | null {
  if (equipped === preview) return null
  if (equipped === 'none') return 'Added'
  if (preview === 'none') return 'Removed'
  return 'Replaced'
}

export interface StoresSummary {
  count: number
  /** Stores mass including any fuel in drop tanks. */
  massKg: number
  dragPenalty: number
  /** Fuel carried in drop tanks, kg (already counted in `massKg`). */
  externalFuelKg: number
}

/** What the selection costs you, for display next to the presets. */
export function summariseStores(selection: Record<string, string>): StoresSummary {
  let count = 0
  let massKg = 0
  let dragPenalty = 0
  let externalFuelKg = 0
  for (const weaponId of Object.values(selection)) {
    const tank = getFuelTankSpec(weaponId)
    if (tank) {
      count++
      massKg += tank.emptyMassKg + tank.fuelKg
      dragPenalty += tank.dragPenalty
      externalFuelKg += tank.fuelKg
      continue
    }
    const store = getLoadoutStore(weaponId)
    if (!store) continue
    count++
    massKg += store.massKg
    dragPenalty += store.dragPenalty
  }
  return { count, massKg, dragPenalty, externalFuelKg }
}
