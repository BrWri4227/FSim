/**
 * Where a co-op CAS pilot comes back after losing his jet: in the air near the
 * IP of the open tasking, facing its target, out of reach of the air defences.
 * Those of earlier taskings count too, and destroyed ones as well, so the point
 * does not depend on whose news came first. Pure: no three.js, no clocks.
 */
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { ScenarioDescriptor } from '../types/mission'
import type { CasRosterUnit, CasTask } from './cas/CasCatalog'
import { lateralOffset, levelPose, SLOT_STACK_M, type SpawnPose } from './multiplayerSpawn'

/** Kept beyond every defence's firing range. */
export const RESPAWN_MARGIN_M = 2000
const STEP_M = 100
/** Absorbs rounding, so that exactly the margin is enough. */
const EPSILON_M = 1e-6

export interface CasRespawnInput {
  task: CasTask
  /** The taskings already flown, whose defences may still stand. */
  earlierTasks: readonly CasTask[]
  /** 0-based position among the session's pilots. */
  slot: number
  /** The mission's start in the air, for its height and speed. */
  airStart: ScenarioDescriptor['playerSpawn']
  /** The fastest this jet starts in the air. */
  specSpeedMS: number
}

/** How far a unit can fire over the ground; 0 for one that cannot. */
function firingRangeM({ targetId }: CasRosterUnit): number {
  const { samEngagementRangeM = 0, aaa } = GROUND_TARGET_SPECS[targetId]!
  return Math.max(samEngagementRangeM, aaa?.maxEngageRangeM ?? 0)
}

export function casRespawn({ task, earlierTasks, slot, airStart, specSpeedMS }: CasRespawnInput): SpawnPose {
  const { ip, target } = task.brief
  const defences = [...earlierTasks, task].flatMap(t => t.roster)
    .map(unit => ({ at: unit.positionNED, reachM: firingRangeM(unit) }))
    .filter(({ reachM }) => reachM > 0)

  const inbound = Math.atan2(target.east - ip.east, target.north - ip.north)
  const side = lateralOffset(slot)
  // Right of track is (−sin h, cos h) in (N, E).
  let north = ip.north - Math.sin(inbound) * side
  let east = ip.east + Math.cos(inbound) * side
  while (defences.some(({ at, reachM }) =>
    Math.hypot(at[0] - north, at[1] - east) < reachM + RESPAWN_MARGIN_M - EPSILON_M)) {
    north -= Math.cos(inbound) * STEP_M
    east -= Math.sin(inbound) * STEP_M
  }

  const [startN, startE, startD] = airStart.positionNED!
  const heightM = -startD - getTerrainHeightAtNED([startN, startE, 0])
  const altM = Math.max(-startD, getTerrainHeightAtNED([north, east, 0]) + heightM) + slot * SLOT_STACK_M
  const heading = Math.atan2(target.east - east, target.north - north)
  return levelPose(north, east, -altM, heading, Math.min(Math.hypot(...airStart.velocityNED!), specSpeedMS))
}
