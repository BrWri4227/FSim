/**
 * Where each pilot starts in a LAN session, and where they come back.
 *
 * Every peer used to start at the scenario spawn shifted 600 m east per peer
 * number, all on one heading — both teams in one line abreast, inside gun
 * range of each other. Peer numbers also grow for the life of the server, so a
 * pilot who had rejoined a few times started kilometres from everyone else.
 *
 * Pure: no three.js, no clocks. `rng` is injectable so tests are exact.
 */
import type { Team } from '../../shared/network/MultiplayerTypes'
import type { ScenarioMultiplayerKind } from '../types/mission'

type Vec3 = [number, number, number]

/** Half the distance between the two sides' start lines in a versus match. */
export const VERSUS_HALF_SEPARATION_M = 15000
/** Spacing between wingmen on a start line. */
export const SLOT_SPACING_M = 800
/** Each slot sits a little higher than the last, so a line abreast never shares a block. */
export const SLOT_STACK_M = 100
const VERSUS_ALT_M = 5000
const SPAWN_SPEED_MS = 250
/** Respawns sit within this of the start line, sideways and along-track. */
const RESPAWN_LATERAL_M = 6000
const RESPAWN_ALONG_M = 3000
const RESPAWN_CANDIDATES = 8
/** A co-op respawn lands within this of the scenario start. */
const COOP_RESPAWN_RADIUS_M = 3000
/** Free-for-all start ring: everyone faces the middle, ~a minute from the merge. */
export const FFA_RING_RADIUS_M = 12000
/** Golden angle: any number of slots spread round the ring without bunching. */
const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5))

export interface SpawnPose {
  positionNED: Vec3
  velocityNED: Vec3
  /** Yaw-only attitude. */
  attitudeQuat: [number, number, number, number]
}

export interface MultiplayerSpawnInput {
  kind: Exclude<ScenarioMultiplayerKind, 'none'>
  /** Versus only: every pilot for themselves, starting on a ring. */
  freeForAll?: boolean
  team: Team
  /** 0-based position among the pilots who share this start line (all pilots in FFA). */
  slot: number
  /** The scenario's own start, used for co-op (AI is placed relative to it). */
  scenarioPositionNED: Vec3
  scenarioVelocityNED: Vec3
  /** A slow airframe's own cruise, where the start would be faster. */
  maxSpeedMS?: number | undefined
}

/**
 * Order among the pilots who start together: by numeric peer id, so every
 * client derives the same line-up without asking anyone.
 */
export function spawnSlot(localId: string, peerIds: readonly string[]): number {
  const num = (id: string): number => {
    const m = id.match(/(\d+)$/)
    return m ? parseInt(m[1]!, 10) : Number.MAX_SAFE_INTEGER
  }
  const sorted = [...new Set([...peerIds, localId])].sort((a, b) => num(a) - num(b) || a.localeCompare(b))
  return sorted.indexOf(localId)
}

/** Slot 0 centre, then alternating right/left: 0, +1, -1, +2, -2 … */
export function lateralOffset(slot: number): number {
  if (slot === 0) return 0
  const rank = Math.ceil(slot / 2)
  return (slot % 2 === 1 ? 1 : -1) * rank * SLOT_SPACING_M
}

function yawQuat(headingRad: number): [number, number, number, number] {
  return [Math.cos(headingRad / 2), 0, 0, Math.sin(headingRad / 2)]
}

export function levelPose(n: number, e: number, d: number, headingRad: number, speed: number): SpawnPose {
  return {
    positionNED: [n, e, d],
    velocityNED: [speed * Math.cos(headingRad), speed * Math.sin(headingRad), 0],
    attitudeQuat: yawQuat(headingRad),
  }
}

/** BLUE holds the south line facing north; RED the north line facing south. */
function sideOf(team: Team): { north: number; heading: number } {
  return team === 'BLUE'
    ? { north: -VERSUS_HALF_SEPARATION_M, heading: 0 }
    : { north: VERSUS_HALF_SEPARATION_M, heading: Math.PI }
}

function startSpeed(input: MultiplayerSpawnInput, wantedMS = SPAWN_SPEED_MS): number {
  return Math.min(wantedMS, input.maxSpeedMS ?? Infinity)
}

/** A point on the FFA ring at `angle`, facing the centre. */
function ringPose(angle: number, altM: number, speed: number): SpawnPose {
  const n = FFA_RING_RADIUS_M * Math.cos(angle)
  const e = FFA_RING_RADIUS_M * Math.sin(angle)
  return levelPose(n, e, -altM, angle + Math.PI, speed)
}

function nearestDistance(p: Vec3, others: readonly Vec3[]): number {
  let nearest = Infinity
  for (const o of others) nearest = Math.min(nearest, Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]))
  return nearest
}

/** First spawn of a sortie. */
export function initialSpawn(input: MultiplayerSpawnInput): SpawnPose {
  if (input.kind === 'versus' && input.freeForAll) {
    return ringPose(input.slot * GOLDEN_ANGLE_RAD, VERSUS_ALT_M + input.slot * SLOT_STACK_M, startSpeed(input))
  }
  if (input.kind === 'versus') {
    const side = sideOf(input.team)
    // East is to the right when facing north, left when facing south. Mirror
    // so slot 1 is always on the leader's right.
    const east = lateralOffset(input.slot) * Math.cos(side.heading)
    return levelPose(side.north, east, -(VERSUS_ALT_M + input.slot * SLOT_STACK_M), side.heading, startSpeed(input))
  }

  // Co-op: a formation on the scenario start, so AI placed relative to the
  // host still lies ahead of everyone.
  const [n0, e0, d0] = input.scenarioPositionNED
  const [vn, ve] = input.scenarioVelocityNED
  const heading = Math.atan2(ve, vn)
  const speed = startSpeed(input, Math.hypot(vn, ve) || SPAWN_SPEED_MS)
  const lat = lateralOffset(input.slot)
  // Right of track is (−sin h, cos h) in (N, E).
  const n = n0 - Math.sin(heading) * lat
  const e = e0 + Math.cos(heading) * lat
  return levelPose(n, e, d0 - input.slot * SLOT_STACK_M, heading, speed)
}

/**
 * A spawn after being shot down. Versus: somewhere on your own side's line,
 * picking the candidate furthest from any enemy so nobody respawns into a
 * gun solution. Co-op: near the scenario start.
 */
export function respawnPose(
  input: MultiplayerSpawnInput,
  enemyPositionsNED: readonly Vec3[],
  rng: () => number = Math.random,
): SpawnPose {
  if (input.kind === 'coop') {
    const base = initialSpawn(input)
    const ang = rng() * Math.PI * 2
    const r = rng() * COOP_RESPAWN_RADIUS_M
    const [n, e, d] = base.positionNED
    const [vn, ve] = base.velocityNED
    return levelPose(n + r * Math.cos(ang), e + r * Math.sin(ang), d, Math.atan2(ve, vn), Math.hypot(vn, ve))
  }

  if (input.freeForAll) {
    let best: SpawnPose | null = null
    let bestScore = -Infinity
    for (let i = 0; i < RESPAWN_CANDIDATES; i++) {
      const cand = ringPose(rng() * Math.PI * 2, VERSUS_ALT_M + rng() * 1000, startSpeed(input))
      const score = nearestDistance(cand.positionNED, enemyPositionsNED)
      if (score > bestScore) { bestScore = score; best = cand }
    }
    return best!
  }

  const side = sideOf(input.team)
  const alongSign = side.heading === 0 ? -1 : 1   // back toward our own rear
  let best: SpawnPose | null = null
  let bestScore = -Infinity
  for (let i = 0; i < RESPAWN_CANDIDATES; i++) {
    const n = side.north + alongSign * rng() * RESPAWN_ALONG_M
    const e = (rng() * 2 - 1) * RESPAWN_LATERAL_M
    const d = -(VERSUS_ALT_M + rng() * 1000)
    const nearest = nearestDistance([n, e, d], enemyPositionsNED)
    if (nearest > bestScore) {
      bestScore = nearest
      best = levelPose(n, e, d, side.heading, startSpeed(input))
    }
  }
  return best!
}
