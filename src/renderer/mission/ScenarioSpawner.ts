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
import { parkingSpots } from '../scene/airbase/AirbaseLayout'
import { liftSpawnClearOfTerrain } from '../ai/TerrainAvoidance'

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
export function applyPlayerSpawn(player: PlayerAircraft, scenario: ScenarioDescriptor, approach = false): void {
  const spawn = scenario.playerSpawn

  if (spawn.inShelter) {
    applyShelterSpawn(player)
    return
  }
  if (spawn.onRunway) {
    applyRunwaySpawn(player)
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
  const q = final ? quatFromEulerZYX(0, pitch, 0) : player.state.attitudeQuat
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

/** Cold-and-dark on the south threshold: gear down, takeoff flaps, idle, stationary, facing north. */
function applyRunwaySpawn(player: PlayerAircraft): void {
  const clearanceM = getGroundClearance(player.spec.id, true)
  const { positionNED } = getRunwaySpawnNED(clearanceM)
  placeOnGround(player, positionNED, [1, 0, 0, 0], 1)  // level, heading north
}

/** Parked in shelter 1, nose at the door facing the taxi lane: flaps up, idle. */
function applyShelterSpawn(player: PlayerAircraft): void {
  const spot = parkingSpots()[0]!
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
  /**
   * Suppress AI aircraft and ground targets.
   *
   * AI is not replicated: each client runs its own copy from the same
   * descriptor, diverging within seconds. Two players in the same lobby would
   * be shooting at private ghosts and reporting kills nobody else saw, and
   * mission objectives counted against those local spawns would complete at
   * different times on each machine.
   */
  suppressAI?: boolean
}

/** Spawn all scenario entities relative to the player's current position/heading. */
export function spawnScenario(
  scenario: ScenarioDescriptor,
  entityManager: EntityManager,
  player: PlayerAircraft,
  options: SpawnOptions = {}
): SpawnCounts {
  const ps = player.state.positionNED
  const vel = player.state.velocityNED
  const basis = horizontalBasis(vel)

  if (options.suppressAI) {
    return { enemies: 0, groundTargets: 0 }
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

  const phase0 = scenario.phases?.[0]
  if (phase0) return spawnPhase(phase0, entityManager, player, scenario.id)

  spawnEnemies(scenario, entityManager, ps, vel)
  spawnGroundTargets(scenario.groundTargets, entityManager, ps, basis, scenario.id, MAIN_GROUND_GROUP)

  return {
    enemies: scenario.enemies.length,
    groundTargets: scenario.groundTargets.length,
  }
}

/** The airbase, facing north: the frame a `world`-anchored phase is laid out in. */
const WORLD_ORIGIN: Vec3 = [0, 0, -5000]
const WORLD_HEADING: Vec3 = [250, 0, 0]

/**
 * Spawn one leg of a chained mission. Enemies keep the player's altitude even
 * in the world frame, so a bandit pair does not appear at 5 km above a pilot
 * who is down in the weeds for a strike.
 */
export function spawnPhase(
  phase: MissionPhase,
  entityManager: EntityManager,
  player: PlayerAircraft,
  scenarioId = 'adhoc',
): SpawnCounts {
  const world = phase.anchor === 'world'
  const ps = player.state.positionNED
  const origin: Vec3 = world ? [WORLD_ORIGIN[0], WORLD_ORIGIN[1], ps[2]] : [...ps] as Vec3
  const pv = player.state.velocityNED
  // Sitting on the ramp there is no direction of travel to lay a phase along.
  const moving = Math.hypot(pv[0], pv[1]) > 30
  const vel: Vec3 = world || !moving ? WORLD_HEADING : [...pv] as Vec3
  const enemies = phase.enemies ?? []
  const ground = phase.groundTargets ?? []
  spawnEnemyList(enemies, entityManager, origin, vel)
  spawnGroundTargets(ground, entityManager, origin, horizontalBasis(vel), scenarioId, phase.id)
  return { enemies: enemies.length, groundTargets: ground.length }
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
