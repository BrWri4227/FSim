/**
 * Where the pilots of a co-op mission start, and where they come back. A flight
 * of friends shares one runway, and a pilot who was shot down or came late joins
 * the leg the others are flying. Pure: no three.js, no clocks.
 */
import { liftSpawnClearOfTerrain } from '../ai/TerrainAvoidance'
import { getRunwaySpawnNED, getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { ScenarioDescriptor } from '../types/mission'
import { LOOP_CENTRE_NE } from '../ai/behaviors/Unknown'
import { fitsShelter, parkingSpots, type ParkingSpot } from '../scene/airbase/AirbaseLayout'
import { groundPlacements } from './groundPlacement'
import { lateralOffset, levelPose, SLOT_STACK_M, type SpawnPose } from './multiplayerSpawn'

type Vec3 = [number, number, number]

const RUNWAY_PLACES = 16
const RUNWAY_STEP_M = 80
const RUNWAY_SIDE_M = 15
const RUNWAY_CLEAR_M = 40

/** How far short of the last waypoint a leg is joined. */
const BEHIND_WAYPOINT_M = 10_000
/** Under the radar of what the leg is out to destroy. */
const ATTACK_AGL_M = 600
const CRUISE_ALT_M = 3000
/** Straight ahead this far, a low start clears the highest ground by this much. */
const LOOK_AHEAD_M = 2500
const RIDGE_CLEAR_M = 150
/** A pilot further ahead of the fight than this has left it. */
const FIGHT_AHEAD_M = 40_000

/** A place on the runway: metres ahead of the solo start, and east of the centreline. */
export function runwayPlace(slot: number): { forwardM: number; rightM: number } {
  return { forwardM: slot * RUNWAY_STEP_M, rightM: slot % 2 === 0 ? -RUNWAY_SIDE_M : RUNWAY_SIDE_M }
}

/** The pilot's own place, or the first one after it with nobody on it. */
export function freeRunwayPlace(slot: number, others: readonly (readonly [number, number, number])[]): number {
  const [north, east] = getRunwaySpawnNED().positionNED
  for (let i = 0; i < RUNWAY_PLACES; i++) {
    const index = (slot + i) % RUNWAY_PLACES
    const { forwardM, rightM } = runwayPlace(index)
    if (!others.some(([n, e]) => Math.hypot(n - north - forwardM, e - east - rightM) < RUNWAY_CLEAR_M)) return index
  }
  return slot % RUNWAY_PLACES
}

/** The pilot's own shelter or stand, or the first one after it that is free and wide enough. */
export function freeParkingSpot(
  slot: number, wingspanM: number, others: readonly (readonly [number, number, number])[],
): ParkingSpot {
  const spots = parkingSpots().filter(s => fitsShelter(wingspanM) || s.name.startsWith('Stand'))
  for (let i = 0; i < spots.length; i++) {
    const spot = spots[(slot + i) % spots.length]!
    if (!others.some(([n, e]) => Math.hypot(n - spot.n, e - spot.e) < RUNWAY_CLEAR_M)) return spot
  }
  return spots[slot % spots.length]!
}

/** The middle of a phase's ground units, or null if it has none. */
function targetCentre(scenario: ScenarioDescriptor, phaseId: string | null): [number, number] | null {
  const targets = groundPlacements(scenario).filter(u => u.phaseId === phaseId)
  if (targets.length === 0) return null
  const mean = (axis: 0 | 1) => targets.reduce((sum, u) => sum + u.positionNED[axis], 0) / targets.length
  return [mean(0), mean(1)]
}

/**
 * What the bandits of a leg are laid out from: where the leg before left the
 * team, facing north like everyone who joins the leg. `team` is where the pilots
 * are: with one of them further north, the bandits still start ahead of him.
 */
export function fightOrigin(
  scenario: ScenarioDescriptor, leg: number, team: readonly Vec3[],
): { positionNED: Vec3; velocityNED: Vec3 } {
  const own = scenario.playerSpawn.positionNED
  let [n, e] = own ?? [0, 0]
  for (const { id, objectives } of scenario.phases?.slice(0, leg) ?? []) {
    const waypoint = objectives.find(o => o.type === 'reach_waypoint')?.waypoint
    ;[n, e] = waypoint ? [waypoint.north, waypoint.east] : targetCentre(scenario, id) ?? [n, e]
  }
  const ahead = Math.max(0, ...team.map(([north]) => north - n))
  return {
    positionNED: [n + Math.min(ahead, FIGHT_AHEAD_M), e, -Math.max(CRUISE_ALT_M, -(own?.[2] ?? 0))],
    velocityNED: [230, 0, 0],
  }
}

/**
 * In the air for this leg: on the way from the last waypoint, facing what comes next.
 * With an unknown aircraft about, on the way to that: `unknown` is where it was last seen.
 */
export function legStart(
  scenario: ScenarioDescriptor, leg: number, slot: number, speedMS: number, unknown?: Vec3 | null,
): SpawnPose {
  const phases = scenario.phases ?? []
  const waypointOf = (index: number) => phases[index]?.objectives.find(o => o.type === 'reach_waypoint')?.waypoint
  const [aboutN, aboutE] = unknown ?? LOOP_CENTRE_NE
  const about = phases[leg]?.unknown ? { north: aboutN, east: aboutE } : undefined
  const last = about ?? phases.slice(0, leg).map((_, i) => waypointOf(i)).filter(w => w !== undefined).at(-1)

  const own = scenario.playerSpawn.positionNED
  let [n, e] = own ?? [0, 0]
  if (last) {
    const fromBase = Math.hypot(last.north, last.east)
    const scale = fromBase > BEHIND_WAYPOINT_M ? 1 - BEHIND_WAYPOINT_M / fromBase : 0
    n = last.north * scale
    e = last.east * scale
  }

  const targets = targetCentre(scenario, phases[leg]?.id ?? null)
  const next = about ?? waypointOf(leg)
  const [toN, toE] = next ? [next.north, next.east] : targets ?? [n + 1, e]
  // On top of the waypoint there is no way to it.
  const heading = Math.hypot(toN - n, toE - e) < 1 ? 0 : Math.atan2(toE - e, toN - n)

  const side = lateralOffset(slot)
  const at: Vec3 = [n - Math.sin(heading) * side, e + Math.cos(heading) * side, 0]
  if (targets) {
    let ridgeM = -Infinity
    for (let ahead = 0; ahead <= LOOK_AHEAD_M; ahead += 100) {
      const groundM = getTerrainHeightAtNED([at[0] + Math.cos(heading) * ahead, at[1] + Math.sin(heading) * ahead, 0])
      ridgeM = Math.max(ridgeM, groundM)
    }
    at[2] = -Math.max(getTerrainHeightAtNED(at) + ATTACK_AGL_M, ridgeM + RIDGE_CLEAR_M)
  } else {
    at[2] = -(Math.max(CRUISE_ALT_M, -(own?.[2] ?? 0)) + slot * SLOT_STACK_M)
    liftSpawnClearOfTerrain(at)
  }
  return levelPose(at[0], at[1], at[2], heading, speedMS)
}
