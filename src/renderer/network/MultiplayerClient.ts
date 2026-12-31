import type { AirHit, CombatBatch, MultiplayerConfig, NetPlayerProfile, NetPlayerState, ServerMessage, ClientMessage, NetScore, MatchConfig, MatchState, JoinRejectionReason, NetAIEntity, GroundDelta, GroundManifestUnit, GroundSnapshotUnit, NetGroundFire, NetGroundAmmo, NetWeaponFx, CasPassFacts, NetCasPasses, NetCasResult } from './MultiplayerTypes'

import { DEFAULT_MATCH_CONFIG, HOST_ENDED_CODE, HOST_ENDED_REASON, PROTOCOL_VERSION, lobbyMatchState, isTeam } from './MultiplayerTypes'

/** The server's `death` broadcast, as handed to the session. */
export type DeathEvent = Extract<ServerMessage, { type: 'death' }>
/** One pilot's bombs and rockets, as handed to the session. */
export type WeaponFxEvent = Extract<ServerMessage, { type: 'weapon-fx' }>
/** What a teammate's pass did, as handed to the session. */
export type CasReportEvent = Extract<ServerMessage, { type: 'cas-report' }>
/** The server's `ai-death` broadcast, as handed to the session. */
export type AIDeathEvent = Extract<ServerMessage, { type: 'ai-death' }>
import { quantizeGroundFire, quantizePlayerState, quantizeWeaponFx, missileSetKey } from '../../shared/network/serialization'
import { isValidCasReport, isValidCasResult, isValidCombatBatch, isValidWeaponFx } from '../../shared/network/validation'
import { resolveSessionUrl } from './sessionAddress'
export { resolveSessionUrl } from './sessionAddress'
import { APP_BUILD } from '../buildInfo'

const CONNECT_TIMEOUT_MS = 8000

/**
 * What to check when a join gets no answer. Nearly always one of these on a
 * home network, and the player cannot tell which from a timeout alone.
 */
export const UNREACHABLE_HINT =
  'Check the address and port match what the host sees. On the host\'s PC, Windows ' +
  'Firewall must allow FSim — and if their network is set to "Public", switch it to ' +
  '"Private" (Settings → Network → Wi-Fi/Ethernet). Guest Wi-Fi and "AP isolation" ' +
  'also block players from reaching each other.'
/** App-level latency probe cadence. Cheap: two tiny frames a second. */
const PING_INTERVAL_MS = 1000
/** Smoothing on the RTT readout, so the HUD number does not flicker. */
const RTT_SMOOTHING = 0.3
const MAX_INBOUND_HITS = 256
const MAX_INBOUND_BURSTS = 256
const MAX_INBOUND_WEAPON_FX = 256
const MAX_INBOUND_CAS_REPORTS = 16
/** Deaths are far rarer than hits, but the queue still needs a ceiling. */
const MAX_INBOUND_DEATHS = 64
/** Ground changes wait here while the player is in the lobby. */
const MAX_INBOUND_GROUND = 256
/** Outbound state snapshots — 20 Hz instead of sim rate (60 Hz). */
const STATE_SEND_INTERVAL_SEC = 1 / 20
/** Full countermeasure re-sync cadence while flares/chaff are active (they age locally between). */
const CM_RESYNC_INTERVAL_SEC = 0.5
/** Stores re-sync cadence, so a peer who joins mid-flight sees them within this. */
const STORES_RESYNC_INTERVAL_SEC = 2

/**
 * A join the server refused, with the reason it gave.
 *
 * Carried as a typed field rather than only a message so the lobby can react to
 * `bad-password` by showing the password box, instead of string-matching.
 */
export class JoinRejectedError extends Error {
  constructor(readonly reason: JoinRejectionReason, readonly sessionBuild?: string) {
    super(describeJoinRejection(reason, sessionBuild))
    this.name = 'JoinRejectedError'
  }
}

/** Why a session ended, in words a player can act on. */
export interface DisconnectInfo {
  code: number
  reason: string
  /** False for a drop; true when either side closed deliberately. */
  wasClean: boolean
  /** The host quit: there is no session to rejoin. */
  hostEnded: boolean
  /** Ready to show on screen. */
  message: string
}

/**
 * Turn a close code into something meaningful.
 *
 * 1006 is the important one: browsers report it for every abnormal closure —
 * the server process dying, the Wi-Fi dropping, a router forgetting the NAT
 * mapping — with no reason string at all, so the message has to cover the case
 * without pretending to know which it was.
 */
export function describeClose(code: number, reason: string): string {
  if (reason) return reason
  switch (code) {
    case 1000: return 'Disconnected from the session.'
    case 1001: return 'The session went away.'
    case 1002: return 'The session closed the connection: nothing was sent in time.'
    case 1013: return 'That session is full.'
    case 4003: return 'Wrong password for that session.'
    case 4004: return 'This build does not match the server.'
    case 4005: return 'Your game build does not match the rest of the session.'
    case 1006:
    default:
      return 'Lost contact with the session. It may have stopped, or the network dropped.'
  }
}

export function describeJoinRejection(reason: JoinRejectionReason, sessionBuild?: string): string {
  switch (reason) {
    case 'full':
      return 'That session is full. Try again once someone leaves.'
    case 'bad-password':
      return 'Wrong password for that session.'
    case 'version':
      return 'This build does not match the server. Update the game, or update the server.'
    case 'build':
      return `Everyone in that session is on a different build (${sessionBuild ?? 'unknown'}; ` +
        `you have ${APP_BUILD}). Install the same version as the host, then join again.`
  }
}


interface RemoteSnapshot {
  playerId: string
  profile: NetPlayerProfile
  state: NetPlayerState | null
}

// Memory only. Do not put admission credentials in settings, URLs or logs.
const reconnect = new Map<string, { token: string; until: number }>()
export class MultiplayerClient {
  private serverOffset = 0
  private notice = ''
  private noticeUntil = 0
  getNotice(): string { return Date.now() < this.noticeUntil ? this.notice : '' }
  /** The server's clock, as far as this machine can tell. */
  serverNowMs(): number { return Date.now() + this.serverOffset }
  matchSeconds(): number {
    return this.matchState.phase === 'LIVE'
      ? Math.max(0, (this.serverNowMs() - this.matchState.startedAtMs) / 1000) : 0
  }
  private ws: WebSocket | null = null
  private remotePlayers = new Map<string, RemoteSnapshot>()
  private inboundHits: AirHit[] = []
  private inboundDeaths: DeathEvent[] = []
  private inboundGround: GroundDelta[] = []
  /** Units below full health in the match in progress, by id. */
  private groundField = new Map<string, GroundSnapshotUnit>()
  /** Server-authoritative standings, keyed by player id (local player included). */
  private scores = new Map<string, NetScore>()
  /** Whose rules the server takes. Only this peer may configure or start a match. */
  private hostId: string | null = null
  /** Who runs AI, ground units and air defences, and how often that has changed. */
  private simulatorId: string | null = null
  private simEpoch = 0
  private simHandover = false
  private matchConfig: MatchConfig = { ...DEFAULT_MATCH_CONFIG }
  private matchState: MatchState = lobbyMatchState()
  /** `performance.now()` when it came. */
  private matchStateAtMs = 0
  /** Set once when the match ends; drained by the session. */
  private pendingMatchEnd: MatchState | null = null
  private connected = false
  /** Smoothed round-trip time in ms; null until the first pong lands. */
  private rttMs: number | null = null
  /**
   * `performance.now()` of the newest peer snapshot. The session hands the same
   * snapshot to the renderer every tick, so only the client can tell "a fresh
   * one arrived" from "still showing the last one".
   */
  private lastStateArrivalMs = 0
  /**
   * AI the simulator is running, as of its last frame. Empty on the simulator
   * itself — it owns the real aircraft and never renders its own replicas.
   */
  private remoteAI: NetAIEntity[] = []
  /** The simulator's newest ground fire, until the session takes it. */
  private inboundGroundFire: NetGroundFire | null = null
  private inboundWeaponFx: WeaponFxEvent[] = []
  private inboundCasReports: CasReportEvent[] = []
  /** A teammate's near miss has come in. */
  private inboundCasCheckFire = false
  /** What the match that has ended is graded on. */
  private inboundCasResult: NetCasResult | null = null
  /** What the units of this match had left when the battlefield last changed hands. */
  private groundAmmo: NetGroundAmmo[] = []
  private inboundAIDeaths: AIDeathEvent[] = []
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private disconnectListeners: Array<(info: DisconnectInfo) => void> = []
  /** True once disconnect() was called, so a deliberate close is not reported as a drop. */
  private closingDeliberately = false
  private localPlayerId: string | null = null
  private profile: NetPlayerProfile
  private rosterListeners: Array<() => void> = []
  private stateSendAccumSec = 0
  private cmSendAccumSec = 0
  private pendingState: NetPlayerState | null = null
  private lastSentRadarMode: string | null = null
  private lastSentEjected = false
  private lastSentStructuralFailure = false
  private lastSentMissileKey = ''
  private lastCmSignature = '0:0'
  private lastSentStoresKey: string | null = null
  private storesSendAccumSec = 0

  constructor(profile: NetPlayerProfile) {
    this.profile = profile
  }

  /**
   * Attach to a session and join it.
   *
   * Resolves once the server has sent a `welcome`, not merely once the socket
   * opened. A password or a version mismatch is refused *after* the handshake,
   * so resolving on open reported success for joins that were about to be
   * turned away — the caller then had no error to show.
   */
  async connect(config: MultiplayerConfig, password?: string, autoTeam = false): Promise<void> {
    if (config.mode === 'single') return
    const url = resolveSessionUrl(config.host, config.port)
    const prior = reconnect.get(url)
    const resumeToken = prior && prior.until > Date.now() ? prior.token : undefined
    let issuedToken: string | undefined
    const ws = new WebSocket(url)
    this.ws = ws

    // Resolve only after the same message handler installs the roster and
    // assigned team. Chromium can resume awaiters between event listeners.
    let acceptWelcome: () => void
    let refuseJoin: (error: JoinRejectedError) => void
    const handshake = new Promise<void>((resolve, reject) => {
      let settled = false
      const settle = (fn: () => void): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        ws.removeEventListener('open',  onOpen)
        ws.removeEventListener('error', onError)
        ws.removeEventListener('close', onClose)
        fn()
      }

      const timer = setTimeout(() => {
        settle(() => {
          ws.close()
          reject(new Error(`No answer from ${url} after ${CONNECT_TIMEOUT_MS / 1000} s. ${UNREACHABLE_HINT}`))
        })
      }, CONNECT_TIMEOUT_MS)

      const onOpen = (): void => {
        this.connected = true
        this.send({ type: 'join', profile: this.profile, password, autoTeam, resumeToken, protocolVersion: PROTOCOL_VERSION, build: APP_BUILD })
      }
      const onError = (): void => {
        settle(() => reject(new Error(`Could not reach a session at ${url}. ${UNREACHABLE_HINT}`)))
      }
      // A close before the welcome means the join was refused. If the server
      // said why, the message handler has already settled with that reason.
      const onClose = (): void => {
        settle(() => {
          this.connected = false
          reject(new Error(`The session at ${url} closed the connection.`))
        })
      }
      acceptWelcome = () => settle(resolve)
      refuseJoin = error => settle(() => reject(error))

      ws.addEventListener('open',    onOpen)
      ws.addEventListener('error',   onError)
      ws.addEventListener('close',   onClose)
    })

    this.ws.addEventListener('message', event => {
      let msg: ServerMessage | null = null
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage
      } catch {
        return
      }
      if (!msg) return

      if (msg.type === 'server-info') {
        // Only a probe asks for this; a joined client ignores it.
        return
      }

      if (msg.type === 'notice') {
        this.notice = msg.message
        this.noticeUntil = Date.now() + 8000
        this.notifyRosterChanged()
        return
      }
      if (msg.type === 'pong') {
        if (msg.serverTime) this.serverOffset = msg.serverTime - (Date.now() + msg.t) / 2
        const sample = Date.now() - msg.t
        // Exponential smoothing: one slow frame should nudge the readout, not
        // redefine it, or the HUD number is unreadable on a normal link.
        this.rttMs = this.rttMs === null
          ? sample
          : this.rttMs * (1 - RTT_SMOOTHING) + sample * RTT_SMOOTHING
        return
      }

      if (msg.type === 'join-rejected') {
        refuseJoin(new JoinRejectedError(msg.reason, msg.sessionBuild))
        return
      }

      if (msg.type === 'welcome') {
        reconnect.delete(url)
        issuedToken = msg.resumeToken
        if (msg.serverTime) this.serverOffset = msg.serverTime - Date.now()
        if (resumeToken && !msg.resumed) {
          this.notice = 'Previous seat expired. Joined with a new score.'
          this.noticeUntil = Date.now() + 8000
        }
        if (isTeam(msg.assignedTeam)) this.profile = { ...this.profile, team: msg.assignedTeam }
        this.localPlayerId = msg.playerId
        this.remotePlayers.clear()
        this.inboundHits.length = 0
        this.inboundGround.length = 0
        this.groundField.clear()
        this.groundAmmo = []
        if (msg.ground && msg.ground.startedAtMs === msg.match.startedAtMs) {
          for (const unit of msg.ground.units) this.groundField.set(unit[0], unit)
        }
        this.scores.clear()
        this.hostId = msg.hostId
        this.simulatorId = msg.simulatorId
        this.simEpoch = msg.simEpoch
        this.simHandover = false
        this.matchConfig = msg.config
        this.matchState = msg.match
        this.matchStateAtMs = performance.now()
        this.scores.set(msg.playerId, msg.score)
        for (const peer of msg.peers) {
          this.remotePlayers.set(peer.playerId, {
            playerId: peer.playerId,
            profile: peer.profile,
            state: peer.state ?? null,
          })
          this.scores.set(peer.playerId, peer.score)
        }
        acceptWelcome()
        this.notifyRosterChanged()
        return
      }

      if (msg.type === 'peer-join') {
        this.remotePlayers.set(msg.playerId, {
          playerId: msg.playerId,
          profile: msg.profile,
          state: null,
        })
        this.scores.set(msg.playerId, msg.score ?? { kills: 0, deaths: 0, groundKills: 0 })
        this.notifyRosterChanged()
        return
      }

      if (msg.type === 'peer-leave') {
        this.remotePlayers.delete(msg.playerId)
        this.scores.delete(msg.playerId)
        this.notifyRosterChanged()
        return
      }

      if (msg.type === 'state') {
        this.lastStateArrivalMs = performance.now()
        const prev = this.remotePlayers.get(msg.playerId)
        const wasInLobby = !prev?.state
        const nowInLobby = !msg.state
        this.remotePlayers.set(msg.playerId, {
          playerId: msg.playerId,
          profile: msg.profile,
          state: msg.state,
        })
        // Notify on lobby ↔ flight transitions; in-flight updates are polled each frame.
        if (wasInLobby !== nowInLobby) this.notifyRosterChanged()
        return
      }

      if (msg.type === 'peer-profile-update') {
        // The server put this pilot on the mission's only side.
        if (msg.playerId === this.localPlayerId) {
          this.profile = { ...this.profile, team: msg.profile.team }
          this.notifyRosterChanged()
          return
        }
        const peer = this.remotePlayers.get(msg.playerId)
        if (peer) {
          peer.profile = msg.profile
          this.notifyRosterChanged()
        }
        return
      }

      if (msg.type === 'combat-hits') {
        if (isValidCombatBatch({ air: msg.hits })) {
          const remaining = MAX_INBOUND_HITS - this.inboundHits.length
          this.inboundHits.push(...msg.hits.slice(0, remaining))
        }
        return
      }

      if (msg.type === 'ground-delta') {
        if (msg.startedAtMs !== this.matchState.startedAtMs) return
        const { id, hp, destroyed, killerId, kind } = msg
        // Kept for a later sortie on this connection, which gets no new welcome.
        this.groundField.set(id, [id, hp, destroyed])
        if (this.inboundGround.length < MAX_INBOUND_GROUND) this.inboundGround.push({ id, hp, destroyed, killerId, kind })
        if (msg.killerId && msg.killerScore) {
          this.scores.set(msg.killerId, msg.killerScore)
          this.notifyRosterChanged()
        }
        return
      }

      if (msg.type === 'ai-state') {
        // The whole live set each frame, so anything missing has gone.
        this.remoteAI = msg.entities
        this.lastStateArrivalMs = performance.now()
        return
      }

      if (msg.type === 'ground-fire') {
        // The last owner's word, arriving late.
        if (msg.epoch < this.simEpoch) return
        // Only the newest set matters, but each frame's gun rounds and launches are told once.
        const held = this.inboundGroundFire?.bursts ?? []
        const launched = new Set(this.inboundGroundFire?.tracks.filter(t => t.engaging).map(t => t.unitId))
        this.inboundGroundFire = {
          missiles: msg.missiles,
          tracks: msg.tracks.map(t => ({ ...t, engaging: t.engaging || launched.has(t.unitId) })),
          bursts: [...held, ...msg.bursts].slice(-MAX_INBOUND_BURSTS),
        }
        return
      }

      if (msg.type === 'weapon-fx') {
        if (this.inboundWeaponFx.length < MAX_INBOUND_WEAPON_FX && isValidWeaponFx(msg)) this.inboundWeaponFx.push(msg)
        return
      }

      if (msg.type === 'cas-report') {
        if (msg.startedAtMs !== this.matchState.startedAtMs || !isValidCasReport(msg)) return
        if (this.inboundCasReports.length < MAX_INBOUND_CAS_REPORTS) this.inboundCasReports.push(msg)
        return
      }

      if (msg.type === 'cas-result') {
        if (msg.startedAtMs === this.matchState.startedAtMs && isValidCasResult(msg)) this.inboundCasResult = msg
        return
      }

      if (msg.type === 'cas-check-fire') {
        if (msg.startedAtMs === this.matchState.startedAtMs) this.inboundCasCheckFire = true
        return
      }

      if (msg.type === 'ai-death') {
        if (msg.killerId && msg.killerScore) this.scores.set(msg.killerId, msg.killerScore)
        if (this.inboundAIDeaths.length < MAX_INBOUND_DEATHS) {
          this.inboundAIDeaths.push(msg)
        }
        this.notifyRosterChanged()
        return
      }

      if (msg.type === 'host-changed') {
        this.hostId = msg.hostId
        this.notifyRosterChanged()
        return
      }

      if (msg.type === 'sim-changed') {
        this.simulatorId = msg.playerId
        this.simEpoch = msg.epoch
        this.simHandover = msg.handover
        this.groundAmmo = msg.ammo ?? []
        // The last owner's, not yet taken in.
        this.inboundGroundFire = null
        return
      }

      if (msg.type === 'match-config') {
        this.matchConfig = msg.config
        this.notifyRosterChanged()
        return
      }

      if (msg.type === 'match-state') {
        const previousPhase = this.matchState.phase
        // Unit ids repeat from match to match; an old loss must not reach the new field.
        if (msg.match.startedAtMs !== this.matchState.startedAtMs) {
          this.inboundGround.length = 0
          this.groundField.clear()
          this.groundAmmo = []
          this.inboundGroundFire = null
          this.inboundWeaponFx.length = 0
          this.inboundCasReports.length = 0
          this.inboundCasCheckFire = false
          this.inboundCasResult = null
        }
        // The server zeroes every tally for a new match and for the lobby before
        // it, and sends no scores then.
        if (msg.match.startedAtMs !== this.matchState.startedAtMs || msg.match.phase === 'LOBBY') this.scores.clear()
        this.matchState = msg.match
        this.matchStateAtMs = performance.now()
        // The transition into ENDED is the moment the session has to react to —
        // queue it the way deaths are queued rather than making the session poll.
        if (previousPhase !== 'ENDED' && msg.match.phase === 'ENDED') {
          this.pendingMatchEnd = msg.match
        }
        this.notifyRosterChanged()
        return
      }

      if (msg.type === 'death') {
        this.scores.set(msg.victimId, msg.victimScore)
        if (msg.killerId && msg.killerScore) this.scores.set(msg.killerId, msg.killerScore)
        if (this.inboundDeaths.length < MAX_INBOUND_DEATHS) {
          this.inboundDeaths.push(msg)
        }
        this.notifyRosterChanged()
      }
    })

    this.ws.addEventListener('close', event => {
      const wasConnected = this.connected
      this.connected = false
      this.stopPinging()
      this.remotePlayers.clear()
      this.inboundHits.length = 0
      this.inboundGround.length = 0
      this.groundField.clear()
      this.groundAmmo = []
      this.scores.clear()
      this.localPlayerId = null
      this.simulatorId = null
      this.simEpoch = 0
      this.simHandover = false
      this.rttMs = null
      this.remoteAI = []
      this.inboundGroundFire = null
      this.inboundWeaponFx.length = 0
      this.inboundCasReports.length = 0
      this.inboundCasCheckFire = false
      this.inboundCasResult = null
      this.notifyRosterChanged()

      // A close we asked for is not news. One we did not is the thing that used
      // to look, mid-flight, like everyone quietly leaving at once.
      if (this.closingDeliberately || !wasConnected) return
      const code = event.code
      const reason = String(event.reason ?? '')
      const held = issuedToken && code === 1006 && this.matchState.phase === 'LIVE'
      if (held && issuedToken) reconnect.set(url, { token: issuedToken, until: Date.now() + 60_000 })
      const info: DisconnectInfo = {
        code,
        reason,
        wasClean: event.wasClean === true,
        hostEnded: code === HOST_ENDED_CODE && reason === HOST_ENDED_REASON,
        message: held ? "Connection lost. If the session is still running, rejoin this address within 60 seconds to get your seat and score back. Keep FSim open until then. If the host's game or the server crashed, that session is gone." : describeClose(code, reason),
      }
      for (const listener of [...this.disconnectListeners]) listener(info)
    })

    await handshake
    this.startPinging()
  }

  private startPinging(): void {
    this.stopPinging()
    const timer = setInterval(() => {
      if (!this.isConnected()) return
      this.send({ type: 'ping', t: Date.now() })
    }, PING_INTERVAL_MS)
    // Node's timer keeps a test process alive otherwise; the browser has no unref.
    ;(timer as unknown as { unref?: () => void }).unref?.()
    this.pingTimer = timer
  }

  private stopPinging(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer)
      this.pingTimer = null
    }
  }

  /** Smoothed round-trip time in ms, or null before the first reply. */
  getRttMs(): number | null {
    return this.rttMs
  }

  /**
   * Seconds since the last snapshot from any peer, or 0 when none is expected.
   * Rising while peers are present means the link has stalled and remote
   * aircraft are being extrapolated.
   */
  secondsSinceLastPeerState(): number {
    if (this.lastStateArrivalMs === 0) return 0
    return Math.max(0, (performance.now() - this.lastStateArrivalMs) / 1000)
  }

  /**
   * Called when the session drops for a reason the player did not ask for.
   * Returns an unsubscribe function.
   */
  onDisconnected(cb: (info: DisconnectInfo) => void): () => void {
    this.disconnectListeners.push(cb)
    return () => {
      this.disconnectListeners = this.disconnectListeners.filter(l => l !== cb)
    }
  }

  isConnected(): boolean {
    return this.connected && this.ws !== null && this.ws.readyState === WebSocket.OPEN
  }

  getLocalPlayerId(): string | null {
    return this.localPlayerId
  }

  getRemoteSnapshots(): RemoteSnapshot[] {
    return [...this.remotePlayers.values()]
  }

  onRosterChanged(cb: () => void): () => void {
    this.rosterListeners.push(cb)
    return () => {
      this.rosterListeners = this.rosterListeners.filter(listener => listener !== cb)
    }
  }

  /**
   * Merge a partial profile update. Callers only ever know about the one field
   * they changed — picking an aircraft used to replace the whole profile and
   * silently drop the callsign with it.
   */
  updateProfile(patch: Partial<NetPlayerProfile>): void {
    this.profile = { ...this.profile, ...patch }
    this.send({ type: 'profile-update', profile: this.profile })
  }

  getProfile(): NetPlayerProfile {
    return this.profile
  }

  /** Send a complete frame after a visibility transition or a lobby round trip. */
  refreshNextState(): void {
    this.lastSentRadarMode = null
    this.lastSentEjected = false
    this.lastSentStructuralFailure = false
    this.lastSentStoresKey = null
    this.lastCmSignature = ''
  }

  /** Queue state for throttled send — call flushStateSend each sim tick. */
  queueState(state: NetPlayerState): void {
    this.pendingState = state
  }

  flushStateSend(dtSec: number): void {
    if (!this.isConnected() || !this.pendingState) return

    const state = this.pendingState
    const criticalChanged = state.ejected !== this.lastSentEjected ||
      state.structuralFailure !== this.lastSentStructuralFailure
    const radarChanged = state.radar.mode !== this.lastSentRadarMode
    const missileKey = missileSetKey(state.missiles)
    const missilesChanged = missileKey !== this.lastSentMissileKey

    this.stateSendAccumSec += dtSec
    this.cmSendAccumSec += dtSec
    const due = this.stateSendAccumSec >= STATE_SEND_INTERVAL_SEC
    if (!criticalChanged && !radarChanged && !missilesChanged && !due) return

    // Attach the countermeasure payload only when the flare/chaff set changed
    // (dispense or expiry) or on a periodic re-sync — the receiver ages its
    // existing clouds locally, so 20 Hz retransmission is pure waste.
    const cm = state.countermeasures
    const cmSig = cm ? `${cm.flares.length}:${cm.chaffClouds.length}` : '0:0'
    const cmChanged = cmSig !== this.lastCmSignature
    const cmActive = !!cm && (cm.flares.length > 0 || cm.chaffClouds.length > 0)
    const includeCm = criticalChanged || cmChanged || (cmActive && this.cmSendAccumSec >= CM_RESYNC_INTERVAL_SEC)

    // Stores change only on a shot or a jettison: send them then, and on a
    // slow re-sync for anyone who joined since.
    this.storesSendAccumSec += this.stateSendAccumSec
    const storesKey = state.stores ? state.stores.map(t => t.join(':')).join('|') : ''
    const includeStores = state.stores !== undefined &&
      (storesKey !== this.lastSentStoresKey || this.storesSendAccumSec >= STORES_RESYNC_INTERVAL_SEC)

    const outbound: NetPlayerState = includeCm ? { ...state } : { ...state, countermeasures: null }
    if (includeStores) {
      this.lastSentStoresKey = storesKey
      this.storesSendAccumSec = 0
    } else {
      delete outbound.stores
    }

    this.stateSendAccumSec = 0
    this.lastSentRadarMode = state.radar.mode
    this.lastSentEjected = state.ejected
    this.lastSentStructuralFailure = state.structuralFailure
    this.lastSentMissileKey = missileKey
    if (includeCm) {
      this.cmSendAccumSec = 0
      this.lastCmSignature = cmSig
    }
    this.send({ type: 'state', state: quantizePlayerState(outbound) })
  }

  /** Tell the session server we are back in the lobby (clears flight state for roster). */
  returnToLobby(): void {
    if (!this.isConnected()) return
    this.send({ type: 'return-to-lobby' })
  }

  sendCombatBatch(batch: CombatBatch): void {
    if (!this.isConnected()) return
    const { startedAtMs } = this.matchState
    const ground = batch.ground?.map(hit => ({ ...hit, startedAtMs }))
    // A hit that is not our own is an AI's, which only the battlefield's owner may send.
    const fromAI = batch.air?.some(hit => hit.sourceId !== this.localPlayerId)
    this.send({
      type: 'combat-batch',
      batch: { ...batch, ...(ground && { ground }), ...(fromAI && { epoch: this.simEpoch }) },
    })
  }

  /** Our bombs and rockets, for the others to draw. */
  sendWeaponFx(fx: NetWeaponFx): void {
    if (!this.isConnected()) return
    this.send({ type: 'weapon-fx', startedAtMs: this.matchState.startedAtMs, ...quantizeWeaponFx(fx) })
  }

  consumeWeaponFx(): WeaponFxEvent[] {
    return this.inboundWeaponFx.splice(0)
  }

  consumeInboundHits(): AirHit[] {
    const out = [...this.inboundHits]
    this.inboundHits.length = 0
    return out
  }

  /**
   * Report being shot down. Damage is client-authoritative, so only the victim
   * knows it happened. The server stamps the victim id and keeps the score.
   */
  sendDeath(killerId: string | null): void {
    if (!this.isConnected()) return
    this.send({ type: 'death', killerId })
  }

  consumeInboundDeaths(): DeathEvent[] {
    const out = [...this.inboundDeaths]
    this.inboundDeaths.length = 0
    return out
  }

  // ── AI (simulator-run) ─────────────────────────────────────────────────────

  /** The simulator's live AI set. Empty on the simulator, which has the real aircraft. */
  getRemoteAI(): readonly NetAIEntity[] {
    return this.remoteAI
  }

  consumeInboundAIDeaths(): AIDeathEvent[] {
    const out = [...this.inboundAIDeaths]
    this.inboundAIDeaths.length = 0
    return out
  }

  /** Simulator only — the server drops these from anyone else. */
  sendAIState(entities: NetAIEntity[]): void {
    if (!this.isConnected()) return
    this.send({ type: 'ai-state', epoch: this.simEpoch, entities })
  }

  /** Simulator only. Reports an AI destroyed, and who to credit. */
  sendAIDeath(aiId: string, killerId: string | null): void {
    if (!this.isConnected()) return
    this.send({ type: 'ai-death', epoch: this.simEpoch, aiId, killerId })
  }

  /** This pilot has met a takeoff, waypoint or landing objective of the leg. */
  sendObjectiveMet(leg: number, objectiveId: string): void {
    if (!this.isConnected()) return
    this.send({ type: 'objective-met', startedAtMs: this.matchState.startedAtMs, leg, objectiveId })
  }

  /** Co-op CAS: ask for the team's mark on this target. The server gives one or ignores it. */
  sendCasMarkRequest(task: number, aimId: string): void {
    if (!this.isConnected()) return
    this.send({ type: 'cas-mark-request', startedAtMs: this.matchState.startedAtMs, task, aimId })
  }

  /** Co-op CAS: tell the others what a pass of this pilot's did. The server adds what remains. */
  sendCasReport({ task, effect, destroyed, correction }: CasPassFacts): void {
    if (!this.isConnected()) return
    this.send({
      type: 'cas-report', startedAtMs: this.matchState.startedAtMs, task, effect,
      ...(destroyed?.length && { destroyed }), ...(correction && { correction }),
    })
  }

  /** Teammates' reports since the last call, oldest first. */
  consumeCasReports(): CasReportEvent[] {
    return this.inboundCasReports.splice(0)
  }

  /** Co-op CAS: a weapon of this pilot's went off too close to a friendly. The others are not told whose. */
  sendCasCheckFire(): void {
    if (!this.isConnected()) return
    this.send({ type: 'cas-check-fire', startedAtMs: this.matchState.startedAtMs })
  }

  /** Whether a teammate has had a near miss since the last call. */
  consumeCasCheckFire(): boolean {
    const heard = this.inboundCasCheckFire
    this.inboundCasCheckFire = false
    return heard
  }

  /** Co-op CAS: this pilot's passes, for the server to keep until the end. */
  sendCasPasses({ sortie, passes, final }: Omit<NetCasPasses, 'startedAtMs'>): void {
    if (!this.isConnected()) return
    this.send({ type: 'cas-passes', startedAtMs: this.matchState.startedAtMs, sortie, passes, final })
  }

  /** The result of the match that has just ended, once it is here. */
  consumeCasResult(): NetCasResult | null {
    const out = this.inboundCasResult
    this.inboundCasResult = null
    return out
  }

  // ── Ground units (server-owned) ────────────────────────────────────────────

  /** Simulator only. False when the frame did not leave this machine. */
  sendGroundFire(frame: NetGroundFire): boolean {
    if (!this.isConnected()) return false
    return this.send({ type: 'ground-fire', epoch: this.simEpoch, ...quantizeGroundFire(frame) })
  }

  getGroundAmmo(): readonly NetGroundAmmo[] {
    return this.groundAmmo
  }

  /** The newest ground fire not yet taken, or null when none has arrived. */
  consumeGroundFire(): NetGroundFire | null {
    const out = this.inboundGroundFire
    this.inboundGroundFire = null
    return out
  }

  /** Simulator only, once per match. The server drops it from anyone else. */
  sendGroundManifest(units: readonly GroundManifestUnit[]): void {
    if (!this.isConnected()) return
    this.send({
      type: 'ground-manifest',
      epoch: this.simEpoch,
      units: units.map(({ id, unitType, team, positionNED, phaseId, role }) =>
        ({ id, unitType, team, positionNED, phaseId, ...(role && { role }) })),
    })
  }

  consumeGroundDeltas(): GroundDelta[] {
    return this.inboundGround.splice(0)
  }

  /** What a world built now must already show. */
  getGroundSnapshot(): GroundSnapshotUnit[] {
    return [...this.groundField.values()]
  }

  // ── Match ──────────────────────────────────────────────────────────────────

  getMatchConfig(): MatchConfig { return this.matchConfig }
  getMatchState(): MatchState { return this.matchState }
  /** Seconds since the match state came: what an age in it has grown by. */
  matchStateAgeSec(): number { return (performance.now() - this.matchStateAtMs) / 1000 }
  getHostId(): string | null { return this.hostId }

  /** True when this client owns the rules — gates the lobby's host controls. */
  isHost(): boolean {
    return this.localPlayerId !== null && this.localPlayerId === this.hostId
  }

  /** True when this client runs the battlefield. The server names one flying player. */
  isSimulator(): boolean {
    return this.localPlayerId !== null && this.localPlayerId === this.simulatorId
  }

  getSimEpoch(): number { return this.simEpoch }

  /** True when the latest change took the battlefield straight from one pilot to another. */
  wasHandedOver(): boolean { return this.simHandover }

  /** Drain the one-shot "the match just ended" signal. */
  consumeMatchEnd(): MatchState | null {
    const out = this.pendingMatchEnd
    this.pendingMatchEnd = null
    return out
  }

  /** Host only — the server ignores these from anyone else, so they are safe to call. */
  setMatchConfig(config: MatchConfig): void {
    if (!this.isConnected()) return
    this.send({ type: 'set-match-config', config })
  }

  startMatch(): void {
    if (!this.isConnected()) return
    this.send({ type: 'start-match' })
  }

  requestRematch(): void {
    if (!this.isConnected()) return
    this.send({ type: 'request-rematch' })
  }

  /** Server-authoritative standings for one player. Zeroes if not yet known. */
  getScore(playerId: string): NetScore {
    return this.scores.get(playerId) ?? { kills: 0, deaths: 0, groundKills: 0 }
  }

  getScores(): ReadonlyMap<string, NetScore> {
    return this.scores
  }

  disconnect(): void {
    // Marks the close as expected so listeners are not told the link dropped.
    this.closingDeliberately = true
    this.stopPinging()
    if (this.ws) this.ws.close()
    this.ws = null
    this.connected = false
    this.remotePlayers.clear()
    this.localPlayerId = null
    this.inboundHits.length = 0
    this.inboundDeaths.length = 0
    this.inboundGround.length = 0
    this.groundField.clear()
    this.groundAmmo = []
    this.scores.clear()
    this.hostId = null
    this.simulatorId = null
    this.simEpoch = 0
    this.simHandover = false
    this.matchConfig = { ...DEFAULT_MATCH_CONFIG }
    this.matchState = lobbyMatchState()
    this.pendingMatchEnd = null
    this.stateSendAccumSec = 0
    this.cmSendAccumSec = 0
    this.pendingState = null
    this.lastSentRadarMode = null
    this.lastSentEjected = false
    this.lastSentStructuralFailure = false
    this.lastSentMissileKey = ''
    this.lastCmSignature = '0:0'
    this.rttMs = null
    this.lastStateArrivalMs = 0
    this.remoteAI = []
    this.inboundGroundFire = null
    this.inboundAIDeaths.length = 0
    this.notifyRosterChanged()
  }

  private send(msg: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(msg))
    return true
  }

  private notifyRosterChanged(): void {
    for (const listener of this.rosterListeners) listener()
  }
}
