import { MissionSelectScreen } from './ui/MissionSelectScreen'
import { LoadoutScreen } from './ui/LoadoutScreen'
import { MainMenuScreen } from './ui/MainMenuScreen'
import { MultiplayerLobbyScreen } from './ui/MultiplayerLobbyScreen'
import { FlightSession, type LobbyRestoreBundle, type FlightOptions } from './FlightSession'
import { DebriefScreen } from './ui/DebriefScreen'
import type { MultiplayerConfig } from './network/MultiplayerTypes'
import type { MultiplayerClient } from './network/MultiplayerClient'
import type { AircraftSpec, WeaponCategory } from './types/aircraft'
import type { LoadedStore } from './types/weapons'
import type { FlightResult, ScenarioDescriptor } from './types/mission'
import { DEFAULT_SCENARIO, FREE_FLIGHT, LEARN, scenarioForAircraft } from './mission/scenarios'
import { loadSettings, recordBest, recordSortie, type BestResult } from './persistence'
import { LoadingScreen } from './ui/LoadingScreen'
import { AIRCRAFT_ROSTER, getAircraftById } from './data/aircraft/catalog'
import { EMPTY_SORTIE_STATS } from './mission/SortieStats'
import { buildPreset, type LoadoutPreset } from './data/hardpoints/presets'
import { MISSILE_SPECS, getStoreDragPenalty } from './data/weapons/catalog'

/** Turn a preset into the loaded stores the flight session expects. */
function storesForPreset(spec: AircraftSpec, preset: LoadoutPreset): LoadedStore[] {
  const out: LoadedStore[] = []
  for (const [hardpointId, weaponId] of Object.entries(buildPreset(spec, preset))) {
    const missile = MISSILE_SPECS[weaponId]
    if (!missile) continue
    out.push({
      hardpointId,
      weaponId,
      category: missile.category as WeaponCategory,
      massKg: missile.massKg,
      dragPenalty: getStoreDragPenalty(missile),
      remainingRounds: 1,
    })
  }
  return out
}

/**
 * Flight options for a multiplayer sortie. Time of day and weather come from
 * the scenario, never the player: neither is replicated, so two pilots on
 * different settings would be flying measurably different air.
 */
function flightOptionsFromSettings(scenario: ScenarioDescriptor): FlightOptions {
  const saved = loadSettings()
  return {
    glocEnabled: saved.glocEnabled,
    autoRudder: saved.autoRudder,
    invertPitch: saved.invertPitch,
    timeOfDay: scenario.timeOfDay ?? 'DAY',
    weather: scenario.weather ?? 'CLEAR',
    masterVolume: saved.masterVolume,
    postFXQuality: saved.postFXQuality,
  }
}

export type { FlightResult } from './types/mission'
export type AppState = 'MAIN_MENU' | 'MISSION_SELECT' | 'LOADOUT' | 'LOBBY' | 'FLIGHT' | 'DEBRIEF'

interface FlightArgs {
  spec: AircraftSpec
  stores: LoadedStore[]
  multiplayer: MultiplayerConfig
  client: MultiplayerClient | null
  options: FlightOptions
}

export class App {
  private state: AppState = 'MAIN_MENU'
  private mainMenuScreen: MainMenuScreen | null = null
  private missionSelectScreen: MissionSelectScreen | null = null
  private loadoutScreen: LoadoutScreen | null = null
  private lobbyScreen: MultiplayerLobbyScreen | null = null
  private flightSession: FlightSession | null = null
  private debriefScreen: DebriefScreen | null = null
  private selectedScenario: ScenarioDescriptor = DEFAULT_SCENARIO
  /** True while the current sortie belongs to a LAN match, so debrief returns to the lobby. */
  private inMultiplayer = false
  /** LAN bundle preserved when leaving flight so debrief → loadout keeps the lobby session. */
  private lobbyRestore: LobbyRestoreBundle | null = null
  /** Last flight parameters — replayed by the pause menu's "Restart Mission". */
  private lastFlightArgs: FlightArgs | null = null
  private uiOverlay: HTMLElement
  /** Painted between LAUNCH and the first flight frame. */
  private loadingScreen: LoadingScreen | null = null

  constructor() {
    this.uiOverlay = document.getElementById('ui-overlay')!
  }

  start(): void {
    this.enterMainMenu()
  }

  /** Tear down every screen. Each enter* method calls this before building its own. */
  private clearScreens(): void {
    this.mainMenuScreen?.dispose()
    this.mainMenuScreen = null
    this.missionSelectScreen?.dispose()
    this.missionSelectScreen = null
    this.loadoutScreen?.dispose()
    this.loadoutScreen = null
    this.lobbyScreen?.dispose()
    this.lobbyScreen = null
    this.debriefScreen?.dispose()
    this.debriefScreen = null
    this.loadingScreen?.dispose()
    this.loadingScreen = null
  }

  private enterMainMenu(): void {
    this.state = 'MAIN_MENU'
    this.clearScreens()
    this.flightSession?.dispose()
    this.flightSession = null
    this.lobbyRestore = null
    this.inMultiplayer = false

    this.mainMenuScreen = new MainMenuScreen({
      onPractice: guided => this.startPractice(guided),
      onSinglePlayer: () => this.enterMissionSelect(),
      onMultiplayer: () => this.enterLobby(),
    })
  }

  /**
   * First-use shortcut from the main menu: straight into the cockpit with a
   * friendly jet and no stores, so a new pilot reaches the air in one click.
   */
  private startPractice(guided: boolean): void {
    const scenario = guided ? LEARN : FREE_FLIGHT
    this.selectedScenario = scenario
    this.inMultiplayer = false
    this.lobbyRestore = null
    const spec = getAircraftById('f16c') ?? AIRCRAFT_ROSTER[0]!
    this.enterFlight({
      spec,
      stores: [],
      multiplayer: { mode: 'single', host: '127.0.0.1', port: 45454 },
      client: null,
      options: { ...flightOptionsFromSettings(scenario), preflight: loadSettings().preflight },
    })
  }

  /**
   * Multiplayer lobby. The scenario is the host's choice, carried in the
   * server-owned match config so every client flies the same one. It used to be
   * forced to Dogfight because AI was not replicated; the host now simulates it
   * for everyone.
   */
  private enterLobby(initialError: string | null = null): void {
    this.state = 'LOBBY'
    this.clearScreens()
    this.flightSession?.dispose()
    this.flightSession = null

    const restore = this.lobbyRestore
    this.lobbyRestore = null

    this.lobbyScreen = new MultiplayerLobbyScreen(
      {
        onLaunch: args => {
          this.inMultiplayer = true
          this.selectedScenario = args.scenario
          this.enterFlight({
            spec: args.spec,
            stores: storesForPreset(args.spec, args.preset),
            multiplayer: args.config,
            client: args.client,
            options: flightOptionsFromSettings(args.scenario),
          })
        },
        onBack: () => this.enterMainMenu(),
      },
      restore ? { client: restore.client, config: restore.config } : null,
      initialError,
    )
  }

  private enterMissionSelect(): void {
    this.state = 'MISSION_SELECT'
    this.clearScreens()
    this.flightSession?.dispose()
    this.flightSession = null
    this.lobbyRestore = null
    this.inMultiplayer = false

    this.missionSelectScreen = new MissionSelectScreen(this.uiOverlay, scenario => {
      this.selectedScenario = scenario
      this.enterLoadout()
    }, () => this.enterMainMenu())
  }

  private enterLoadout(): void {
    this.state = 'LOADOUT'
    this.clearScreens()
    this.flightSession?.dispose()
    this.flightSession = null

    this.loadoutScreen = new LoadoutScreen(
      this.uiOverlay,
      (spec, stores, multiplayer, client, options) => {
        this.enterFlight({
          spec, stores, multiplayer, client,
          options: multiplayer.mode === 'single' ? { ...options, aiSkill: loadSettings().aiSkill } : options,
        })
      },
      {
        scenario: this.selectedScenario,
        onBack: () => this.enterMissionSelect(),
      }
    )
  }

  private enterFlight(args: FlightArgs): void {
    this.state = 'FLIGHT'
    this.clearScreens()
    this.flightSession?.dispose()
    this.flightSession = null
    this.lastFlightArgs = args

    // Paint the loading screen before the expensive scene construction, which
    // blocks the page until the world exists.
    // The briefing and live sortie share the same single-player variant.
    const scenario = args.multiplayer.mode === 'single'
      ? scenarioForAircraft(this.selectedScenario, args.spec)
      : this.selectedScenario
    const loading = new LoadingScreen(scenario, args.spec.displayName)
    this.loadingScreen = loading
    void loading.painted().then(() => {
      if (this.loadingScreen !== loading) return
      this.buildFlight(args, loading, scenario)
    })
  }

  private buildFlight(args: FlightArgs, loading: LoadingScreen, scenario: ScenarioDescriptor): void {
    this.flightSession = new FlightSession(
      args.spec,
      args.stores,
      scenario,
      args.multiplayer,
      args.client,
      result => {
        this.enterDebrief(result)
      },
      args.options,
      () => this.restartFlight(),
      // A sortie that was supposed to be multiplayer but could not reach the
      // session goes back to the lobby saying why, rather than silently
      // becoming a solo flight in an empty sky.
      message => {
        this.flightSession?.dispose()
        this.flightSession = null
        this.enterLobby(message)
      }
    )
    this.flightSession.onFirstFrame = () => {
      if (this.loadingScreen !== loading) return
      loading.finish()
      this.loadingScreen = null
    }
    this.flightSession.start()
  }

  /** Pause-menu "Restart Mission" — tear down and relaunch with the same params. */
  private restartFlight(): void {
    if (!this.lastFlightArgs) return
    this.flightSession?.dispose()
    this.flightSession = null
    // The preserved lobby client (if any) was already consumed; single-player only.
    this.enterFlight({ ...this.lastFlightArgs, client: null })
  }

  private enterDebrief(result: FlightResult): void {
    this.state = 'DEBRIEF'
    const solo = !this.inMultiplayer
    let best: BestResult | null = null
    if (solo && result.outcome === 'success' && !result.fromMatchEnd) {
      best = recordBest(this.selectedScenario.id, result.aircraftName, result.flightTimeSec)
    }
    // One click to fly the same setup again, or to pick another jet for it.
    const leave = (record: boolean, next: () => void) => () => {
      this.flightSession?.dispose()
      this.flightSession = null
      if (record) this.recordResult(result)
      next()
    }

    // A completed solo sortie stays alive (frozen) behind the debrief so the
    // pilot can keep flying. It is logged only once they actually leave, so
    // continuing and finishing later records one sortie, not two.
    if (result.canContinue && this.flightSession) {
      const session = this.flightSession
      this.debriefScreen = new DebriefScreen(this.uiOverlay, result, leave(true, () => this.enterLoadout()), {
        primaryButtonLabel: 'RETURN TO LOADOUT',
        personalBest: best,
        onRetry: leave(true, () => this.restartFlight()),
        onChangeAircraft: leave(true, () => this.enterLoadout()),
        onContinue: () => {
          this.debriefScreen?.dispose()
          this.debriefScreen = null
          this.state = 'FLIGHT'
          session.continueFlying()
        },
      })
      return
    }

    const bundle = this.flightSession?.dispose({ preserveMultiplayer: true })
    this.flightSession = null

    this.recordResult(result)

    this.lobbyRestore = bundle?.client.isConnected() ? bundle : null
    // A LAN sortie goes back to the lobby with the socket intact — that is what
    // makes REMATCH a single click instead of a re-handshake.
    const backToLobby = this.lobbyRestore !== null && this.inMultiplayer

    // The pilot has already read the end-of-match board; a personal debrief on
    // top of it would put a second click in front of the next match. The sortie
    // is still recorded above either way.
    if (result.fromMatchEnd && backToLobby) {
      this.enterLobby()
      return
    }

    this.debriefScreen = new DebriefScreen(this.uiOverlay, result, () => {
      if (backToLobby) this.enterLobby()
      else this.enterLoadout()
    }, {
      primaryButtonLabel: backToLobby ? 'RETURN TO LOBBY' : 'RETURN TO LOADOUT',
      personalBest: best,
      ...(solo ? { onRetry: () => this.restartFlight(), onChangeAircraft: () => this.enterLoadout() } : {}),
    })
  }

  private recordResult(result: FlightResult): void {
    recordSortie({
      timestamp: Date.now(),
      missionName: result.missionName,
      aircraftName: result.aircraftName,
      outcome: result.outcome,
      kills: result.kills,
      groundKills: result.groundKills,
      deaths: result.deaths,
      flightTimeSec: result.flightTimeSec,
      landingSinkMS: result.landing?.sinkMS ?? null,
      stats: result.stats ?? EMPTY_SORTIE_STATS,
    })
  }
}
