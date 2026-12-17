/**
 * Roster completeness: every id-keyed aircraft table against the registry.
 *
 * `AIRCRAFT_IDS` in src/shared/registry/ids.ts is the one list of aircraft ids.
 * Each entry below names one per-aircraft table and returns the ids it covers.
 * The test fails with that table's name in the title when the table drifts
 * from the registry, in either direction:
 * - "missing": a registered aircraft has no entry, so it would fall back to a
 *   default or be rejected (the FA-18E turn-table gap, the server silently
 *   rejecting an unlisted jet);
 * - "extra": the table carries an id the registry does not know, which is a
 *   stale or misspelled key that would otherwise hide.
 *
 * To add an aircraft, add its id to AIRCRAFT_IDS first; this test then lists
 * every table still to fill.
 */
import { describe, expect, it } from 'vitest'
import { AIRCRAFT_IDS, GROUND_TARGET_IDS, WEAPON_IDS } from '../../../shared/registry/ids'
import { isValidProfile } from '../../../shared/network/validation'
import { AIRCRAFT_ROSTER } from './catalog'
import { sustainedTurnTableIds } from './turnPerformance'
import { characterTableIds } from './identity'
import { AFTERBURNER_PROFILES } from '../afterburnerProfiles'
import { ENGINE_SOUND_PROFILES } from '../../audio/AircraftAudio'
import { detailedCockpitIds } from '../../cockpit/CockpitController'
import { mfdBindingIds } from '../../aircraftmodels/core/CockpitSimAdapter'
import { exteriorModelIds, gearClearanceIds } from '../../scene/PlaceholderMeshes'
import { GROUND_TARGET_SPECS } from '../groundTargets/catalog'
import { MISSILE_SPECS } from '../weapons/catalog'
import { BOMB_SPECS } from '../../weapons/BombSystem'

interface NamedIdTable {
  /** Shown in the test title, so a failure names the table to fix. */
  name: string
  /** The aircraft ids the table has an entry for. */
  ids: () => readonly string[]
}

const TABLES: NamedIdTable[] = [
  {
    name: 'AIRCRAFT_ROSTER (data)',
    ids: () => AIRCRAFT_ROSTER.map(spec => spec.id),
  },
  {
    // Validation is a predicate rather than a keyed table, so its id list is
    // the registered ids it accepts. The rejection side is checked below.
    name: 'network validation',
    ids: () => AIRCRAFT_IDS.filter(id => isValidProfile({ aircraftId: id })),
  },
  {
    name: 'hardpoints',
    ids: () => AIRCRAFT_ROSTER.filter(spec => spec.hardpoints.length > 0).map(spec => spec.id),
  },
  {
    name: 'sustained turn table (turnPerformance)',
    ids: sustainedTurnTableIds,
  },
  {
    name: 'afterburner profiles',
    ids: () => Object.keys(AFTERBURNER_PROFILES),
  },
  {
    name: 'identity character',
    ids: characterTableIds,
  },
  {
    name: 'engine audio (AircraftAudio)',
    ids: () => Object.keys(ENGINE_SOUND_PROFILES),
  },
  {
    name: 'detailed cockpit (CockpitController)',
    ids: detailedCockpitIds,
  },
  {
    name: 'MFD binding (CockpitSimAdapter)',
    ids: mfdBindingIds,
  },
  {
    name: 'exterior model (PlaceholderMeshes)',
    ids: exteriorModelIds,
  },
  {
    name: 'gear clearance (PlaceholderMeshes)',
    ids: gearClearanceIds,
  },
]

function compareWithRegistry(ids: readonly string[]): { missing: string[]; extra: string[] } {
  const inTable = new Set(ids)
  const registered = new Set<string>(AIRCRAFT_IDS)
  return {
    missing: AIRCRAFT_IDS.filter(id => !inTable.has(id)),
    extra: [...inTable].filter(id => !registered.has(id)),
  }
}

describe('roster completeness', () => {
  it.each(TABLES.map(table => [table.name, table] as const))(
    '%s covers every registered aircraft id',
    (name, table) => {
      const { missing, extra } = compareWithRegistry(table.ids())
      expect(missing, `${name} is missing: ${missing.join(', ')}`).toEqual([])
      expect(extra, `${name} has ids not in AIRCRAFT_IDS: ${extra.join(', ')}`).toEqual([])
    },
  )

  it('network validation rejects an aircraft id that is not registered', () => {
    expect(isValidProfile({ aircraftId: 'not-a-registered-jet' })).toBe(false)
  })
})

describe('ground unit and store registries', () => {
  it('GROUND_TARGET_IDS matches the GROUND_TARGET_SPECS keys', () => {
    expect(new Set<string>(GROUND_TARGET_IDS)).toEqual(new Set(Object.keys(GROUND_TARGET_SPECS)))
  })

  it('WEAPON_IDS matches the MISSILE_SPECS and BOMB_SPECS keys', () => {
    const catalogKeys = new Set([...Object.keys(MISSILE_SPECS), ...Object.keys(BOMB_SPECS)])
    expect(new Set<string>(WEAPON_IDS)).toEqual(catalogKeys)
  })
})
