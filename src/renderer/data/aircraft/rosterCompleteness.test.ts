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
import { AIRCRAFT_IDS } from '../../../shared/registry/ids'
import { isValidProfile } from '../../../shared/network/validation'
import { AIRCRAFT_ROSTER } from './catalog'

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
