/**
 * The authored CAS missions. One typed definition is the source of a mission's
 * card, 9-line, spawns, objectives and launch choices; `buildCasMission` checks
 * it and works out the rest, and `scenarios.ts` turns the result into a
 * scenario. Positions are metres from the airbase.
 *
 * Tasks are flown as world-anchored phases facing north, so in a unit's offset
 * `forward` is north and `right` is east.
 */
import { groundUnitId } from '../../battlefield/groundIds'
import { getAircraftById } from '../../data/aircraft/catalog'
import { GROUND_TARGET_SPECS } from '../../data/groundTargets/catalog'
import { buildPreset, presetsFor, type LoadoutPreset } from '../../data/hardpoints/presets'
import { A10_POD_ID } from '../../data/weapons/groundStores'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import type { WeatherPreset } from '../../physics/WeatherPresets'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { TimeOfDayPreset } from '../../scene/TimeOfDay'
import type { Vec3 } from '../../types/common'
import type { GroundTeam } from '../../types/groundTarget'
import type {
  GroundSpawnRole, MissionPhase, ScenarioDescriptor, ScenarioGroundSpawn,
} from '../../types/mission'
import { column, layeredDefence } from '../airDefenceTemplates'
import { WEAPON_FAMILIES, weaponFamily, type WeaponFamily } from './attackRules'
import { briefLines, type CasBrief, type MapPoint } from './Brief'

export type CasUnit = ScenarioGroundSpawn & { role: GroundSpawnRole }

/** What an author writes of the 9-line; the rest is worked out from the units. */
export type CasTaskBrief = Omit<CasBrief, 'target' | 'friendlies'> & {
  target: Pick<CasBrief['target'], 'kind' | 'radiusM'>
  /** Radius of the zone drawn round the FRIENDLY units; needed when there are any. */
  friendlyZoneM?: number
}

export interface CasTaskDefinition {
  /** Phase id, part of every unit id: keep it stable. */
  id: string
  name: string
  /** Radio call as the task opens. */
  message: string
  objective: string
  /** What the JTAC asks to be used. The remark and the rules both read this. */
  requestedWeapons: readonly [WeaponFamily, ...WeaponFamily[]]
  /** D-17: ordnance units that still score full marks; 1.5 per required target, rounded up. */
  parUnits: number
  brief: CasTaskBrief
  units: readonly CasUnit[]
}

export interface CasMissionDefinition {
  /** Scenario id, part of every unit id: keep it stable. */
  id: string
  name: string
  description: string
  situation: string
  threats: string
  weather: WeatherPreset
  timeOfDay: TimeOfDayPreset
  recommended: { aircraftId: string; preset: LoadoutPreset }
  starts: Record<'air' | 'runway', ScenarioDescriptor['playerSpawn']>
  tasks: readonly CasTaskDefinition[]
}

/** A unit as authored into the world. It outlives the unit, for briefs and reports. */
export interface CasRosterUnit {
  readonly id: string
  readonly targetId: string
  readonly role: GroundSpawnRole
  readonly team: GroundTeam
  readonly group: string | null
  readonly positionNED: Readonly<Vec3>
}

export interface CasTask {
  /** The mission phase that flies this task. */
  readonly id: string
  /** As that phase is announced. */
  readonly name: string
  readonly brief: CasBrief
  readonly roster: readonly CasRosterUnit[]
  /** The units that must be destroyed: the TARGET ones. */
  readonly targetIds: readonly string[]
  readonly requestedWeapons: readonly WeaponFamily[]
  readonly parUnits: number
}

export interface CasMission extends Omit<CasMissionDefinition, 'tasks'> {
  readonly tasks: readonly CasTask[]
  readonly phases: MissionPhase[]
  /** The par of the whole mission: every task's. */
  readonly parUnits: number
}

const FAMILY_WORDS: Record<WeaponFamily, string> = {
  gun: 'gun', maverick: 'Maverick', bomb: 'unguided bomb', lgb: 'laser-guided bomb', jdam: 'GPS bomb',
  cluster: 'cluster bomb', rocket: 'rockets', rocket_wp: 'WP rockets', aam: 'air-to-air missile',
}
const BOMB_FAMILIES: readonly WeaponFamily[] = ['bomb', 'lgb', 'jdam', 'cluster']

/** The remark that names a task's requested weapons; all the bomb families together read "any bomb". */
export function requestedWeaponsRemark(requested: readonly WeaponFamily[]): string {
  const anyBomb = BOMB_FAMILIES.every(family => requested.includes(family))
  const words = requested.map(family => anyBomb && BOMB_FAMILIES.includes(family) ? 'any bomb' : FAMILY_WORDS[family])
  return `Requested: ${[...new Set(words)].join(' or ')}`
}

const TEAM_FOR_ROLE: Record<GroundSpawnRole, GroundTeam> = {
  TARGET: 'RED', THREAT: 'RED', FRIENDLY: 'BLUE', NEUTRAL: 'BLUE',
}

const M_PER_FT = 0.3048

function requireFinite(where: string, ...values: readonly number[]): void {
  if (!values.every(Number.isFinite)) throw new Error(`${where}: positions and headings must be finite`)
}

const groundAt = (point: MapPoint): number => getTerrainHeightAtNED([point.north, point.east, 0])

/** The middle of the units, to the metre so that a grid does not turn on rounding error. */
function centreOf(units: readonly CasRosterUnit[]): MapPoint {
  const mean = (axis: 0 | 1) => Math.round(units.reduce((sum, u) => sum + u.positionNED[axis], 0) / units.length)
  return { north: mean(0), east: mean(1) }
}

function rosterUnit(missionId: string, taskId: string, unit: CasUnit, index: number): CasRosterUnit {
  const id = groundUnitId(missionId, taskId, index)
  if (!Object.hasOwn(GROUND_TARGET_SPECS, unit.targetId)) throw new Error(`${id}: unknown unit "${unit.targetId}"`)
  if (!Object.hasOwn(TEAM_FOR_ROLE, unit.role)) throw new Error(`${id}: unknown role "${unit.role}"`)
  const team = unit.team ?? 'RED'
  const validTeam = unit.role === 'NEUTRAL' ? team === 'RED' || team === 'BLUE' : team === TEAM_FOR_ROLE[unit.role]
  if (!validTeam) {
    throw new Error(`${id}: a ${unit.role} cannot be on the ${team} team`)
  }
  const { forward: north, right: east } = unit.offsetM
  requireFinite(id, north, east, unit.headingDeg ?? 0)
  const positionNED: Vec3 = [north, east, -groundAt({ north, east })]
  return Object.freeze({
    id, targetId: unit.targetId, role: unit.role, team, group: unit.group ?? null,
    positionNED: Object.freeze(positionNED),
  })
}

/** The families the recommended jet takes off with, its gun included. */
function recommendedFamilies(
  missionId: string, { aircraftId, preset }: CasMissionDefinition['recommended'],
): ReadonlySet<WeaponFamily> {
  const spec = getAircraftById(aircraftId)
  if (!spec) throw new Error(`${missionId}: unknown aircraft "${aircraftId}"`)
  if (!presetsFor(spec).some(option => option.id === preset)) {
    throw new Error(`${missionId}: the ${aircraftId} has no "${preset}" preset`)
  }
  const families = new Set<WeaponFamily>(spec.gunSpec ? ['gun'] : [])
  for (const { weaponId } of buildStationLoadout(spec, buildPreset(spec, preset)).stores) {
    if (weaponId === A10_POD_ID) continue
    const family = weaponFamily(weaponId)
    if (!family) throw new Error(`${missionId}: "${weaponId}" has no weapon family`)
    families.add(family)
  }
  return families
}

function checkRequested(where: string, requested: readonly string[], carried: ReadonlySet<string>): void {
  if (!requested?.length) throw new Error(`${where}: no requested weapons`)
  const unknown = requested.find(family => !(WEAPON_FAMILIES as readonly string[]).includes(family))
  if (unknown !== undefined) throw new Error(`${where}: unknown weapon family "${unknown}"`)
  if (!requested.some(family => carried.has(family))) {
    throw new Error(`${where}: the recommended load carries none of the requested weapons`)
  }
}

function buildTask(missionId: string, task: CasTaskDefinition, carried: ReadonlySet<WeaponFamily>): CasTask {
  const where = `${missionId}/${task.id}`
  const roster = Object.freeze(task.units.map((unit, index) => rosterUnit(missionId, task.id, unit, index)))
  const targets = roster.filter(u => u.role === 'TARGET')
  if (targets.length === 0) throw new Error(`${where}: no targets to destroy`)

  const { target, friendlyZoneM, ...authored } = task.brief
  requireFinite(where, authored.ip.north, authored.ip.east, authored.egress.north, authored.egress.east)
  const { altitudeLimitsFt: altitude, egressHeadingDeg: egress } = authored
  if (egress) requireFinite(where, egress.from, egress.to)
  const attack = authored.finalAttackHeadingDeg
  if (attack) requireFinite(where, attack.from, attack.to)
  if (altitude && !(altitude.floor < altitude.ceiling && Number.isFinite(altitude.ceiling - altitude.floor))) {
    throw new Error(`${where}: the altitude floor must be below the ceiling`)
  }
  const sector = authored.restrictedSector
  if (sector && !(sector.halfAngleDeg > 0 && sector.halfAngleDeg < 180 &&
    sector.radiusM > 0 && Number.isFinite(sector.radiusM))) {
    throw new Error(`${where}: the restricted sector needs a width under a full circle and a radius`)
  }

  const aim = centreOf(targets)
  const friends = roster.filter(u => u.role === 'FRIENDLY')
  let friendlies: CasBrief['friendlies']
  if (friends.length > 0) {
    if (!(friendlyZoneM !== undefined && friendlyZoneM > 0 && Number.isFinite(friendlyZoneM))) {
      throw new Error(`${where}: friendlies need a zone radius`)
    }
    friendlies = { ...centreOf(friends), radiusM: friendlyZoneM }
  }
  checkRequested(where, task.requestedWeapons, carried)
  if (!(task.parUnits > 0 && Number.isFinite(task.parUnits))) {
    throw new Error(`${where}: the ordnance par must be a positive number`)
  }
  const requestedWeapons = Object.freeze([...task.requestedWeapons])
  const brief: CasBrief = {
    ...authored,
    remarks: [requestedWeaponsRemark(requestedWeapons), ...authored.remarks],
    target: { ...target, ...aim, count: targets.length, elevationFt: Math.round(groundAt(aim) / M_PER_FT / 10) * 10 },
    friendlies,
  }
  briefLines(brief) // Throws here, not in flight, for a point off the grid or a value with no words.

  return Object.freeze({
    id: task.id, name: task.name, brief, roster, targetIds: Object.freeze(targets.map(u => u.id)), requestedWeapons,
    parUnits: task.parUnits,
  })
}

/** Check a definition whole, then derive what is flown. Nothing is spawned from a faulty one. */
export function buildCasMission(definition: CasMissionDefinition): CasMission {
  const { id, tasks, starts } = definition
  if (tasks.length === 0) throw new Error(`${id}: no tasks`)
  if (new Set(tasks.map(t => t.id)).size !== tasks.length) throw new Error(`${id}: duplicate task id`)
  for (const spawn of Object.values(starts)) {
    requireFinite(`${id} start`, ...(spawn.positionNED ?? []), ...(spawn.velocityNED ?? []))
  }
  const carried = recommendedFamilies(id, definition.recommended)
  const built = Object.freeze(tasks.map(task => buildTask(id, task, carried)))
  const phases: MissionPhase[] = built.map((task, i) => {
    const { name, message, objective, units } = tasks[i]!
    return {
      id: task.id,
      name,
      message,
      anchor: 'world',
      objectives: [{
        id: `${id}_${task.id}`, description: objective, type: 'destroy_target_set', targetIds: task.targetIds,
      }],
      groundTargets: [...units],
    }
  })
  const parUnits = built.reduce((total, task) => total + task.parUnits, 0)
  if (!Number.isFinite(parUnits)) throw new Error(`${id}: the mission's ordnance par must be a positive number`)
  return Object.freeze({ ...definition, tasks: built, phases, parUnits })
}

const withRole = (role: GroundSpawnRole, units: readonly ScenarioGroundSpawn[]): CasUnit[] =>
  units.map(unit => ({ ...unit, role }))

/** Parked scenery vehicles. Append these after the original task roster. */
const parkedTruck = (forward: number, right: number): CasUnit => ({
  targetId: 'ural', team: 'RED', role: 'NEUTRAL', group: 'parked',
  headingDeg: 0, offsetM: { forward, right },
})

// ── Mission 1: armour in open ground ──────────────────────────────────────────

const GRANITE = { name: 'Granite', north: 6500, east: -500 }
const OPEN_FIELD_ARMOUR = { forward: 14000, right: -1000 }

export const OPEN_FIELD_DEFINITION: CasMissionDefinition = {
  id: 'cas_open_field',
  name: 'Open Field',
  description: 'Destroy a small armour group parked in open ground. Light AAA.',
  situation:
    'Two T-90 tanks and a supply truck are parked in open farmland north of the field. ' +
    'Destroy all three vehicles. No friendly forces are nearby.',
  threats:
    'One ZU-23 gun sits just north of the vehicles. No missiles have been seen. ' +
    'Killing the gun is optional.',
  weather: 'SCATTERED',
  timeOfDay: 'DAY',
  recommended: { aircraftId: 'a10c', preset: 'TANK_KILLER' },
  starts: {
    air: { positionNED: [4000, -500, -1500], velocityNED: [150, 0, 0] },
    runway: { onRunway: true },
  },
  tasks: [{
    id: 'armour',
    name: 'Attack',
    message: 'Cleared to engage the vehicles.',
    objective: 'Destroy the briefed vehicles',
    requestedWeapons: ['maverick', 'gun'],
    parUnits: 5,
    brief: {
      id: 'open_field',
      jtac: 'Axe 21',
      ip: GRANITE,
      offset: 'right',
      target: { kind: 'vehicles', radiusM: 200 },
      mark: 'red smoke',
      laserCode: 1688,
      egress: GRANITE,
      remarks: ['One ZU-23 gun north of the target', 'Vehicles are parked'],
    },
    units: [
      ...withRole('TARGET', column(OPEN_FIELD_ARMOUR, 90, ['t90', 't90', 'ural'], 'armour', 50)),
      ...withRole('THREAT', layeredDefence(OPEN_FIELD_ARMOUR, {
        group: 'aaa', sam: null, aaa: 0, towedAaa: 1, manpads: 0,
      })),
      parkedTruck(14000, -600),
      parkedTruck(14000, -1500),
    ],
  }],
}

export const OPEN_FIELD_CAS = buildCasMission(OPEN_FIELD_DEFINITION)

// ── Mission 2: armour on a tree line ──────────────────────────────────────────

const FLINT = { name: 'Flint', north: 5000, east: 6600 }
/** The southern edge of a wood: trees close behind the tanks, open ground before them. */
const TREE_LINE = { forward: 11590, right: 6620 }
/** The second tasking is about 3 km east, in the open. */
const AMBER = { name: 'Amber', north: 5500, east: 9550 }
const COLUMN = { forward: 11500, right: 9550 }

export const TIMBER_EDGE_DEFINITION: CasMissionDefinition = {
  id: 'cas_timber_edge',
  name: 'Timber Edge',
  description: 'Tanks on a tree line, marked by laser. Shoulder-launched missiles, AAA and friendlies close by.',
  situation:
    'Two T-90 tanks are parked along the edge of a wood north east of the field. Destroy both. ' +
    'Friendly trucks with orange panels are parked 700 m west of them: do not hit them. ' +
    'Attack on a heading between 330 and 030. The JTAC marks with a laser, code 1564. ' +
    'Be ready for further tasking.',
  threats:
    'A ZSU-23-4 and two shoulder-launched missile teams cover the wood from the south. ' +
    'No missile vehicles have been seen. Killing the defences is optional.',
  weather: 'SCATTERED',
  timeOfDay: 'DAY',
  recommended: { aircraftId: 'a10c', preset: 'MIXED_CAS' },
  starts: {
    air: { positionNED: [2500, 6600, -1500], velocityNED: [150, 0, 0] },
    runway: { onRunway: true },
  },
  tasks: [{
    id: 'treeline',
    name: 'Attack',
    message: 'Cleared to engage the tanks.',
    objective: 'Destroy the tanks on the tree line',
    requestedWeapons: ['lgb', 'maverick'],
    parUnits: 3,
    brief: {
      id: 'timber_edge',
      jtac: 'Axe 21',
      ip: FLINT,
      offset: 'right',
      target: { kind: 'tanks', radiusM: 100 },
      mark: 'laser',
      laserCode: 1564,
      friendlyZoneM: 150,
      egress: FLINT,
      finalAttackHeadingDeg: { from: 330, to: 30 },
      remarks: ['ZSU-23-4 and missile teams south of the target', 'Friendly trucks wear orange panels'],
    },
    units: [
      ...withRole('TARGET', column(TREE_LINE, 90, ['t90', 't90'], 'armour', 40)
        .map(unit => ({ ...unit, offsetM: { ...unit.offsetM, right: unit.offsetM.right + 20 } }))),
      ...withRole('THREAT', layeredDefence(TREE_LINE, {
        group: 'air_defence', sam: null, aaa: 1, towedAaa: 0, manpads: 2, aaaRingM: 500, manpadsRingM: 1500,
      })),
      ...withRole('FRIENDLY', column({ forward: 11590, right: 5920 }, 0, ['ural', 'ural'], 'friendly')
        .map(unit => ({ ...unit, team: 'BLUE' as const }))),
      parkedTruck(11470, 7070),
      parkedTruck(11710, 7070),
    ],
  }, {
    id: 'column',
    name: 'New tasking',
    message: 'New tasking. Cleared to engage the column.',
    objective: 'Destroy the vehicle column',
    requestedWeapons: ['gun', 'bomb', 'lgb', 'jdam', 'cluster'],
    parUnits: 5,
    brief: {
      id: 'timber_column',
      jtac: 'Axe 21',
      ip: AMBER,
      offset: 'left',
      target: { kind: 'vehicles', radiusM: 120 },
      mark: 'white WP',
      laserCode: 1564,
      egress: AMBER,
      remarks: ['One ZU-23 gun north of the target', 'Vehicles are parked'],
    },
    units: [
      ...withRole('TARGET', column({ ...COLUMN, right: COLUMN.right + 50 }, 90, ['t90', 'ural', 'ural'], 'column', 50)),
      ...withRole('THREAT', layeredDefence(COLUMN, {
        group: 'aaa', sam: null, aaa: 0, towedAaa: 1, manpads: 0,
      })),
      parkedTruck(11500, 9100),
      parkedTruck(11500, 10000),
    ],
  }],
}

export const TIMBER_EDGE_CAS = buildCasMission(TIMBER_EDGE_DEFINITION)

// ── Mission 3: a defended depot ───────────────────────────────────────────────

const SLATE = { name: 'Slate', north: 8000, east: -6000 }
/** The way out is west, away from the friendlies. */
const COBALT = { name: 'Cobalt', north: 15000, east: -11000 }
const DEPOT = { forward: 15500, right: -6000 }

/** The trucks stand 80 m round the shelter, so the briefed point falls on it. */
const supplyTruck = (forward: number, right: number): ScenarioGroundSpawn =>
  ({ targetId: 'ural', group: 'depot', headingDeg: 90, offsetM: { forward, right } })

export const DEPOT_RIDGE_DEFINITION: CasMissionDefinition = {
  id: 'cas_depot_ridge',
  name: 'Depot Ridge',
  description: 'Destroy a defended supply depot on coordinates alone. Missiles, AAA and friendlies close by.',
  situation:
    'A hardened shelter and three supply trucks make up an enemy depot on the rise north of the field. ' +
    'Destroy all four. Friendly trucks with orange panels are parked 700 m east of it: do not hit them. ' +
    'The JTAC cannot mark this target, so work from the grid. ' +
    'The shelter takes two 500 lb bombs.',
  threats:
    'An SA-8 missile vehicle, a ZSU-23-4 and a ZU-23 gun cover the depot from the north. ' +
    'Killing them is optional.',
  weather: 'BROKEN',
  timeOfDay: 'DAY',
  recommended: { aircraftId: 'a10c', preset: 'BOMBS' },
  starts: {
    air: { positionNED: [5500, -6000, -2400], velocityNED: [150, 0, 0] },
    runway: { onRunway: true },
  },
  tasks: [{
    id: 'depot',
    name: 'Attack',
    message: 'Cleared to engage the depot.',
    objective: 'Destroy the shelter and the supply trucks',
    requestedWeapons: ['bomb', 'lgb', 'jdam', 'cluster'],
    parUnits: 6,
    brief: {
      id: 'depot_ridge',
      jtac: 'Axe 21',
      ip: SLATE,
      offset: 'left',
      target: { kind: 'depot targets', radiusM: 120 },
      mark: 'none',
      laserCode: 1688,
      friendlyZoneM: 150,
      egress: COBALT,
      restrictedSector: { halfAngleDeg: 30, radiusM: 1500 },
      altitudeLimitsFt: { floor: 6000, ceiling: 15000 },
      egressHeadingDeg: { from: 240, to: 300 },
      remarks: ['SA-8 and guns north of the target', 'Friendly trucks wear orange panels'],
    },
    units: [
      ...withRole('TARGET', [
        { targetId: 'shelter', group: 'depot', headingDeg: 180, offsetM: DEPOT },
        supplyTruck(15580, -6000),
        supplyTruck(15460, -5931),
        supplyTruck(15460, -6069),
      ]),
      ...withRole('THREAT', layeredDefence({ forward: 16100, right: -6000 }, {
        group: 'air_defence', sam: 'sa8', aaa: 1, towedAaa: 1, manpads: 0, aaaRingM: 300,
      })),
      ...withRole('FRIENDLY', column({ forward: 15520, right: -5300 }, 0, ['ural', 'ural'], 'friendly')
        .map(unit => ({ ...unit, team: 'BLUE' as const }))),
      parkedTruck(15380, -6450),
      parkedTruck(15620, -6450),
    ],
  }],
}

export const DEPOT_RIDGE_CAS = buildCasMission(DEPOT_RIDGE_DEFINITION)
