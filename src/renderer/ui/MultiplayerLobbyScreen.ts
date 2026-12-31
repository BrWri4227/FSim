import { pilotText } from './pilotText'
import type { AircraftSpec } from '../types/aircraft'
import type { LoadedStore } from '../types/weapons'
import type { ScenarioDescriptor } from '../types/mission'
import type { MultiplayerConfig, Team } from '../network/MultiplayerTypes'
import type { LanSession } from '../types/globals'
import {
  DEFAULT_TEAM,
  sessionPortError,
  TEAMS,
  isValidSessionPort,
} from '../network/MultiplayerTypes'
import { resolveSessionUrl, sessionAddressLabel } from '../network/sessionAddress'
import { JoinRejectedError, MultiplayerClient } from '../network/MultiplayerClient'
import { describeProbe, probeServer, type ProbeResult } from '../network/probeServer'
import { MULTIPLAYER_ROSTER, getAircraftById, missionRoster } from '../data/aircraft/catalog'
import { deriveAircraftIdentity } from '../data/aircraft/identity'
import { buildPreset, presetForAircraft, presetsFor, type LoadoutPreset } from '../data/hardpoints/presets'
import { buildStationLoadout } from '../data/weapons/stationLoadout'
import { storeGuideList } from './storeGuide'
import { isRecommendedAircraft, recommendedPicks } from '../mission/recommendations'
import { missionPickButtons } from './missionPicks'
import { loadSettings, saveSettings, MAX_SAVED_SERVERS, type SavedServer } from '../persistence'
import { MAX_CALLSIGN_LENGTH, sanitizeCallsign } from '../../shared/network/validation'
import { MULTIPLAYER_SCENARIOS, getMultiplayerScenario } from '../mission/scenarios'
import { matchConfigForScenario, scenarioRules } from '../../shared/combat/groundRules'
import { lobbyRules, type LobbyRules } from './lobbyRules'
import { CAS_START_LABELS, casStartScenario, type CasStart } from './CasBriefingScreen'
import { GroundDefaultLoad } from './groundDefaultLoad'

export interface LobbyLaunchArgs {
  spec: AircraftSpec
  stores: LoadedStore[]
  team: Team
  config: MultiplayerConfig
  client: MultiplayerClient
  /** The scenario the host chose, which everyone flies; a CAS mission from this pilot's own start. */
  scenario: ScenarioDescriptor
}

export interface MultiplayerLobbyCallbacks {
  onLaunch: (args: LobbyLaunchArgs) => void
  onBack: () => void
}

type Bridge = {
  startHost: (port: number) => Promise<{ ok: true; hostIp: string; port: number }>
  stopHost: () => Promise<{ ok: true }>
  getLanIp: () => Promise<{ ip: string }>
  onLobbyEvent: (cb: (evt: { message: string; timestamp: number }) => void) => () => void
  startDiscovery?: (cb: (sessions: LanSession[]) => void) => () => void
}

const TEAM_ACCENT: Record<Team, string> = { BLUE: '#4d9dff', RED: '#ff6666' }

/**
 * Where this pilot starts a CAS mission, kept for as long as he is in the session: the screen
 * is built anew after each flight. Nobody else needs to know, so the server is not told.
 */
const casStarts = new WeakMap<MultiplayerClient, CasStart>()
/** Kept as long as [casStarts], so a jet picked for the mission still stands after a flight. */
const groundLoads = new WeakMap<MultiplayerClient, GroundDefaultLoad>()

/**
 * Electron wraps anything thrown inside an `ipcMain.handle` as
 * "Error invoking remote method 'mp:start-host': Error: <real message>".
 * The player only needs the real message.
 */
function stripIpcPrefix(message: string): string {
  return message.replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, '')
}

/**
 * Host-driven lobby.
 *
 * Replaces a setup flow where the mode was a per-player choice made on a screen
 * *before* the one containing host/join, nobody had a ready state, and everyone
 * launched whenever they felt like it. The host now owns the rules; players own
 * their aircraft; and the roster shows both sides at a glance.
 *
 * The host also picks the scenario. It used to be locked to Dogfight, because
 * AI was unreplicated and each client would have fought a private copy of the
 * same bandits. The host now simulates the AI and replicates it, so every
 * scenario is a real option again.
 */
export class MultiplayerLobbyScreen {
  private el: HTMLDivElement
  private contentEl: HTMLDivElement

  private client: MultiplayerClient | null = null
  private connected = false
  private mode: 'host' | 'join' = 'host'
  private joinHost: string
  private hostLanIp = '127.0.0.1'
  private port: number
  /** Set while the port field holds something unusable; shown under the row. */
  private portError = ''
  private portDraft = ''
  private savedServers: SavedServer[]
  /**
   * Password for the session being joined. Held only for this screen's lifetime
   * and never persisted — a game-server password in localStorage is plain text
   * on disk, and the field is quick enough to retype.
   */
  private password = ''
  /** Shown once a probe or a refused join says the session wants one. */
  private passwordNeeded = false
  /** Result of the last TEST, keyed to nothing — it is about the typed address. */
  private probeLine = ''
  private probing = false
  /** Probe results for saved rows, keyed `host:port`. Populated only by REFRESH. */
  private savedProbes = new Map<string, ProbeResult>()
  private statusMessage = 'Not connected.'
  private statusTone: 'ok' | 'warn' | 'error' = 'warn'
  private errorMessage = ''

  private spec: AircraftSpec
  private preset: LoadoutPreset
  private team: Team
  private callsign: string
  private ready = false

  private unsubscribeRoster: (() => void) | null = null
  private unsubscribeDisconnect: (() => void) | null = null
  private unsubscribeEvents: (() => void) | null = null
  private stopDiscovery: (() => void) | null = null
  /** Sessions announcing themselves on this network. */
  private lanSessions: LanSession[] = []
  private hostEvents: Array<{ message: string; timestamp: number }> = []
  private preserveClientOnDispose = false

  constructor(
    private cb: MultiplayerLobbyCallbacks,
    restore?: { client: MultiplayerClient; config: MultiplayerConfig } | null,
    /** Why the previous attempt ended, e.g. a sortie that lost its session. */
    initialError: string | null = null,
  ) {
    const saved = loadSettings()
    this.spec = MULTIPLAYER_ROSTER.find(spec => spec.id === saved.lastAircraftId) ?? MULTIPLAYER_ROSTER[0]!
    this.preset = presetForAircraft(this.spec, saved.lastLoadoutPreset)
    this.team = saved.lastTeam
    this.callsign = saved.callsign
    // Concurrent sessions on one box are separate processes on separate ports,
    // so the port is how a player picks between them. It has to survive a
    // restart rather than resetting to the default on every visit.
    this.port = saved.lastSessionPort
    this.joinHost = saved.lastJoinHost
    this.savedServers = saved.savedServers
    if (initialError) {
      this.errorMessage = initialError
      this.statusTone = 'error'
    }

    this.el = document.createElement('div')
    Object.assign(this.el.style, {
      position: 'fixed', inset: '0',
      background: '#0a0f0a', color: '#00ff88', fontFamily: 'monospace',
      overflowY: 'auto', overflowX: 'hidden', zIndex: '8000',
    })
    this.contentEl = document.createElement('div')
    Object.assign(this.contentEl.style, {
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      gap: '14px', width: '100%', maxWidth: '900px', minHeight: '100dvh',
      padding: '40px 16px 24px', boxSizing: 'border-box', margin: '0 auto',
    })
    this.el.appendChild(this.contentEl)
    document.body.appendChild(this.el)

    const bridge = this.bridge()
    if (bridge?.startDiscovery) {
      this.stopDiscovery = bridge.startDiscovery(sessions => {
        this.lanSessions = sessions
        // Re-render only while choosing a session — once in one, the list is hidden.
        if (!this.connected) this.render()
      })
    }
    if (bridge?.onLobbyEvent) {
      this.unsubscribeEvents = bridge.onLobbyEvent(evt => {
        this.hostEvents.unshift(evt)
        if (this.hostEvents.length > 10) this.hostEvents.length = 10
        this.render()
      })
    }

    if (restore?.client.isConnected()) {
      this.port = restore.config.port
      if (restore.config.mode === 'join') this.joinHost = restore.config.host
      else this.hostLanIp = restore.config.host
      this.adoptClient(restore.client, restore.config.mode === 'join' ? 'join' : 'host')
      restore.client.returnToLobby()
    }

    void this.initLanIp()
    this.render()
  }

  // ── Connection ─────────────────────────────────────────────────────────────

  private bridge(): Bridge | null {
    return (window as unknown as { fsim?: { multiplayer?: Bridge } }).fsim?.multiplayer ?? null
  }

  private async initLanIp(): Promise<void> {
    const bridge = this.bridge()
    if (!bridge) return
    try {
      this.hostLanIp = (await bridge.getLanIp()).ip
      this.render()
    } catch {
      // Keep the localhost fallback.
    }
  }

  private adoptClient(client: MultiplayerClient, mode: 'host' | 'join'): void {
    this.client = client
    this.team = client.getProfile().team ?? DEFAULT_TEAM
    this.connected = true
    this.mode = mode
    this.unsubscribeRoster = client.onRosterChanged(() => {
      // The server may have moved this pilot to a mission's only side.
      this.team = client.getProfile().team ?? this.team
      this.render()
    })
    // Without this, a server that stops just empties the roster: the screen
    // still says "Joined", and the player is left guessing where everyone went.
    this.unsubscribeDisconnect = client.onDisconnected(info => {
      this.client = null
      this.connected = false
      this.ready = false
      this.statusTone = 'error'
      this.statusMessage = 'Connection lost.'
      this.errorMessage = info.message
      this.render()
    })
    this.statusTone = 'ok'
    this.statusMessage = mode === 'host'
      ? `Hosting at ${this.hostLanIp}:${this.port} — the session runs on this PC, so closing FSim ends it for everyone`
      : `Joined ${sessionAddressLabel(this.joinHost, this.port)}`
  }

  private validAddress(hosting = false): boolean {
    try {
      if (this.portError) throw new Error(this.portError)
      if (!hosting) resolveSessionUrl(this.joinHost, this.port)
      return true
    } catch (err) {
      this.errorMessage = err instanceof Error ? err.message : 'Invalid address.'
      this.render()
      return false
    }
  }

  private async connect(mode: 'host' | 'join'): Promise<void> {
    if (!this.validAddress(mode === 'host')) return
    this.mode = mode
    this.errorMessage = ''
    this.statusTone = 'warn'
    this.statusMessage = mode === 'host' ? 'Creating lobby…' : 'Joining…'
    this.render()

    const bridge = this.bridge()
    if (!bridge) {
      // `window.fsim` comes from the preload script. Missing means either the
      // plain-Vite renderer server (vite.renderer.config.ts, no Electron at
      // all) or a preload that failed to load — check the main-process console.
      this.errorMessage =
        'The desktop bridge is not loaded, so multiplayer is unavailable. ' +
        'Run the Electron build (npm run dev), not the renderer-only dev server.'
      this.statusTone = 'error'
      this.statusMessage = 'Unavailable.'
      this.render()
      return
    }

    saveSettings({ lastSessionPort: this.port, lastJoinHost: this.joinHost })

    await this.disconnect(false)
    try {
      if (mode === 'host') this.hostLanIp = (await bridge.startHost(this.port)).hostIp
      const client = new MultiplayerClient({
        aircraftId: this.spec.id,
        callsign: sanitizeCallsign(this.callsign),
        team: this.team,
        ready: false,
      })
      await client.connect(
        {
          mode,
          host: mode === 'host' ? '127.0.0.1' : this.joinHost,
          port: this.port,
        },
        this.password.length > 0 ? this.password : undefined,
        true, // Let the relay balance fresh team joins.
      )
      this.adoptClient(client, mode)
      this.passwordNeeded = false
    } catch (err) {
      this.client = null
      this.connected = false
      // A refusal names its reason, so the screen can react rather than just
      // print: a wrong password puts the password box on screen.
      if (err instanceof JoinRejectedError && err.reason === 'bad-password') {
        this.passwordNeeded = true
      }
      this.errorMessage = err instanceof Error ? stripIpcPrefix(err.message) : 'Could not connect.'
      this.statusTone = 'error'
      this.statusMessage = mode === 'host' ? 'Failed to create lobby.' : 'Failed to join.'
    }
    this.render()
  }

  private async disconnect(stopHost = true): Promise<void> {
    this.unsubscribeRoster?.()
    this.unsubscribeRoster = null
    this.unsubscribeDisconnect?.()
    this.unsubscribeDisconnect = null
    this.client?.disconnect()
    this.client = null
    this.connected = false
    this.ready = false
    this.statusTone = 'warn'
    this.statusMessage = 'Not connected.'
    this.errorMessage = ''
    if (stopHost && this.mode === 'host') {
      try { await this.bridge()?.stopHost() } catch { /* already down */ }
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  // ── Probing ────────────────────────────────────────────────────────────────

  /**
   * Ask one address what it is. Contacts exactly what the player typed, only
   * when they press the button — nothing here scans or discovers.
   */
  private async testAddress(): Promise<void> {
    if (this.probing || !this.validAddress()) return
    this.probing = true
    this.probeLine = 'Checking…'
    this.render()

    const result = await probeServer(this.joinHost, this.port)
    this.probing = false
    this.probeLine = describeProbe(result)
    // Save the player a failed join by asking for the password up front.
    if (result.ok && result.info.requiresPassword) this.passwordNeeded = true
    this.render()
  }

  /** Check every saved address at once, so a busy session is visible at a glance. */
  private async refreshSavedServers(): Promise<void> {
    if (this.probing || this.savedServers.length === 0) return
    this.probing = true
    this.render()

    const entries = [...this.savedServers]
    const results = await Promise.all(entries.map(e => probeServer(e.host, e.port)))
    for (const [i, entry] of entries.entries()) {
      const result = results[i]
      if (result) this.savedProbes.set(sessionAddressLabel(entry.host, entry.port), result)
    }

    this.probing = false
    this.render()
  }

  /** Short status for a saved row: players and ping, or why it did not answer. */
  private savedRowStatus(entry: SavedServer): { text: string; color: string } {
    const result = this.savedProbes.get(sessionAddressLabel(entry.host, entry.port))
    if (!result) return { text: '', color: '#446644' }
    if (!result.ok) return { text: 'no answer', color: '#886666' }
    const { info, rttMs } = result
    const lock = info.requiresPassword ? ' LOCKED' : ''
    const live = info.match?.phase === 'LIVE' ? ' LIVE' : ''
    return {
      text: `${info.players}/${info.maxPlayers} · ${rttMs}ms${lock}${live}`,
      color: info.players > 0 ? '#00ff88' : '#66886e',
    }
  }

  // ── Saved addresses ────────────────────────────────────────────────────────

  private persistSavedServers(): void {
    // saveSettings shallow-merges, so the array goes in whole.
    saveSettings({ savedServers: this.savedServers })
  }

  private saveCurrentAddress(): void {
    const host = this.joinHost.trim()
    if (!this.validAddress()) return
    const key = resolveSessionUrl(host, this.port)
    // The same address twice is a no-op rather than a duplicate row.
    if (this.savedServers.some(e => resolveSessionUrl(e.host, e.port) === key)) return
    if (this.savedServers.length >= MAX_SAVED_SERVERS) return
    this.savedServers = [...this.savedServers, { label: '', host, port: this.port }]
    this.persistSavedServers()
    this.render()
  }

  private removeSavedServer(index: number): void {
    this.savedServers = this.savedServers.filter((_, i) => i !== index)
    this.persistSavedServers()
    this.render()
  }

  /**
   * The player's own bookmarks for the sessions they run. Nothing discovers
   * these and nothing is contacted until they ask — it is a list of addresses
   * they typed, not a directory.
   */
  /** Sessions heard on the local network, each one click from joining. */
  private lanSessionsRow(): HTMLDivElement {
    const wrap = document.createElement('div')
    wrap.style.cssText = 'margin-bottom:8px'
    const head = document.createElement('div')
    head.textContent = 'ON YOUR NETWORK'
    head.style.cssText = 'font-size:10px;color:#66886e;margin-bottom:4px'
    wrap.appendChild(head)

    if (!this.bridge()?.startDiscovery) {
      const na = document.createElement('div')
      na.textContent = 'Not available in this build — type the host\'s address below.'
      na.style.cssText = 'font-size:10px;color:#446644'
      wrap.appendChild(na)
      return wrap
    }
    if (this.lanSessions.length === 0) {
      const empty = document.createElement('div')
      empty.textContent =
        'Listening… nothing yet. If a friend is hosting and nothing shows up, their ' +
        'firewall or router may block broadcasts — type their address below instead.'
      empty.style.cssText = 'font-size:10px;color:#446644'
      wrap.appendChild(empty)
      return wrap
    }

    for (const s of this.lanSessions) {
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:2px 0'
      const label = document.createElement('span')
      label.textContent = `${s.name} — ${s.host}:${s.port}  ·  ${s.players}/${s.maxPlayers}`
      label.style.cssText = 'flex:1;font-size:10px;color:#aaffcc'
      const join = document.createElement('button')
      join.textContent = 'JOIN'
      join.style.cssText =
        'padding:3px 10px;font:bold 10px monospace;background:#0a2a0a;color:#00ff88;' +
        'border:1px solid #00ff88;cursor:pointer'
      join.onclick = () => {
        this.joinHost = s.host
        this.port = s.port
        this.portError = ''
        void this.connect('join')
      }
      row.appendChild(label)
      row.appendChild(join)
      wrap.appendChild(row)
    }
    return wrap
  }

  private savedServersRow(): HTMLDivElement {
    const wrap = document.createElement('div')
    wrap.style.cssText = 'margin-bottom:8px'

    const head = document.createElement('div')
    head.style.cssText =
      'display:flex;align-items:center;gap:8px;font-size:10px;color:#66886e;margin-bottom:4px'
    const label = document.createElement('span')
    label.textContent = 'SAVED ADDRESSES'
    head.appendChild(label)
    if (!this.connected) {
      const add = document.createElement('button')
      add.textContent = '+ SAVE CURRENT'
      add.style.cssText =
        'padding:2px 8px;font:10px monospace;background:#0a150a;color:#88bb88;' +
        'border:1px solid #226644;cursor:pointer'
      add.onclick = () => this.saveCurrentAddress()
      head.appendChild(add)

      if (this.savedServers.length > 0) {
        const refresh = document.createElement('button')
        refresh.textContent = this.probing ? 'CHECKING…' : 'REFRESH'
        refresh.disabled = this.probing
        refresh.style.cssText =
          'padding:2px 8px;font:10px monospace;background:#0a150a;color:#88bb88;' +
          'border:1px solid #226644;cursor:pointer'
        refresh.onclick = () => void this.refreshSavedServers()
        head.appendChild(refresh)
      }
    }
    wrap.appendChild(head)

    if (this.savedServers.length === 0) {
      const empty = document.createElement('div')
      empty.textContent = 'None saved. Type an address, then press SAVE CURRENT.'
      empty.style.cssText = 'font-size:10px;color:#446644'
      wrap.appendChild(empty)
      return wrap
    }

    for (const [index, entry] of this.savedServers.entries()) {
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:2px 0'

      const pick = document.createElement('button')
      pick.textContent = entry.label
        ? `${entry.label} — ${sessionAddressLabel(entry.host, entry.port)}`
        : sessionAddressLabel(entry.host, entry.port)
      pick.disabled = this.connected
      pick.style.cssText =
        'flex:1;text-align:left;padding:3px 6px;font:10px monospace;background:#0a150a;' +
        `color:${this.connected ? '#446644' : '#aaffcc'};border:1px solid #226644;` +
        `cursor:${this.connected ? 'default' : 'pointer'}`
      pick.onclick = () => {
        this.joinHost = entry.host
        this.port = entry.port
        this.portError = ''
        this.render()
      }
      row.appendChild(pick)

      const status = this.savedRowStatus(entry)
      if (status.text) {
        const statusEl = document.createElement('span')
        statusEl.textContent = status.text
        statusEl.style.cssText = `font:10px monospace;color:${status.color};white-space:nowrap`
        row.appendChild(statusEl)
      }

      const del = document.createElement('button')
      del.textContent = 'X'
      del.title = 'Remove'
      del.style.cssText =
        'padding:3px 7px;font:10px monospace;background:#0a150a;color:#886666;' +
        'border:1px solid #443333;cursor:pointer'
      del.onclick = () => this.removeSavedServer(index)
      row.appendChild(del)

      wrap.appendChild(row)
    }
    return wrap
  }

  /**
   * Some missions are for named aircraft only: a pilot in another one is moved to the first that can fly it.
   * A ground-attack mission moves a pilot without ground weapons to its recommended jet; see [GroundDefaultLoad].
   */
  private matchAircraftToMission(client: MultiplayerClient): void {
    const scenario = this.selectedScenario(client)
    let groundLoad = groundLoads.get(client)
    if (!groundLoad) groundLoads.set(client, groundLoad = new GroundDefaultLoad())
    let { spec, preset } = groundLoad.forMission(scenario, { spec: this.spec, preset: this.preset })
    const roster = missionRoster(scenario)
    if (!roster.includes(spec)) {
      spec = roster[0]!
      preset = presetForAircraft(spec, preset)
    }
    const newJet = spec !== this.spec
    this.spec = spec
    this.preset = preset
    if (newJet) client.updateProfile({ aircraftId: spec.id })
  }

  private render(): void {
    if (this.client) this.matchAircraftToMission(this.client)
    this.contentEl.innerHTML = ''

    const title = document.createElement('h1')
    title.textContent = 'MULTIPLAYER LOBBY'
    title.style.cssText =
      'color:#00ff88;letter-spacing:4px;font-size:clamp(16px,2.5vw,22px);margin:0;text-align:center'
    this.contentEl.appendChild(title)

    const back = document.createElement('button')
    back.textContent = '← BACK'
    back.style.cssText =
      'padding:6px 14px;font:11px monospace;background:#0a150a;color:#88bb88;border:1px solid #226644;cursor:pointer'
    back.onclick = () => { void this.disconnect().then(() => this.cb.onBack()) }
    this.contentEl.appendChild(back)

    this.contentEl.appendChild(this.connectionPanel())
    if (this.connected && this.client) {
      const notice = this.client.getNotice()
      if (notice) {
        const message = document.createElement('div')
        message.style.color = '#ffcc77'
        message.textContent = notice
        this.contentEl.append(message)
      }
      this.contentEl.appendChild(this.rosterPanel(this.client))
      this.contentEl.appendChild(this.pilotPanel(this.client))
      this.contentEl.appendChild(this.rulesPanel(this.client))
      this.contentEl.appendChild(this.launchPanel(this.client))
    }
  }

  private panel(heading: string): HTMLDivElement {
    const box = document.createElement('div')
    box.style.cssText = 'border:1px solid #226644;padding:12px;width:100%;box-sizing:border-box'
    const h = document.createElement('div')
    h.textContent = heading
    h.style.cssText = 'color:#aaffcc;font-size:11px;letter-spacing:2px;margin-bottom:8px'
    box.appendChild(h)
    return box
  }

  private connectionPanel(): HTMLDivElement {
    const box = this.panel('CONNECTION')

    const ipLine = document.createElement('div')
    ipLine.textContent = `Your LAN address: ${this.hostLanIp}`
    ipLine.style.cssText = 'font-size:11px;color:#88bb88;margin-bottom:6px'
    box.appendChild(ipLine)

    const row = document.createElement('div')
    row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px'

    const hostInput = document.createElement('input')
    hostInput.type = 'text'
    hostInput.value = this.joinHost
    hostInput.placeholder = 'Host address to join'
    hostInput.disabled = this.connected
    hostInput.style.cssText =
      'flex:1;min-width:180px;max-width:300px;background:#0a150a;color:#00ff88;' +
      'border:1px solid #226644;font:11px monospace;padding:4px'
    hostInput.oninput = () => { this.joinHost = hostInput.value.trim() || '127.0.0.1' }
    row.appendChild(hostInput)

    // Mutated in place by the port field's handler rather than re-rendered: a
    // re-render rebuilds the input and steals focus mid-keystroke.
    const portErrorEl = document.createElement('div')
    portErrorEl.textContent = this.portError
    portErrorEl.style.cssText = 'font-size:10px;color:#ffaa66;margin-bottom:6px;min-height:12px'

    const portInput = document.createElement('input')
    portInput.type = 'number'
    portInput.min = '1024'
    portInput.max = '65535'
    portInput.value = this.portError ? this.portDraft : String(this.port)
    portInput.disabled = this.connected
    portInput.style.cssText =
      'width:90px;background:#0a150a;color:#00ff88;border:1px solid #226644;font:11px monospace;padding:4px'
    portInput.oninput = () => {
      this.portDraft = portInput.value
      const parsed = Number(portInput.value)
      if (isValidSessionPort(parsed)) {
        this.port = parsed
        this.portError = ''
      } else {
        this.portError = sessionPortError(parsed)
      }
      portErrorEl.textContent = this.portError
    }
    row.appendChild(portInput)
    box.appendChild(row)
    box.appendChild(portErrorEl)
    if (!this.connected) box.appendChild(this.lanSessionsRow())
    box.appendChild(this.savedServersRow())

    if (!this.connected && this.passwordNeeded) {
      const pwRow = document.createElement('div')
      pwRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:8px'
      const pwLabel = document.createElement('span')
      pwLabel.textContent = 'Password'
      pwLabel.style.cssText = 'font-size:11px;color:#88bb88;min-width:70px'
      const pwInput = document.createElement('input')
      pwInput.type = 'password'
      pwInput.value = this.password
      pwInput.placeholder = 'required by this session'
      pwInput.style.cssText =
        'flex:1;min-width:0;max-width:240px;background:#0a150a;color:#00ff88;' +
        'border:1px solid #226644;font:11px monospace;padding:4px'
      pwInput.oninput = () => { this.password = pwInput.value }
      pwRow.appendChild(pwLabel)
      pwRow.appendChild(pwInput)
      box.appendChild(pwRow)

      const pwNote = document.createElement('div')
      pwNote.textContent = 'Not saved — retype it next time.'
      pwNote.style.cssText = 'font-size:10px;color:#446644;margin-bottom:8px'
      box.appendChild(pwNote)
    }

    const buttons = document.createElement('div')
    buttons.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap'
    if (this.connected) {
      buttons.appendChild(this.actionButton('DISCONNECT', () => {
        void this.disconnect().then(() => this.render())
      }))
    } else {
      buttons.appendChild(this.actionButton('HOST', () => void this.connect('host'), true))
      buttons.appendChild(this.actionButton('JOIN', () => void this.connect('join')))
      const test = this.actionButton(
        this.probing ? 'CHECKING…' : 'TEST',
        () => void this.testAddress(),
      )
      test.disabled = this.probing
      test.title = 'Ask that address what it is, without joining'
      buttons.appendChild(test)
    }
    box.appendChild(buttons)

    if (this.probeLine) {
      const probeEl = document.createElement('div')
      probeEl.textContent = this.probeLine
      probeEl.style.cssText = 'font-size:11px;color:#aaffcc;margin-top:8px'
      box.appendChild(probeEl)
    }

    const status = document.createElement('div')
    const color = this.statusTone === 'ok' ? '#66ff66' : this.statusTone === 'error' ? '#ff6666' : '#88bb88'
    status.textContent = this.statusMessage
    status.style.cssText = `font-size:11px;color:${color};margin-top:8px`
    box.appendChild(status)

    if (this.errorMessage) {
      const err = document.createElement('div')
      err.textContent = this.errorMessage
      err.style.cssText = 'font-size:11px;color:#ff6666;margin-top:4px'
      box.appendChild(err)
    }

    if (this.connected && this.mode === 'host' && this.hostEvents.length > 0) {
      const log = document.createElement('div')
      log.style.cssText = 'margin-top:8px;font-size:10px;color:#66886e;max-height:80px;overflow:auto'
      for (const event of this.hostEvents) {
        const entry = document.createElement('div')
        entry.textContent = `${new Date(event.timestamp).toLocaleTimeString()} \u2014 ${event.message}`
        log.appendChild(entry)
      }
      box.appendChild(log)
    }

    return box
  }

  private rosterPanel(client: MultiplayerClient): HTMLDivElement {
    const box = this.panel('PILOTS')

    const ffa = this.isFreeForAll(client)
    const columns = document.createElement('div')
    columns.style.cssText = `display:grid;grid-template-columns:${ffa ? '1fr' : '1fr 1fr'};gap:12px`
    for (const team of ffa ? [null] : TEAMS) {
      const accent = team ? TEAM_ACCENT[team] : '#00ff88'
      const col = document.createElement('div')
      col.style.cssText = `border:1px solid ${accent}44;padding:8px`
      const head = document.createElement('div')
      head.textContent = team ?? 'FREE-FOR-ALL'
      head.style.cssText = `color:${accent};font-size:11px;letter-spacing:2px;margin-bottom:6px`
      col.appendChild(head)

      for (const row of this.rosterRows(client)) {
        if (team !== null && row.team !== team) continue
        const line = document.createElement('div')
        line.style.cssText =
          `font-size:11px;margin:3px 0;color:${row.isLocal ? '#00ff44' : '#cceecc'};` +
          'display:flex;justify-content:space-between;gap:8px'
        line.append(
          pilotText(`${row.name}${row.isHost ? ' \u2605' : ''} \u2014 ${row.aircraft}`),
          pilotText(row.ready ? 'READY' : '\u2026', row.ready ? '#00ff44' : '#886644'),
        )
        col.appendChild(line)
      }
      columns.appendChild(col)
    }
    box.appendChild(columns)

    const note = document.createElement('div')
    note.textContent = ffa
      ? '★ host · free-for-all — every other pilot is hostile'
      : '★ host · friendly fire is off — you cannot lock or hit your own side'
    note.style.cssText = 'font-size:10px;color:#446644;margin-top:8px'
    box.appendChild(note)
    return box
  }

  private rosterRows(client: MultiplayerClient): Array<{
    name: string; aircraft: string; team: Team; ready: boolean; isLocal: boolean; isHost: boolean
  }> {
    const localId = client.getLocalPlayerId()
    const hostId = client.getHostId()
    const rows = [{
      name: sanitizeCallsign(this.callsign) || 'You',
      aircraft: this.spec.displayName,
      team: this.team,
      ready: this.ready,
      isLocal: true,
      isHost: localId !== null && localId === hostId,
    }]
    for (const peer of client.getRemoteSnapshots()) {
      const spec = getAircraftById(peer.profile.aircraftId)
      rows.push({
        name: peer.profile.callsign ?? peer.playerId,
        aircraft: spec?.displayName ?? peer.profile.aircraftId.toUpperCase(),
        team: peer.profile.team ?? DEFAULT_TEAM,
        ready: peer.profile.ready === true,
        isLocal: false,
        isHost: peer.playerId === hostId,
      })
    }
    return rows
  }

  private pilotPanel(client: MultiplayerClient): HTMLDivElement {
    const box = this.panel('YOUR AIRCRAFT')

    const csRow = document.createElement('div')
    csRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:8px'
    const csLbl = document.createElement('span')
    csLbl.textContent = 'Callsign'
    csLbl.style.cssText = 'font-size:11px;color:#88bb88;min-width:70px'
    const csInput = document.createElement('input')
    csInput.type = 'text'
    csInput.maxLength = MAX_CALLSIGN_LENGTH
    csInput.value = this.callsign
    csInput.placeholder = 'shown to other pilots'
    csInput.style.cssText =
      'flex:1;min-width:0;max-width:240px;background:#0a150a;color:#00ff88;' +
      'border:1px solid #226644;font:11px monospace;padding:3px 5px'
    csInput.oninput = () => { this.callsign = csInput.value }
    // On blur, not per keystroke — every update broadcasts to the whole lobby.
    csInput.onchange = () => {
      const clean = sanitizeCallsign(this.callsign)
      this.callsign = clean
      csInput.value = clean
      saveSettings({ callsign: clean })
      client.updateProfile({ callsign: clean })
      this.render()
    }
    csRow.appendChild(csLbl)
    csRow.appendChild(csInput)
    box.appendChild(csRow)

    const teamRow = document.createElement('div')
    teamRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:8px'
    const teamLbl = document.createElement('span')
    teamLbl.textContent = 'Side'
    teamLbl.style.cssText = 'font-size:11px;color:#88bb88;min-width:70px'
    teamRow.appendChild(teamLbl)
    const coopTeam = this.rules(client).side
    // A mission has one side for everybody; elsewhere the host picks his.
    const sideLocked = coopTeam !== null &&
      (!client.isHost() || scenarioRules(this.selectedScenario(client).id).soleSide !== null)
    const ffa = this.isFreeForAll(client)
    if (ffa) {
      const ffaNote = document.createElement('span')
      ffaNote.textContent = 'FREE-FOR-ALL — no sides'
      ffaNote.style.cssText = 'font-size:11px;color:#00ff88'
      teamRow.appendChild(ffaNote)
    }
    if (sideLocked) {
      const lockNote = document.createElement('span')
      lockNote.textContent = client.isHost() ? `CO-OP — everyone flies ${coopTeam}` : `CO-OP — you fly ${coopTeam} with the host`
      lockNote.style.cssText = `font-size:11px;color:${TEAM_ACCENT[coopTeam]}`
      teamRow.appendChild(lockNote)
    }
    for (const team of ffa || sideLocked ? [] : TEAMS) {
      const active = this.team === team
      teamRow.appendChild(this.toggleButton(team, active, TEAM_ACCENT[team], () => {
        this.team = team
        saveSettings({ lastTeam: team })
        client.updateProfile({ team })
        this.render()
      }))
    }
    box.appendChild(teamRow)

    const scenario = this.selectedScenario(client)
    if (scenario.cas) {
      const startRow = document.createElement('div')
      startRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px'
      const startLbl = document.createElement('span')
      startLbl.textContent = 'Start'
      startLbl.style.cssText = 'font-size:11px;color:#88bb88;min-width:70px'
      startRow.appendChild(startLbl)
      for (const start of ['air', 'runway'] as const) {
        startRow.appendChild(this.toggleButton(CAS_START_LABELS[start], this.casStart(client) === start, '#00ff88', () => {
          casStarts.set(client, start)
          this.render()
        }))
      }
      box.appendChild(startRow)
    }
    const pickHeading = document.createElement('div')
    pickHeading.textContent = 'Recommended for this mission'
    pickHeading.style.cssText = 'font-size:11px;color:#88bb88;margin-bottom:6px'
    const { row: pickRow } = missionPickButtons(
      // A pick with changed stations cannot be launched from here: the lobby loads whole presets.
      recommendedPicks(scenario).filter(pick => pick.exactPreset),
      pick => pick.spec === this.spec && pick.preset === this.preset,
      pick => {
        this.spec = pick.spec
        this.preset = pick.preset
        saveSettings({ lastAircraftId: pick.spec.id, lastLoadoutPreset: pick.preset })
        client.updateProfile({ aircraftId: pick.spec.id })
        this.render()
      },
    )
    pickRow.style.marginBottom = '8px'
    box.append(pickHeading, pickRow)

    const grid = document.createElement('div')
    grid.style.cssText =
      'display:grid;grid-template-columns:repeat(auto-fill,minmax(min(150px,100%),1fr));gap:8px;margin-bottom:8px'
    for (const spec of missionRoster(scenario)) {
      const selected = spec === this.spec
      const card = document.createElement('div')
      card.style.cssText =
        `border:1px solid ${selected ? '#00ff88' : '#226644'};padding:8px;cursor:pointer;` +
        `background:${selected ? '#0f2a1a' : '#0a150a'}`
      card.innerHTML =
        `<div style="font-size:12px;font-weight:bold;color:${spec.nation === 'USA' ? '#4488ff' : '#ff4444'}">${spec.displayName}</div>` +
        `<div style="font-size:9px;color:#aaffcc;letter-spacing:1px;margin-top:2px">${deriveAircraftIdentity(spec).role.toUpperCase()}</div>` +
        (isRecommendedAircraft(scenario, spec.id)
          ? '<div style="font-size:9px;color:#ffe66d;letter-spacing:1px;margin-top:2px">RECOMMENDED</div>' : '')
      card.onclick = () => {
        this.spec = spec
        this.preset = presetForAircraft(spec, this.preset)
        saveSettings({ lastAircraftId: spec.id })
        client.updateProfile({ aircraftId: spec.id })
        this.render()
      }
      grid.appendChild(card)
    }
    box.appendChild(grid)

    const presetRow = document.createElement('div')
    presetRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center'
    const presets = presetsFor(this.spec)
    for (const preset of presets) {
      presetRow.appendChild(this.toggleButton(preset.label, this.preset === preset.id, '#00ff88', () => {
        this.preset = preset.id
        saveSettings({ lastLoadoutPreset: preset.id })
        this.render()
      }))
    }
    box.appendChild(presetRow)

    const stations = buildPreset(this.spec, this.preset)
    const summary = buildStationLoadout(this.spec, stations)
    const summaryEl = document.createElement('div')
    const limit = summary.maxMassKg === null ? '' : ` of ${Math.round(summary.maxMassKg)} kg`
    summaryEl.textContent =
      `${summary.stores.length} stores   ${Math.round(summary.massKg)} kg${limit}   ` +
      (presets.find(p => p.id === this.preset)?.hint ?? '')
    summaryEl.style.cssText = 'font-size:10px;color:#88bb88;margin-top:6px'
    box.appendChild(summaryEl)

    const guideEl = document.createElement('div')
    guideEl.style.cssText =
      'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:8px 14px;margin-top:8px'
    guideEl.append(...storeGuideList({
      spec: this.spec, selections: Object.values(stations),
      jtac: scenario.cas !== undefined, night: scenario.timeOfDay === 'NIGHT',
    }))
    box.appendChild(guideEl)

    return box
  }

  private rulesPanel(client: MultiplayerClient): HTMLDivElement {
    const isHost = client.isHost()
    const config = client.getMatchConfig()
    const box = this.panel(isHost ? 'MATCH RULES — you are the host' : 'MATCH RULES — set by the host')

    const numberRow = (label: string, value: number, min: number, max: number, commit: (v: number) => void): void => {
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;align-items:center;gap:8px;margin:3px 0'
      const lbl = document.createElement('span')
      lbl.textContent = label
      lbl.style.cssText = 'font-size:11px;color:#88bb88;min-width:120px'
      const input = document.createElement('input')
      input.type = 'number'
      input.min = String(min)
      input.max = String(max)
      input.value = String(value)
      input.disabled = !isHost
      input.style.cssText =
        'width:90px;background:#0a150a;color:#00ff88;border:1px solid #226644;' +
        `font:11px monospace;padding:3px;${isHost ? '' : 'opacity:0.55'}`
      input.onchange = () => {
        const parsed = Number(input.value)
        if (Number.isFinite(parsed)) commit(Math.max(min, Math.min(max, Math.round(parsed))))
      }
      row.appendChild(lbl)
      row.appendChild(input)
      box.appendChild(row)
    }

    if (this.rules(client).showScoreLimit) numberRow('Score limit', config.scoreLimit, 1, 500, v => client.setMatchConfig({ ...config, scoreLimit: v }))
    numberRow('Time limit (min)', Math.round(config.timeLimitSec / 60), 0, 120, v =>
      client.setMatchConfig({ ...config, timeLimitSec: v * 60 }))

    // Mode. Free-for-all only makes sense player against player: co-op is a
    // side against the host's AI by definition.
    const versus = this.selectedScenario(client).multiplayer === 'versus'
    const teamsOnly = scenarioRules(this.selectedScenario(client).id).teamsRequired
    const modeRow = document.createElement('div')
    modeRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin:6px 0 3px'
    const modeLbl = document.createElement('span')
    modeLbl.textContent = 'Mode'
    modeLbl.style.cssText = 'font-size:11px;color:#88bb88;min-width:120px'
    modeRow.appendChild(modeLbl)
    const modes: Array<{ id: 'TDM' | 'FFA'; label: string }> = [
      { id: 'TDM', label: 'TEAM DEATHMATCH' },
      { id: 'FFA', label: 'FREE-FOR-ALL' },
    ]
    for (const m of modes) {
      const active = (versus ? config.mode : 'TDM') === m.id
      const btn = this.toggleButton(m.label, active, '#00ff88', () => {
        if (!isHost || !versus) return
        client.setMatchConfig({ ...config, mode: m.id })
        this.render()
      })
      btn.disabled = !isHost || !versus || (teamsOnly && m.id === 'FFA')
      if (teamsOnly && m.id === 'FFA') btn.title = 'Ground War is always team against team.'
      if (btn.disabled && !active) btn.style.opacity = '0.4'
      modeRow.appendChild(btn)
    }
    box.appendChild(modeRow)
    if (!versus) {
      const coopModeNote = document.createElement('div')
      coopModeNote.textContent = 'Co-op scenarios are always one team against the AI.'
      coopModeNote.style.cssText = 'font-size:10px;color:#446644'
      box.appendChild(coopModeNote)
    }
    if (teamsOnly) {
      const teamNote = document.createElement('div')
      teamNote.textContent = 'Ground War is always team against team.'
      teamNote.style.cssText = 'font-size:10px;color:#446644'
      box.appendChild(teamNote)
    }

    const scenarioLabel = document.createElement('div')
    scenarioLabel.textContent = 'Scenario'
    scenarioLabel.style.cssText = 'font-size:11px;color:#88bb88;margin:8px 0 4px'
    box.appendChild(scenarioLabel)

    const grid = document.createElement('div')
    grid.style.cssText =
      'display:grid;grid-template-columns:repeat(auto-fill,minmax(min(180px,100%),1fr));gap:6px'
    const current = this.selectedScenario(client)
    for (const scenario of MULTIPLAYER_SCENARIOS) {
      const active = scenario.id === current.id
      const card = document.createElement('div')
      card.style.cssText =
        `border:1px solid ${active ? '#00ff88' : '#226644'};padding:6px;` +
        `background:${active ? '#0f2a1a' : '#0a150a'};` +
        `cursor:${isHost ? 'pointer' : 'default'};${isHost ? '' : 'opacity:0.55'}`
      const { kind } = scenarioRules(scenario.id)
      const mission = kind === 'MISSION' || kind === 'CAS'
      card.innerHTML =
        `<div style="font-size:11px;color:${active ? '#00ff88' : '#cceecc'}">${scenario.name}` +
        `<span style="font-size:9px;color:#66886e;margin-left:6px">${scenario.multiplayer === 'coop' ? 'CO-OP' : 'VERSUS'}</span></div>` +
        `<div style="font-size:9px;color:#66886e;margin-top:2px">${mission ? scenario.description : scenario.briefing ?? ''}</div>`
      if (isHost) {
        card.onclick = () => {
          // Co-op has no free-for-all: switching to one puts the mode back to teams.
          const next = matchConfigForScenario(config, scenario.id)
          client.setMatchConfig(scenario.multiplayer === 'coop' ? { ...next, mode: 'TDM' } : next)
          this.render()
        }
      }
      grid.appendChild(card)
    }
    box.appendChild(grid)

    const note = document.createElement('div')
    note.textContent = [isHost
      ? 'Time of day and weather come from the scenario.'
      : `Flying ${current.name}, chosen by the host.`, this.rules(client).note].filter(Boolean).join(' ')
    note.style.cssText = 'font-size:10px;color:#446644;margin-top:6px'
    box.appendChild(note)

    return box
  }

  /**
   * The scenario the whole session flies, from the server-owned match config.
   * Falls back to Dogfight, which is what a session used to be locked to.
   */
  private selectedScenario(client: MultiplayerClient): ScenarioDescriptor {
    return getMultiplayerScenario(client.getMatchConfig().scenarioId)
  }

  private casStart(client: MultiplayerClient): CasStart {
    return casStarts.get(client) ?? 'air'
  }

  private isFreeForAll(client: MultiplayerClient): boolean {
    return this.selectedScenario(client).multiplayer === 'versus' && client.getMatchConfig().mode === 'FFA'
  }

  private rules(client: MultiplayerClient): LobbyRules {
    return lobbyRules(this.selectedScenario(client), this.rosterRows(client).find(r => r.isHost)?.team ?? null)
  }

  private launchPanel(client: MultiplayerClient): HTMLDivElement {
    const box = this.panel('LAUNCH')
    const rows = this.rosterRows(client)
    const allReady = rows.every(r => r.ready)
    const formation = this.selectedScenario(client).id === 'formation'
    const needPair = formation && rows.length !== 2
    const emptySide = client.getMatchConfig().mode === 'TDM' &&
      this.selectedScenario(client).multiplayer === 'versus' &&
      TEAMS.some(team => !rows.some(row => row.team === team))
    const isHost = client.isHost()
    const phase = client.getMatchState().phase

    const readyBtn = this.actionButton(this.ready ? 'READY ✓' : 'READY UP', () => {
      this.ready = !this.ready
      client.updateProfile({ ready: this.ready })
      this.render()
    }, this.ready)
    box.appendChild(readyBtn)

    if (isHost) {
      const startBtn = this.actionButton(
        phase === 'LIVE' ? 'MATCH LIVE' : needPair ? 'NEED TWO PILOTS' : emptySide ? 'NEED BOTH TEAMS' : allReady ? 'START MATCH' : 'START ANYWAY',
        () => { client.startMatch(); this.render() },
        allReady && !emptySide && phase !== 'LIVE',
      )
      startBtn.disabled = needPair || emptySide || phase === 'LIVE'
      if (startBtn.disabled) startBtn.style.cursor = 'default'
      startBtn.style.marginLeft = '8px'
      box.appendChild(startBtn)
    }

    const status = document.createElement('div')
    status.style.cssText = 'font-size:11px;color:#88bb88;margin-top:8px'
    status.textContent =
      phase === 'LIVE'
        ? 'Match is live — launch when you are ready to fly.'
        : emptySide
          ? 'Team matches need both sides. Switch sides, choose free-for-all or launch practice.'
          : isHost
            ? allReady ? 'Everyone is ready.' : 'Waiting for pilots to ready up.'
            : 'Waiting for the host to start the match.'
    box.appendChild(status)

    const launch = document.createElement('button')
    launch.textContent = emptySide && phase !== 'LIVE' ? 'LAUNCH PRACTICE' : 'LAUNCH MISSION'
    launch.style.cssText =
      'padding:14px clamp(24px,6vw,48px);font:bold clamp(14px,2vw,16px) monospace;background:#0a2a0a;' +
      'color:#00ff88;border:2px solid #00ff88;cursor:pointer;letter-spacing:3px;margin-top:12px;display:block'
    if (this.rules(client).launchNeedsMatch && phase !== 'LIVE') {
      launch.disabled = true
      launch.textContent = formation ? 'WAITING FOR RELAY START' : 'WAITING FOR MISSION START'
      launch.style.opacity = '0.5'
    }
    const loadout = buildStationLoadout(this.spec, buildPreset(this.spec, this.preset))
    if (loadout.errors.length > 0) {
      launch.disabled = true
      launch.title = loadout.errors.join(' · ')
      status.textContent = loadout.errors.join(' · ')
    }
    launch.onclick = () => {
      if (launch.disabled) return
      const scenario = this.selectedScenario(client)
      // Co-op: join the host's side, or the host's bandits ignore this pilot
      // and the server refuses this pilot's hits on them as friendly fire.
      const coopTeam = this.rules(client).side
      if (coopTeam && coopTeam !== this.team) {
        this.team = coopTeam
        client.updateProfile({ team: coopTeam })
      }
      saveSettings({
        lastAircraftId: this.spec.id,
        lastScenarioId: scenario.id,
        lastTeam: this.team,
        lastLoadoutPreset: this.preset,
        callsign: sanitizeCallsign(this.callsign),
      })
      // The session takes ownership of the socket, so this screen must not
      // tear it down on the way out.
      this.preserveClientOnDispose = true
      this.cb.onLaunch({
        spec: this.spec,
        stores: loadout.stores,
        team: this.team,
        scenario: scenario.cas ? casStartScenario(scenario, this.casStart(client)) : scenario,
        config: {
          mode: this.mode,
          host: this.mode === 'host' ? this.hostLanIp : this.joinHost,
          port: this.port,
        },
        client,
      })
    }
    box.appendChild(launch)

    return box
  }

  private actionButton(label: string, onClick: () => void, accent = false): HTMLButtonElement {
    const b = document.createElement('button')
    b.textContent = label
    b.style.cssText =
      `padding:8px 18px;font:bold 12px monospace;background:${accent ? '#0f2a1a' : '#0a150a'};` +
      `color:${accent ? '#00ff88' : '#88bb88'};border:1px solid ${accent ? '#00ff88' : '#226644'};` +
      'cursor:pointer;letter-spacing:2px'
    b.onclick = onClick
    return b
  }

  private toggleButton(label: string, active: boolean, accent: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button')
    b.textContent = label
    b.style.cssText =
      `padding:5px 14px;font:bold 11px monospace;background:${active ? '#0f2a1a' : '#0a150a'};` +
      `color:${active ? accent : '#66886e'};border:1px solid ${active ? accent : '#226644'};` +
      'cursor:pointer;letter-spacing:1px'
    b.onclick = onClick
    return b
  }

  dispose(): void {
    this.unsubscribeEvents?.()
    this.unsubscribeEvents = null
    this.stopDiscovery?.()
    this.stopDiscovery = null
    this.unsubscribeRoster?.()
    this.unsubscribeRoster = null
    this.unsubscribeDisconnect?.()
    this.unsubscribeDisconnect = null
    if (!this.preserveClientOnDispose) void this.disconnect(false)
    this.el.remove()
  }
}
