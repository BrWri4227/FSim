/**
 * What to fly in each mission: a jet, a loadout and why, best first.
 *
 * Suggestions only. Any jet the mission allows can still be picked, and the
 * pilot's saved jet and stores stand until a pick is chosen.
 */
import { getAircraftById } from '../data/aircraft/catalog'
import { buildPreset, presetsFor, type LoadoutPreset } from '../data/hardpoints/presets'
import type { AircraftSpec } from '../types/aircraft'

interface MissionPick {
  aircraftId: string
  preset: LoadoutPreset
  reason: string
  /** Stations that differ from the preset. Solo missions only: the lobby launches whole presets. */
  changes?: { label: string; stations: Readonly<Record<string, string>> }
}

export interface RecommendedPick {
  spec: AircraftSpec
  preset: LoadoutPreset
  /** The load is the preset as it stands, with no changed stations. */
  exactPreset: boolean
  /** e.g. "F-16C Fighting Falcon · STRIKE". */
  label: string
  reason: string
  stations: Record<string, string>
}

const pick = (
  aircraftId: string, preset: LoadoutPreset, reason: string, changes?: MissionPick['changes'],
): MissionPick => ({ aircraftId, preset, reason, changes })

/** The A-10C's ground loads leave the wingtips empty; these missions also send fighters. */
const A10_SIDEWINDERS = { label: 'AIM-9X', stations: { W1: 'aim9x*2', E1: 'aim9x*2' } }

const LIGHT_TRAINERS = [
  pick('f16c', 'DOGFIGHT', 'Light and quick to respond.'),
  pick('fa18c', 'DOGFIGHT', 'Steady at low speed and easy to land.'),
]

export const MISSION_PICKS: Readonly<Record<string, readonly MissionPick[]>> = {
  // Training and practice
  learn: LIGHT_TRAINERS,
  crosswind: LIGHT_TRAINERS,
  traffic_pattern: LIGHT_TRAINERS,
  ramp_start: LIGHT_TRAINERS,
  front: LIGHT_TRAINERS,
  formation: LIGHT_TRAINERS,
  free_flight: [
    pick('f16c', 'BALANCED', 'A good all-rounder to learn on.'),
    pick('f22', 'DOGFIGHT', 'The most power to play with.'),
  ],
  carrier_qual: [
    pick('fa18e', 'DOGFIGHT', 'Built for the deck. A light load keeps the approach slow.'),
    pick('fa18c', 'DOGFIGHT', 'Smaller and lighter on the ball.'),
  ],

  // Air to air
  dogfight: [
    pick('f22', 'DOGFIGHT', 'Stealthy, with power to spare in the merge.'),
    pick('f16c', 'DOGFIGHT', 'Small, light and quick to turn.'),
    pick('su35', 'DOGFIGHT', 'Points its nose well at low speed.'),
  ],
  head_on_bvr: [
    pick('f15c', 'BVR', 'A full rack of radar missiles for the first shot.'),
    pick('f22', 'BVR', 'Hard to see on radar, so you shoot first.'),
    pick('su35', 'BVR', 'Carries plenty of R-77s.'),
  ],
  cap_wingman: [
    pick('f22', 'BVR', 'As hard to see as the Su-57s you are hunting.'),
    pick('f15c', 'BVR', 'More missiles for targets that are hard to lock.'),
  ],
  base_defense: [
    pick('f22', 'BVR', 'Nine missiles for six bandits, and stealth for the last wave.'),
    pick('su35', 'BVR', 'A deep magazine for three waves without landing to rearm.'),
    pick('f15c', 'BVR', 'Fast off the runway with a full rack.'),
  ],
  barrier_cap: [
    pick('f22', 'BVR', 'Enough missiles and stealth for both fights.'),
    pick('su35', 'BVR', 'A deep magazine and long legs.'),
    pick('f15c', 'BVR', 'A full radar rack. Add drop tanks if fuel worries you.'),
  ],
  unknown_contact: [
    pick('f15c', 'BVR', 'Fast enough to run it down, with plenty of missiles.'),
    pick('f22', 'BVR', 'The easiest jet to stay alongside in, and to chase with.'),
    pick('f16c', 'DOGFIGHT', 'Light and nimble for holding close. Shoot early in the chase.'),
  ],

  // Strike with fighters about
  strike_package: [
    pick('f16c', 'STRIKE', 'Mavericks for the ground targets, missiles for the fighter.'),
    pick('a10c', 'TANK_KILLER', 'Six Mavericks. Slow, so let the fighter come to you.', A10_SIDEWINDERS),
  ],
  op_long_reach: [
    pick('f16c', 'STRIKE', 'Four Mavericks for the depot, missiles for the MiGs.'),
    pick('a10c', 'TANK_KILLER', 'Six Mavericks, but a slow trip and no radar for the MiGs.', A10_SIDEWINDERS),
  ],
  iron_hand: [
    pick('f16c', 'STRIKE', 'Fast enough to notch the SA-10s. Finish the column with the gun.'),
    pick('a10c', 'TANK_KILLER', 'Six Mavericks cover both sites and the column. Stay very low.', A10_SIDEWINDERS),
  ],
  sea_lane: [
    pick('f16c', 'STRIKE', 'Four Mavericks for the frigates. Save a missile for each fighter.'),
    pick('f16c', 'STRIKE', 'Two Mavericks swapped for radar missiles. Easier fights, more gun work on the ships.', {
      label: 'EXTRA AIM-120', stations: { W2: 'aim120b', E2: 'aim120b', CL: 'aim120b' },
    }),
  ],

  // Close air support
  ground_war: [
    pick('a10c', 'MIXED_CAS', 'Something for every vehicle, and the big gun.'),
    pick('f16c', 'STRIKE', 'Hits armour and can fight the other team\'s jets.'),
  ],
  valley_shield: [
    pick('a10c', 'MIXED_CAS', 'Mavericks for the air defences, bombs and gun for the column.'),
    pick('f16c', 'STRIKE', 'Quicker in and out, with fewer weapons.'),
  ],
  cas_open_field: [
    pick('a10c', 'TANK_KILLER', 'Six Mavericks and the gun, as the JTAC requests.'),
    pick('f16c', 'STRIKE', 'Four Mavericks: one for each vehicle and a spare.'),
  ],
  cas_timber_edge: [
    pick('a10c', 'MIXED_CAS', 'Precise weapons near friendlies, and bombs for the second tasking.'),
    pick('f16c', 'STRIKE', 'Mavericks for the tanks, gun for the column.'),
  ],
  cas_depot_ridge: [
    pick('a10c', 'BOMBS', 'Guided bombs for the shelter, Mk-82s for the trucks.'),
    pick('f16c', 'BOMBS', 'GBU-38s fly to the briefed grid. Use Mk-82s and the gun on the trucks.'),
  ],
}

/** The mission's picks, best first, resolved to a jet and its stations. */
export function recommendedPicks(scenario: { id: string }): RecommendedPick[] {
  return (MISSION_PICKS[scenario.id] ?? []).map(({ aircraftId, preset, reason, changes }) => {
    const spec = getAircraftById(aircraftId)!
    const presetLabel = presetsFor(spec).find(option => option.id === preset)!.label.toUpperCase()
    return {
      spec,
      preset,
      exactPreset: changes === undefined,
      label: `${spec.displayName} · ${presetLabel}${changes ? ` + ${changes.label}` : ''}`,
      reason,
      stations: { ...buildPreset(spec, preset), ...changes?.stations },
    }
  })
}

export function isRecommendedAircraft(scenario: { id: string }, aircraftId: string): boolean {
  return (MISSION_PICKS[scenario.id] ?? []).some(option => option.aircraftId === aircraftId)
}
