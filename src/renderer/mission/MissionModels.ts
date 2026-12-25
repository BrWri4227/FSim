import type * as THREE from 'three'
import { getAircraftById } from '../data/aircraft/catalog'
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { buildGroundTargetModel } from '../scene/GroundTargetModels'
import { buildDistantAircraftMesh, createPlaceholderAircraftMesh } from '../scene/PlaceholderMeshes'
import type { ScenarioDescriptor } from '../types/mission'

/**
 * Everything a mission can put in the air or on the ground, including waves and
 * phases that arrive minutes in. Loading them with the mission is what keeps a
 * new wave from freezing the game while its models, pictures and shaders load.
 */

/** Every aircraft type the sortie can show: the player's, the scenario's and `others` (peers). */
export function missionAircraftIds(scenario: ScenarioDescriptor, playerId: string, others: readonly string[] = []): string[] {
  const spawned = [
    ...scenario.wingmen,
    ...scenario.enemies,
    ...(scenario.phases ?? []).flatMap(phase => phase.enemies ?? []),
  ].map(s => s.aircraftId === 'player_match' ? playerId : s.aircraftId)
  return [...new Set([playerId, ...spawned, ...others])].filter(id => getAircraftById(id))
}

export function missionGroundIds(scenario: ScenarioDescriptor): string[] {
  const spawned = [...scenario.groundTargets, ...(scenario.phases ?? []).flatMap(phase => phase.groundTargets ?? [])]
  return [...new Set(spawned.map(s => s.targetId))].filter(id => id in GROUND_TARGET_SPECS)
}

/** One of each, for shader warm-up. */
export function missionModels(aircraftIds: readonly string[], groundIds: readonly string[]): THREE.Object3D[] {
  return [
    ...aircraftIds.flatMap(id => {
      const { nation } = getAircraftById(id)!
      return [createPlaceholderAircraftMesh(id, nation), buildDistantAircraftMesh(id, nation)]
    }),
    ...groundIds.map(id => buildGroundTargetModel(GROUND_TARGET_SPECS[id]!).group),
  ]
}
