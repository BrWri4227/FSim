import { randomUUID } from 'node:crypto'
import { newRelay, RelayScorer } from '../shared/network/Formation'
import { WebSocketServer, WebSocket } from 'ws'
import type { WebSocket as WS, RawData } from 'ws'
import type { IncomingMessage } from 'http'
import type {
  AirHit,
  JoinRejectionReason,
  NetAIEntity,
  NetPlayerProfile,
  NetScore,
  MatchConfig,
  MatchState,
  NetPlayerState,
  NetWeaponFx,
  ServerInfo,
  ServerMessage,
  Team,
} from '../shared/network/MultiplayerTypes'
import {
  DEFAULT_MATCH_CONFIG,
  DEFAULT_MATCH_SCENARIO_ID,
  DEFAULT_TEAM,
  HOST_ENDED_CODE,
  HOST_ENDED_REASON,
  PROTOCOL_VERSION,
  TEAMS,
  UNKNOWN_BUILD,
  buildsCompatible,
  emptyTeamScores,
  lobbyMatchState,
  opposingTeam,
} from '../shared/network/MultiplayerTypes'
import { isValidMatchConfig } from '../shared/network/validation'
import { GROUND_WAR_POINTS, scenarioRules } from '../shared/combat/groundRules'
import { COOP_MISSIONS } from '../shared/combat/coopMissions'
import { CasMatch, RESULT_WAIT_MS } from './CasMatch'
import { CoopMission } from './CoopMission'
import { GroundLedger } from './GroundLedger'
import {
  HIT_RANGE_SLACK_M,
  MAX_MESSAGE_BYTES,
  isPlausibleHit,
  isValidAIStateFrame,
  isValidCombatBatch,
  isValidGroundFire,
  isValidGroundManifest,
  isValidCasMarkRequest,
  isValidCasPasses,
  isValidCasReport,
  isValidObjectiveMet,
  isValidPlayerState,
  isValidProfile,
  isValidWeaponFx,
  nedDistanceM,
  sanitizeAIEntity,
  sanitizeProfile,
} from '../shared/network/validation'
import { quantizeWeaponFx } from '../shared/network/serialization'

/**
 * Transport-agnostic LAN / online session server.
 *
 * Extracted from the Electron main process so the exact same relay can run
 * head-less on a small always-on box (e.g. a Raspberry Pi) for internet play.
 * Nothing here imports Electron or the renderer — only `ws` and the shared
 * protocol/validation module.
 */

export interface GameServerOptions {
  port: number
  /** Bind address. Default `0.0.0.0` (all interfaces). */
  host?: string
  /** Hard cap on simultaneously joined players. Default 16. */
  maxPeers?: number
  /** Ping cadence for dead-connection detection. Default 15 s. */
  heartbeatIntervalMs?: number
  /** Per-peer inbound message ceiling per second. Default 150. */
  msgRateLimit?: number
  /**
   * Shown to anyone who probes the address. With one process per session, this
   * is what distinguishes two sessions on the same box.
   */
  name?: string
  description?: string
  /**
   * Required to join, when set. Not authentication in any real sense — it keeps
   * a publicly routable port from being a public server. Never sent to clients;
   * a probe only learns that one is needed.
   */
  password?: string
  /**
   * Pin the session to one game build. Unset (the usual case), the session
   * pins itself to whichever build joins first, and unpins when it empties —
   * so a dedicated server never needs redeploying when the clients update.
   */
  build?: string
  /**
   * How long an unjoined socket may sit in the foyer. Default 10 s. Bounds the
   * cost of sockets that connect and then say nothing.
   */
  handshakeTimeoutMs?: number
  reconnectGraceMs?: number
  /** Human-readable lifecycle log sink. */
  onEvent?: (message: string) => void
}

export interface GameServer {
  readonly port: number
  playerCount(): number
  close(): Promise<void>
}

interface PeerRecord {
  id: string
  socket: WS
  profile: NetPlayerProfile | null
  state: NetPlayerState | null
  stateReceivedAt: number
  /** Order of admission: the lowest has been connected longest. */
  joinSeq: number
  isAlive: boolean
  /** Sliding one-second message counter for rate limiting. */
  msgWindowStart: number
  msgCount: number
  combatBatchCount: number
  weaponFxCount: number
  casReportCount: number
  casPassesCount: number
  /** When a near miss of his was last passed on. */
  casCheckFireAtMs: number
  /** Server-authoritative score, so every client shows the same standings. */
  kills: number
  deaths: number
  groundKills: number
}

function scoreOf({ kills, deaths, groundKills }: PeerRecord): NetScore {
  return { kills, deaths, groundKills }
}

/**
 * Ignore a death reported within this long of the previous one from the same
 * peer. A victim's damage state stays past the kill threshold for the whole
 * respawn delay, so a client that re-evaluates each tick — or one that is
 * simply buggy — would otherwise inflate its killer's score without limit.
 */
const DEATH_DEBOUNCE_MS = 3000
/** How long the players have to answer the goodbye before the closing server cuts them off. */
const CLOSE_GRACE_MS = 1000
const COMBAT_BATCH_RATE_LIMIT = 20
const WEAPON_FX_RATE_LIMIT = 20
const CAS_REPORT_RATE_LIMIT = 2
const CAS_PASSES_RATE_LIMIT = 4
const CAS_CHECK_FIRE_GAP_MS = 2000

export function createGameServer(opts: GameServerOptions): Promise<GameServer> {
  const host = opts.host ?? '0.0.0.0'
  const maxPeers = opts.maxPeers ?? 16
  const heartbeatIntervalMs = opts.heartbeatIntervalMs ?? 15_000
  const msgRateLimit = opts.msgRateLimit ?? 150
  const handshakeTimeoutMs = opts.handshakeTimeoutMs ?? 10_000
  const serverName = opts.name ?? 'FSim session'
  const serverDescription = opts.description ?? null
  const serverPassword = opts.password && opts.password.length > 0 ? opts.password : null
  const emit = opts.onEvent ?? ((): void => {})
  const fixedBuild = opts.build && opts.build !== UNKNOWN_BUILD ? opts.build : null
  /** The build everyone in the session runs. See [buildsCompatible]. */
  let sessionBuild: string | null = fixedBuild

  /**
   * Ceiling on sockets that have connected but not yet joined. Probes live
   * here, so it has to be higher than the player cap — but bounded, or a
   * connect-and-stay-silent loop would exhaust the process.
   */
  const maxUnjoinedSockets = Math.max(8, maxPeers * 2)

  const peers = new Map<string, PeerRecord>()
  const reservations = new Map<string, {
    id: string; pilot: string; team: Team; kills: number; deaths: number; groundKills: number; until: number; timer: ReturnType<typeof setTimeout>
  }>()
  function clearReservations(): void {
    for (const seat of reservations.values()) clearTimeout(seat.timer)
    reservations.clear()
  }
  function expire(token: string): void {
    const seat = reservations.get(token)
    if (!seat) return
    clearTimeout(seat.timer)
    reservations.delete(token)
    broadcast({ type: 'notice', message: seat.pilot + ' reconnect window closed.' })
    if (match.relay?.pair.includes(seat.id)) endMatch(null)
    if (!playerCount() && !reservations.size) sessionBuild = fixedBuild
  }
  let peerCounter = 0
  let joinCounter = 0

  // ── Match state ────────────────────────────────────────────────────────────
  // The server owns this rather than each client deciding for itself, so a
  // match ends at the same instant for everyone and the board they all look at
  // agrees. Score already lived here; the rules now live here too.
  let matchConfig: MatchConfig = { ...DEFAULT_MATCH_CONFIG }
  let match: MatchState = lobbyMatchState()
  let relayScorer: RelayScorer | null = null
  /** The co-op mission being flown; null in any other match. */
  let mission: CoopMission | null = null
  /** The close air support mission being flown; null in any other match. */
  let cas: CasMatch | null = null
  /** The pilots whose last passes the result still waits for; null while none is owed. */
  let casAwaited: Set<string> | null = null
  let casResultTimer: ReturnType<typeof setTimeout> | null = null
  /** The last match's start stamp. Changes are told apart by it, so no two may share one. */
  let lastStartedAtMs = 0
  /** Ground health for the match in progress, loaded from the simulator's unit list. */
  const ground = new GroundLedger()
  /** Whose settings the server accepts. The first joined peer, re-elected on leave. */
  let hostId: string | null = null
  /** Who runs the battlefield. Apart from the room's owner, who keeps the lobby controls. */
  let simulatorId: string | null = null
  let simEpoch = 0
  let timeLimitTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * Last known team and position of each AI, from the simulator's `ai-state`.
   *
   * The server does not simulate, but it still has to range- and team-check
   * hits involving AI. Without this the AI half of every engagement would be
   * unvalidated, which is a much larger hole than the one the peer checks close.
   */
  const aiEntities = new Map<string, { team: Team; positionNED: [number, number, number] }>()

  /** Ranges match the hit validator; AI use the same weapons players do. */
  const AI_HIT_MAX_RANGE_M = 70_500

  function clearAI(): void {
    aiEntities.clear()
  }

  /**
   * Whether a message that only the battlefield's owner may send is his, and
   * from since the latest handover.
   */
  function fromSimulator(senderId: string, epoch: unknown): boolean {
    return senderId === simulatorId && epoch === simEpoch
  }

  function clearTimeLimit(): void {
    if (timeLimitTimer !== null) {
      clearTimeout(timeLimitTimer)
      timeLimitTimer = null
    }
  }

  /**
   * Promote the longest-standing joined peer if the seat is vacant.
   *
   * `notify` is false on join: the welcome already carries `hostId`, and a peer
   * that has just been told cannot benefit from being told again — announcing
   * it there would put an extra frame in front of every client on every join.
   * A host *leaving* is the case everyone genuinely needs to hear about.
   */
  function electHost(notify: boolean): void {
    if (hostId !== null && peers.get(hostId)?.profile) return
    const next = [...peers.values()].find(p => p.profile !== null)
    hostId = next?.id ?? null
    if (hostId && notify) broadcast({ type: 'host-changed', hostId })
  }

  /**
   * The battlefield stays with its owner while he flies. Otherwise the host
   * takes it if he is flying, else the flying pilot who has been connected
   * longest. A pilot flies while the server holds a state for him.
   */
  function electSimulator(): void {
    const flies = (id: string | null): boolean => id !== null && Boolean(peers.get(id)?.state)
    if (flies(simulatorId)) return
    const next = flies(hostId)
      ? hostId
      : [...peers.values()].filter(p => p.state).sort((a, b) => a.joinSeq - b.joinSeq)[0]?.id ?? null
    if (next === simulatorId) return
    const handover = simulatorId !== null && next !== null
    simulatorId = next
    simEpoch++
    // The last owner's aircraft lived in his game.
    clearAI()
    broadcast({ type: 'ai-state', entities: [] })
    // The next owner carries on with what each unit has left.
    const ammo = next === null ? [] : ground.ammo()
    broadcast({ type: 'sim-changed', playerId: next, epoch: simEpoch, handover, ...(ammo.length > 0 && { ammo }) })
    if (handover && match.phase === 'LIVE') {
      broadcast({ type: 'notice', message: 'Host left. Battlefield handed over.' })
    }
  }

  /** The match as it is sent: the mark's age is that of the moment, so no message can reuse another's. */
  function matchNow(): MatchState {
    const mark = cas?.markAt(Date.now())
    return mark && match.mission ? { ...match, mission: { ...match.mission, mark } } : match
  }

  function broadcastMatchState(): void {
    broadcast({ type: 'match-state', match: matchNow() })
  }

  function endMatch(winner: Team | null, winnerId: string | null = null, outcome?: MatchState['outcome']): void {
    if (match.phase !== 'LIVE') return
    clearTimeLimit()
    clearReservations()
    match = { ...match, phase: 'ENDED', winner, winnerId, ...(outcome && { outcome }) }
    const who = winnerId ? (peers.get(winnerId)?.profile?.callsign ?? winnerId) : winner
    emit(outcome ? `Mission over — ${outcome}` : who ? `Match over — ${who} wins` : 'Match over — draw')
    broadcastMatchState()
  }

  function endMission(outcome: 'success' | 'failure'): void {
    if (match.phase !== 'LIVE') return
    endMatch(outcome === 'success' ? 'BLUE' : null, null, outcome)
    if (!cas) return
    casAwaited = new Set([...peers.values()].filter(p => p.state).map(p => p.id))
    casResultTimer = setTimeout(sendCasResult, RESULT_WAIT_MS)
    casResultTimer.unref?.()
    if (casAwaited.size === 0) sendCasResult()
  }

  function sendCasResult(): void {
    if (!cas || !casAwaited || !match.outcome) return
    dropCasResult()
    broadcast({
      type: 'cas-result', startedAtMs: match.startedAtMs, outcome: match.outcome, reason: cas.reason, passes: cas.resultPasses(),
      lostJets: cas.lostJets,
    })
  }

  function dropCasResult(): void {
    if (casResultTimer !== null) clearTimeout(casResultTimer)
    casResultTimer = null
    casAwaited = null
  }

  /** Nothing more will come from this pilot: he has told all, or he is gone. */
  function casPilotDone(id: string): void {
    if (casAwaited?.delete(id) && casAwaited.size === 0) sendCasResult()
  }

  /** Let the mission take in what happened, and tell everyone when that moved it. */
  function advanceMission(happened: (m: CoopMission) => boolean): void {
    if (!mission || match.phase !== 'LIVE' || !happened(mission)) return
    match.mission = mission.progress
    if (mission.complete) endMission('success')
    else broadcastMatchState()
  }

  /** Whoever is ahead when the clock runs out; null on a tie. */
  function leadingTeam(): Team | null {
    const { BLUE, RED } = match.teamScores
    if (BLUE === RED) return null
    return BLUE > RED ? 'BLUE' : 'RED'
  }

  /** Ground War: the side that has just won by clearing the field or on points. */
  function groundWarWinner(): Team | undefined {
    const cleared = TEAMS.find(side => ground.hadUnits(side) && ground.aliveCount(side) === 0)
    return cleared ? opposingTeam(cleared) : TEAMS.find(side => match.teamScores[side] >= matchConfig.scoreLimit)
  }

  /**
   * Co-op: every aircraft lost is a point for the other side, whoever or whatever
   * brought it down. The bandits are no peer, so a pilot they shoot down has no
   * killer to score for; without this a co-op match could only ever be a draw.
   */
  function scoreCoopLoss(lostBy: Team): void {
    if (match.phase !== 'LIVE' || rules().kind !== 'COOP') return
    const side = opposingTeam(lostBy)
    match.teamScores[side]++
    broadcastMatchState()
    if (match.teamScores[side] >= matchConfig.scoreLimit) endMatch(side)
  }

  /** FFA: the single pilot with the most kills; null when tied at the top. */
  function leadingPilot(): string | null {
    let best: PeerRecord | null = null
    let tied = false
    for (const p of peers.values()) {
      if (!p.profile) continue
      if (!best || p.kills > best.kills) { best = p; tied = false }
      else if (p.kills === best.kills) tied = true
    }
    return best && !tied ? best.id : null
  }

  /** The rules of the scenario the host picked. */
  function rules(): ReturnType<typeof scenarioRules> {
    return scenarioRules(matchConfig.scenarioId ?? DEFAULT_MATCH_SCENARIO_ID)
  }

  function isFFA(): boolean {
    return matchConfig.mode === 'FFA'
  }

  /** Whether two pilots are on one side. Nobody is, in a free-for-all. */
  function sameSide(a: PeerRecord, b: PeerRecord): boolean {
    return !isFFA() && teamOf(a) === teamOf(b)
  }

  function startMatch(): void {
    if (match.phase === 'LIVE') return
    const pair = [...peers.values()].filter(p => p.profile).map(p => p.id)
    const relay = matchConfig.scenarioId === 'formation'
    if (relay && pair.length !== 2) return
    clearReservations()
    clearTimeLimit()
    dropCasResult()
    lastStartedAtMs = Math.max(Date.now(), lastStartedAtMs + 1)
    match = {
      phase: 'LIVE',
      ...(relay ? { relay: newRelay(pair.sort((a, b) => Number(b === hostId) - Number(a === hostId))) } : {}),
      startedAtMs: lastStartedAtMs,
      teamScores: emptyTeamScores(),
      winner: null,
    }
    relayScorer = match.relay ? new RelayScorer(match.relay) : null
    mission = rules().kind === 'MISSION'
      ? new CoopMission(COOP_MISSIONS[matchConfig.scenarioId!]!, playerCount())
      : null
    const { casTasks } = rules()
    cas = casTasks ? new CasMatch(matchConfig.scenarioId!, casTasks) : null
    const progress = (mission ?? cas)?.progress
    if (progress) match.mission = progress
    for (const peer of peers.values()) {
      peer.kills = 0
      peer.deaths = 0
      peer.groundKills = 0
    }
    // Whatever the previous match left behind is not this match's.
    clearAI()
    ground.reset()
    if (matchConfig.timeLimitSec > 0) {
      timeLimitTimer = setTimeout(
        () => (mission || cas ? endMission((mission ?? cas)!.timeUp()) : isFFA() ? endMatch(null, leadingPilot()) : endMatch(leadingTeam())),
        matchConfig.timeLimitSec * 1000,
      )
      if (typeof timeLimitTimer.unref === 'function') timeLimitTimer.unref()
    }
    emit(`Match started — ${matchConfig.mode}, first to ${matchConfig.scoreLimit}`)
    broadcastMatchState()
  }

  function returnToLobbyPhase(): void {
    clearReservations()
    clearTimeLimit()
    dropCasResult()
    clearAI()
    ground.reset()
    match = lobbyMatchState()
    relayScorer = null
    mission = null
    cas = null
    for (const peer of peers.values()) {
      peer.kills = 0
      peer.deaths = 0
      peer.groundKills = 0
    }
    emit('Rematch — back to the lobby')
    broadcastMatchState()
  }

  const wss = new WebSocketServer({
    host,
    port: opts.port,
    maxPayload: MAX_MESSAGE_BYTES,
    // Compress the repetitive JSON snapshot stream. Thresholds keep tiny
    // control frames uncompressed and bound per-socket memory so a busy
    // Pi doesn't fragment its heap under many peers.
    perMessageDeflate: {
      threshold: 256,
      zlibDeflateOptions: { level: 6, memLevel: 7 },
      clientNoContextTakeover: true,
      serverNoContextTakeover: true,
      concurrencyLimit: 4,
    },
  })

  function send(socket: WS, msg: ServerMessage): void {
    if (socket.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify(msg))
  }

  function broadcast(msg: ServerMessage, exceptPeerId?: string): void {
    const payload = JSON.stringify(msg)
    for (const [peerId, peer] of peers) {
      if (!peer.profile || peerId === exceptPeerId) continue
      if (peer.socket.readyState === WebSocket.OPEN) peer.socket.send(payload)
    }
  }

  /** A joined peer's side. Profiles are sanitized on join, so this is always set. */
  function teamOf(peer: PeerRecord): Team {
    return peer.profile?.team ?? DEFAULT_TEAM
  }

  /** Put him on the scenario's only side, if it has just one. True when that moved him. */
  function enforceSide(profile: NetPlayerProfile): boolean {
    const { soleSide } = rules()
    if (soleSide === null || profile.team === soleSide) return false
    profile.team = soleSide
    return true
  }

  /**
   * The pilot a ground unit's fire is passed on to: only the battlefield's owner
   * speaks for the units, against the other side and within the unit's reach. A
   * destroyed unit still counts, since what it had in the air flies on.
   */
  function groundFireVictim(sender: PeerRecord, hit: AirHit, epoch: unknown): PeerRecord | undefined {
    const victim = peers.get(hit.targetId)
    const unit = ground.get(hit.sourceId)
    if (!fromSimulator(sender.id, epoch) || !unit || !victim?.state || victim.state.ejected) return
    const { reachM } = unit.rule
    if (reachM === undefined || unit.team === teamOf(victim)) return
    const [north, east] = victim.state.positionNED
    const distanceM = Math.hypot(north - unit.positionNED[0], east - unit.positionNED[1])
    return distanceM <= reachM + HIT_RANGE_SLACK_M ? victim : undefined
  }

  function combatRecipient(sender: PeerRecord, hit: AirHit, epoch: unknown): PeerRecord | undefined {
    if (hit.weapon === 'AAA' || hit.weapon === 'SAM') return groundFireVictim(sender, hit, epoch)

    const targetAI = aiEntities.get(hit.targetId)
    if (targetAI) {
      if (hit.sourceId !== sender.id || !sender.state || teamOf(sender) === targetAI.team ||
          nedDistanceM(sender.state.positionNED, targetAI.positionNED) > AI_HIT_MAX_RANGE_M) return
      return simulatorId ? peers.get(simulatorId) : undefined
    }

    const victim = peers.get(hit.targetId)
    if (!victim?.state || !victim.profile) return
    const sourceAI = aiEntities.get(hit.sourceId)
    if (sourceAI) {
      if (!fromSimulator(sender.id, epoch) || teamOf(victim) === sourceAI.team || victim.state.ejected ||
          nedDistanceM(sourceAI.positionNED, victim.state.positionNED) > AI_HIT_MAX_RANGE_M) return
      return victim
    }

    if (hit.sourceId !== sender.id || !sender.state || sameSide(sender, victim) ||
        !isPlausibleHit(hit, sender.state, victim.state)) return
    return victim
  }

  function playerCount(): number {
    let n = 0
    for (const p of peers.values()) if (p.profile) n++
    return n
  }

  function withinRateLimit(peer: PeerRecord): boolean {
    const now = Date.now()
    if (now - peer.msgWindowStart >= 1000) {
      peer.msgWindowStart = now
      peer.msgCount = 0
      peer.combatBatchCount = 0
      peer.weaponFxCount = 0
      peer.casReportCount = 0
      peer.casPassesCount = 0
    }
    peer.msgCount++
    return peer.msgCount <= msgRateLimit
  }

  function unjoinedCount(): number {
    let n = 0
    for (const p of peers.values()) if (!p.profile) n++
    return n
  }

  /** Everything a probe is allowed to know, and nothing more. */
  function describeServer(): ServerInfo {
    return {
      name: serverName,
      description: serverDescription,
      players: playerCount(),
      maxPlayers: maxPeers,
      requiresPassword: serverPassword !== null,
      protocolVersion: PROTOCOL_VERSION,
      build: sessionBuild,
      match,
      config: matchConfig,
    }
  }

  wss.on('connection', (socket: WS, request: IncomingMessage) => {
    const remote = request.socket.remoteAddress ?? 'unknown-client'

    // Capacity is checked at join, not here, so a probe can still be told the
    // session is full. Refusing the TCP connection outright left a client
    // unable to tell "full" from "not running".
    if (unjoinedCount() >= maxUnjoinedSockets) {
      emit(`Rejected ${remote}: too many sockets waiting to join`)
      try { socket.close(1013, 'busy') } catch { /* already closing */ }
      return
    }

    let peerId = `peer_${++peerCounter}`
    const peer: PeerRecord = {
      id: peerId,
      socket,
      profile: null,
      state: null,
      stateReceivedAt: 0,
      joinSeq: 0,
      isAlive: true,
      msgWindowStart: Date.now(),
      msgCount: 0,
      combatBatchCount: 0,
      weaponFxCount: 0,
      casReportCount: 0,
      casPassesCount: 0,
      casCheckFireAtMs: 0,
      kills: 0,
      deaths: 0,
      groundKills: 0,
    }
    const resumeToken = randomUUID()
    let lastDeathAtMs = 0
    peers.set(peerId, peer)
    emit(`Socket connection attempt from ${remote} (${peerId})`)

    // A socket that connects and never joins holds a foyer slot forever
    // otherwise. Probes close themselves well inside this.
    let handshakeTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      handshakeTimer = null
      if (peers.get(peerId)?.profile) return
      emit(`Closing ${peerId}: no join within ${handshakeTimeoutMs} ms`)
      try { socket.close(1002, 'no join') } catch { /* already closing */ }
    }, handshakeTimeoutMs)
    if (typeof handshakeTimer.unref === 'function') handshakeTimer.unref()

    const clearHandshakeTimer = (): void => {
      if (handshakeTimer !== null) {
        clearTimeout(handshakeTimer)
        handshakeTimer = null
      }
    }

    /** Refuse the join, say why, and close. */
    const rejectJoin = (
      reason: JoinRejectionReason, code: number, note: string, sessionBuildId?: string,
    ): void => {
      emit(`Refused ${peerId}: ${note}`)
      send(socket, sessionBuildId === undefined
        ? { type: 'join-rejected', reason }
        : { type: 'join-rejected', reason, sessionBuild: sessionBuildId })
      // Let the frame reach the client before the close does.
      setTimeout(() => {
        try { socket.close(code, reason) } catch { /* already closing */ }
      }, 50).unref?.()
    }

    socket.on('pong', () => { peer.isAlive = true })

    socket.on('message', (raw: RawData) => {
      if (!withinRateLimit(peer)) return

      const str = raw.toString()
      if (str.length > MAX_MESSAGE_BYTES) return

      let parsed: unknown
      try {
        parsed = JSON.parse(str)
      } catch {
        return
      }
      if (typeof parsed !== 'object' || parsed === null) return
      const msg = parsed as Record<string, unknown>

      if (msg['type'] === 'ping') {
        // Echoed verbatim; the client measures against its own clock, so the
        // two machines never have to agree on the time.
        if (typeof msg['t'] === 'number') send(socket, { type: 'pong', t: msg['t'], serverTime: Date.now() })
        return
      }

      if (msg['type'] === 'query') {
        // Answered without joining and without occupying a player slot, so the
        // lobby can show a name, a count and a ping for a typed address.
        send(socket, { type: 'server-info', info: describeServer() })
        clearHandshakeTimer()
        setTimeout(() => {
          try { socket.close(1000, 'query complete') } catch { /* already closing */ }
        }, 50).unref?.()
        return
      }

      if (msg['type'] === 'join') {
        if (peer.profile) return  // already joined; ignore a repeat

        const claimedVersion = msg['protocolVersion']
        if (claimedVersion !== PROTOCOL_VERSION) {
          // Avoid coercing an untrusted object and keep the diagnostic on one log line.
          const versionText = claimedVersion !== null && typeof claimedVersion === 'object'
            ? Object.prototype.toString.call(claimedVersion)
            : String(claimedVersion)
          const label = JSON.stringify(versionText.slice(0, 32)).slice(1, -1).slice(0, 32)
          rejectJoin('version', 4004, `protocol ${label} != ${PROTOCOL_VERSION}`)
          return
        }
        if (!isValidProfile(msg['profile'])) return

        const rawBuild = msg['build']
        const claimedBuild = typeof rawBuild === 'string' && rawBuild.length > 0 && rawBuild.length <= 64
          ? rawBuild
          : UNKNOWN_BUILD
        if (sessionBuild !== null && !buildsCompatible(sessionBuild, claimedBuild)) {
          rejectJoin('build', 4005, `build ${claimedBuild} != session ${sessionBuild}`, sessionBuild)
          return
        }

        if (serverPassword !== null && msg['password'] !== serverPassword) {
          rejectJoin('bad-password', 4003, 'wrong password')
          return
        }

        const token = typeof msg['resumeToken'] === 'string' ? msg['resumeToken'] : ''
        const seat = reservations.get(token)
        if (seat && seat.until <= Date.now()) expire(token)
        const saved = reservations.get(token)
        const capacity = match.relay && match.phase === 'LIVE' ? 2 : maxPeers
        if (!saved && playerCount() + reservations.size >= capacity) {
          // 1013 = "Try Again Later".
          rejectJoin('full', 1013, `session full (${maxPeers} players)`)
          return
        }

        clearHandshakeTimer()
        // Sanitize here rather than trusting the sender: the callsign is
        // rendered as text on every other client.
        const profile = sanitizeProfile(msg['profile'])
        // Assign atomically here so simultaneous joins see each other's choices.
        const scenario = matchConfig.scenarioId ?? DEFAULT_MATCH_SCENARIO_ID
        if (msg['autoTeam'] === true && matchConfig.mode === 'TDM' &&
            (scenario === DEFAULT_MATCH_SCENARIO_ID || scenario === 'free_flight' ||
             scenarioRules(scenario).teamsRequired)) {
          let balance = 0
          for (const p of peers.values()) {
            if (p.profile) balance += teamOf(p) === 'BLUE' ? 1 : -1
          }
          if (balance !== 0) profile.team = balance > 0 ? 'RED' : 'BLUE'
        }
        if (saved) {
          clearTimeout(saved.timer)
          reservations.delete(token)
          peers.delete(peerId)
          peer.id = peerId = saved.id
          peer.kills = saved.kills
          peer.deaths = saved.deaths
          peer.groundKills = saved.groundKills
          profile.team = saved.team
          peers.set(peerId, peer)
        }
        enforceSide(profile)
        peer.profile = profile
        peer.joinSeq = ++joinCounter
        if (sessionBuild === null && claimedBuild !== UNKNOWN_BUILD) sessionBuild = claimedBuild
        const who = peer.profile.callsign ?? peerId
        emit(`Player ${who} joined (${peer.profile.aircraftId.toUpperCase()})`)
        send(socket, {
          type: 'welcome',
          assignedTeam: teamOf(peer),
          serverTime: Date.now(),
          resumeToken,
          resumed: Boolean(saved),
          playerId: peerId,
          peers: [...peers.values()]
            .filter(p => p.id !== peerId && p.profile !== null)
            .map(p => ({
              playerId: p.id,
              profile: p.profile as NetPlayerProfile,
              state: p.state,
              // Included so a late joiner sees the real standings rather than
              // a table of zeroes that only fills in as people die.
              score: scoreOf(p),
            })),
          score: scoreOf(peer),
          hostId: hostId ?? peerId,
          simulatorId,
          simEpoch,
          config: matchConfig,
          match: matchNow(),
          ...(ground.loaded ? { ground: { startedAtMs: match.startedAtMs, units: ground.snapshot() } } : {}),
        })
        // First to join owns the rules. Sent after the welcome so the new peer
        // already knows who the host is before anyone is told it changed.
        electHost(false)
        broadcast({ type: 'peer-join', playerId: peerId, profile: peer.profile, score: scoreOf(peer) }, peerId)
        if (saved) broadcast({ type: 'notice', message: (peer.profile.callsign || peerId) + ' reconnected. Score restored.' })
        return
      }

      if (msg['type'] === 'set-match-config') {
        if (peerId !== hostId) return
        if (!isValidMatchConfig(msg['config'])) return
        // Rules are fixed once the shooting starts; changing them mid-match
        // would move the finish line under everyone.
        if (match.phase === 'LIVE') return
        const config = msg['config']
        const { teamsRequired, soleSide } = scenarioRules(config.scenarioId ?? DEFAULT_MATCH_SCENARIO_ID)
        matchConfig = teamsRequired || soleSide !== null ? { ...config, mode: 'TDM' } : config
        broadcast({ type: 'match-config', config: matchConfig })
        for (const p of peers.values()) {
          // Everyone hears of it, the pilot who was moved included.
          if (p.profile && enforceSide(p.profile)) {
            broadcast({ type: 'peer-profile-update', playerId: p.id, profile: p.profile })
          }
        }
        return
      }

      if (msg['type'] === 'start-match') {
        if (peerId !== hostId) return
        startMatch()
        return
      }

      if (msg['type'] === 'request-rematch') {
        if (peerId !== hostId) return
        returnToLobbyPhase()
        return
      }

      if (msg['type'] === 'profile-update') {
        if (!peer.profile || !isValidProfile(msg['profile'])) return
        const profile = sanitizeProfile(msg['profile'])
        // A refused side goes back to its sender too, or his own lobby would go on showing it.
        const moved = enforceSide(profile)
        peer.profile = profile
        broadcast({ type: 'peer-profile-update', playerId: peerId, profile }, moved ? undefined : peerId)
        return
      }

      if (msg['type'] === 'return-to-lobby') {
        if (!peer.profile) return
        peer.state = null
        broadcast({ type: 'state', playerId: peerId, profile: peer.profile, state: null }, peerId)
        electSimulator()
        casPilotDone(peerId)
        return
      }

      if (msg['type'] === 'state') {
        if (!peer.profile || !isValidPlayerState(msg['state'])) return
        const tookOff = peer.state === null
        peer.state = msg['state']
        peer.stateReceivedAt = Date.now()
        broadcast({ type: 'state', playerId: peerId, profile: peer.profile, state: msg['state'] }, peerId)
        if (tookOff) electSimulator()
        return
      }

      if (msg['type'] === 'ai-state') {
        // Only the simulator runs AI. Anyone else claiming to would be spawning
        // aircraft on everyone's screen.
        if (!fromSimulator(peerId, msg['epoch'])) return
        if (!isValidAIStateFrame(msg['entities'])) return
        const entities = (msg['entities'] as NetAIEntity[]).map(sanitizeAIEntity)

        // Rebuilt from the frame: it is the complete set of live AI, so an
        // entity that has gone is one that died or despawned.
        aiEntities.clear()
        for (const e of entities) {
          aiEntities.set(e.id, { team: e.team, positionNED: e.state.positionNED })
        }
        broadcast({ type: 'ai-state', entities }, peerId)
        return
      }

      if (msg['type'] === 'ground-fire') {
        // Drawn and announced in every other game, so only the battlefield's owner says what flies.
        if (!fromSimulator(peerId, msg['epoch']) || !isValidGroundFire(msg)) return
        const { missiles, tracks, bursts, ammo } = msg
        // Counted before anyone hears of the shot, so a handover right after it has the number.
        if (ammo) ground.reportAmmo(ammo)
        broadcast({ type: 'ground-fire', epoch: simEpoch, missiles, tracks, bursts }, peerId)
        return
      }

      if (msg['type'] === 'ground-manifest') {
        // One list per match, from the simulator; hits that arrive before it are dropped.
        if (!fromSimulator(peerId, msg['epoch']) || match.phase !== 'LIVE' || ground.loaded) return
        const units = msg['units']
        if (!isValidGroundManifest(units, matchConfig.scenarioId ?? DEFAULT_MATCH_SCENARIO_ID)) return
        ground.load(units)
        cas?.load(units)
        return
      }

      if (msg['type'] === 'ai-death') {
        if (!fromSimulator(peerId, msg['epoch'])) return
        const aiId = msg['aiId']
        if (typeof aiId !== 'string' || !aiEntities.has(aiId)) return
        const rawKillerId = msg['killerId']
        if (rawKillerId !== null && typeof rawKillerId !== 'string') return

        const lostBy = aiEntities.get(aiId)!.team
        aiEntities.delete(aiId)

        const killerPeer = typeof rawKillerId === 'string' ? peers.get(rawKillerId) : undefined
        const scoring = killerPeer?.profile ? killerPeer : undefined
        // Personal credit and a kill-feed line, but deliberately not the team
        // score: that number is the PvP race to `scoreLimit`, and letting AI
        // kills drive it would let a match be won without meeting anyone.
        // Co-op has no other side to meet; see scoreCoopLoss.
        if (scoring && match.phase !== 'ENDED') scoring.kills++

        broadcast({
          type: 'ai-death',
          aiId,
          killerId: scoring ? scoring.id : null,
          killerScore: scoring ? scoreOf(scoring) : null,
        })
        scoreCoopLoss(lostBy)
        if (lostBy !== teamOf(peer)) advanceMission(m => m.banditDown(Date.now()))
        return
      }

      if (msg['type'] === 'objective-met') {
        if (!peer.profile || !isValidObjectiveMet(msg) || msg['startedAtMs'] !== match.startedAtMs) return
        advanceMission(m => m.objectiveMet(peerId, msg['leg'] as number, msg['objectiveId'] as string, Date.now()))
        return
      }

      if (msg['type'] === 'cas-mark-request') {
        if (!peer.state || peer.state.ejected || match.phase !== 'LIVE') return
        if (!isValidCasMarkRequest(msg) || msg['startedAtMs'] !== match.startedAtMs) return
        if (cas?.requestMark(msg['task'] as number, msg['aimId'] as string, Date.now())) broadcastMatchState()
        return
      }

      if (msg['type'] === 'cas-report') {
        // A pilot shot down reports his last pass too.
        if (!peer.state || match.phase !== 'LIVE' || ++peer.casReportCount > CAS_REPORT_RATE_LIMIT) return
        if (!isValidCasReport(msg) || msg['startedAtMs'] !== match.startedAtMs) return
        const { startedAtMs, task, effect, destroyed, correction } = msg
        // His last target may have opened the next task already.
        const taskId = cas?.givenTask(task)
        if (!taskId) return
        const own = ground.targetTally(taskId, unit => unit.killerId === peerId)
        if (destroyed?.some(({ targetId, count }) => count > (own.find(t => t.targetId === targetId)?.count ?? 0))) return
        const remaining = ground.targetTally(taskId, unit => !unit.destroyed)
        broadcast({
          type: 'cas-report', startedAtMs, playerId: peerId, task, effect,
          ...(destroyed && { destroyed: destroyed.map(({ targetId, count }) => ({ targetId, count })) }),
          ...(correction && { correction: { direction: correction.direction, metres: correction.metres } }),
          ...(remaining.length > 0 && { remaining }),
        }, peerId)
        return
      }

      if (msg['type'] === 'cas-check-fire') {
        if (!cas || !peer.state || match.phase !== 'LIVE' || msg['startedAtMs'] !== match.startedAtMs) return
        const now = Date.now()
        if (now - peer.casCheckFireAtMs < CAS_CHECK_FIRE_GAP_MS) return
        peer.casCheckFireAtMs = now
        broadcast({ type: 'cas-check-fire', startedAtMs: match.startedAtMs }, peerId)
        return
      }

      if (msg['type'] === 'cas-passes') {
        // Told to nobody before the end, and then without his name.
        if (!cas || !peer.state || (match.phase !== 'LIVE' && !casAwaited?.has(peerId))) return
        if (++peer.casPassesCount > CAS_PASSES_RATE_LIMIT) return
        if (!isValidCasPasses(msg) || msg['startedAtMs'] !== match.startedAtMs) return
        const { sortie, passes, final } = msg
        const known = passes.every(pass => cas!.isOpen(pass.taskId) &&
          pass.wrongIds.every(id => ground.get(id)?.role === 'NEUTRAL') &&
          pass.friendlyIds.every(id => ground.get(id)?.role === 'FRIENDLY'))
        if (!known) return
        cas.recordPasses(peerId, sortie, passes)
        if (final) casPilotDone(peerId)
        return
      }

      if (msg['type'] === 'weapon-fx') {
        if (!peer.profile || ++peer.weaponFxCount > WEAPON_FX_RATE_LIMIT || !isValidWeaponFx(msg)) return
        // Sent before the news of this match had reached him.
        if (msg['startedAtMs'] !== undefined && msg['startedAtMs'] !== match.startedAtMs) return
        const claimed: NetWeaponFx = msg
        // A weapon leaves from its jet. It may land anywhere, and after its pilot is down.
        const from = peer.state?.positionNED
        const release = claimed.release?.filter(r => from && nedDistanceM(r.positionNED, from) <= HIT_RANGE_SLACK_M)
        const fx = quantizeWeaponFx({ release, impact: claimed.impact })
        if (fx.release || fx.impact) broadcast({ type: 'weapon-fx', playerId: peerId, ...fx }, peerId)
        return
      }

      if (msg['type'] === 'combat-batch') {
        const batch = msg['batch']
        if (!peer.profile || ++peer.combatBatchCount > COMBAT_BATCH_RATE_LIMIT || !isValidCombatBatch(batch)) return
        const byRecipient = new Map<PeerRecord, AirHit[]>()
        for (const hit of batch.air ?? []) {
          const recipient = combatRecipient(peer, hit, batch.epoch)
          if (!recipient) continue
          const hits = byRecipient.get(recipient)
          if (hits) hits.push(hit)
          else byRecipient.set(recipient, [hit])
        }
        for (const [recipient, hits] of byRecipient) send(recipient.socket, { type: 'combat-hits', hits })
        if (match.phase !== 'LIVE') return
        const side = teamOf(peer)
        const shooter = { id: peerId, team: side, positionNED: peer.state?.positionNED ?? null }
        const { kind, friendlyGroundHits } = rules()
        let scored = false
        let winner: Team | undefined
        for (const hit of batch.ground ?? []) {
          // Fired in an earlier match, at units that have since been replaced.
          if (hit.startedAtMs !== match.startedAtMs) continue
          if (cas && !cas.isOpen(ground.get(hit.targetId)?.phaseId ?? null)) continue
          const change = ground.applyHit(hit, shooter, friendlyGroundHits)
          if (!change) continue
          const role = ground.get(change.id)!.role
          // The rest of a CAS team must not learn who made a mistake, from a name or from a score.
          const mistake = cas !== null && role !== 'TARGET' && role !== 'THREAT'
          // A unit is destroyed once, so this pays once.
          if (change.destroyed) {
            if (!mistake) peer.groundKills++
            if (kind === 'GROUND_WAR') {
              match.teamScores[side] += GROUND_WAR_POINTS[ground.get(change.id)!.rule.worth]
              scored = true
              winner = groundWarWinner()
            }
          }
          // The sender included: nobody's game changes a unit on its own.
          const delta: ServerMessage = {
            type: 'ground-delta', ...change, startedAtMs: match.startedAtMs,
            killerScore: change.destroyed ? scoreOf(peer) : null,
          }
          if (mistake) {
            send(socket, delta)
            broadcast({ ...delta, killerId: null, killerScore: null }, peerId)
          } else broadcast(delta)
          if (change.destroyed) {
            advanceMission(m => m.groundLost(ground.get(change.id)!.phaseId, Date.now()))
            cas?.lost(change.id)
          }
          // Whatever follows the deciding hit is too late.
          if (winner) break
        }
        if (cas?.judge(Date.now())) {
          match.mission = cas.progress
          scored = true
        }
        if (scored) broadcastMatchState()
        if (winner) endMatch(winner)
        return
      }

      if (msg['type'] === 'death') {
        if (!peer.profile) return

        const now = Date.now()
        if (now - lastDeathAtMs < DEATH_DEBOUNCE_MS) return
        lastDeathAtMs = now

        const rawKillerId = msg['killerId']
        if (rawKillerId !== null && typeof rawKillerId !== 'string') return

        // A killer only counts if they are a real, joined peer other than the
        // victim. Self-attribution would let a client farm its own score, and
        // a stale id from someone who has since left must not resurrect them.
        const claimedKiller =
          typeof rawKillerId === 'string' && rawKillerId !== peerId
            ? peers.get(rawKillerId)
            : undefined
        // Nor may they name a *teammate*. Friendly fire is already refused at
        // the hit stage, but deaths are client-authoritative — without this a
        // client could hand its own side a free point just by claiming its
        // wingman shot it down. Same treatment as self-attribution: the death
        // still counts, it simply has no killer.
        const killerPeer =
          claimedKiller?.profile && !sameSide(claimedKiller, peer)
            ? claimedKiller
            : undefined
        const killerId = killerPeer ? killerPeer.id : null

        // Nothing scores after the buzzer. Without this the personal tallies
        // kept climbing past the score limit while the team score was frozen,
        // so the end-of-match board showed 30 kills in a match won at 25.
        // LOBBY still scores: a session with no match running is a free-for-all
        // and the standings are all it has.
        if (match.phase !== 'ENDED') {
          peer.deaths++
          if (killerPeer?.profile) killerPeer.kills++
        }
        // Through the hold after success too. A pilot in the lobby has no jet to lose.
        if (match.phase === 'LIVE' && peer.state) cas?.jetLost()

        const victimName = peer.profile.callsign ?? peerId
        const killerName = killerPeer?.profile
          ? (killerPeer.profile.callsign ?? killerPeer.id)
          : null
        emit(killerName ? `${victimName} was shot down by ${killerName}` : `${victimName} went down`)

        // No exceptPeerId: every client, the victim included, builds the
        // scoreboard and kill feed from this one stream, so they cannot
        // disagree about what happened.
        broadcast({
          type: 'death',
          victimId: peerId,
          killerId,
          victimScore: scoreOf(peer),
          killerScore: killerPeer?.profile ? scoreOf(killerPeer) : null,
        })

        // Team score, and the only thing that ever ends a match on points.
        if (rules().kind === 'COOP') {
          scoreCoopLoss(teamOf(peer))
        } else if (match.phase === 'LIVE' && killerPeer?.profile && isFFA()) {
          // FFA: the race is personal. Team scores stay at zero.
          broadcastMatchState()
          if (killerPeer.kills >= matchConfig.scoreLimit) endMatch(null, killerPeer.id)
        } else if (match.phase === 'LIVE' && killerPeer?.profile) {
          const side = teamOf(killerPeer)
          match.teamScores[side] += rules().kind === 'GROUND_WAR' ? GROUND_WAR_POINTS.aircraft : 1
          broadcastMatchState()
          if (match.teamScores[side] >= matchConfig.scoreLimit) endMatch(side)
        }
      }
    })

    socket.on('close', code => {
      clearHandshakeTimer()
      const leaving = peers.get(peerId)
      peers.delete(peerId)
      if (leaving?.profile) {
        emit(`Player ${peerId} disconnected`)
        broadcast({ type: 'peer-leave', playerId: peerId })
        const pilot = leaving.profile.callsign || peerId
        if (match.phase === 'LIVE' && code === 1006) {
          const ms = opts.reconnectGraceMs ?? 60_000
          const timer = setTimeout(() => expire(resumeToken), ms)
          reservations.set(resumeToken, { id: peerId, pilot, team: teamOf(leaving), kills: leaving.kills,
            deaths: leaving.deaths, groundKills: leaving.groundKills, until: Date.now() + ms, timer })
          broadcast({ type: 'notice', message: pilot + ' dropped. Seat held for ' + Math.ceil(ms / 1000) + 's.' })
        } else {
          if (match.phase === 'LIVE') broadcast({ type: 'notice', message: pilot + ' left the session.' })
          if (match.relay?.pair.includes(peerId)) endMatch(null)
        }
        if (!playerCount() && !reservations.size) sessionBuild = fixedBuild
      } else {
        emit(`Socket ${peerId} disconnected before join`)
      }
      // If the host left, someone has to own the rules or the session can never
      // start another match.
      if (peerId === hostId) {
        hostId = null
        electHost(true)
      }
      // After the host, who is preferred, and after the word that the pilot left.
      electSimulator()
      casPilotDone(peerId)
    })

    socket.on('error', () => { /* 'close' handles cleanup */ })
  })

  const relayTimer = setInterval(() => {
    if (!relayScorer || !match.relay || match.phase !== 'LIVE') return
    const samples = match.relay.pair.map(id => {
      const peer = peers.get(id)
      if (!peer?.state || peer.state.ejected || peer.stateReceivedAt < match.startedAtMs) return null
      return { position: peer.state.positionNED, receivedAt: peer.stateReceivedAt }
    })
    if (relayScorer.tick(samples, Date.now())) endMatch(null)
    else broadcastMatchState()
  }, 200)
  relayTimer.unref()

  const missionTimer = setInterval(() => {
    const flying = [...peers.values()].filter(p => p.state && !p.state.ejected).map(p => p.id)
    advanceMission(m => m.tick(Date.now(), flying, playerCount()))
    const outcome = match.phase === 'LIVE' && cas?.due(Date.now())
    if (outcome) endMission(outcome)
  }, 200)
  missionTimer.unref()

  const heartbeat = setInterval(() => {
    for (const peer of peers.values()) {
      if (!peer.isAlive) {
        emit(`Terminating unresponsive ${peer.id}`)
        try { peer.socket.terminate() } catch { /* noop */ }
        continue
      }
      peer.isAlive = false
      try { peer.socket.ping() } catch { /* noop */ }
    }
  }, heartbeatIntervalMs)
  // Don't keep a head-less process alive solely for the heartbeat timer.
  if (typeof heartbeat.unref === 'function') heartbeat.unref()

  return new Promise<GameServer>((resolve, reject) => {
    wss.once('error', reject)
    wss.once('listening', () => {
      wss.off('error', reject)
      const addr = wss.address()
      const boundPort = typeof addr === 'object' && addr ? addr.port : opts.port
      emit(`Game server listening on ${host}:${boundPort} (max ${maxPeers} peers)`)

      wss.on('error', (err: Error) => emit(`Server socket error: ${err.message}`))

      resolve({
        port: boundPort,
        playerCount,
        close: () =>
          new Promise<void>(res => {
            clearInterval(heartbeat)
            clearInterval(relayTimer)
            clearInterval(missionTimer)
            clearReservations()
            clearTimeLimit()
            dropCasResult()
            for (const peer of peers.values()) {
              try { peer.socket.close(HOST_ENDED_CODE, HOST_ENDED_REASON) } catch { /* noop */ }
            }
            peers.clear()
            // One that has stalled never answers the goodbye, and would hold the server open for 30 s.
            const cutOff = setTimeout(() => { for (const socket of wss.clients) socket.terminate() }, CLOSE_GRACE_MS)
            wss.close(() => {
              clearTimeout(cutOff)
              res()
            })
          }),
      })
    })
  })
}
