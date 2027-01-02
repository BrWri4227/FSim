import { fitsShelter } from '../scene/airbase/AirbaseLayout'
import { CARRIER, LANDING_AREA, onLine } from '../scene/Carrier'
import type { AircraftSpec } from '../types/aircraft'
import type { MissionPhase, ScenarioDescriptor } from '../types/mission'
import { hasOnboardRadar } from '../data/aircraft/capabilities'
import { column, layeredDefence } from './airDefenceTemplates'
import { DEV_TASKING, type MapPoint } from './cas/Brief'
import { GROUND_WAR } from './groundWar'
import {
  DEPOT_RIDGE_CAS, OPEN_FIELD_CAS, TIMBER_EDGE_CAS, type CasMission,
} from './cas/CasCatalog'

/**
 * How far ahead a hostile fighter spawns in a PvE scenario.
 *
 * These used to start at 15–25 km. Head-on, with both sides doing ~250 m/s,
 * that is a ~30 second run straight into the merge — and the AI's only missile
 * is the IR shot `wvrEngage` takes at 3.5 km, from the front quarter, with a
 * few seconds of flight time. There was no window in which to do anything
 * about it: no time to work the radar, no shot of your own, no chance to
 * change the geometry before the missile was already inside minimum range.
 *
 * At 40 km the engagement opens where the avionics are actually useful. The
 * bandit is inside detection range on contact (a MiG-29's 5 m² head-on return
 * is visible to 80 km or more) and inside the AIM-120's 50 km Rmax, so the player
 * gets to shoot first, crank, and choose whether to merge at all.
 *
 * Tune here rather than per scenario — the reason is the same in all of them.
 */
const BVR_SPAWN_RANGE_M = 40000

/**
 * Lateral split within a hostile pair.
 *
 * The radar beam is 3° wide, so the old ±800 m put both bandits inside roughly
 * one beam at range and they painted as a single contact. This separates them
 * by ~4° at spawn, so a pair reads as a pair.
 */
const PAIR_SPLIT_M = 1500

export const FREE_FLIGHT: ScenarioDescriptor = {
  id: 'free_flight',
  name: 'Free Flight',
  description: 'Empty skies — practice flight and weapons with no objectives.',
  briefing:
    'Start at 5,000 m or choose an airport approach in Pilot Settings for solo flight. A good place to ' +
    'learn the aircraft: try the controls, find the stall, and get a feel for how ' +
    'much speed a hard turn costs you. Nothing here can end the mission except ' +
    'the ground. Press Esc for the pause menu and the full control list.',
  playerSpawn: {
    positionNED: [0, 0, -5000],
    velocityNED: [250, 0, 0],
  },
  enemies: [],
  wingmen: [],
  groundTargets: [],
  objectives: [],
  winConditions: [],
  loseConditions: [],
  multiplayer: 'versus',
}

export const TRAFFIC_PATTERN: ScenarioDescriptor = {
  id: 'traffic_pattern',
  name: 'Traffic Pattern',
  description: 'Runway start — take off, fly the circuit, and land. No hostiles.',
  briefing:
    'Cold start on RWY 36. Advance the throttle, rotate around 150 kts, gear up, ' +
    'and climb out. Fly a left-hand circuit, then configure (gear + full flaps) and ' +
    'land back on the runway. A gentle touchdown (under ~3 m/s sink) with the gear ' +
    'intact completes the mission.',
  playerSpawn: { onRunway: true },
  enemies: [],
  wingmen: [],
  groundTargets: [],
  objectives: [
    { id: 'takeoff', description: 'Take off from the runway', type: 'takeoff' },
    { id: 'land', description: 'Land back on the runway (gear intact)', type: 'land' },
  ],
  winConditions: ['primary_objectives_complete'],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DAY',
  weather: 'CLEAR',
  // Runway starts: one runway, and respawning means a fresh takeoff each time.
  multiplayer: 'none',
}

export const RAMP_START: ScenarioDescriptor = {
  id: 'ramp_start',
  name: 'Ramp Start',
  description: 'Start in a hardened shelter — taxi out, take off, fly the circuit, land.',
  briefing:
    'You are parked in shelter 1 on the south-east dispersal. Steer with the rudder ' +
    'pedals (Q/E) and hold the brakes as you need them. Follow the yellow line out of ' +
    'the shelter onto taxiway B, turn west to the parallel taxiway A, then south to the ' +
    'A1 connector. Stop at the red stop bar, line up on RWY 36 and take off. Fly a ' +
    'left-hand circuit and land back on the runway. The PAPI left of the runway shows ' +
    'two white and two red on a 3° glide path.',
  playerSpawn: { inShelter: true },
  enemies: [],
  wingmen: [],
  groundTargets: [],
  objectives: [
    { id: 'takeoff', description: 'Taxi out and take off from the runway', type: 'takeoff' },
    { id: 'land', description: 'Land back on the runway (gear intact)', type: 'land' },
  ],
  winConditions: ['primary_objectives_complete'],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DUSK',
  weather: 'CLEAR',
  multiplayer: 'none',
}

export const HEAD_ON_BVR: ScenarioDescriptor = {
  id: 'head_on_bvr',
  name: 'Head-On BVR',
  description: 'Two bandits at 40 km — win the radar fight before the merge.',
  timeOfDay: 'DUSK',
  briefing:
    'Hostile MiG-29 pair inbound head-on at 40 km. You will see them long before ' +
    'they can shoot: work the radar, take the first shot, and pick your merge. ' +
    'Destroy both bandits. Wingmen: none. RTB via ESC when complete.',
  playerSpawn: {
    positionNED: [0, 0, -5000],
    velocityNED: [250, 0, 0],
  },
  enemies: [
    {
      aircraftId: 'mig29',
      behavior: 'BVR_ENGAGE',
      offsetM: { forward: BVR_SPAWN_RANGE_M, right: -PAIR_SPLIT_M },
      headOn: true,
    },
    {
      aircraftId: 'mig29',
      behavior: 'BVR_ENGAGE',
      offsetM: { forward: BVR_SPAWN_RANGE_M, right: PAIR_SPLIT_M },
      headOn: true,
    },
  ],
  wingmen: [],
  groundTargets: [],
  objectives: [
    {
      id: 'kill_bandits',
      description: 'Destroy both bandits',
      type: 'destroy_enemies',
      targetCount: 2,
    },
  ],
  winConditions: ['primary_objectives_complete'],
  loseConditions: ['player_killed', 'player_ejected'],
  multiplayer: 'coop',
}

export const CAP_WITH_WINGMAN: ScenarioDescriptor = {
  id: 'cap_wingman',
  name: 'CAP with Wingman',
  description: 'Combat air patrol — wingman on your left, two Su-57 bandits ahead.',
  briefing:
    'Maintain CAP with your wingman off the left wing. Two Su-57 contacts at 40 km — ' +
    'they are low-observable, so AWACS will call them before your own radar ' +
    'picks them up. Destroy all bandits. Use wingman commands (HUD) to coordinate.',
  playerSpawn: {
    positionNED: [0, 0, -6000],
    velocityNED: [230, 0, 0],
  },
  enemies: [
    {
      aircraftId: 'su57',
      behavior: 'BVR_ENGAGE',
      offsetM: { forward: BVR_SPAWN_RANGE_M, right: -PAIR_SPLIT_M },
      headOn: true,
    },
    {
      aircraftId: 'su57',
      behavior: 'BVR_ENGAGE',
      offsetM: { forward: BVR_SPAWN_RANGE_M, right: PAIR_SPLIT_M },
      headOn: true,
    },
  ],
  wingmen: [
    {
      aircraftId: 'player_match',
      offsetM: { forward: -80, right: -200 },
    },
  ],
  groundTargets: [],
  objectives: [
    {
      id: 'kill_su57',
      description: 'Destroy both Su-57 bandits',
      type: 'destroy_enemies',
      targetCount: 2,
    },
  ],
  winConditions: ['primary_objectives_complete'],
  loseConditions: ['player_killed', 'player_ejected'],
  multiplayer: 'coop',
}

export const STRIKE_PACKAGE: ScenarioDescriptor = {
  id: 'strike_package',
  name: 'Strike Package',
  description: 'Destroy ground targets 8 km ahead; one F-16 CAP bandit at 40 km.',
  briefing:
    'Strike two ground targets (T-90 and SA-10) 8 km along your route. ' +
    'Expect a hostile F-16 CAP at 40 km — it reaches you after the strike, not ' +
    'during it. Destroy all targets and survive.',
  playerSpawn: {
    positionNED: [0, 0, -4000],
    velocityNED: [220, 0, 0],
  },
  enemies: [
    {
      aircraftId: 'f16c',
      behavior: 'BVR_ENGAGE',
      offsetM: { forward: BVR_SPAWN_RANGE_M, right: 0 },
      headOn: true,
    },
  ],
  wingmen: [],
  groundTargets: [
    { targetId: 't90', offsetM: { forward: 8000, right: -400 } },
    { targetId: 'sa10', offsetM: { forward: 8200, right: 600 } },
  ],
  objectives: [
    {
      id: 'strike_ground',
      description: 'Destroy both ground targets',
      type: 'destroy_ground',
      targetCount: 2,
    },
    {
      id: 'kill_cap',
      description: 'Destroy CAP bandit',
      type: 'destroy_enemies',
      targetCount: 1,
    },
  ],
  winConditions: ['primary_objectives_complete'],
  loseConditions: ['player_killed', 'player_ejected', 'time_limit'],
  timeLimitSec: 900,
  multiplayer: 'coop',
}

// ── Chained missions ──────────────────────────────────────────────────────────
//
// Long sorties built from legs that unlock one after another. Coordinates in
// `world`-anchored phases are metres from the airbase with forward = north;
// waypoints are absolute north/east. There is open sea to the north-east
// (≈45 km N / 40 km E) and high ground straight north around 50 km.
//
// Landing to rearm takes minutes, so hostile counts are kept to what one
// mixed load (4 AAMs, 2 AGM-65s and the gun) can actually finish.

/**
 * Build a chained scenario: the top-level objective list is every phase's
 * objectives in order (briefing, debrief and win check read it), and the
 * spawns live in the phases, starting with phase 1 at mission start.
 */
function chainedMission(
  base: Omit<ScenarioDescriptor, 'objectives' | 'enemies' | 'groundTargets' | 'phases' | 'winConditions'> & {
    phases: MissionPhase[]
  },
): ScenarioDescriptor {
  return {
    ...base,
    enemies: [],
    groundTargets: [],
    objectives: base.phases.flatMap(p => p.objectives),
    winConditions: ['primary_objectives_complete'],
  }
}

const BASE_WAYPOINT = { north: 0, east: 0, radiusM: 6000, label: 'BASE' }

export const DEEP_STRIKE: ScenarioDescriptor = chainedMission({
  id: 'op_long_reach',
  name: 'Operation Long Reach',
  description: 'Runway start. Fly to the IP, hit a supply depot, fight off the response, land.',
  briefing:
    'A full sortie, from takeoff to landing. Take off from RWY 36 and fly north to the IP. ' +
    'From there the depot is 10 km further on: armour and a hardened shelter, guarded by ' +
    'an SA-10. Destroy at least three of the four targets. Expect fighters to be scrambled ' +
    'to cut you off on the way home. Then return to base and land. Carry AGM-65s and ' +
    'some air-to-air missiles; landing to rearm costs you time.',
  playerSpawn: { onRunway: true },
  wingmen: [],
  phases: [
    {
      id: 'depart',
      name: 'Departure',
      message: 'Long Reach, cleared for takeoff runway three six. Climb out and head north.',
      objectives: [{ id: 'lr_takeoff', description: 'Take off from RWY 36', type: 'takeoff' }],
    },
    {
      id: 'ingress',
      name: 'Ingress',
      message: 'Proceed to the IP, heading three five zero, twenty five kilometres. Keep it low if you can.',
      objectives: [{
        id: 'lr_ip', description: 'Fly to the IP', type: 'reach_waypoint',
        waypoint: { north: 25000, east: -4000, label: 'IP' },
      }],
      delaySec: 6,
    },
    {
      id: 'strike',
      name: 'Strike',
      message: 'At the IP. Depot is ten kilometres north. SA-10 is active. Weapons free.',
      anchor: 'world',
      groundTargets: [
        { targetId: 'sa10', offsetM: { forward: 35100, right: -1100 } },
        { targetId: 't90', offsetM: { forward: 33600, right: -3400 } },
        { targetId: 't90', offsetM: { forward: 33800, right: -2900 } },
        { targetId: 'shelter', offsetM: { forward: 34300, right: -2200 } },
      ],
      objectives: [
        { id: 'lr_depot', description: 'Destroy 3 of 4 depot targets', type: 'destroy_ground', targetCount: 3 },
      ],
      delaySec: 2,
    },
    {
      id: 'egress',
      name: 'Egress',
      message: 'Good hits. Two MiG-29s scrambled from the north, closing fast. Turn and engage.',
      // From the north, about 40 km beyond the depot.
      enemies: [
        { aircraftId: 'mig29', behavior: 'BVR_ENGAGE', offsetM: { forward: 75000, right: -4000 - PAIR_SPLIT_M }, headOn: true },
        { aircraftId: 'mig29', behavior: 'BVR_ENGAGE', offsetM: { forward: 75000, right: -4000 + PAIR_SPLIT_M }, headOn: true },
      ],
      anchor: 'world',
      objectives: [
        { id: 'lr_migs', description: 'Destroy both MiG-29s', type: 'destroy_enemies', targetCount: 2 },
      ],
      delaySec: 8,
    },
    {
      id: 'rtb',
      name: 'Recovery',
      message: 'Splash both. Return to base and land. Runway three six, wind calm.',
      objectives: [
        { id: 'lr_rtb', description: 'Return to base', type: 'reach_waypoint', waypoint: BASE_WAYPOINT },
        { id: 'lr_land', description: 'Land on the runway (gear intact)', type: 'land' },
      ],
    },
  ],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DAY',
  weather: 'CLEAR',
  multiplayer: 'coop',
})

export const SEA_LANE: ScenarioDescriptor = chainedMission({
  id: 'sea_lane',
  name: 'Sea Lane Interdiction',
  description: 'Clear the fighter screen, sink two frigates off the coast, then fight your way home.',
  briefing:
    'Two frigates are working the shipping lane north-east of the base. Fly to the coast, ' +
    'deal with the Su-27 screen on the way, then sink both ships. Their air cover will ' +
    'come after you once the shooting starts. Head home when it is over. Frigates are ' +
    'tough: bring AGM-65s, and expect to finish the job with the gun.',
  playerSpawn: { positionNED: [0, 0, -5000], velocityNED: [250, 0, 0] },
  wingmen: [],
  phases: [
    {
      id: 'transit',
      name: 'Transit',
      message: 'Viper, steer zero four five to the coast. Picture is clean for now.',
      objectives: [{
        id: 'sl_coast', description: 'Fly to the coast', type: 'reach_waypoint',
        waypoint: { north: 25000, east: 20000, label: 'COAST' },
      }],
    },
    {
      id: 'sweep',
      name: 'Sweep',
      message: 'Two Su-27s on your nose, forty kilometres. Clear the screen before you go after the ships.',
      enemies: [
        { aircraftId: 'su27', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: -PAIR_SPLIT_M }, headOn: true },
        { aircraftId: 'su27', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: PAIR_SPLIT_M }, headOn: true },
      ],
      objectives: [
        { id: 'sl_screen', description: 'Destroy the Su-27 screen', type: 'destroy_enemies', targetCount: 2 },
      ],
      delaySec: 3,
    },
    {
      id: 'antiship',
      name: 'Anti-Ship',
      message: 'Screen is down. Frigates bearing zero four five, about thirty kilometres. Sink them both.',
      anchor: 'world',
      groundTargets: [
        { targetId: 'frigate', offsetM: { forward: 46000, right: 40000 }, headingDeg: 300 },
        { targetId: 'frigate', offsetM: { forward: 48500, right: 43000 }, headingDeg: 300 },
      ],
      objectives: [
        { id: 'sl_ships', description: 'Sink both frigates', type: 'destroy_ground', targetCount: 2 },
      ],
    },
    {
      id: 'response',
      name: 'Air Response',
      message: 'Both ships going down. Su-35 pair airborne and hunting you. Defend yourself.',
      enemies: [
        { aircraftId: 'su35', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: -PAIR_SPLIT_M }, headOn: true },
        { aircraftId: 'su35', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: PAIR_SPLIT_M }, headOn: true },
      ],
      objectives: [
        { id: 'sl_su35', description: 'Destroy the Su-35 pair', type: 'destroy_enemies', targetCount: 2 },
      ],
      delaySec: 10,
    },
    {
      id: 'home',
      name: 'Return',
      message: 'Sky is yours. Bring it home.',
      objectives: [
        { id: 'sl_rtb', description: 'Return to base', type: 'reach_waypoint', waypoint: BASE_WAYPOINT },
      ],
    },
  ],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DAY',
  weather: 'CLEAR',
  multiplayer: 'coop',
})

export const BASE_DEFENSE: ScenarioDescriptor = chainedMission({
  id: 'base_defense',
  name: 'Scramble: Base Defense',
  description: 'Runway scramble. Three attack waves hit the base, each harder than the last.',
  briefing:
    'Raid warning. Get airborne off RWY 36 and hold north of the field. Three waves are ' +
    'coming from the north: MiG-29s first, then Su-27s, then a stealthy Su-57 pair that ' +
    'AWACS will see before your radar does. Every wave must die before the next one ' +
    'launches. When the last one is down, land. Carry as many air-to-air missiles as ' +
    'you can: six bandits, and landing to rearm leaves the base open. Your wingman is lined up behind you on the ' +
    'right and rolls when you do. Once airborne: 1 engage, 2 cover, 4 rejoin.',
  playerSpawn: { onRunway: true },
  // Staggered element takeoff: 120 m back, right half of the runway.
  wingmen: [{ aircraftId: 'player_match', offsetM: { forward: -120, right: 15 }, onRunway: true }],
  phases: [
    {
      id: 'scramble',
      name: 'Scramble',
      message: 'Scramble, scramble. Flight of two, cleared immediate takeoff runway three six.',
      objectives: [{ id: 'bd_takeoff', description: 'Get airborne', type: 'takeoff' }],
    },
    {
      id: 'wave1',
      name: 'Wave 1',
      message: 'First wave: two MiG-29s from the north, forty kilometres. Engage, and send your wingman in.',
      anchor: 'world',
      enemies: [
        { aircraftId: 'mig29', behavior: 'BVR_ENGAGE', offsetM: { forward: 45000, right: -PAIR_SPLIT_M }, headOn: true },
        { aircraftId: 'mig29', behavior: 'BVR_ENGAGE', offsetM: { forward: 45000, right: PAIR_SPLIT_M }, headOn: true },
      ],
      objectives: [{ id: 'bd_w1', description: 'Destroy wave 1 (2× MiG-29)', type: 'destroy_enemies', targetCount: 2 }],
      delaySec: 20,
    },
    {
      id: 'wave2',
      name: 'Wave 2',
      message: 'Second wave launching. Two Su-27s, north, high and fast.',
      anchor: 'world',
      enemies: [
        { aircraftId: 'su27', behavior: 'BVR_ENGAGE', offsetM: { forward: 50000, right: -PAIR_SPLIT_M, up: -2000 }, headOn: true, speedMS: 260 },
        { aircraftId: 'su27', behavior: 'BVR_ENGAGE', offsetM: { forward: 50000, right: PAIR_SPLIT_M, up: -2000 }, headOn: true, speedMS: 260 },
      ],
      objectives: [{ id: 'bd_w2', description: 'Destroy wave 2 (2× Su-27)', type: 'destroy_enemies', targetCount: 2 }],
      delaySec: 15,
    },
    {
      id: 'wave3',
      name: 'Wave 3',
      message: 'Final wave. Su-57 pair, low observable. Watch the AWACS calls, your radar will be late.',
      anchor: 'world',
      enemies: [
        { aircraftId: 'su57', behavior: 'BVR_ENGAGE', offsetM: { forward: 45000, right: -3000 }, headOn: true },
        { aircraftId: 'su57', behavior: 'BVR_ENGAGE', offsetM: { forward: 45000, right: 3000 }, headOn: true },
      ],
      objectives: [{ id: 'bd_w3', description: 'Destroy wave 3 (2× Su-57)', type: 'destroy_enemies', targetCount: 2 }],
      delaySec: 15,
    },
    {
      id: 'recover',
      name: 'Recovery',
      message: 'Raid defeated. Recover at the field, runway three six.',
      objectives: [
        { id: 'bd_rtb', description: 'Return to base', type: 'reach_waypoint', waypoint: BASE_WAYPOINT },
        { id: 'bd_land', description: 'Land on the runway (gear intact)', type: 'land' },
      ],
    },
  ],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DUSK',
  weather: 'CLEAR',
  multiplayer: 'coop',
})

export const IRON_HAND: ScenarioDescriptor = chainedMission({
  id: 'iron_hand',
  name: 'Iron Hand',
  description: 'Kill two SA-10 sites to open a corridor, strike the armour behind them, get out.',
  briefing:
    'Two SA-10 batteries cover an armoured column 30 km north-west. Nothing else goes in ' +
    'until they are dead. Fly to the push point, take out both SAM sites, then hit the ' +
    'column behind them. A MiG-29 pair is on alert and will come for you after the ' +
    'strike. SA-10s shoot from 50 km: use terrain, notch their missiles and keep your ' +
    'flares ready. Bring AGM-65s.',
  playerSpawn: { positionNED: [0, 0, -4000], velocityNED: [230, 0, 0] },
  wingmen: [],
  phases: [
    {
      id: 'push',
      name: 'Push',
      message: 'Iron Hand, proceed to the push point, bearing three three zero, fifteen kilometres.',
      objectives: [{
        id: 'ih_push', description: 'Fly to the push point', type: 'reach_waypoint',
        waypoint: { north: 13000, east: -7500, label: 'PUSH' },
      }],
    },
    {
      id: 'sead',
      name: 'SEAD',
      message: 'Two SA-10s up and searching, north-west. Kill both sites.',
      anchor: 'world',
      groundTargets: [
        { targetId: 'sa10', offsetM: { forward: 30000, right: -14000 } },
        { targetId: 'sa10', offsetM: { forward: 34600, right: -9100 } },
      ],
      objectives: [{ id: 'ih_sams', description: 'Destroy both SA-10 sites', type: 'destroy_ground', targetCount: 2 }],
      delaySec: 2,
    },
    {
      id: 'strike',
      name: 'Strike',
      message: 'Corridor open. Armoured column moving out behind the SAM line. Hit them.',
      anchor: 'world',
      groundTargets: [
        { targetId: 't90', offsetM: { forward: 37600, right: -13000 } },
        { targetId: 't90', offsetM: { forward: 37850, right: -12700 } },
        { targetId: 't90', offsetM: { forward: 38100, right: -12400 } },
        { targetId: 'shelter', offsetM: { forward: 39500, right: -11500 } },
      ],
      objectives: [
        { id: 'ih_column', description: 'Destroy 3 targets in the column', type: 'destroy_ground', targetCount: 3 },
      ],
      delaySec: 5,
    },
    {
      id: 'alert',
      name: 'Alert Fighters',
      message: 'MiG-29 alert pair launched, headed your way. Deal with them.',
      enemies: [
        { aircraftId: 'mig29', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: -PAIR_SPLIT_M }, headOn: true },
        { aircraftId: 'mig29', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: PAIR_SPLIT_M }, headOn: true },
      ],
      objectives: [{ id: 'ih_migs', description: 'Destroy the MiG-29 pair', type: 'destroy_enemies', targetCount: 2 }],
      delaySec: 8,
    },
    {
      id: 'egress',
      name: 'Egress',
      message: 'Clear of threats. Return to base.',
      objectives: [{ id: 'ih_rtb', description: 'Return to base', type: 'reach_waypoint', waypoint: BASE_WAYPOINT }],
    },
  ],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DAWN',
  weather: 'CLEAR',
  multiplayer: 'coop',
})

/**
 * Phase 7 battlefield demo: an armoured column and its supply trucks under a
 * layered air defence, with a second cluster covering the egress. Built for
 * the A-10C but flyable in any jet with air-to-ground stores.
 */
export const VALLEY_SHIELD: ScenarioDescriptor = chainedMission({
  id: 'valley_shield',
  name: 'Valley Shield',
  description: 'Fly low through a layered air defence and break up an armoured column.',
  briefing:
    'An armoured column is halted in a valley 18 km north, with its supply trucks behind it. ' +
    'An SA-8 and a pair of Shilka guns cover the column; MANPADS teams sit on the approaches; ' +
    'an SA-15 covers the high ground to the east. Stay low and use the ridges: the guns and ' +
    'the SAMs need to see you to shoot. Kill the air defences you have to, then at least ' +
    'five vehicles in the column. Flares for the shoulder-launched missiles, chaff for the ' +
    'SA-8 and SA-15. Bring Mavericks and bombs.',
  playerSpawn: { positionNED: [0, 0, -2500], velocityNED: [170, 0, 0] },
  wingmen: [],
  phases: [
    {
      id: 'ingress',
      name: 'Ingress',
      message: 'Shield, proceed north to the IP, ten kilometres. Expect guns and shoulder-launched missiles past the IP.',
      objectives: [{
        id: 'vs_ip', description: 'Fly to the IP', type: 'reach_waypoint',
        waypoint: { north: 10000, east: 0, label: 'IP' },
      }],
    },
    {
      id: 'attack',
      name: 'Attack',
      message: 'Column in sight of the observers, eight kilometres north of the IP. Cleared to engage.',
      anchor: 'world',
      groundTargets: [
        ...column({ forward: 18000, right: -200 }, 180, ['t90', 't90', 'bmp2', 't90', 'bmp2', 'bmp2'], 'column', 45),
        ...column({ forward: 18500, right: 150 }, 180, ['ural', 'ural', 'ural', 'ural'], 'supply', 30),
        ...layeredDefence({ forward: 17200, right: 0 }, { group: 'shield_south', sam: 'sa8', facingDeg: 180 }),
        ...layeredDefence({ forward: 19500, right: 3500 }, { group: 'shield_east', sam: 'sa15', aaa: 1, towedAaa: 0, manpads: 1, facingDeg: 225 }),
      ],
      objectives: [
        { id: 'vs_column', description: 'Destroy 5 vehicles', type: 'destroy_ground', targetCount: 5 },
      ],
      delaySec: 2,
    },
    {
      id: 'egress',
      name: 'Egress',
      message: 'Good effect. Egress south, stay low, and return to base.',
      objectives: [{ id: 'vs_rtb', description: 'Return to base', type: 'reach_waypoint', waypoint: BASE_WAYPOINT }],
    },
  ],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DAY',
  weather: 'CLEAR',
  multiplayer: 'coop',
})

/** A CAS mission from the catalog (`cas/CasCatalog`) as a solo card. */
function casScenario(mission: CasMission): ScenarioDescriptor {
  const hasFriendlies = mission.tasks.some(task => task.roster.some(u => u.role === 'FRIENDLY'))
  return chainedMission({
    id: mission.id,
    name: mission.name,
    description: mission.description,
    briefing: `${mission.situation} ${mission.threats}`,
    playerSpawn: mission.starts.air,
    wingmen: [],
    phases: mission.phases,
    brief: mission.tasks[0]!.brief,
    cas: mission,
    loseConditions: ['player_killed', 'player_ejected', ...(hasFriendlies ? ['fratricide' as const] : [])],
    timeOfDay: mission.timeOfDay,
    weather: mission.weather,
    multiplayer: 'coop',
  })
}

export const OPEN_FIELD: ScenarioDescriptor = casScenario(OPEN_FIELD_CAS)
export const TIMBER_EDGE: ScenarioDescriptor = casScenario(TIMBER_EDGE_CAS)
export const DEPOT_RIDGE: ScenarioDescriptor = casScenario(DEPOT_RIDGE_CAS)

export const BARRIER_CAP: ScenarioDescriptor = chainedMission({
  id: 'barrier_cap',
  name: 'Barrier CAP',
  description: 'Long patrol with a wingman: two CAP stations, two fights, then land at home.',
  briefing:
    'Patrol two CAP stations along the northern border with your wingman. Each station ' +
    'draws a probe: MiG-29s at the west station, then a Su-35 pair with a Su-57 lead at ' +
    'the east one. Use wingman commands to split the fight. When the border is quiet, ' +
    'recover and land at the field. This is the longest sortie: watch your fuel.',
  playerSpawn: { positionNED: [0, 0, -6000], velocityNED: [230, 0, 0] },
  wingmen: [{ aircraftId: 'player_match', offsetM: { forward: -80, right: -200 } }],
  phases: [
    {
      id: 'west',
      name: 'CAP West',
      message: 'Barrier flight, proceed to CAP West, bearing three two zero.',
      objectives: [{
        id: 'bc_west', description: 'Reach CAP West', type: 'reach_waypoint',
        waypoint: { north: 25000, east: -20000, label: 'CAP-W' },
      }],
    },
    {
      id: 'probe1',
      name: 'Probe',
      message: 'Two MiG-29s probing the border, north of CAP West. Commit.',
      enemies: [
        { aircraftId: 'mig29', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: -PAIR_SPLIT_M }, headOn: true },
        { aircraftId: 'mig29', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: PAIR_SPLIT_M }, headOn: true },
      ],
      objectives: [{ id: 'bc_probe1', description: 'Destroy both MiG-29s', type: 'destroy_enemies', targetCount: 2 }],
      delaySec: 10,
    },
    {
      id: 'east',
      name: 'CAP East',
      message: 'West is quiet. Reposition to CAP East, bearing zero six zero.',
      objectives: [{
        id: 'bc_east', description: 'Reach CAP East', type: 'reach_waypoint',
        waypoint: { north: 30000, east: 15000, label: 'CAP-E' },
      }],
    },
    {
      id: 'probe2',
      name: 'Main Push',
      message: 'Three contacts inbound on CAP East. Su-57 lead with two Su-35s. This is the real push.',
      enemies: [
        { aircraftId: 'su57', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M + 4000, right: 0 }, headOn: true },
        { aircraftId: 'su35', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: -2500 }, headOn: true },
        { aircraftId: 'su35', behavior: 'BVR_ENGAGE', offsetM: { forward: BVR_SPAWN_RANGE_M, right: 2500 }, headOn: true },
      ],
      objectives: [
        { id: 'bc_push', description: 'Destroy all three bandits', type: 'all_enemies_destroyed' },
      ],
      delaySec: 12,
    },
    {
      id: 'recover',
      name: 'Recovery',
      message: 'Border secure. Barrier flight, return to base and land.',
      objectives: [
        { id: 'bc_rtb', description: 'Return to base', type: 'reach_waypoint', waypoint: BASE_WAYPOINT },
        { id: 'bc_land', description: 'Land on the runway (gear intact)', type: 'land' },
      ],
    },
  ],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DAY',
  weather: 'CLEAR',
  multiplayer: 'coop',
})

/** Too slow to catch it, the A-10C and the 737 stay at home. */
export const UNKNOWN_CONTACT: ScenarioDescriptor = chainedMission({
  id: 'unknown_contact',
  name: 'Scramble: Unknown Contact',
  description: 'Cold start. Intercept a silent aircraft, try to make contact, and shoot it down if it will not answer.',
  briefing:
    'An aircraft with no flight plan and no radio is circling off the coast to the north-east. Start up, ' +
    'taxi to RWY 36 and get airborne. Weapons are locked until you are cleared to fire. Fly alongside, ' +
    'within 500 m, and try three times to get an answer: hold still for the radio call, rock your wings, then ' +
    'drop flares. If it runs, chase it down. Then come home and land. The HUD shows its bearing and range. ' +
    'Bring heat-seeking missiles: the chase starts close.',
  playerSpawn: { inShelter: true },
  coldStart: true,
  aircraftIds: ['f22', 'f35a', 'f16c', 'f15c', 'fa18c', 'fa18e', 'mig29', 'su57', 'su27', 'su35'],
  wingmen: [],
  phases: [
    {
      id: 'scramble', name: 'Scramble', weaponsHold: true,
      message: 'Scramble, scramble. Unknown aircraft north-east. Start engines and taxi to runway three six.',
      objectives: [{ id: 'uc_takeoff', description: 'Start up, taxi out and take off', type: 'takeoff' }],
    },
    {
      id: 'intercept', name: 'Intercept', unknown: 'LOITER', weaponsHold: true,
      message: 'Airborne. Unknown is sixty kilometres north-east at eighteen thousand feet. Close in and identify. Weapons hold.',
      objectives: [{ id: 'uc_intercept', description: 'Get the unknown aircraft in sight', type: 'intercept' }],
      delaySec: 6,
    },
    {
      id: 'hail', name: 'Radio Call', unknown: 'LOITER', weaponsHold: true,
      message: 'You have it in sight. Move alongside and hold while we call it on the emergency frequency.',
      objectives: [{ id: 'uc_hail', description: 'Hold alongside for the radio call', type: 'hail' }],
      delaySec: 3,
    },
    {
      id: 'signal', name: 'Visual Signal', unknown: 'LOITER', weaponsHold: true,
      message: 'No answer on any frequency. Stay alongside and rock your wings.',
      objectives: [{ id: 'uc_rock', description: 'Rock your wings alongside', type: 'wing_rock' }],
      delaySec: 8,
    },
    {
      id: 'warning', name: 'Final Warning', unknown: 'LOITER', weaponsHold: true,
      message: 'Still no response. Last attempt: drop flares where it can see them.',
      objectives: [{ id: 'uc_flares', description: 'Drop flares alongside', type: 'signal_flares' }],
      delaySec: 8,
    },
    {
      id: 'engage', name: 'Shoot Down', unknown: 'RUN',
      message: 'It is running. All contact attempts have failed. You are cleared to fire. Shoot it down.',
      objectives: [{ id: 'uc_shoot', description: 'Shoot down the unknown aircraft', type: 'destroy_enemies', targetCount: 1 }],
      delaySec: 12,
    },
    {
      id: 'recover', name: 'Recovery',
      message: 'Target destroyed. Return to base and land. Runway three six.',
      objectives: [
        { id: 'uc_rtb', description: 'Return to base', type: 'reach_waypoint', waypoint: BASE_WAYPOINT },
        { id: 'uc_land', description: 'Land on the runway (gear intact)', type: 'land' },
      ],
    },
  ],
  loseConditions: ['player_killed', 'player_ejected', 'time_limit'],
  timeLimitSec: 2700,
  timeOfDay: 'DAWN',
  weather: 'CLEAR',
  multiplayer: 'coop',
})

/**
 * The multiplayer scenario. No AI, no objectives — the mission is the other
 * players, so there is nothing to complete and no win condition. Everything
 * that makes a session end (respawn, scoring) is driven by the LAN layer.
 *
 * Every other scenario spawns AI on all clients independently, with no
 * replication, so each player fights their own private copy of the same
 * bandits. This one is what a LAN dogfight should select.
 */
export const DOGFIGHT: ScenarioDescriptor = {
  id: 'dogfight', multiplayerOnly: true,
  name: 'Dogfight (Multiplayer)',
  description: 'Players only — team deathmatch or free-for-all, no AI.',
  briefing:
    'Every contact is a real player — no AI bandits and no objectives. In team ' +
    'deathmatch the two sides start 30 km apart, facing each other; in free-for-all ' +
    'everyone starts on a ring facing the middle and every other pilot is hostile. ' +
    'You respawn a few seconds after being shot down, and the match ends on the ' +
    'score or time limit. Hold N for the scoreboard.',
  playerSpawn: {
    positionNED: [0, 0, -5000],
    velocityNED: [250, 0, 0],
  },
  enemies: [],
  wingmen: [],
  groundTargets: [],
  objectives: [],
  winConditions: [],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DAY',
  weather: 'CLEAR',
  multiplayer: 'versus',
}

export const LEARN: ScenarioDescriptor = chainedMission({
  id: 'learn', name: 'Learn to Fly', multiplayer: 'none', wingmen: [],
  description: 'Bank through two gates, hold altitude and return to runway 36.',
  briefing: 'Start south of the field at 1,800 ft. Steer for the green waypoint diamonds, then slow down and land heading north. Esc opens the controls.',
  playerSpawn: { positionNED: [-18500, 0, -550], velocityNED: [155, 0, 0] },
  weather: 'CLEAR', timeOfDay: 'DAY', loseConditions: ['player_killed', 'player_ejected'],
  phases: [
    { id: 'bank', name: 'Bank right', message: 'Follow the first ring. Level your wings as it centers.',
      objectives: [{ id: 'first', type: 'reach_waypoint', description: 'Pass gate one',
        waypoint: { north: -13800, east: 700, radiusM: 420, altitudeM: 550, label: '01' } }] },
    { id: 'level', name: 'Return left', message: 'Steer back to the second ring. Keep the altitude tape near 1,800 feet.',
      objectives: [{ id: 'second', type: 'reach_waypoint', description: 'Pass gate two at 1800 ft',
        waypoint: { north: -9200, east: 0, radiusM: 350, altitudeM: 550, label: '02' } }] },
    { id: 'recover', name: 'Landing', message: 'Runway three six straight ahead. Lower gear and flaps, then slow to a stop.',
      objectives: [{ id: 'stop', type: 'land', description: 'Land on runway 36 and slow down' }] },
  ],
})

export const CROSSWIND: ScenarioDescriptor = {
  ...TRAFFIC_PATTERN, id: 'crosswind', name: 'Crosswind Practice',
  description: 'Repeat the same short final with adjustable gusts from the west.',
  briefing: 'Runway 36, gear down and landing flaps set. Watch the windsock and correct drift. Set gust strength below before each attempt.',
  playerSpawn: { positionNED: [-5400, 0, -218], velocityNED: [85, 0, 4.4] },
  objectives: [{ id: 'land', description: 'Land on the centerline', type: 'land' }],
}

const deckPoint = (along: number, off = 0) => {
  const p = onLine(LANDING_AREA, along, off)
  return { north: CARRIER.north + p.fwd, east: CARRIER.east + p.right }
}

export const CARRIER_QUAL: ScenarioDescriptor = chainedMission({
  id: 'carrier_qual', name: 'Carrier Qualification', multiplayer: 'coop', wingmen: [],
  aircraftIds: ['fa18c', 'fa18e'],
  description: 'Catapult off a carrier, fly the circuit and catch a wire. F/A-18C or F/A-18E.',
  briefing:
    'You start on the deck near catapult 1. Line up behind a free catapult, lower the launch bar and roll slowly forward until the crew hook you up, set full ' +
    'throttle and fire. Fly the left-hand circuit with the hook down. On final, keep the amber ball level with the green ' +
    'lights and fly onto the deck without a flare. Go to full power as you touch: if you miss every wire, go around. ' +
    'Prompts on the HUD name the keys.',
  playerSpawn: { onCarrier: true },
  weather: 'CLEAR', timeOfDay: 'DAY', loseConditions: ['player_killed', 'player_ejected'],
  phases: [
    { id: 'launch', name: 'Launch', message: 'Launch bar down, roll onto the catapult, full throttle, then fire.',
      objectives: [{ id: 'cq_launch', type: 'takeoff', description: 'Launch from the catapult' }] },
    { id: 'upwind', name: 'Upwind', message: 'Good launch. Gear and flaps up, climb to 1,200 feet, then turn left.',
      objectives: [{ id: 'cq_upwind', type: 'reach_waypoint', description: 'Climb out ahead of the ship',
        waypoint: { ...deckPoint(5000, -900), radiusM: 1200, label: 'TURN' } }] },
    { id: 'downwind', name: 'Downwind', message: 'Fly south past the ship at 1,200 feet. Slow down, then gear, flaps and hook down.',
      objectives: [{ id: 'cq_downwind', type: 'reach_waypoint', description: 'Pass the ship on its left side',
        waypoint: { ...deckPoint(-1500, -3200), radiusM: 1100, label: 'ABEAM' } }] },
    { id: 'final', name: 'Final', message: 'Turn left onto final, about five kilometres behind the ship.',
      objectives: [{ id: 'cq_final', type: 'reach_waypoint', description: 'Line up behind the ship',
        waypoint: { ...deckPoint(-5000), radiusM: 900, label: 'FINAL' } }] },
    { id: 'trap', name: 'Trap', message: 'Call the ball. Hold the glide path to the deck, no flare, full power at touchdown.',
      objectives: [{ id: 'cq_trap', type: 'land', description: 'Catch a wire and stop on the deck' }] },
  ],
})

export const FRONT: ScenarioDescriptor = {
  ...FREE_FLIGHT, id: 'front', name: 'Weather Crossing', multiplayer: 'none',
  description: 'Fly north from clear skies into a moving cloud bank.',
  briefing: 'Forecast: clear at base, scattered after 5 km, broken near 11 km. Visibility falls to 25 km as southwesterly wind strengthens.',
  playerSpawn: { positionNED: [0, 0, -1800], velocityNED: [200, 0, 0] },
  objectives: [{ id: 'front', description: 'Cross the weather front', type: 'reach_waypoint',
    waypoint: { north: 16000, east: 0, radiusM: 2500, label: 'FRONT' } }],
  winConditions: ['primary_objectives_complete'], weather: 'CLEAR',
}

export const RELAY: ScenarioDescriptor = {
  ...FREE_FLIGHT, id: 'formation', multiplayerOnly: true, name: 'Formation Relay', multiplayer: 'coop',
  description: 'A two-pilot course through six gates. Host leads first.',
  briefing: 'Two pilots. Keep 100-900 m apart. Both cross each ring, exchange lead after gate 3. Clear south, broken cloud and increasing wind north.',
  playerSpawn: { positionNED: [-9000, 0, -1150], velocityNED: [170, 0, 0] },
  weather: 'CLEAR', timeOfDay: 'DAY',
}

/** Where the development tasking starts: south of the IP, heading north. */
const BRIEF_DEV_SPAWN: [number, number, number] = [-6000, 1500, -1500]

/**
 * A parked unit at a tasking's map point. The player starts heading north, so
 * `forward` is north and `right` is east of the start.
 */
function briefUnit(targetId: string, point: MapPoint, dNorth: number, dEast: number) {
  return {
    targetId,
    offsetM: {
      forward: point.north + dNorth - BRIEF_DEV_SPAWN[0],
      right: point.east + dEast - BRIEF_DEV_SPAWN[1],
    },
    headingDeg: 90,
  }
}

/** Phase 8's brief on four parked trucks. A test fixture: it is not in the catalog. */
export const CAS_BRIEF_DEV: ScenarioDescriptor = {
  id: 'cas_brief_dev',
  name: 'CAS Brief (Development)',
  description: 'Hear a JTAC 9-line for four parked trucks. No threats and no objectives.',
  briefing:
    'Axe 21 reads you a nine-line as you fly north toward IP Copper. Say Again repeats ' +
    'it from line 1, and the kneeboard card shows it in writing; both keys are on the HUD. The Insert map ' +
    'shows the tasking, and the IP and target are your steerpoints. You can manoeuvre and ' +
    'release weapons at any time: the brief never waits for you and you never wait for it.',
  playerSpawn: {
    positionNED: BRIEF_DEV_SPAWN,
    velocityNED: [150, 0, 0],
  },
  enemies: [],
  wingmen: [],
  groundTargets: [
    ...[[0, -30], [0, -10], [0, 10], [0, 30]].map(([n, e]) => ({
      ...briefUnit('ural', DEV_TASKING.target, n!, e!),
      group: 'brief_target',
    })),
    ...[-15, 15].map(e => ({
      ...briefUnit('bmp2', DEV_TASKING.friendlies, 0, e),
      team: 'BLUE' as const,
      group: 'brief_friendly',
    })),
  ],
  objectives: [],
  winConditions: [],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DAY',
  weather: 'CLEAR',
  multiplayer: 'none',
  brief: DEV_TASKING,
}

export const SCENARIO_CATALOG: ScenarioDescriptor[] = [
  LEARN, CROSSWIND, CARRIER_QUAL, FRONT, RELAY,
  TRAFFIC_PATTERN,
  RAMP_START,
  FREE_FLIGHT,
  DOGFIGHT,
  GROUND_WAR,
  HEAD_ON_BVR,
  CAP_WITH_WINGMAN,
  STRIKE_PACKAGE,
  DEEP_STRIKE,
  IRON_HAND,
  VALLEY_SHIELD,
  SEA_LANE,
  BASE_DEFENSE,
  BARRIER_CAP,
  UNKNOWN_CONTACT,
  OPEN_FIELD,
  TIMBER_EDGE,
  DEPOT_RIDGE,
]

export function getScenarioById(id: string): ScenarioDescriptor | null {
  return SCENARIO_CATALOG.find(s => s.id === id) ?? null
}

export const SOLO_SCENARIOS = SCENARIO_CATALOG.filter(s => !s.multiplayerOnly)

/** Scenarios the multiplayer lobby offers. */
export const MULTIPLAYER_SCENARIOS: readonly ScenarioDescriptor[] =
  SCENARIO_CATALOG.filter(s => s.multiplayer !== 'none')

/**
 * The scenario a session flies. Falls back to Dogfight for an unknown id or a
 * single-player-only one, which an older host build could still have chosen.
 */
export function getMultiplayerScenario(id: string | undefined): ScenarioDescriptor {
  const found = id ? getScenarioById(id) : null
  return found && found.multiplayer !== 'none' ? found : DOGFIGHT
}

export const DEFAULT_SCENARIO = HEAD_ON_BVR

// ── Jet-aware wording ─────────────────────────────────────────────────────────
//
// The mission objects above are shared, read-only data, written for a jet with a
// search radar. A jet without one (the A-10C) reads the same missions through
// the functions below, which choose the wording when the text is shown and
// never edit the originals: the same mission replayed in another jet still
// shows its first-hand text.

/** Small label on the jet-select menu beside a radar-less jet, for a mission whose text assumes radar. */
export const NO_RADAR_NOTE = 'No onboard radar'

/** Caption shown once per press of the radar-mode key in a jet with no radar. */
export const NO_RADAR_KEY_MESSAGE = 'NO ONBOARD RADAR'

// The capability check lives with the aircraft data; re-exported for the mission-text callers.
export { hasOnboardRadar }

const RADAR_WORD = /\bradar\b/i

/**
 * Radar-free wording for the phrases the missions use. Each rule swaps only the
 * part of the line that tells the pilot to use a radar and leaves the rest of
 * the line, and any hint in it, as written. Spotter (AWACS) mentions are kept
 * where the original has them and are never added where it does not.
 *
 * The test suite checks that no mission text still says "radar" after these
 * rules run, so new radar wording in a mission fails there until a rule covers it.
 */
const RADARLESS_PHRASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/win the radar fight before the merge/g, 'watch the RWR and win the fight before the merge'],
  [
    /You will see them long before they can shoot: work the radar, take the first shot,/g,
    'They can shoot before you can see them: watch the RWR for their search sets, take the first shot you can,',
  ],
  [/before your own radar picks them up/g, 'before you can see them'],
  [/AWACS will see before your radar does/g, 'AWACS will call out long before you can see them'],
  [/, your radar will be late\./g, ', you will not see them until they are close.'],
]

function radarFree(text: string): string {
  return RADARLESS_PHRASES.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text)
}

/** A phase's radio call as it reads for this jet. */
export function phaseMessageFor(phase: Pick<MissionPhase, 'message'>, spec: Pick<AircraftSpec, 'sensors'>): string {
  return hasOnboardRadar(spec) ? phase.message : radarFree(phase.message)
}

/** Whether any of the mission's own text (menu line, intro, radio calls) refers to radar. */
export function scenarioMentionsRadar(scenario: ScenarioDescriptor): boolean {
  return RADAR_WORD.test(scenario.description) ||
    RADAR_WORD.test(scenario.briefing) ||
    (scenario.phases ?? []).some(p => RADAR_WORD.test(p.message))
}

/**
 * The note to show beside a jet on the jet-select menu for the chosen mission:
 * set only when the jet has no radar and the mission's text refers to one.
 */
export function menuRadarNote(scenario: ScenarioDescriptor, spec: Pick<AircraftSpec, 'sensors'>): string | null {
  return !hasOnboardRadar(spec) && scenarioMentionsRadar(scenario) ? NO_RADAR_NOTE : null
}

/** Ramp Start's words for an aircraft too wide for the shelter. */
const APRON_START = {
  description: 'Start on the main apron — taxi out, take off, fly the circuit, land.',
  briefing:
    'You are parked on stand 1 of the main apron: you do not fit in a shelter. Steer with ' +
    'the rudder pedals (Q/E) and hold the brakes as you need them. Follow the yellow line ' +
    'west to the taxi lane, turn north to the link, then west onto the parallel taxiway A ' +
    'and south to the A1 connector. Stop at the red stop bar, line up on RWY 36 and take ' +
    'off. Fly a left-hand circuit and land back on the runway. The PAPI left of the runway ' +
    'shows two white and two red on a 3° glide path.',
}

/**
 * The mission as this jet's pilot reads it. A jet with radar that fits
 * the shelter gets the very same object back. A radar-less jet gets revised text, and selected A-10C sorties
 * include a fighter escort. The authored mission can be used again by other jets.
 */
export function scenarioForAircraft(scenario: ScenarioDescriptor, spec: Pick<AircraftSpec, 'sensors'> & Partial<Pick<AircraftSpec, 'id' | 'mass'>>): ScenarioDescriptor {
  if (scenario.playerSpawn.inShelter && spec.mass && !fitsShelter(spec.mass.wingspanM)) return { ...scenario, ...APRON_START }
  if (hasOnboardRadar(spec) || !scenarioMentionsRadar(scenario)) return scenario
  const escort = spec.id === 'a10c' && [HEAD_ON_BVR.id, CAP_WITH_WINGMAN.id, BASE_DEFENSE.id].includes(scenario.id)
  const briefing = radarFree(scenario.briefing)
  const escortNote = ' An F-15C escort joins your flight. Use the wingman commands to give it orders.'
  return {
    ...scenario,
    ...(escort ? {
      wingmen: [...scenario.wingmen, {
        aircraftId: 'f15c',
        offsetM: scenario.playerSpawn.onRunway ? { forward: -240, right: -15 } : { forward: -120, right: 200 },
        onRunway: scenario.playerSpawn.onRunway,
      }],
    } : {}),
    description: radarFree(scenario.description),
    briefing: escort ? briefing.replace(' Wingmen: none.', '') + escortNote : briefing,
    ...(scenario.phases ? { phases: scenario.phases.map(p => {
      const message = radarFree(p.message)
      return { ...p, message: escort ? message.replace('Flight of two,', 'Flight of three,') : message }
    }) } : {}),
  }
}
