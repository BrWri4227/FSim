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
import { Scene } from 'three'
import { AIRCRAFT_IDS, GROUND_TARGET_IDS, WEAPON_IDS } from '../../../shared/registry/ids'
import { isValidProfile } from '../../../shared/network/validation'
import { AIRCRAFT_ROSTER, MULTIPLAYER_ROSTER, getAircraftById } from './catalog'
import { deriveAircraftIdentity } from './identity'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import { applyPlayerSpawn } from '../../mission/ScenarioSpawner'
import { FREE_FLIGHT } from '../../mission/scenarios'
import { getLoadoutStore } from '../weapons/groundStores'
import { ROCKET_SPECS } from '../weapons/rockets'
import { neutralControls } from '../../input/neutralControls'
import type { LoadedStore } from '../../types/weapons'
import { sustainedTurnTableIds } from './turnPerformance'
import { characterTableIds } from './identity'
import { AFTERBURNER_PROFILES } from '../afterburnerProfiles'
import { ENGINE_SOUND_PROFILES } from '../../audio/AircraftAudio'
import { detailedCockpitIds } from '../../cockpit/CockpitController'
import { mfdBindingIds } from '../../aircraftmodels/core/CockpitSimAdapter'
import { exteriorModelIds, gearClearanceIds } from '../../scene/PlaceholderMeshes'
import { GROUND_TARGET_SPECS } from '../groundTargets/catalog'
import { MISSILE_SPECS } from '../weapons/catalog'
import { BOMB_SPECS } from '../weapons/bombs'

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

  it('WEAPON_IDS matches the MISSILE_SPECS, BOMB_SPECS and ROCKET_SPECS keys', () => {
    const catalogKeys = new Set([...Object.keys(MISSILE_SPECS), ...Object.keys(BOMB_SPECS), ...Object.keys(ROCKET_SPECS)])
    expect(new Set<string>(WEAPON_IDS)).toEqual(catalogKeys)
  })
})

/**
 * The A-10C as the single-player picker hands it to a sortie: picked from the
 * same roster the loadout screen lists, loaded the way its LAUNCH button loads
 * stores, spawned by the scenario spawner into free flight, and flown through
 * the player's own update step. This is the first-live-interaction trace for
 * plan 06-01; a descriptor-only check could not catch a jet that registers
 * correctly and then flies like something else.
 */
describe('A-10C free-flight sortie from the picker', () => {
  const spec = getAircraftById('a10c')!

  function launch(selection: Record<string, string>): { player: PlayerAircraft; stores: LoadedStore[] } {
    const stores: LoadedStore[] = Object.entries(selection).map(([hardpointId, weaponId]) => {
      const store = getLoadoutStore(weaponId)!
      return { hardpointId, weaponId, category: store.category, massKg: store.massKg, dragPenalty: store.dragPenalty, remainingRounds: 1 }
    })
    const player = new PlayerAircraft(spec, stores, new Scene(), true, false)
    applyPlayerSpawn(player, FREE_FLIGHT)
    return { player, stores }
  }

  it('is offered by the single-player picker and not by the multiplayer lobby', () => {
    expect(AIRCRAFT_ROSTER.map(s => s.id)).toContain('a10c')
    expect(MULTIPLAYER_ROSTER.map(s => s.id)).not.toContain('a10c')
    // Everything else is still offered to both.
    expect(MULTIPLAYER_ROSTER.map(s => s.id)).toEqual(AIRCRAFT_ROSTER.map(s => s.id).filter(id => id !== 'a10c'))
  })

  it('is shown as a close-air-support attacker with its own name', () => {
    expect(spec.displayName).toBe('A-10C Thunderbolt II')
    expect(spec.nation).toBe('USA')
    expect(deriveAircraftIdentity(spec).role).toBe('Close Air Support')
  })

  it('spawns the selected airframe with its own mass, stores, engines and start speed', () => {
    const { player, stores } = launch({ W1: 'aim9x', E1: 'aim9x', W3: 'mk82', E3: 'mk82' })
    expect(player.spec).toBe(spec)
    expect(player.state.loadedStores.map(s => s.hardpointId).sort()).toEqual(['E1', 'E3', 'W1', 'W3'])
    expect(stores.reduce((m, s) => m + s.massKg, 0)).toBeGreaterThan(600)
    // Fighter start speed (250 m/s) is scaled to the jet's own cruise; heading is kept.
    const [vn, ve, vd] = player.state.velocityNED
    expect(Math.hypot(vn, ve, vd)).toBeCloseTo(spec.airStartSpeedMS!, 5)
    expect(vn).toBeGreaterThan(0)
    expect(ve).toBe(0)
    expect(player.state.sv.slice(3, 6)).toEqual(player.state.velocityNED)
    expect(spec.engineCount).toBe(2)
    expect(spec.engine.afterburnerThrottleMin).toBe(1)
  })

  it('leaves a fighter start speed alone', () => {
    const player = new PlayerAircraft(getAircraftById('f16c')!, [], new Scene(), true, false)
    applyPlayerSpawn(player, FREE_FLIGHT)
    expect(Math.hypot(...player.state.velocityNED)).toBeCloseTo(250, 5)
  })

  it('flies a minute of level free flight on its own flight model without leaving the envelope', () => {
    const { player } = launch({ W1: 'aim9x', E1: 'aim9x' })
    const controls = neutralControls({ throttle: 0.9 })
    const dt = 1 / 60
    let peakMach = 0
    for (let i = 0; i < 60 * 60; i++) {
      player.update(dt, controls, [])
      peakMach = Math.max(peakMach, player.state.mach)
    }
    expect(player.state.onGround).toBe(false)
    expect(player.state.altitudeM).toBeGreaterThan(2500)
    // Never past its placard Mach, and settled below it on 72 kN of thrust.
    expect(peakMach).toBeLessThan(0.7)
    expect(player.state.mach).toBeGreaterThan(0.3)
    // Full throttle is military power and there is no burner to light.
    expect(player.state.throttle).toBeCloseTo(0.9, 1)
  })
})
