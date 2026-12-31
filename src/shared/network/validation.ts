import type {
  AirHit, CasPassFacts, CasTally, GroundHit, GroundManifestUnit, CombatBatch, HitEvent, MatchConfig, NetAIEntity, NetGroundFire, NetPlayerProfile, NetPlayerState,
  NetCasPass, NetCasPasses, NetCasResult, NetCasResultPass, NetCasWeapon, NetRadarState, NetWeaponFx, NetWeaponImpact,
} from './MultiplayerTypes'
import { CAS_DEVIATION_KINDS, CAS_END_REASONS, CAS_PASS_EFFECTS, CAS_WEAPON_FAMILIES, DEFAULT_TEAM, MAX_CAS_LOST_JETS, MAX_CAS_PASSES, MAX_CAS_PASSES_PER_PILOT, GROUND_SPAWN_ROLES, type GroundSpawnRole, MAX_NET_AI_ENTITIES, MAX_NET_RADAR_TRACKS, MAX_NET_STORES, MAX_NET_DAMAGE_PARTS, isTeam } from './MultiplayerTypes'
// Wire ids only: the registry is pure literals, so the standalone server stays
// independent of renderer assets.
import { isAircraftId, WEAPON_IDS } from '../registry/ids'
import { COMPASS, CORRECTION_MAX_M, GROUND_UNIT_RULES, isGroundDamageKind, scenarioRules } from '../combat/groundRules'

export const MAX_MESSAGE_BYTES = 64 * 1024
export const MAX_BATCH_AIR = 32
export const MAX_HIT_PARTS = 8
export const MAX_PART_REPEATS = 30
export const MAX_BATCH_GROUND = 32
/** Rounds one ground entry may stand for. */
export const MAX_GROUND_ROUNDS = 30
export const MAX_GROUND_UNITS = 64
export const MAX_HIT_SEVERITY: Readonly<Record<HitEvent['weapon'], number>> = Object.freeze({
  GUN: 1.0,
  MISSILE: 1.15,
  /** The heaviest anti-aircraft round, and a dead-centre SAM; a test reads both from the catalogs. */
  AAA: 0.045,
  SAM: 1.15,
})
export const VALID_DAMAGE_ZONES = new Set<string>([
  'ENGINE', 'WING_LEFT', 'WING_RIGHT', 'FUSELAGE', 'TAIL', 'COCKPIT',
])
export const VALID_RADAR_MODES = new Set<string>(['OFF', 'RWS', 'TWS', 'STT', 'GMTI'])

/** Slightly above longest in-game gun (M61A1 3000 m). */
export const GUN_HIT_MAX_RANGE_M = 4000
/** Slightly above longest in-game missile (R-77 65000 m). */
export const MISSILE_HIT_MAX_RANGE_M = 70000
/** Extra slack for latency and one-frame movement between peers. */
export const HIT_RANGE_SLACK_M = 500

export function isVec3(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every(x => typeof x === 'number' && isFinite(x))
}

export function isVec4(v: unknown): v is [number, number, number, number] {
  return Array.isArray(v) && v.length === 4 && v.every(x => typeof x === 'number' && isFinite(x))
}

export const MAX_CALLSIGN_LENGTH = 24

/**
 * Strip anything that would let a callsign misrepresent itself on someone
 * else's screen. It is rendered as text on every other client, so control
 * characters (including the bidirectional overrides, which can visually
 * reorder surrounding text) and runs of whitespace are collapsed out before
 * the length limit is applied.
 *
 * Returns an empty string if nothing usable is left; callers fall back to the
 * peer id.
 */
export function sanitizeCallsign(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw
    // Tab / newline / carriage return become spaces, so a pasted two-line name
    // reads as two words rather than having them run together.
    .replace(/[\t\n\r]/g, ' ')
    // Everything else non-printable is dropped outright. The \u2028-\u202e and
    // \u2060-\u206f ranges include the bidirectional overrides, which can
    // visually reorder or hide text around them on the receiving client.
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CALLSIGN_LENGTH)
}

export function isValidProfile(p: unknown): p is NetPlayerProfile {
  if (typeof p !== 'object' || p === null) return false
  const o = p as Record<string, unknown>
  if (!isAircraftId(o['aircraftId'])) {
    return false
  }
  const callsign = o['callsign']
  if (callsign !== undefined && (typeof callsign !== 'string' || callsign.length > MAX_CALLSIGN_LENGTH * 4)) {
    return false
  }
  const team = o['team']
  if (team !== undefined && !isTeam(team)) return false
  const ready = o['ready']
  if (ready !== undefined && typeof ready !== 'boolean') return false
  return true
}

/**
 * Normalize an accepted profile — call after `isValidProfile`.
 *
 * The team is always stamped, even when the sender omitted it, so downstream
 * code never has to decide what an absent side means. That matters: a peer
 * whose team is ambiguous would be shootable by one client and not another.
 */
export function sanitizeProfile(p: NetPlayerProfile): NetPlayerProfile {
  const callsign = sanitizeCallsign(p.callsign)
  const team = isTeam(p.team) ? p.team : DEFAULT_TEAM
  const ready = p.ready === true
  return callsign
    ? { aircraftId: p.aircraftId, callsign, team, ready }
    : { aircraftId: p.aircraftId, team, ready }
}

function isAirHit(entry: unknown): entry is AirHit {
  if (typeof entry !== 'object' || entry === null) return false
  const { sourceId, targetId, weapon, parts } = entry as Record<string, unknown>
  if (typeof sourceId !== 'string' || sourceId.length === 0 || sourceId.length > 96 ||
      typeof targetId !== 'string' || targetId.length === 0 || targetId.length > 96 || sourceId === targetId ||
      typeof weapon !== 'string' || !Object.hasOwn(MAX_HIT_SEVERITY, weapon) ||
      !Array.isArray(parts) || parts.length === 0 || parts.length > MAX_HIT_PARTS) return false

  const limit = MAX_HIT_SEVERITY[weapon as HitEvent['weapon']]
  return parts.every(part => {
    if (!Array.isArray(part) || part.length !== 3) return false
    const [zone, severity, repeats] = part as unknown[]
    return typeof zone === 'string' && VALID_DAMAGE_ZONES.has(zone) &&
      typeof severity === 'number' && Number.isFinite(severity) && severity >= 0 && severity <= limit &&
      typeof repeats === 'number' && Number.isInteger(repeats) && repeats >= 1 && repeats <= MAX_PART_REPEATS
  })
}

function isGroundHit(entry: unknown): entry is GroundHit {
  if (typeof entry !== 'object' || entry === null) return false
  const { targetId, kind, raw, rounds } = entry as Record<string, unknown>
  return typeof targetId === 'string' && targetId.length > 0 && targetId.length <= 96 &&
    isGroundDamageKind(kind) &&
    typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 &&
    typeof rounds === 'number' && Number.isInteger(rounds) && rounds >= 1 && rounds <= MAX_GROUND_ROUNDS
}

function isBoundedList<T>(v: unknown, max: number, isEntry: (entry: unknown) => entry is T): v is T[] {
  return Array.isArray(v) && v.length > 0 && v.length <= max && v.every(isEntry)
}

/** Either list may be left out, but not both, and a list that is sent holds something. */
export function isValidCombatBatch(batch: unknown): batch is CombatBatch {
  if (typeof batch !== 'object' || batch === null) return false
  const { air, ground, epoch } = batch as Record<string, unknown>
  if (air === undefined && ground === undefined) return false
  if (epoch !== undefined && !(Number.isInteger(epoch) && (epoch as number) >= 0)) return false
  return (air === undefined || isBoundedList(air, MAX_BATCH_AIR, isAirHit)) &&
    (ground === undefined || isBoundedList(ground, MAX_BATCH_GROUND, isGroundHit))
}

/** The host's unit list: known types, unique ids of this scenario, all or nothing. */
export function isValidGroundManifest(units: unknown, scenarioId: string): units is GroundManifestUnit[] {
  const prefix = `gt:${scenarioId}:`
  const seen = new Set<string>()
  const { casTasks } = scenarioRules(scenarioId)
  const valid = isBoundedList(units, MAX_GROUND_UNITS, (entry): entry is GroundManifestUnit => {
    if (typeof entry !== 'object' || entry === null) return false
    const { id, unitType, team, positionNED, phaseId, role } = entry as Record<string, unknown>
    if (typeof id !== 'string' || id.length > 96 || !id.startsWith(prefix) || seen.has(id)) return false
    seen.add(id)
    return typeof unitType === 'string' && Object.hasOwn(GROUND_UNIT_RULES, unitType) &&
      isTeam(team) && isVec3(positionNED) &&
      (phaseId === null || (typeof phaseId === 'string' && phaseId.length <= 64)) &&
      (role === undefined ? !casTasks : GROUND_SPAWN_ROLES.includes(role as GroundSpawnRole)) &&
      (role !== 'TARGET' || team === 'RED') && (role !== 'FRIENDLY' || team === 'BLUE') &&
      (!casTasks || casTasks.some(t => t.id === phaseId))
  })
  // A tasking with nothing to destroy could never be finished.
  return valid && (!casTasks || casTasks.every(t => units.some(u => u.phaseId === t.id && u.role === 'TARGET')))
}

/** Whether the objective exists and is open is for the mission to say. */
export function isValidObjectiveMet(msg: Record<string, unknown>): boolean {
  const { startedAtMs, leg, objectiveId } = msg
  return Number.isFinite(startedAtMs) && Number.isInteger(leg) && (leg as number) >= 0 &&
    typeof objectiveId === 'string' && objectiveId.length > 0 && objectiveId.length <= 64
}

/** Whether the target is one of the open task is for the mission to say. */
export function isValidCasMarkRequest(msg: Record<string, unknown>): boolean {
  const { startedAtMs, task, aimId } = msg
  return Number.isFinite(startedAtMs) && Number.isInteger(task) && (task as number) >= 0 &&
    typeof aimId === 'string' && aimId.length > 0 && aimId.length <= 96
}

/** Known unit types, each once; left out, not empty, when there are none. */
function isCasTallyList(v: unknown): boolean {
  const seen = new Set<string>()
  return v === undefined || isBoundedList(v, MAX_GROUND_UNITS, (entry): entry is CasTally => {
    if (typeof entry !== 'object' || entry === null) return false
    const { targetId, count } = entry as Record<string, unknown>
    if (typeof targetId !== 'string' || !Object.hasOwn(GROUND_UNIT_RULES, targetId) || seen.has(targetId)) return false
    seen.add(targetId)
    return Number.isInteger(count) && (count as number) >= 1 && (count as number) <= MAX_GROUND_UNITS
  })
}

/** Only what the JTAC has words for: fifty metres, then the hundreds. */
function isCasCorrection(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false
  const { direction, metres } = v as Record<string, unknown>
  return COMPASS.includes(direction as string) && typeof metres === 'number' &&
    (metres === 50 || (metres >= 100 && metres <= CORRECTION_MAX_M && metres % 100 === 0))
}

/** Either way over the wire. Whether the sender destroyed that much is for the ledger to say. */
export function isValidCasReport(msg: object): msg is { startedAtMs: number } & CasPassFacts {
  const { startedAtMs, task, effect, destroyed, correction, remaining } = msg as Record<string, unknown>
  return Number.isFinite(startedAtMs) && Number.isInteger(task) && (task as number) >= 0 &&
    CAS_PASS_EFFECTS.includes(effect as CasPassFacts['effect']) &&
    (effect === 'destroyed') === (destroyed !== undefined) && isCasTallyList(destroyed) && isCasTallyList(remaining) &&
    (correction === undefined || (destroyed === undefined && isCasCorrection(correction)))
}

export const MAX_AI_LABEL_LENGTH = 24

export function isValidAIEntity(v: unknown): v is NetAIEntity {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return (
    typeof o['id'] === 'string' && o['id'].length > 0 && o['id'].length <= 96 &&
    isAircraftId(o['aircraftId']) &&
    isTeam(o['team']) &&
    typeof o['label'] === 'string' && o['label'].length <= MAX_AI_LABEL_LENGTH * 4 &&
    isValidPlayerState(o['state'])
  )
}

/**
 * Validate a whole `ai-state` frame.
 *
 * All or nothing: the frame is the complete set of live AI, so accepting a
 * partially valid one would silently despawn whatever came after the bad entry.
 */
export function isValidAIStateFrame(v: unknown): v is NetAIEntity[] {
  return Array.isArray(v) && v.length <= MAX_NET_AI_ENTITIES && v.every(isValidAIEntity)
}

/** Trim an accepted AI entity — the label is rendered on every other client. */
export function sanitizeAIEntity(e: NetAIEntity): NetAIEntity {
  return { ...e, label: sanitizeCallsign(e.label).slice(0, MAX_AI_LABEL_LENGTH) }
}

/** Upper bounds on host-supplied match rules — a hostile host must not be able
 *  to set a match that never ends or a timer that overflows a setTimeout. */
export const MAX_SCORE_LIMIT = 500
export const MAX_TIME_LIMIT_SEC = 2 * 60 * 60

export function isValidMatchConfig(c: unknown): c is MatchConfig {
  if (typeof c !== 'object' || c === null) return false
  const o = c as Record<string, unknown>
  if (o['mode'] !== 'TDM' && o['mode'] !== 'FFA') return false
  const scenarioId = o['scenarioId']
  if (scenarioId !== undefined && (typeof scenarioId !== 'string' || scenarioId.length > 64)) {
    return false
  }
  const score = o['scoreLimit']
  const time = o['timeLimitSec']
  return (
    typeof score === 'number' && Number.isInteger(score) && score >= 1 && score <= MAX_SCORE_LIMIT &&
    typeof time === 'number' && Number.isFinite(time) && time >= 0 && time <= MAX_TIME_LIMIT_SEC
  )
}

export function isValidRadarState(r: unknown): r is NetRadarState {
  if (typeof r !== 'object' || r === null) return false
  const o = r as Record<string, unknown>
  return (
    VALID_RADAR_MODES.has(String(o['mode'])) &&
    (o['sttTargetId'] === null || typeof o['sttTargetId'] === 'string') &&
    (o['trackIds'] === undefined || (
      Array.isArray(o['trackIds']) && o['trackIds'].length <= MAX_NET_RADAR_TRACKS &&
      o['trackIds'].every(id => typeof id === 'string' && id.length <= 64)
    ))
  )
}

/** Upper bounds — reject absurd payloads from a buggy or hostile client. */
export const MAX_NET_MISSILES = 32
export const MAX_NET_FLARES = 240
export const MAX_NET_CHAFF = 240

function isNetMissile(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return (
    typeof o['id'] === 'string' && o['id'].length > 0 && o['id'].length <= 96 &&
    isVec3(o['positionNED']) &&
    isVec3(o['velocityNED']) &&
    typeof o['targetEntityId'] === 'string' && o['targetEntityId'].length <= 96 &&
    typeof o['active'] === 'boolean' &&
    (o['weaponId'] === undefined || (typeof o['weaponId'] === 'string' && o['weaponId'].length <= 32)) &&
    (o['motorSec'] === undefined || (typeof o['motorSec'] === 'number' && Number.isFinite(o['motorSec'])))
  )
}

/** One round a site at most, and every unit on the field tracking or firing. */
export const MAX_NET_GROUND_MISSILES = 32
export const MAX_NET_GROUND_TRACKS = 64
export const MAX_NET_GROUND_BURSTS = 64
export const MAX_NET_GROUND_AMMO = 64
export const MAX_NET_BURST_ROUNDS = 200

const isEntityId = (v: unknown): boolean => typeof v === 'string' && v.length > 0 && v.length <= 96
/** A count that is left out says nothing. */
const isAmmoCount = (v: unknown): boolean => v === undefined || (Number.isInteger(v) && (v as number) >= 0)

/** All or nothing, like an `ai-state` frame; an empty one is how the others hear that it is over. */
export function isValidGroundFire(frame: unknown): frame is NetGroundFire {
  if (typeof frame !== 'object' || frame === null) return false
  const { missiles, tracks, bursts, ammo } = frame as Record<string, unknown>
  if (ammo !== undefined &&
    !(Array.isArray(ammo) && ammo.length <= MAX_NET_GROUND_AMMO && ammo.every(isNetGroundAmmo))) return false
  return Array.isArray(missiles) && missiles.length <= MAX_NET_GROUND_MISSILES &&
    missiles.every(m => isNetMissile(m) && isEntityId((m as Record<string, unknown>)['shooterId'])) &&
    Array.isArray(tracks) && tracks.length <= MAX_NET_GROUND_TRACKS &&
    tracks.every(t => {
      if (typeof t !== 'object' || t === null) return false
      const { unitId, targetId, engaging } = t as Record<string, unknown>
      return isEntityId(unitId) && isEntityId(targetId) && typeof engaging === 'boolean'
    }) &&
    Array.isArray(bursts) && bursts.length <= MAX_NET_GROUND_BURSTS && bursts.every(isNetGunBurst)
}

/** Releases, or impacts, in one `weapon-fx`. */
export const MAX_WEAPON_FX = 16
/** Far outside the world, far faster than a rocket and far longer than a message is held: beyond these is junk. */
const MAX_FX_COORDINATE_M = 1e7
const MAX_FX_SPEED_MS = 3000
const MAX_FX_AGE_SEC = 10
const WEAPON_ID_SET: ReadonlySet<unknown> = new Set(WEAPON_IDS)

const isFxPoint = (v: unknown): boolean => isVec3(v) && v.every(x => Math.abs(x) <= MAX_FX_COORDINATE_M)

/** All or nothing: known weapons, each id once in a list, and no empty list. */
export function isValidWeaponFx(fx: unknown): fx is NetWeaponFx {
  if (typeof fx !== 'object' || fx === null) return false
  const { release, impact } = fx as Record<string, unknown>
  if (release === undefined && impact === undefined) return false
  const isList = (list: unknown, isEntry: (entry: Record<string, unknown>) => boolean): boolean => {
    const seen = new Set<unknown>()
    return isBoundedList(list, MAX_WEAPON_FX, (entry): entry is NetWeaponImpact => {
      if (typeof entry !== 'object' || entry === null) return false
      const { id, weaponId, positionNED, ageSec } = entry as Record<string, unknown>
      if (!isEntityId(id) || seen.has(id)) return false
      seen.add(id)
      return WEAPON_ID_SET.has(weaponId) && isFxPoint(positionNED) &&
        (ageSec === undefined || (typeof ageSec === 'number' && ageSec >= 0 && ageSec <= MAX_FX_AGE_SEC)) &&
        isEntry(entry as Record<string, unknown>)
    })
  }
  return (release === undefined || isList(release, ({ velocityNED, aimNED }) =>
    isVec3(velocityNED) && Math.hypot(...velocityNED) <= MAX_FX_SPEED_MS &&
    (aimNED === undefined || isFxPoint(aimNED)))) &&
    (impact === undefined || isList(impact, () => true))
}

/** Each entry once; empty when there are none. */
function isDistinctList(v: unknown, max: number, isEntry: (entry: unknown) => boolean): boolean {
  return Array.isArray(v) && v.length <= max && new Set(v).size === v.length && v.every(isEntry)
}

function isCasWeapon(v: unknown): v is NetCasWeapon {
  if (typeof v !== 'object' || v === null) return false
  const { weaponId, family, count, onThreat, exemptWp } = v as Record<string, unknown>
  const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_GUN_ROUNDS
  return CAS_WEAPON_FAMILIES.includes(family as NetCasWeapon['family']) &&
    (family === 'gun' ? weaponId === 'gun' : WEAPON_ID_SET.has(weaponId)) &&
    isCount(count) && isCount(onThreat) && isCount(exemptWp) && onThreat + exemptWp <= count
}

function isCasResultPass(v: unknown): v is NetCasResultPass {
  if (typeof v !== 'object' || v === null) return false
  const { taskId, weapons, deviations, wrongIds, friendlyIds } = v as Record<string, unknown>
  return typeof taskId === 'string' && taskId.length > 0 && taskId.length <= 64 &&
    isBoundedList(weapons, WEAPON_IDS.length + 1, isCasWeapon) && new Set(weapons.map(w => w.weaponId)).size === weapons.length &&
    isDistinctList(deviations, CAS_DEVIATION_KINDS.length, kind =>
      CAS_DEVIATION_KINDS.includes(kind as NetCasResultPass['deviations'][number])) &&
    isDistinctList(wrongIds, MAX_GROUND_UNITS, isEntityId) && isDistinctList(friendlyIds, MAX_GROUND_UNITS, isEntityId)
}

/** Whether the task is open and the units are what he says they are is for the server to look up. */
export function isValidCasPasses(msg: object): msg is NetCasPasses {
  const { startedAtMs, sortie, passes, final } = msg as Record<string, unknown>
  const numbers = new Set<number>()
  return Number.isFinite(startedAtMs) && Number.isSafeInteger(sortie) && (sortie as number) >= 0 && typeof final === 'boolean' &&
    ((final && Array.isArray(passes) && passes.length === 0) ||
      isBoundedList(passes, MAX_CAS_PASSES_PER_PILOT, (entry): entry is NetCasPass => {
        if (!isCasResultPass(entry)) return false
        const { passId } = entry as NetCasPass
        if (!Number.isSafeInteger(passId) || passId < 1 || numbers.has(passId)) return false
        numbers.add(passId)
        return true
      }))
}

export function isValidCasResult(msg: object): msg is NetCasResult {
  const { startedAtMs, outcome, reason, passes, lostJets } = msg as Record<string, unknown>
  return Number.isFinite(startedAtMs) && (outcome === 'success' || outcome === 'failure') &&
    CAS_END_REASONS.includes(reason as NetCasResult['reason']) &&
    Array.isArray(passes) && passes.length <= MAX_CAS_PASSES && passes.every(isCasResultPass) &&
    Number.isInteger(lostJets) && (lostJets as number) >= 0 && (lostJets as number) <= MAX_CAS_LOST_JETS
}

function isNetGroundAmmo(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false
  const { unitId, sam, gun } = v as Record<string, unknown>
  return isEntityId(unitId) && isAmmoCount(sam) && isAmmoCount(gun)
}

function isNetGunBurst(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false
  const { unitId, direction, rounds } = v as Record<string, unknown>
  return isEntityId(unitId) &&
    isVec3(direction) && Math.abs(Math.hypot(...direction) - 1) <= 0.01 &&
    Number.isInteger(rounds) && (rounds as number) >= 1 && (rounds as number) <= MAX_NET_BURST_ROUNDS
}

function isNetCountermeasures(v: unknown): boolean {
  // `null` is the valid "unchanged since last snapshot" sentinel.
  if (v === null) return true
  if (typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  const flares = o['flares']
  const chaff = o['chaffClouds']
  if (!Array.isArray(flares) || !Array.isArray(chaff)) return false
  if (flares.length > MAX_NET_FLARES || chaff.length > MAX_NET_CHAFF) return false
  return (
    flares.every(f => {
      if (typeof f !== 'object' || f === null) return false
      const fo = f as Record<string, unknown>
      return isVec3(fo['positionNED']) && isVec3(fo['velocityNED']) &&
        typeof fo['heatSignatureKW'] === 'number' && isFinite(fo['heatSignatureKW']) &&
        typeof fo['ageSec'] === 'number' && isFinite(fo['ageSec']) &&
        (fo['burnSec'] === undefined || (typeof fo['burnSec'] === 'number' && fo['burnSec'] > 0 && fo['burnSec'] <= 30))
    }) &&
    chaff.every(c => {
      if (typeof c !== 'object' || c === null) return false
      const co = c as Record<string, unknown>
      return isVec3(co['positionNED']) && isVec3(co['velocityNED']) &&
        typeof co['rcsM2'] === 'number' && isFinite(co['rcsM2']) &&
        typeof co['ageSec'] === 'number' && isFinite(co['ageSec'])
    })
  )
}

/** Ten bits: see the renderer's `encodeDeckGear`. */
const MAX_NET_DECK_GEAR = 1023
/** Far above any magazine: a count over this is junk. */
export const MAX_GUN_ROUNDS = 100_000
/** More bays than any airframe has. */
const MAX_NET_OPEN_BAYS = 255

function isNetStoreList(v: unknown): boolean {
  const short = (x: unknown): boolean => typeof x === 'string' && x.length > 0 && x.length <= 32
  return Array.isArray(v) && v.length <= MAX_NET_STORES && v.every(t =>
    Array.isArray(t) && t.length === 3 && short(t[0]) && short(t[1]) && short(t[2]))
}

export function isValidPlayerState(s: unknown): s is NetPlayerState {
  if (typeof s !== 'object' || s === null) return false
  const o = s as Record<string, unknown>
  return (
    isVec3(o['positionNED']) &&
    isVec3(o['velocityNED']) &&
    isVec4(o['attitudeQuat']) &&
    typeof o['throttle'] === 'number' && o['throttle'] >= 0 && o['throttle'] <= 1 &&
    typeof o['ejected'] === 'boolean' &&
    typeof o['structuralFailure'] === 'boolean' &&
    (o['flaps'] === undefined || o['flaps'] === 0 || o['flaps'] === 1 || o['flaps'] === 2) &&
    (o['fuelDumping'] === undefined || typeof o['fuelDumping'] === 'boolean') &&
    (o['gearDown'] === undefined || typeof o['gearDown'] === 'boolean') &&
    (o['speedBrake'] === undefined || typeof o['speedBrake'] === 'boolean') &&
    (o['deckGear'] === undefined || (Number.isInteger(o['deckGear']) &&
      (o['deckGear'] as number) >= 0 && (o['deckGear'] as number) <= MAX_NET_DECK_GEAR)) &&
    (o['openBays'] === undefined || (Number.isInteger(o['openBays']) &&
      (o['openBays'] as number) >= 0 && (o['openBays'] as number) <= MAX_NET_OPEN_BAYS)) &&
    (o['damageParts'] === undefined || (Number.isInteger(o['damageParts']) &&
      (o['damageParts'] as number) >= 0 && (o['damageParts'] as number) <= MAX_NET_DAMAGE_PARTS)) &&
    (o['gunRounds'] === undefined || (Number.isInteger(o['gunRounds']) &&
      (o['gunRounds'] as number) >= 0 && (o['gunRounds'] as number) <= MAX_GUN_ROUNDS)) &&
    (o['stores'] === undefined || isNetStoreList(o['stores'])) &&
    isValidRadarState(o['radar']) &&
    Array.isArray(o['missiles']) && o['missiles'].length <= MAX_NET_MISSILES &&
    o['missiles'].every(isNetMissile) &&
    isNetCountermeasures(o['countermeasures'])
  )
}

export function nedDistanceM(
  a: [number, number, number],
  b: [number, number, number],
): number {
  const dn = a[0] - b[0]
  const de = a[1] - b[1]
  const dd = a[2] - b[2]
  return Math.sqrt(dn * dn + de * de + dd * dd)
}

/** Range/geometry sanity check — rejects hits that are impossible given peer positions. */
export function isPlausibleHit(
  hit: Pick<HitEvent, 'weapon'>,
  sourceState: NetPlayerState,
  targetState: NetPlayerState,
): boolean {
  if (targetState.ejected) return false

  const distM = nedDistanceM(sourceState.positionNED, targetState.positionNED)
  const maxRangeM = hit.weapon === 'GUN' ? GUN_HIT_MAX_RANGE_M : MISSILE_HIT_MAX_RANGE_M
  return distM <= maxRangeM + HIT_RANGE_SLACK_M
}
