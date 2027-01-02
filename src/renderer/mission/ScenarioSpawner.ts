import { MAIN_GROUND_GROUP, groundUnitId } from '../battlefield/groundIds'
import { DEFAULT_APPROACH_AOA_DEG } from '../types/aircraft'
import type {
  MissionPhase,
  ScenarioDescriptor,
  ScenarioEnemySpawn,
  ScenarioGroundSpawn,
  ScenarioOffsetM,
} from '../types/mission'
import type { EntityManager } from '../entities/EntityManager'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import type { Aircraft } from '../entities/Aircraft'
import type { Vec3 } from '../types/common'
import type { LoadedStore } from '../types/weapons'
import { getAircraftById } from '../data/aircraft/catalog'
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { R73 } from '../data/weapons/r73'
import { getStoreDragPenalty } from '../data/weapons/catalog'
import { RAD2DEG, quatFromEulerZYX } from '../utils/MathUtils'
import { getRunwaySpawnNED, sampleTerrainHeightM } from '../scene/TerrainHeight'
import { getGroundClearance } from '../scene/PlaceholderMeshes'
import { CARRIER, deckSpot } from '../scene/Carrier'
import { newDeckGear, noseGearM } from '../physics/CarrierOps'
import { startingSpot, type ParkingSpot } from '../scene/airbase/AirbaseLayout'
import { liftSpawnClearOfTerrain } from '../ai/TerrainAvoidance'
import { groundPlacements, WORLD_HEADING, WORLD_ORIGIN } from './groundPlacement'
import { runwayPlace } from './missionSpawn'

const DEFAULT_IR_STORES: LoadedStore[] = [
  {
    hardpointId: 'W1',
    weaponId: 'r73',
    category: 'IR_MISSILE',
    massKg: R73.massKg,
    dragPenalty: getStoreDragPenalty(R73),
    remainingRounds: 1,
  },
  {
    hardpointId: 'E1',
    weaponId: 'r73',
    category: 'IR_MISSILE',
    massKg: R73.massKg,
    dragPenalty: getStoreDragPenalty(R73),
    remainingRounds: 1,
  },
]

export interface SpawnCounts {
  enemies: number
  groundTargets: number
}

/** Apply scenario player start position/velocity and sync the RK4 state vector. */
export function applyPlayerSpawn(player: PlayerAircraft, scenario: ScenarioDescriptor, approach = false, deckSlot = 0): void {
  const spawn = scenario.playerSpawn

  if (spawn.inShelter) {
    applyShelterSpawn(player)
    return
  }
  if (spawn.onRunway) {
    applyRunwaySpawn(player)
    return
  }
  if (spawn.onCarrier) {
    applyCarrierSpawn(player, deckSlot)
    return
  }

  if (!spawn.positionNED && !spawn.velocityNED) return

  const pos = spawn.positionNED ?? player.state.positionNED
  const wantedVel = spawn.velocityNED ?? player.state.velocityNED
  // A slow airframe starts at its own cruise, not at the scenario's fighter speed.
  const wantedSpeed = Math.hypot(wantedVel[0], wantedVel[1], wantedVel[2])
  const cap = player.spec.airStartSpeedMS
  const vel: Vec3 = cap !== undefined && wantedSpeed > cap
    ? [wantedVel[0] * cap / wantedSpeed, wantedVel[1] * cap / wantedSpeed, wantedVel[2] * cap / wantedSpeed]
    : wantedVel
  const final = approach || scenario.id === 'crosswind'
  const pitch = approach ? ((player.spec.approachAoADeg ?? DEFAULT_APPROACH_AOA_DEG) - 5) * Math.PI / 180 : 0.075
  const q = final ? quatFromEulerZYX((spawn.headingDeg ?? 0) * Math.PI / 180, pitch, 0) : player.state.attitudeQuat
  if (final) {
    player.state.gearDown = true
    player.state.gearPosition = 1
    player.state.flaps = 2
    player.state.attitudeQuat = q
  }

  player.state.positionNED = [...pos] as Vec3
  player.state.velocityNED = [...vel] as Vec3
  player.state.sv = [
    pos[0], pos[1], pos[2],
    vel[0], vel[1], vel[2],
    q[0], q[1], q[2], q[3],
    0, 0, 0,
  ]
}

/**
 * Cold-and-dark on the south threshold: gear down, takeoff flaps, idle, stationary, facing north.
 * `slot` is a pilot's place on it in a session; solo the jet stands on the centreline.
 */
export function applyRunwaySpawn(player: PlayerAircraft, slot?: number): void {
  const clearanceM = getGroundClearance(player.spec.id, true)
  const { positionNED: [north, east, down] } = getRunwaySpawnNED(clearanceM)
  const { forwardM, rightM } = slot === undefined ? { forwardM: 0, rightM: 0 } : runwayPlace(slot)
  const n = north + forwardM
  const e = east + rightM
  const d = slot === undefined ? down : -(sampleTerrainHeightM(n, e) + clearanceM)
  placeOnGround(player, [n, e, d], [1, 0, 0, 0], 1)  // level, heading north
}

/** On the carrier's deck, by default a short roll behind catapult 1: takeoff flaps, idle. */
function applyCarrierSpawn(player: PlayerAircraft, spot: number): void {
  const at = deckSpot(noseGearM(player.spec.id), spot)
  const q = quatFromEulerZYX(at.headingDeg * Math.PI / 180, 0, 0)
  placeOnGround(player, [at.north, at.east, -(CARRIER.deckM + getGroundClearance(player.spec.id, true))], [q[0], q[1], q[2], q[3]], 1)
}

/** Parked, by default in shelter 1 or on the apron if too wide for it, facing the taxi lane: flaps up, idle. */
export function applyShelterSpawn(player: PlayerAircraft, spot: ParkingSpot = startingSpot(player.spec.mass.wingspanM)): void {
  const clearanceM = getGroundClearance(player.spec.id, true)
  const positionNED: Vec3 = [spot.n, spot.e, -(sampleTerrainHeightM(spot.n, spot.e) + clearanceM)]
  const q = quatFromEulerZYX(spot.headingDeg * Math.PI / 180, 0, 0)
  placeOnGround(player, positionNED, [q[0], q[1], q[2], q[3]], 0)
}

function placeOnGround(
  player: Aircraft,
  positionNED: Vec3,
  q: [number, number, number, number],
  flaps: 0 | 1 | 2,
): void {
  player.state.positionNED = [...positionNED] as Vec3
  player.state.velocityNED = [0, 0, 0]
  player.state.attitudeQuat = q
  player.state.angularRateBody = [0, 0, 0]
  player.state.sv = [
    positionNED[0], positionNED[1], positionNED[2],
    0, 0, 0,
    q[0], q[1], q[2], q[3],
    0, 0, 0,
  ]
  player.state.onGround = true
  player.state.gearDown = true
  player.state.gearPosition = 1
  player.state.gearCollapsed = false
  player.state.lastTouchdownSinkMS = null
  player.state.flaps = flaps
  player.state.throttle = 0
  player.state.speedBrake = false
  player.state.parkingBrake = false
  if (player.state.deck) player.state.deck = newDeckGear()
}

/** Unit vectors along the direction of travel (u) and to its right (r), in north/east. */
function horizontalBasis(velocityNED: readonly [number, number, number]): {
  uN: number
  uE: number
  rN: number
  rE: number
  speed: number
} {
  const speed = Math.hypot(velocityNED[0], velocityNED[1], velocityNED[2]) || 250
  const uN = velocityNED[0] / speed
  const uE = velocityNED[1] / speed
  return { uN, uE, rN: -uE, rE: uN, speed }
}

function offsetToWorld(
  origin: readonly [number, number, number],
  basis: ReturnType<typeof horizontalBasis>,
  offset: ScenarioOffsetM
): Vec3 {
  const up = offset.up ?? 0
  return [
    origin[0] + basis.uN * offset.forward + basis.rN * offset.right,
    origin[1] + basis.uE * offset.forward + basis.rE * offset.right,
    origin[2] + up,
  ]
}

export interface SpawnOptions {
  /** Only the simulator spawns aircraft AI in multiplayer. */
  suppressAI?: boolean
  /** Every peer spawns the same server-owned ground units in the scenario frame. */
  multiplayer?: boolean
  /** The aircraft alone, for a world whose ground units are already in it. */
  aiOnly?: boolean
  /** The wingmen alone: a co-op mission's bandits come with its legs. */
  wingmenOnly?: boolean
  /** Lay out from this pose instead of the player's, who may have moved since. */
  origin?: { positionNED: Vec3; velocityNED: Vec3 }
}

/** Spawn all scenario entities relative to the player's current position/heading. */
export function spawnScenario(
  scenario: ScenarioDescriptor,
  entityManager: EntityManager,
  player: PlayerAircraft,
  options: SpawnOptions = {}
): SpawnCounts {
  const ps = options.origin?.positionNED ?? player.state.positionNED
  const vel = options.origin?.velocityNED ?? player.state.velocityNED
  const basis = horizontalBasis(vel)
  const phase0 = scenario.phases?.[0]
  const multiplayerScenario = options.multiplayer ? scenario : undefined

  if (options.suppressAI) {
    return {
      enemies: 0,
      groundTargets: multiplayerScenario ? spawnSharedGroundTargets(multiplayerScenario, phase0?.id ?? null, entityManager) : 0,
    }
  }

  for (const wingman of scenario.wingmen) {
    const spec =
      wingman.aircraftId === 'player_match'
        ? player.spec
        : getAircraftById(wingman.aircraftId)
    if (!spec) continue
    if (wingman.onRunway) {
      // Runway frame: the player is sitting still, so there is no heading to lay it along.
      const n = ps[0] + wingman.offsetM.forward
      const e = ps[1] + wingman.offsetM.right
      const pos: Vec3 = [n, e, -(sampleTerrainHeightM(n, e) + getGroundClearance(spec.id, true))]
      const wm = entityManager.spawnWingman(spec, [], pos, [0, 0, 0])
      placeOnGround(wm, pos, [1, 0, 0, 0], 1)
      wm.behavior = 'TAKEOFF'
      continue
    }
    const spawnPos = liftSpawnClearOfTerrain(offsetToWorld(ps, basis, wingman.offsetM))
    entityManager.spawnWingman(spec, [], spawnPos, [...vel] as Vec3)
  }

  if (options.wingmenOnly) return { enemies: 0, groundTargets: 0 }

  if (phase0) {
    const { aiOnly, origin } = options
    return spawnPhase(phase0, entityManager, player, scenario.id, { multiplayerScenario, aiOnly, origin })
  }

  spawnEnemies(scenario, entityManager, ps, vel)
  if (options.aiOnly) return { enemies: scenario.enemies.length, groundTargets: 0 }
  if (multiplayerScenario) {
    return { enemies: scenario.enemies.length, groundTargets: spawnSharedGroundTargets(multiplayerScenario, null, entityManager) }
  }
  spawnGroundTargets(scenario.groundTargets, entityManager, ps, basis, scenario.id, MAIN_GROUND_GROUP)

  return {
    enemies: scenario.enemies.length,
    groundTargets: scenario.groundTargets.length,
  }
}

/**
 * Spawn one leg of a chained mission. Enemies keep the player's altitude even
 * in the world frame, so a bandit pair does not appear at 5 km above a pilot
 * who is down in the weeds for a strike. In a shared mission `origin` sets it.
 */
export function spawnPhase(
  phase: MissionPhase,
  entityManager: EntityManager,
  player: PlayerAircraft,
  scenarioId = 'adhoc',
  options: Pick<SpawnOptions, 'suppressAI' | 'aiOnly' | 'origin'> & { multiplayerScenario?: ScenarioDescriptor } = {},
): SpawnCounts {
  const world = phase.anchor === 'world'
  const ps = options.origin?.positionNED ?? player.state.positionNED
  const origin: Vec3 = world ? [WORLD_ORIGIN[0], WORLD_ORIGIN[1], ps[2]] : [...ps] as Vec3
  const pv = options.origin?.velocityNED ?? player.state.velocityNED
  // Sitting on the ramp there is no direction of travel to lay a phase along.
  const moving = Math.hypot(pv[0], pv[1]) > 30
  const vel: Vec3 = world || !moving ? WORLD_HEADING : [...pv] as Vec3
  const enemies = options.suppressAI ? [] : phase.enemies ?? []
  const ground = phase.groundTargets ?? []
  spawnEnemyList(enemies, entityManager, origin, vel)
  if (options.aiOnly) return { enemies: enemies.length, groundTargets: 0 }
  if (options.multiplayerScenario) {
    return { enemies: enemies.length, groundTargets: spawnSharedGroundTargets(options.multiplayerScenario, phase.id, entityManager) }
  }
  spawnGroundTargets(ground, entityManager, origin, horizontalBasis(vel), scenarioId, phase.id)
  return { enemies: enemies.length, groundTargets: ground.length }
}

/** A new match in a flight that stays up: the session's units again, all standing. */
export function respawnSharedGroundTargets(scenario: ScenarioDescriptor, entityManager: EntityManager): void {
  entityManager.clearGroundUnits()
  spawnSharedGroundTargets(scenario, scenario.phases?.[0]?.id ?? null, entityManager)
}

function spawnSharedGroundTargets(scenario: ScenarioDescriptor, phaseId: string | null, entityManager: EntityManager): number {
  entityManager.setGroundDefenceEnabled(false)
  const placements = groundPlacements(scenario).filter(placement => placement.phaseId === phaseId)
  for (const placement of placements) {
    const spec = GROUND_TARGET_SPECS[placement.unitType]!
    const unit = entityManager.spawnGroundTarget(spec, placement.positionNED, placement.headingDeg, placement.id)
    unit.team = placement.team
    unit.role = placement.role ?? null
    if (unit.role === 'FRIENDLY') unit.addRecognitionPanels()
    unit.groupId = placement.groupId
    unit.serverOwned = true
  }
  return placements.length
}

function spawnGroundTargets(
  list: readonly ScenarioGroundSpawn[],
  entityManager: EntityManager,
  origin: readonly [number, number, number],
  basis: ReturnType<typeof horizontalBasis>,
  scenarioId: string,
  groupKey: string,
): void {
  for (const [index, gt] of list.entries()) {
    const spec = GROUND_TARGET_SPECS[gt.targetId]
    if (!spec) continue
    const spawnPos = offsetToWorld(origin, basis, { ...gt.offsetM, up: 0 })
    const headingDeg = gt.headingDeg ?? Math.atan2(basis.uE, basis.uN) * RAD2DEG
    const unit = entityManager.spawnGroundTarget(spec, spawnPos, headingDeg, groundUnitId(scenarioId, groupKey, index))
    unit.team = gt.team ?? 'RED'
    unit.role = gt.role ?? null
    if (unit.role === 'FRIENDLY') unit.addRecognitionPanels()
    unit.groupId = gt.group ?? null
  }
}

/**
 * The scenario's hostile aircraft only, placed relative to `origin` and its
 * direction of travel. Used for the opening spawn and for each fresh wave a
 * co-op session sends once the last one is down.
 */
export function spawnEnemies(
  scenario: ScenarioDescriptor,
  entityManager: EntityManager,
  origin: readonly [number, number, number],
  originVel: readonly [number, number, number],
): void {
  spawnEnemyList(scenario.enemies, entityManager, origin, originVel)
}

function spawnEnemyList(
  list: readonly ScenarioEnemySpawn[],
  entityManager: EntityManager,
  origin: readonly [number, number, number],
  originVel: readonly [number, number, number],
): void {
  const ps = origin
  const basis = horizontalBasis(originVel as Vec3)
  for (const enemy of list) {
    const spec = getAircraftById(enemy.aircraftId)
    if (!spec) continue
    // The origin altitude is the player's, which is runway height during a
    // scramble: without this a wave 45 km north appears inside the hills.
    const spawnPos = liftSpawnClearOfTerrain(offsetToWorld(ps, basis, enemy.offsetM))
    let spawnVel: Vec3
    if (enemy.headOn) {
      const speed = enemy.speedMS ?? 220
      spawnVel = [-basis.uN * speed, -basis.uE * speed, 0]
    } else {
      const speed = enemy.speedMS ?? basis.speed
      spawnVel = [basis.uN * speed, basis.uE * speed, 0]
    }
    entityManager.spawnEnemy(spec, DEFAULT_IR_STORES, enemy.behavior, spawnPos, spawnVel, enemy.skill)
  }
}
