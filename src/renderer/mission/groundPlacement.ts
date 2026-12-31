import { groundUnitId, MAIN_GROUND_GROUP } from '../battlefield/groundIds'
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { Vec3 } from '../types/common'
import type { GroundTeam } from '../types/groundTarget'
import type { GroundSpawnRole, MissionPhase, ScenarioDescriptor, ScenarioGroundSpawn } from '../types/mission'
import { RAD2DEG } from '../utils/MathUtils'

export interface GroundPlacement {
  id: string
  unitType: string
  team: GroundTeam
  groupId: string | null
  positionNED: Vec3
  headingDeg: number
  phaseId: string | null
  /** Only for units that have one, as in a CAS mission. */
  role?: GroundSpawnRole
}

/** The airbase, facing north: the frame a `world`-anchored phase is laid out in. */
export const WORLD_ORIGIN: Vec3 = [0, 0, -5000]
export const WORLD_HEADING: Vec3 = [250, 0, 0]

/** Resolve every authored ground unit in a fixed scenario frame for all peers. */
export function groundPlacements(scenario: ScenarioDescriptor): GroundPlacement[] {
  const placements: GroundPlacement[] = []

  function append(spawns: readonly ScenarioGroundSpawn[], phaseId: string | null, anchor?: MissionPhase['anchor']): void {
    const world = anchor === 'world'
    const [north, east] = world ? WORLD_ORIGIN : scenario.playerSpawn.positionNED ?? [0, 0, 0]
    const [vn, ve] = world ? WORLD_HEADING : scenario.playerSpawn.velocityNED ?? [0, 0, 0]
    const speed = Math.hypot(vn, ve)
    const forwardN = speed > 0 ? vn / speed : 1
    const forwardE = speed > 0 ? ve / speed : 0
    const headingDeg = Math.atan2(forwardE, forwardN) * RAD2DEG
    for (const [index, spawn] of spawns.entries()) {
      if (!Object.hasOwn(GROUND_TARGET_SPECS, spawn.targetId)) continue
      const { forward, right } = spawn.offsetM
      const positionNED: Vec3 = [
        north + forwardN * forward - forwardE * right,
        east + forwardE * forward + forwardN * right,
        0,
      ]
      positionNED[2] = -getTerrainHeightAtNED(positionNED)
      placements.push({
        id: groundUnitId(scenario.id, phaseId ?? MAIN_GROUND_GROUP, index),
        unitType: spawn.targetId,
        team: spawn.team ?? 'RED',
        groupId: spawn.group ?? null,
        positionNED,
        headingDeg: spawn.headingDeg ?? headingDeg,
        phaseId,
        ...(spawn.role && { role: spawn.role }),
      })
    }
  }

  append(scenario.groundTargets, null)
  for (const phase of scenario.phases ?? []) append(phase.groundTargets ?? [], phase.id, phase.anchor)
  return placements
}
