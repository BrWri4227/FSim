export type MultiplayerMode = 'single' | 'host' | 'join'

/**
 * The port both halves of the project agree on.
 *
 * The lobby and the head-less server used to default to different numbers
 * (45454 and 8080), so a player following docs/dedicated-server.md and a player
 * using the in-app host never met. Concurrent sessions on one box are separate
 * processes on separate ports, so this is only the starting point — the player
 * edits it, and the choice is persisted.
 */
export const DEFAULT_SESSION_PORT = 45454

/** Ports a player may type. Below 1024 needs privileges no game should ask for. */
export const MIN_SESSION_PORT = 1024
export const MAX_SESSION_PORT = 65535

/**
 * Bumped whenever the wire format changes in a way an older build cannot read.
 *
 * Version 3 covers per-weapon hit limits, combat batches, server-owned ground
 * units, a separate battlefield simulator role, and air-defence hits. Phase
 * 13.1 adds its multiplayer weapon and co-op CAS messages under version 3.
 */
export const PROTOCOL_VERSION = 3

/** How every socket is closed when the host quits. Only the two together mean that; a crash says nothing. */
export const HOST_ENDED_CODE = 1001
export const HOST_ENDED_REASON = 'The host ended the session.'

/**
 * What a build calls itself when it cannot tell: vitest, the standalone
 * browser renderer, a head-less server started without one. Matches anything,
 * because there is nothing real to compare.
 */
export const UNKNOWN_BUILD = 'dev'

/**
 * Whether two builds may share a session.
 *
 * The protocol version only says the *wire* lines up. Physics, damage and
 * missile tuning change several times a day, and two friends on builds a day
 * apart would fly measurably different jets and disagree about who hit whom
 * without anything on screen saying why. So a session is pinned to one build.
 */
export function buildsCompatible(a: string, b: string): boolean {
  return a === UNKNOWN_BUILD || b === UNKNOWN_BUILD || a === b
}

// Fetch port blocking, restricted to the user-selectable range.
// https://fetch.spec.whatwg.org/#port-blocking
const blockedPorts = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566,
  6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
])

export function sessionPortError(port: number): string {
  if (blockedPorts.has(port)) return `Port ${port} is blocked by WebSocket clients. Choose another port.`
  return `Port must be a whole number from ${MIN_SESSION_PORT} to ${MAX_SESSION_PORT}.`
}

export function isValidSessionPort(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_SESSION_PORT &&
    value <= MAX_SESSION_PORT && !blockedPorts.has(value)
  )
}

export interface MultiplayerConfig {
  mode: MultiplayerMode
  host: string
  port: number
}

export type DamageZone = 'ENGINE' | 'WING_LEFT' | 'WING_RIGHT' | 'FUSELAGE' | 'TAIL' | 'COCKPIT'

export type RadarMode = 'OFF' | 'RWS' | 'TWS' | 'STT' | 'GMTI'

/**
 * Which side a pilot is on. Deliberately independent of the aircraft's nation:
 * a friends session should be able to put any two people on the same side
 * without dictating what they fly.
 */
export type Team = 'BLUE' | 'RED'

export const TEAMS: readonly Team[] = ['BLUE', 'RED']

/** Receivers default to this when a peer sends no team (older build). */
export const DEFAULT_TEAM: Team = 'BLUE'

export function isTeam(v: unknown): v is Team {
  return v === 'BLUE' || v === 'RED'
}

export function opposingTeam(team: Team): Team {
  return team === 'BLUE' ? 'RED' : 'BLUE'
}

/**
 * What a server says about itself to anyone who asks, without joining.
 *
 * Concurrent sessions on one box are separate processes on separate ports, so
 * `name` is what tells "Dogfight A" on 45454 from "Dogfight B" on 45455.
 */
export interface ServerInfo {
  name: string
  description: string | null
  players: number
  maxPlayers: number
  /** Whether a password is needed to join. The password itself is never sent. */
  requiresPassword: boolean
  protocolVersion: number
  /**
   * The game build this session is pinned to, or null while nobody is in it.
   * Optional so a probe of an older server still parses.
   */
  build?: string | null
  match: MatchState
  config: MatchConfig
}

/**
 * One AI aircraft, as the room's host sees it.
 *
 * AI is simulated by the host and nobody else. Each client used to run its own
 * unreplicated copy from the same descriptor, which diverged within seconds:
 * everyone fought a private set of bandits and reported kills nobody else saw.
 * That is why AI was suppressed outright in a live session, and why multiplayer
 * was Dogfight-only.
 *
 * The pose reuses [NetPlayerState] so the same validation, quantisation and
 * interpolation apply as for a human — on the receiving side an AI *is* just
 * another remote aircraft.
 */
export interface NetAIEntity {
  /** The host's own entity id for it. Unique because only one peer sends these. */
  id: string
  aircraftId: string
  /** Which side it fights for, so the existing team filtering handles it. */
  team: Team
  /** Shown on the HUD like a callsign. */
  label: string
  state: NetPlayerState
}

/** Ceiling on one `ai-state` frame — a scenario with more than this is a bug. */
export const MAX_NET_AI_ENTITIES = 32

/** Why a join was refused. Each maps to a specific line in the lobby. */
export type JoinRejectionReason = 'full' | 'bad-password' | 'version' | 'build'

export interface NetPlayerProfile {
  aircraftId: string
  /**
   * Display name shown to every other client. Optional so a client on an older
   * build still validates; receivers fall back to the peer id.
   */
  callsign?: string
  /**
   * Side this pilot is fighting for. Optional for the same reason as callsign —
   * a peer that omits it is treated as [DEFAULT_TEAM].
   */
  team?: Team
  /**
   * Lobby ready state. Lives on the profile rather than in its own message
   * because it changes at the same cadence as the callsign and the team, and
   * the roster broadcast already carries all three.
   */
  ready?: boolean
}

/** What the host sets before a match starts. */
export interface MatchConfig {
  /**
   * TDM: two sides, team score to `scoreLimit`. FFA: everyone is hostile to
   * everyone, and the first pilot to `scoreLimit` kills wins; teams are ignored.
   */
  mode: 'TDM' | 'FFA'
  /** Team kills that end the match. */
  scoreLimit: number
  /** Wall-clock cap. Whoever leads when it expires wins. */
  timeLimitSec: number
  /**
   * Scenario everyone flies. The host owns it because AI, time of day and
   * weather all come from it, and two pilots on different scenarios would be
   * flying measurably different air.
   *
   * Optional so a peer on an older build still validates; receivers fall back
   * to Dogfight, which is what a session used to be locked to.
   */
  scenarioId?: string
}

export type MatchPhase = 'LOBBY' | 'LIVE' | 'ENDED'

export interface TeamScores {
  BLUE: number
  RED: number
}

/**
 * The JTAC's one mark for the team. The number and the target decide where it
 * stands, so every game puts it at the same point.
 */
export interface CasMark {
  /** Counts the marks of a match, from 1. */
  seq: number
  /** The target it is aimed at. */
  aimId: string
  /** Seconds since it was granted, as the message was sent. Machines' clocks differ, so no time is given. */
  ageSec: number
}

/** What a pass did to its task's targets: `other` struck only some other enemy unit. */
export const CAS_PASS_EFFECTS = ['destroyed', 'damaged', 'other', 'none'] as const

/** How many ground units of one type. */
export interface CasTally {
  targetId: string
  count: number
}

/** The JTAC's damage report on one pass, as facts: every game makes the call out of them itself. */
export interface CasPassFacts {
  /** Index of the tasking it was flown on. */
  task: number
  effect: typeof CAS_PASS_EFFECTS[number]
  /** Targets the pilot destroyed; left out when there are none. */
  destroyed?: readonly CasTally[]
  /** Where to move the next weapon, for a pass that destroyed nothing. */
  correction?: { direction: string; metres: number }
}

/** Weapons as a CAS attack is judged by them. */
export const CAS_WEAPON_FAMILIES = [
  'gun', 'maverick', 'bomb', 'lgb', 'jdam', 'cluster', 'rocket', 'rocket_wp', 'aam',
] as const
/** The mistakes a CAS pass can hold. */
export const CAS_DEVIATION_KINDS = [
  'ATTACK_HEADING', 'MIN_ALTITUDE', 'MAX_ALTITUDE', 'RESTRICTED_SECTOR', 'WRONG_ORDNANCE',
  'WRONG_TARGET', 'RELEASED_AFTER_ABORT', 'DANGER_CLOSE', 'FRIENDLY_DAMAGED',
] as const

export interface NetCasWeapon {
  /** A store's own id; 'gun' for any gun, whose own id would tell whose jet it is in. */
  weaponId: string
  family: typeof CAS_WEAPON_FAMILIES[number]
  /** Stores, or gun rounds; then how many of them went to listed defences, and how many only marked. */
  count: number
  onThreat: number
  exemptWp: number
}

/** A pass as everyone gets it once the mission is over: what the grade is made of, and nothing of whose it was. */
export interface NetCasResultPass {
  taskId: string
  weapons: readonly NetCasWeapon[]
  deviations: readonly typeof CAS_DEVIATION_KINDS[number][]
  /** Neutral and friendly vehicles it damaged. */
  wrongIds: readonly string[]
  friendlyIds: readonly string[]
}

/** A pass as its pilot's game tells the server, which keeps its number to itself. */
export interface NetCasPass extends NetCasResultPass {
  passId: number
}

/** What ended a CAS mission: every target destroyed, a friendly lost, or the clock. */
export const CAS_END_REASONS = ['targets', 'friendly', 'time'] as const

/** What the team is graded on, the same for everybody. The passes are in the order of their own text. */
export interface NetCasResult {
  startedAtMs: number
  outcome: 'success' | 'failure'
  reason: typeof CAS_END_REASONS[number]
  passes: readonly NetCasResultPass[]
  /** Jets the team lost while the mission was on. */
  lostJets: number
}

/** A pilot's passes that are new or have changed. */
export interface NetCasPasses {
  startedAtMs: number
  /** Drawn at launch: a pilot who launches again numbers his passes from 1 again. */
  sortie: number
  passes: readonly NetCasPass[]
  /** The mission is over and he has nothing more to tell. */
  final: boolean
}

/** Passes the server keeps of one pilot, over all his sorties in a match, and of all together. */
export const MAX_CAS_PASSES_PER_PILOT = 64
export const MAX_CAS_PASSES = 256
/** Far more than any grade survives; the server counts no further. */
export const MAX_CAS_LOST_JETS = 999

/** How far the team has come in a co-op mission. The server keeps it. */
export interface MissionProgress {
  /** In a CAS mission, the index of the tasking. */
  leg: number
  /** Objectives met in every leg so far. */
  done: string[]
  /** This leg's figures. */
  bandits: number
  airKills: number
  groundKills: number
  /** Pilots down on the last leg. */
  landed: string[]
  /** Server time at which the others are no longer waited for; null until only their landings are left. */
  landByMs: number | null
  /** CAS: the last mark given in the open tasking, burnt out or not. Absent before the first and once withdrawn. */
  mark?: CasMark
}

export interface MatchState {
  relay?: import('./Formation').RelayStatus
  phase: MatchPhase
  /** Server clock at the moment the match went LIVE; 0 while in the lobby. */
  startedAtMs: number
  teamScores: TeamScores
  /** Set only in ENDED, for TDM. Null means a draw (or an FFA match). */
  winner: Team | null
  /** Set only in ENDED, for FFA: the winning pilot's id, null on a draw. */
  winnerId?: string | null
  /** A co-op mission's progress, from the start of the match to its end. */
  mission?: MissionProgress
  /** Set only in ENDED, for a co-op mission. */
  outcome?: 'success' | 'failure'
}

/**
 * Short on purpose. A twelve-minute match that ends is worth more than a
 * twenty-five-minute one that fizzles — the point is to reach the board and the
 * rematch button while everyone still wants another go.
 */
/** What a session is when nobody has chosen otherwise. */
export const DEFAULT_MATCH_SCENARIO_ID = 'dogfight'

export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  mode: 'TDM',
  scoreLimit: 25,
  timeLimitSec: 12 * 60,
  scenarioId: DEFAULT_MATCH_SCENARIO_ID,
}

export function emptyTeamScores(): TeamScores {
  return { BLUE: 0, RED: 0 }
}

export function lobbyMatchState(): MatchState {
  return { phase: 'LOBBY', startedAtMs: 0, teamScores: emptyTeamScores(), winner: null }
}

export interface NetRadarState {
  mode: RadarMode
  sttTargetId: string | null
  /**
   * Everyone this radar holds a track on. A TWS radar guides missiles at
   * several targets without a hard lock, and each of them should see a TRACK
   * on their RWR, not a SEARCH. Optional for older peers.
   */
  trackIds?: string[]
}

/** Cap on `trackIds`; more than any radar here maintains. */
export const MAX_NET_RADAR_TRACKS = 16

export interface NetMissileState {
  id: string
  positionNED: [number, number, number]
  velocityNED: [number, number, number]
  targetEntityId: string
  active: boolean
  /** Weapon id, so peers draw the right missile model. Optional for older clients. */
  weaponId?: string
  /** Seconds since its motor lit; negative while it falls clear of the jet. Optional for older peers. */
  motorSec?: number
}

/** A surface-to-air missile in flight, fired by the ground unit `shooterId`. */
export interface NetGroundMissile extends NetMissileState {
  shooterId: string
}

/** A radar site that is on a pilot; `engaging` when it has just launched. */
export interface NetGroundTrack {
  unitId: string
  targetId: string
  engaging: boolean
}

/** The rounds a gun unit has fired since the last frame, all along one unit direction. */
export interface NetGunBurst {
  unitId: string
  direction: [number, number, number]
  rounds: number
}

/**
 * The simulator's ground fire: the whole set of missiles and tracks each time,
 * and each gun's new rounds, which are sent once.
 */
export interface NetGroundFire {
  missiles: NetGroundMissile[]
  tracks: NetGroundTrack[]
  bursts: NetGunBurst[]
  /** Magazines that changed since the last frame, for the server; it relays none of them. */
  ammo?: NetGroundAmmo[]
}

/** What a ground unit has left. A count that is absent is a full store, or one the unit does not have. */
export interface NetGroundAmmo {
  unitId: string
  sam?: number
  gun?: number
}

/** Where a bomb or a rocket ended, as its shooter's game reports it. */
export interface NetWeaponImpact {
  /** The sender's own release id: unique among his weapons only. */
  id: string
  weaponId: string
  positionNED: [number, number, number]
  /** How long it waited in the sender's game for its message (s). None when unset. */
  ageSec?: number
}

/** A bomb or a rocket as it left the jet. */
export interface NetWeaponRelease extends NetWeaponImpact {
  velocityNED: [number, number, number]
  /** The point it steers for, for a weapon that flies to coordinates. */
  aimNED?: [number, number, number]
}

/** What a pilot's bombs and rockets did since his last message, for the others to draw. */
export interface NetWeaponFx {
  release?: NetWeaponRelease[]
  impact?: NetWeaponImpact[]
}

export interface NetFlareState {
  positionNED: [number, number, number]
  velocityNED: [number, number, number]
  heatSignatureKW: number
  ageSec: number
  /** This flare's own burn time; the standard one when unset. */
  burnSec?: number
}

export interface NetChaffState {
  positionNED: [number, number, number]
  velocityNED: [number, number, number]
  rcsM2: number
  ageSec: number
}

export interface NetCountermeasureState {
  flares: NetFlareState[]
  chaffClouds: NetChaffState[]
}

export interface NetPlayerState {
  positionNED: [number, number, number]
  velocityNED: [number, number, number]
  attitudeQuat: [number, number, number, number]
  throttle: number
  ejected: boolean
  structuralFailure: boolean
  /**
   * Flap handle: 0 up, 1 takeoff, 2 landing. Optional so a peer on an older
   * build that sends none is still accepted; receivers then keep flaps up.
   */
  flaps?: 0 | 1 | 2
  /** Fuel dump valves open (drives the remote dump trail). Optional for older peers. */
  fuelDumping?: boolean
  /** Gear handle down. Optional; receivers keep the gear up without it. */
  gearDown?: boolean
  speedBrake?: boolean
  /**
   * Tailhook, launch bar, and the carrier's catapult or wire holding this jet, as a
   * bitmask (renderer `encodeDeckGear`). Omitted when all are clear; older peers send none.
   */
  deckGear?: number
  /** Weapon bays commanded open, one bit each. Omitted when all are shut; older peers send none. */
  openBays?: number
  /**
   * Parts the jet has lost — wings, fins, engines out or burning — and each
   * engine's smoke level, as a bitmask (renderer `encodeDamageParts`), so
   * peers draw a one-winged, smoking jet the way its pilot sees it. Optional; older peers send none and are drawn intact.
   */
  damageParts?: number
  /**
   * Gun rounds fired since the magazine was last filled. Peers draw the rise since
   * the last state as tracers, for show only. Optional; without it none are drawn.
   */
  gunRounds?: number
  /**
   * Stores still on the rails, so peers draw the jet as it is actually loaded
   * rather than clean. Omitted when unchanged since the last snapshot that
   * carried it, like `countermeasures` — it only changes on a shot.
   */
  stores?: NetStore[]
  radar: NetRadarState
  missiles: NetMissileState[]
  /**
   * `null` means "unchanged since my last snapshot" — the sender omits the
   * countermeasure payload when no flare/chaff was dispensed or expired, and
   * the receiver ages its existing clouds locally. Cuts bandwidth sharply
   * during heavy countermeasure use (a 30-flare salvo is ~150 numbers).
   */
  countermeasures: NetCountermeasureState | null
}

/** `[hardpointId, weaponId, category]` for one store still on its rail. */
export type NetStore = [string, string, string]

/** More stations than any airframe has. */
export const MAX_NET_STORES = 24
/** Highest valid `damageParts` bitmask (seven part flags, then two 2-bit engine smoke levels). */
export const MAX_NET_DAMAGE_PARTS = 2047

export interface HitEvent {
  sourceId: string
  targetId: string
  zone: DamageZone
  severity: number
  /** AAA and SAM are a ground unit's fire, with the unit's id as `sourceId`. */
  weapon: 'GUN' | 'MISSILE' | 'AAA' | 'SAM'
}

export type HitPart = [zone: DamageZone, severity: number, repeats: number]

export interface AirHit extends Pick<HitEvent, 'sourceId' | 'targetId' | 'weapon'> {
  parts: HitPart[]
}

/** A claim that the sender's weapons hit one shared ground unit, before armour. */
export interface GroundHit {
  targetId: string
  kind: import('../combat/groundRules').GroundDamageKind
  raw: number
  rounds: number
  /** The match it was fired in; the client adds it as it sends. */
  startedAtMs?: number
}

export interface CombatBatch {
  air?: AirHit[]
  ground?: GroundHit[]
  /** The handover count, present with hits from an AI; the client adds it as it sends. */
  epoch?: number
}

/** What a ground unit is to a close air support tasking. */
export const GROUND_SPAWN_ROLES = ['TARGET', 'THREAT', 'FRIENDLY', 'NEUTRAL'] as const
export type GroundSpawnRole = typeof GROUND_SPAWN_ROLES[number]

/** One ground unit as the simulator's game placed it. */
export interface GroundManifestUnit {
  id: string
  unitType: string
  team: Team
  positionNED: [number, number, number]
  phaseId: string | null
  /** Every unit of a CAS mission has one; the server judges by it. */
  role?: GroundSpawnRole
}

/** The server's word on one ground unit after a hit. */
export interface GroundDelta {
  id: string
  hp: number
  destroyed: boolean
  /** The pilot whose hit destroyed it; null while it stands. */
  killerId: string | null
  kind: import('../combat/groundRules').GroundDamageKind
}

/** One unit below full health, as sent to a player who joins. */
export type GroundSnapshotUnit = [id: string, hp: number, destroyed: boolean]

/** Scoreboard entry. Maintained by the server so every client agrees. */
export interface NetScore {
  kills: number
  deaths: number
  /** Ground units this pilot destroyed. */
  groundKills: number
}

export type ClientMessage =
  /**
   * "Tell me about yourself." Answered before any join, so the lobby can show a
   * name, a player count and a ping for an address the player typed without
   * taking a slot in the session or committing to it.
   */
  | { type: 'query' }
  /**
   * Round-trip probe. The WebSocket protocol has its own ping/pong, but a
   * browser client cannot observe it — `WebSocket` exposes no hook — so latency
   * has to be measured at the application level. `t` is the sender's clock and
   * comes straight back untouched, so no clock comparison is involved.
   */
  | { type: 'ping'; t: number }
  | {
      type: 'join'
      /** Request an initial side assignment. Manual switches remain available. */
      autoTeam?: boolean
      resumeToken?: string
      profile: NetPlayerProfile
      /** Only when the server asked for one. Absent on an open server. */
      password?: string
      /** Absent from builds predating the check; the server treats that as unknown. */
      protocolVersion?: number
      /** Game build id (version + commit). See [buildsCompatible]. */
      build?: string
    }
  | { type: 'profile-update'; profile: NetPlayerProfile }
  | { type: 'state'; state: NetPlayerState }
  /** Clears in-flight state on the server so roster shows IN LOBBY again. */
  | { type: 'return-to-lobby' }
  /** Joined players report their own hits. The server authorizes each source. */
  | { type: 'combat-batch'; batch: CombatBatch }
  /** The sender's bombs and rockets, for show only: their damage travels in the batch. `startedAtMs`: the match they are of. */
  | ({ type: 'weapon-fx'; startedAtMs?: number } & NetWeaponFx)
  /**
   * "I was shot down." The victim reports its own death because damage is
   * client-authoritative — only the victim knows its damage state crossed the
   * threshold. `killerId` is the victim's best guess at who did it, or null
   * for terrain, a stall or a voluntary eject. The sender never states its own
   * id. The server stamps it.
   */
  | { type: 'death'; killerId: string | null }
  /** Host only — the server ignores it from anyone else. */
  | { type: 'set-match-config'; config: MatchConfig }
  /** Host only. Moves the session from LOBBY to LIVE for everybody at once. */
  | { type: 'start-match' }
  /** Host only. Clears the scores and returns everyone to LOBBY. */
  | { type: 'request-rematch' }
  /**
   * Simulator only, like every message with an `epoch`: the server drops it from
   * anyone else, or from before the latest handover. The full set of live AI
   * this tick; anything absent has died or despawned. Sent as a set rather than
   * as deltas so a client that missed a frame self-corrects on the next one.
   */
  | { type: 'ai-state'; epoch: number; entities: NetAIEntity[] }
  /**
   * Simulator only. An AI came apart, and who to credit. Separate from `death`,
   * which is a peer reporting its own destruction — an AI cannot report itself,
   * and there is no peer whose death count should rise.
   */
  | { type: 'ai-death'; epoch: number; aiId: string; killerId: string | null }
  /**
   * Co-op missions: the sender is airborne, at the waypoint or down. The stamp and
   * the leg keep a late report from counting for another match or another leg.
   */
  | { type: 'objective-met'; startedAtMs: number; leg: number; objectiveId: string }
  /** Co-op CAS: the sender is heading in and no mark is up. `aimId` is the target his game would mark. */
  | { type: 'cas-mark-request'; startedAtMs: number; task: number; aimId: string }
  /** Co-op CAS: a pass of the sender's is over. His own game has told him already. */
  | ({ type: 'cas-report'; startedAtMs: number } & CasPassFacts)
  /** Co-op CAS: a weapon of the sender's went off too close to a friendly and damaged none. */
  | { type: 'cas-check-fire'; startedAtMs: number }
  /** Co-op CAS: for the server alone until the mission is over. A later version of a pass replaces the one before. */
  | ({ type: 'cas-passes' } & NetCasPasses)
  /**
   * Simulator only, once per live match. The ground units everyone fights over;
   * the server takes their health and armour from its own table.
   */
  | { type: 'ground-manifest'; epoch: number; units: GroundManifestUnit[] }
  /**
   * Simulator only. Not part of `ai-state`: ground units are not aircraft. Sent
   * while anything is active, and once empty when nothing is.
   */
  | ({ type: 'ground-fire'; epoch: number } & NetGroundFire)

export type ServerMessage =
  /** Reply to `query`. The socket closes straight after. */
  | { type: 'server-info'; info: ServerInfo }
  /** Echo of a `ping`, carrying its `t` unchanged. */
  | { type: 'notice'; message: string }
  | { type: 'pong'; t: number; serverTime?: number }
  /**
   * The join did not happen, and why. Sent instead of `welcome`, immediately
   * before the close, so the client can say something specific rather than
   * reporting a generic timeout.
   */
  | {
      type: 'join-rejected'
      reason: JoinRejectionReason
      /** For `build`: the build the session is pinned to, so the lobby can name it. */
      sessionBuild?: string
    }
  | {
      type: 'welcome'
      assignedTeam?: Team
      resumeToken?: string
      resumed?: boolean
      serverTime?: number
      playerId: string
      peers: Array<{
        playerId: string
        profile: NetPlayerProfile
        state: NetPlayerState | null
        score: NetScore
      }>
      /** Late joiners need their own row too, in case of a reconnect. */
      score: NetScore
      /** Whoever the server currently treats as host — the only peer whose rules it takes. */
      hostId: string
      /** The pilot who runs AI, ground units and air defences; null while nobody flies. */
      simulatorId: string | null
      /** Counts the handovers, so that word from before the latest one can be told apart. */
      simEpoch: number
      config: MatchConfig
      match: MatchState
      /** The field as it stands, once the match has a unit list. */
      ground?: { startedAtMs: number; units: GroundSnapshotUnit[] }
    }
  /** Host changed, e.g. because the previous one left. */
  | { type: 'host-changed'; hostId: string }
  /** The battlefield changed hands. `handover` when one pilot took it straight from another. */
  | { type: 'sim-changed'; playerId: string | null; epoch: number; handover: boolean; ammo?: NetGroundAmmo[] }
  | { type: 'match-config'; config: MatchConfig }
  /**
   * Authoritative match state. The server owns this so two clients can never
   * disagree about whether the match is over — the same mistake the
   * single-player scenarios make in a LAN session, where each client evaluates
   * its own win conditions against its own private copy of the world.
   */
  | { type: 'match-state'; match: MatchState }
  | {
      type: 'peer-join'
      score?: NetScore
      playerId: string
      profile: NetPlayerProfile
    }
  | {
      type: 'peer-leave'
      playerId: string
    }
  | {
      type: 'peer-profile-update'
      playerId: string
      profile: NetPlayerProfile
    }
  | {
      type: 'state'
      playerId: string
      profile: NetPlayerProfile
      state: NetPlayerState | null
    }
  /** Server only. Delivers accepted hits to the peer that applies their damage. */
  | { type: 'combat-hits'; hits: AirHit[] }
  /**
   * Server only, to everyone: a ground unit lost health. In a CAS match only the
   * pilot who destroyed a friendly or a neutral is told that it was him.
   */
  | ({
      type: 'ground-delta'
      /** The match the change belongs to; unit ids repeat from one to the next. */
      startedAtMs: number
      /** The killer's new totals when this hit destroyed the unit. */
      killerScore: NetScore | null
    } & GroundDelta)
  /** Relayed from the simulator; empty on a handover. */
  | { type: 'ai-state'; entities: NetAIEntity[] }
  /** Relayed from the simulator, to draw and warn of; hits travel as `combat-hits`. */
  | ({ type: 'ground-fire'; epoch: number } & Omit<NetGroundFire, 'ammo'>)
  /** Relayed from a pilot, to draw only. */
  | ({ type: 'weapon-fx'; playerId: string } & NetWeaponFx)
  /** Relayed from a pilot. `remaining` is the server's own count of the task's targets, left out when none stand. */
  | ({ type: 'cas-report'; startedAtMs: number; playerId: string; remaining?: readonly CasTally[] } & CasPassFacts)
  /** Relayed to the others with no word of whose weapon it was: that is between him and the JTAC. */
  | { type: 'cas-check-fire'; startedAtMs: number }
  /** Once, to everybody, after a co-op CAS match has ended. */
  | ({ type: 'cas-result' } & NetCasResult)
  /** An AI was destroyed. `killerScore` is the killer's new authoritative total. */
  | {
      type: 'ai-death'
      aiId: string
      killerId: string | null
      killerScore: NetScore | null
    }
  | {
      type: 'death'
      victimId: string
      /** Null for terrain, a stall, or a kill the victim could not attribute. */
      killerId: string | null
      /** Authoritative post-event totals, so no client has to keep its own tally. */
      victimScore: NetScore
      killerScore: NetScore | null
    }

export function cloneNetPlayerState(s: NetPlayerState): NetPlayerState {
  return {
    positionNED: [...s.positionNED],
    velocityNED: [...s.velocityNED],
    attitudeQuat: [...s.attitudeQuat],
    throttle: s.throttle,
    ejected: s.ejected,
    structuralFailure: s.structuralFailure,
    flaps: s.flaps,
    fuelDumping: s.fuelDumping,
    gearDown: s.gearDown,
    speedBrake: s.speedBrake,
    ...(s.deckGear ? { deckGear: s.deckGear } : {}),
    ...(s.openBays ? { openBays: s.openBays } : {}),
    ...(s.damageParts !== undefined ? { damageParts: s.damageParts } : {}),
    ...(s.gunRounds !== undefined ? { gunRounds: s.gunRounds } : {}),
    ...(s.stores !== undefined ? { stores: s.stores.map(t => [t[0], t[1], t[2]] as NetStore) } : {}),
    radar: {
      mode: s.radar.mode,
      sttTargetId: s.radar.sttTargetId,
      ...(s.radar.trackIds !== undefined ? { trackIds: [...s.radar.trackIds] } : {}),
    },
    missiles: s.missiles.map(m => ({
      id: m.id,
      positionNED: [...m.positionNED],
      velocityNED: [...m.velocityNED],
      targetEntityId: m.targetEntityId,
      active: m.active,
      ...(m.weaponId !== undefined ? { weaponId: m.weaponId } : {}),
      ...(m.motorSec !== undefined ? { motorSec: m.motorSec } : {}),
    })),
    countermeasures: s.countermeasures
      ? {
          flares: s.countermeasures.flares.map(f => ({
            positionNED: [...f.positionNED],
            velocityNED: [...f.velocityNED],
            heatSignatureKW: f.heatSignatureKW,
            ageSec: f.ageSec,
            ...(f.burnSec !== undefined ? { burnSec: f.burnSec } : {}),
          })),
          chaffClouds: s.countermeasures.chaffClouds.map(c => ({
            positionNED: [...c.positionNED],
            velocityNED: [...c.velocityNED],
            rcsM2: c.rcsM2,
            ageSec: c.ageSec,
          })),
        }
      : null,
  }
}
