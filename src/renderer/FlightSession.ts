import { TEXT_HOLD_SEC, radioCalls, type RadioOutcome, type RadioRequest, type RadioStart, type RadioVoice } from './audio/RadioVoice'
import { BriefSequencer, type BriefApproach } from './mission/cas/BriefSequencer'
import type { AISkill } from './types/mission'
import { viewReplay } from './ui/ReplayViewer'
import { FlightDesk } from './ui/FlightDesk'
import { briefNavigation, briefSteerpoints, targetHudLine, unloadSteerpoints, type BriefNavigation } from './ui/BriefNavigation'
import { BriefKneeboard } from './ui/BriefKneeboard'
import type { Point } from './mission/Excursion'
import { plan, cruiseStart, eventWind, Navigator, routes } from './mission/Excursion'
import { DEFAULT_PREFLIGHT } from './data/preflight'
import { computeTotalMass } from './physics/MassProperties'
import { LowFlight } from './scene/LowFlight'
import { approachData, approachLines, referenceKts, REQUESTS, towerReply } from './mission/Approach'
import { getGroundClearance } from './scene/PlaceholderMeshes'
import { FIELDS, approachStart, nearestField, type Field } from './scene/Fields'
import * as THREE from 'three'
import { nedToThree, quatConjugate, quatRotateVec } from './utils/MathUtils'
import { setNearMissListener } from './weapons/NearMiss'
import { panFor } from './audio/ImpactSound'
import { SonicBoomTracker } from './audio/SonicBoom'
import { damageReport, ZONE_LABELS } from './mission/DamageReport'
import { SceneManager } from './scene/SceneManager'
import { CameraManager } from './camera/CameraManager'
import { PlayerAircraft } from './entities/PlayerAircraft'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from './entities/EntityManager'
import { InputManager } from './input/InputManager'
import { HUD } from './ui/HUD'
import { DebugOverlay } from './debug/DebugOverlay'
import { DebugVisuals } from './debug/DebugVisuals'
import { AudioManager } from './audio/AudioManager'
import { PostFXManager, type PostFXQuality } from './postfx/PostFXManager'
import { AWACS } from './avionics/AWACS'
import { MultiplayerClient } from './network/MultiplayerClient'
import type { CombatEvent, ExtraHit } from './combat/CombatEvents'
import { CombatBatcher } from './network/CombatBatcher'
import { WeaponFxBatcher } from './network/WeaponFxBatcher'
import { BattlefieldSync, type GroundLoss } from './network/BattlefieldSync'
import { scenarioRules } from '../shared/combat/groundRules'
import type { AirHit, MultiplayerConfig } from './network/MultiplayerTypes'
import { DEFAULT_TEAM, HOST_ENDED_REASON, MAX_NET_RADAR_TRACKS, opposingTeam } from './network/MultiplayerTypes'
import type { NetAIEntity, NetCountermeasureState } from './network/MultiplayerTypes'
import type { FlareContact } from './types/ir'
import type { ChaffCloud } from './avionics/CMDS'
import { quantizePlayerState } from '../shared/network/serialization'
import { encodeDamageParts, isAirframeLost, type DamageZone } from './types/damage'
import { CombatEventBus } from './combat/CombatEventBus'
import { createCombatFeedback } from './ui/combatFeedback'
import { AttackAssessor, attackSnapshot } from './mission/cas/AttackAssessor'
import type { CasAttacks, CasDebrief } from './mission/cas/casDebrief'
import { scoreTeam, teamTargets, toNetPass, type TeamScore } from './mission/cas/teamDebrief'
import { createHudTrackSlots, type HudTrackSlots } from './ui/hudSlots'
import type { MatchState, MissionProgress } from './network/MultiplayerTypes'
import type { AircraftSpec, ControlInputs } from './types/aircraft'
import type { LoadedStore } from './types/weapons'
import { getAircraftById } from './data/aircraft/catalog'
import { netStores } from './data/weapons/netStores'
import type { FlightResult, MissionOutcome, MissionPhase, ScenarioDescriptor } from './types/mission'
import { legBandits } from './mission/legBandits'
import { MissionTracker } from './mission/MissionTracker'
import { NO_RADAR_KEY_MESSAGE, getMultiplayerScenario, hasOnboardRadar, phaseMessageFor } from './mission/scenarios'
import type { MissionHudStatus } from './ui/HUD'
import {
  applyPlayerSpawn, applyRunwaySpawn, applyShelterSpawn, respawnSharedGroundTargets, spawnEnemies, spawnPhase, spawnScenario, type SpawnOptions,
} from './mission/ScenarioSpawner'
import { groundPlacements } from './mission/groundPlacement'
import { HANDOVER_HOLD_FIRE_SEC } from './mission/spawnRules'
import {
  initialSpawn,
  respawnPose,
  spawnSlot,
  type MultiplayerSpawnInput,
  type SpawnPose,
} from './mission/multiplayerSpawn'
import { fightOrigin, freeParkingSpot, freeRunwayPlace, legStart } from './mission/missionSpawn'
import { ContactSteps, isContactType } from './mission/contactSteps'
import { loopPose } from './ai/behaviors/Unknown'
import { SU27 } from './data/aircraft/su27'
import { v3dist } from './utils/MathUtils'
import { casRespawn } from './mission/casRespawn'
import type { Vec3 } from './types/common'
import { FlareEffect } from './scene/FlareEffect'
import { ChaffEffect } from './scene/ChaffEffect'
import { stepTrailFields, disposeTrailFields } from './scene/TrailSmoke'
import { EjectionSequence } from './scene/EjectionSequence'
import { setLODCamera, type Aircraft } from './entities/Aircraft'
import { missileWarmupModels } from './weapons/MissileSystem'
import { drawExplosionPool, stepExplosionPool, setExplosionAudioHook } from './scene/ExplosionEffect'
import { DrawPoses, type PoseVisitor } from './scene/DrawPoses'
import { getAircraftExplosions, peekAircraftExplosions, stepAircraftExplosions, disposeAircraftExplosions } from './scene/AircraftExplosion'
import { unclippedCopy, warmupSceneShaders } from './scene/ShaderWarmup'
import { missionAircraftIds, missionGroundIds, missionModels } from './mission/MissionModels'
import { CockpitController } from './cockpit/CockpitController'
import { PodCamera } from './scene/PodCamera'
import { PauseMenu } from './ui/PauseMenu'
import { RespawnOverlay } from './ui/RespawnOverlay'
import { killTally, landingLine } from './ui/missionResult'
import { MatchEndScreen } from './ui/MatchEndScreen'
import type { ScoreboardRow } from './ui/HUDElements/Scoreboard'
import { SortieStats } from './mission/SortieStats'
import { loadSettings, saveSettings } from './persistence'
import { getAGLM } from './scene/Terrain'
import { applyWeatherPreset, type WeatherPreset } from './physics/WeatherPresets'
import type { TimeOfDayPreset } from './scene/TimeOfDay'
import type { PreflightConfig } from './data/preflight'
import { carrierLines, deckCall, DECK_WIND } from './mission/CarrierApproach'
import { CARRIER, carrierApproachStart, freeDeckSpot, nearCarrier, overDeck } from './scene/Carrier'
import { catapultInReach, deckInUse, encodeDeckGear, isCarrierJet, noseGearM } from './physics/CarrierOps'
import { LandingRecord, crosswind, routeWeather, safeLanding, safeTrap, type Touchdown } from './mission/Practice'
import { Replay } from './mission/Replay'
import { Checklist, startupItems } from './mission/Checklist'
import { PreflightChecklist } from './ui/PreflightChecklist'
import { AirfieldLife, runwayOccupied } from './scene/AirfieldLife'
import { FlightFeedback, type HeadOffset } from './camera/FlightFeedback'
import { setAirTime } from './physics/TurbulenceNoise'
import { keyLabel, preferences } from './input/PilotPreferences'
import { getTerrainHeightAtNED } from './scene/TerrainHeight'
import { podDragDegrees, wheelNotches } from './input/podPointer'
import { CasMarks, type CasJet, type CasMarkTeam } from './battlefield/CasMarks'
import { CasBda, type CasBdaTeam, type CasFieldState } from './mission/cas/CasBda'
import { GroundService, type Expended, SESSION_SERVICE, SOLO_SERVICE } from './mission/GroundService'
import type { CasTask } from './mission/cas/CasCatalog'
import { CasRetask } from './mission/cas/CasRetask'
import { CasSync, teamReport } from './network/CasSync'
import { Marks } from './battlefield/Marks'
import { getWeather, setWeather, type WeatherConfig } from './physics/WeatherState'
import { gateRadius, gates, relayAltitude, type RelayStatus } from '../shared/network/Formation'

const FIXED_DT = 1 / 60
/** A frame this close to a whole number of steps counts as exactly that, s. */
const STEP_SNAP_SEC = 0.0004

/**
 * On a 60 Hz display each frame should advance the world by one step, but its
 * timestamps wander by a fraction of a millisecond. Taken literally, some frames
 * got no step and the next got two, which shows as a stutter at a steady 60 fps.
 */
export function snapToSteps(dt: number): number {
  const steps = Math.round(dt / FIXED_DT)
  return steps > 0 && Math.abs(dt - steps * FIXED_DT) < STEP_SNAP_SEC ? steps * FIXED_DT : dt
}

/** Per-sortie options chosen on the Loadout screen. */
export interface FlightOptions {
  aiSkill?: AISkill
  glocEnabled: boolean
  autoRudder: boolean
  invertPitch: boolean
  timeOfDay: TimeOfDayPreset
  weather: WeatherPreset
  masterVolume: number
  postFXQuality: PostFXQuality
  /** Fuel load, dispenser split, CMDS program and bingo. Omitted: full fuel, stock dispenser. */
  preflight?: PreflightConfig
}

export const DEFAULT_FLIGHT_OPTIONS: FlightOptions = {
  glocEnabled: false,
  autoRudder: true,
  invertPitch: false,
  timeOfDay: 'DAY',
  weather: 'CLEAR',
  masterVolume: 0.8,
  postFXQuality: 'HIGH',
}

/** LAN session client + connection settings for restoring the lobby after debrief. */
export interface LobbyRestoreBundle {
  client: MultiplayerClient
  config: MultiplayerConfig
}

/** A radar's track ids in wire form: translated to network ids, capped, off when the radar is. */
function radarTrackIds(
  tracks: ReadonlyArray<{ entityId: string }>,
  toNetId: (id: string) => string | null,
): string[] {
  const out: string[] = []
  for (const t of tracks) {
    const id = toNetId(t.entityId)
    if (id && !out.includes(id)) out.push(id)
    if (out.length >= MAX_NET_RADAR_TRACKS) break
  }
  return out
}


/** Missile and bomb detonations this close to the jet are bookmarked on the replay. */
const IMPACT_MARK_RANGE_M = 3000
/** The pilot's head between two steps. */
function headBetween(a: HeadOffset, b: HeadOffset, t: number): HeadOffset {
  const mix = (from: number, to: number): number => from + (to - from) * t
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), roll: mix(a.roll, b.roll) }
}

const _toBlast = new THREE.Vector3()
const _camInverse = new THREE.Quaternion()

export class FlightSession {
  private sceneManager: SceneManager
  private cameraManager: CameraManager
  private inputManager: InputManager
  private player: PlayerAircraft
  private entityManager: EntityManager
  private hud: HUD
  private debugOverlay: DebugOverlay
  private debugVisuals: DebugVisuals
  private readonly sonicBooms = new SonicBoomTracker<Aircraft>()
  private audioManager: AudioManager
  private postFX: PostFXManager
  private awacs: AWACS = new AWACS()
  private multiplayerConfig: MultiplayerConfig
  private multiplayer: MultiplayerClient | null = null
  private readonly combatBatcher = new CombatBatcher()
  private readonly weaponFxBatcher = new WeaponFxBatcher()
  /** Confirmed ground changes of the current match; a new match starts a new one. */
  private battlefield: { startedAtMs: number; sync: BattlefieldSync } | null = null
  /** `startedAtMs` of the match whose ground unit list this game has sent. */
  private manifestSentFor: number | null = null
  private localNetworkId: string | null = null
  private trackedRemoteIds    = new Set<string>()
  private _remoteIdSwap       = new Set<string>()  // swap buffer — avoids per-tick Set allocation

  private flareEffect: FlareEffect
  private chaffEffect: ChaffEffect
  private cockpit: CockpitController
  private readonly bezelRay = new THREE.Raycaster()
  private podCamera = new PodCamera()
  /** The Maverick page's own camera, so it never takes the picture off the FLIR page. */
  private maverickCamera = new PodCamera()

  private rafId = 0
  private lastTime = 0
  private accumulator = 0
  private readonly poses = new DrawPoses(FIXED_DT)
  private readonly previousHead: HeadOffset = { x: 0, y: 0, z: 0, roll: 0 }
  private sessionStartTime = 0
  /**
   * Simulated seconds since the sortie started. Advanced only by tick(), so it
   * stops while single-player is paused — mission time limits, logged flight
   * time and time-to-first-kill used wall-clock time and kept running in the
   * pause menu.
   */
  private simTimeSec = 0
  private disposed = false
  private completionScheduled = false
  /**
   * The pilot finished the mission and chose CONTINUE FLYING on the debrief.
   * Objectives are no longer evaluated; the sortie stays a success and ends
   * on abort or when the pilot goes down.
   */
  private missionAccomplished = false
  private completionTimer: ReturnType<typeof setTimeout> | null = null
  /** As of the latest tick. */
  private missileInbound = false
  private respawning = false
  // ── Ejection ───────────────────────────────────────────────────────────────
  /** Canopy, seat and parachute after a pull of the handle; null otherwise. */
  private ejection: EjectionSequence | null = null
  /** The ejection (or the loss of the jet) has been seen and acted on. */
  private pilotOutHandled = false
  /** Where the jet came apart with the pilot still in it: the death camera watches it. */
  private wreckFocus: THREE.Vector3 | null = null
  /** Mission end after a forced ejection: the pilot did not get out. */
  private static readonly KILLED_END_DELAY_SEC = 1.5
  /** After the seat lands (or hits the ground), before the debrief. */
  private static readonly EJECTION_END_DELAY_SEC = 0.8
  /** Longest a failure debrief waits for a check-fire that is still on the air. */
  private static readonly CHECK_FIRE_HOLD_SEC = 3
  private respawnTimer: ReturnType<typeof setTimeout> | null = null
  private respawnOverlay: RespawnOverlay | null = null
  /** Up once the server declares the match over; blocks a second board. */
  private matchEndScreen: MatchEndScreen | null = null
  /** The board as last drawn. The client forgets the pilots with the session. */
  private standings: ScoreboardRow[] = []
  /** What the logbook gets when the pilot leaves the board. Nobody wins or loses the other modes on his own. */
  private matchResult: MissionOutcome = 'aborted'
  private static readonly RESPAWN_DELAY_SEC = 5
  /** Real seconds a CAS team's debrief waits for its grade. */
  private static readonly CAS_RESULT_WAIT_SEC = 5
  /** Real time between two looks at which passes the server has to be told of. */
  private static readonly CAS_PASSES_EVERY_MS = 1000
  /** Breather between co-op waves. */
  private static readonly COOP_WAVE_DELAY_SEC = 15
  private coopWaveTimerSec = FlightSession.COOP_WAVE_DELAY_SEC
  // ── Co-op mission ──────────────────────────────────────────────────────────
  /** Start stamp of the match whose legs are in this world, and the last leg spawned and announced. */
  private sharedMatch: number | null = null
  private sharedLeg = 0
  /** Match, leg and turn as owner of the battlefield the latest bandits belong to. */
  private legBanditsFor = ''
  /** Match, leg and objective of what has been reported. */
  private readonly objectivesReported = new Set<string>()
  /** Outbound AI snapshot rate, matching the 20 Hz player state stream. */
  private static readonly AI_SEND_INTERVAL_SEC = 1 / 20
  /** Full flare/chaff re-sync cadence for the simulator's AI, matching our own. */
  private static readonly CM_RESYNC_SEC = 0.5
  private frameDt = FIXED_DT
  /** Real time between the last two drawn frames, ms; steers the render resolution. */
  private frameIntervalMs = 0
  private lastDrawAtMs = 0
  private glocEnabled: boolean
  private autoRudder: boolean
  private wasRadarShootCueActive = false
  private scenario: ScenarioDescriptor
  private missionTracker: MissionTracker | null = null
  private offObjectiveDeaths: (() => void) | null = null
  private missionAbortRequested = false

  // ── Practice and training (gameplay roadmap) ───────────────────────────────
  private readonly landingRecord = new LandingRecord()
  private readonly nav = new Navigator()
  private readonly desk: FlightDesk
  private readonly switches: Partial<ControlInputs> = {}
  private readonly custom: boolean
  private readonly replay: Replay
  /** Per-session combat event stream: weapons emit, feedback and credit subscribe. */
  private readonly combatEvents: CombatEventBus
  /** HUD, audio, sortie-stats and replay consumer of combatEvents. */
  private readonly combatFeedback: { dispose(): void }
  /** Track-owned HUD state, one object shared by the HUD, the GlassHUD and combatFeedback. */
  private readonly hudTrackSlots: HudTrackSlots = createHudTrackSlots()
  private readonly lowFlight: LowFlight
  private readonly airfieldLife: AirfieldLife
  private practiceClockSec = 0
  private appliedCloudCover: string | null = null
  private checklistPanel: PreflightChecklist | null = null
  /** Tower calls already made, so each is heard once per approach. */
  private requestIndex = -1
  private pendingDamageSound = false
  private radioText = ''
  private radioUntil = 0
  /** Spoken radio. Every voiced producer in the session shares this one channel. */
  private readonly radioVoice: RadioVoice
  /** The 9-line of the tasking being flown, if it has one. */
  private briefing: BriefSequencer | null = null
  /** The CAS JTAC's mark for the active tasking. */
  private casMarks: CasMarks | null = null
  /** The CAS JTAC's damage reports: one for the sortie, restarted for each tasking. */
  private casBda: CasBda | null = null
  private attackAssessor: AttackAssessor | null = null
  private readonly aiSkill: AISkill | undefined
  private casRetask: CasRetask | null = null
  /** Where this pilot stands beside his team; null outside a co-op CAS mission. */
  private casSync: CasSync | null = null
  /**
   * The server has ended the CAS match, and the debrief waits for the team's
   * grade. `record`: this pilot's attacks as they stood then; from there on
   * nothing is judged and nothing said.
   */
  private casEnd: { outcome: MissionOutcome; record: CasAttacks | null; score: TeamScore | null } | null = null
  private casPassesCheckedAtMs = 0
  /** The target set is destroyed; the debrief waits for the last damage report. */
  private casWon = false
  /** Rearming and refuelling after a landing. */
  private groundService: GroundService | null = null
  /** Where the active tasking is; the HUD and map view read it. */
  private taskingNav: BriefNavigation | null = null
  /** The tasking's IP and target, as they were put on the route. */
  private taskingPoints: Point[] = []
  private kneeboard: BriefKneeboard | null = null
  /** Coded laser spots in this session: the pod's and the JTAC's. */
  private readonly marks = new Marks()
  private towerCalls = new Set<string>()
  /** Called once, after the first flight frame is drawn (loading screen hand-off). */
  onFirstFrame: (() => void) | null = null
  private firstFrameDrawn = false

  // ── Pause ──────────────────────────────────────────────────────────────────
  private awayTimer: ReturnType<typeof setInterval> | null = null
  private feedback = new FlightFeedback()
  private previousThrottle: number | null = null
  private wheelPixels = 0

  // ── TGP control mode ───────────────────────────────────────────────────────
  /** What the inputs and cameras were last told. */
  private podControlOn = false
  /** A mouse drag of the pod picture in progress. */
  private podDrag: { x: number; y: number; button: number } | null = null
  private podWheelPx = 0

  /**
   * Left click on a bezel key of the cockpit MFDs (right button is the freelook
   * drag). In TGP control mode either button drags the pod picture.
   */
  private onCockpitClick(event: MouseEvent): void {
    if ((event.button !== 0 && event.button !== 2) || this.paused || this.pauseMenu || this.player.state.ejected) return
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    this.bezelRay.setFromCamera(new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    ), this.sceneManager.camera)
    // A bezel key wins over a drag of the picture behind it.
    if (event.button === 0 && this.cockpit.pickBezel(this.bezelRay)) return
    if (!this.podControlOn || !this.isOverPodImage(event.clientX - rect.left, event.clientY - rect.top)) return
    event.preventDefault()
    this.podDrag = { x: event.clientX, y: event.clientY, button: event.button }
  }

  /** Canvas pixels `x`, `y` (and the bezel ray through them) are on a pod picture. */
  private isOverPodImage(x: number, y: number): boolean {
    const box = this.hud.podImageRect()
    if (box && x >= box.x && x <= box.x + box.size && y >= box.y && y <= box.y + box.size) return true
    return this.cockpit.pickPodImage(this.bezelRay)
  }

  private onPodMouseMove(event: MouseEvent): void {
    const drag = this.podDrag
    if (!drag) return
    // No button held: it was released where the window could not see it.
    if (!this.podControlOn || this.paused || event.buttons === 0) {
      this.podDrag = null
      return
    }
    const pod = this.player.targetingPod
    const { rightDeg, downDeg } = podDragDegrees(event.clientX - drag.x, event.clientY - drag.y, pod.fovDeg)
    drag.x = event.clientX
    drag.y = event.clientY
    if (!this.player.gloc.state.incapacitated) pod.slewBy(rightDeg, downDeg, this.player.state.attitudeQuat)
  }

  private onPodMouseUp(event: MouseEvent): void {
    if (this.podDrag?.button === event.button) this.podDrag = null
  }

  private onPodBlur(): void { this.exitPodControl() }

  /**
   * Tell the inputs and cameras when TGP control mode starts or ends. It never
   * survives ejection or the pause menu.
   */
  private syncPodControl(): void {
    const pod = this.player?.targetingPod
    if (!pod) return
    if (this.pauseMenu || this.player.state.ejected) pod.setControlMode(false)
    const on = pod.state.active === true && pod.state.controlMode === true
    if (on === (this.podControlOn === true)) return
    this.podControlOn = on
    this.inputManager.setPodMode(on)
    this.cameraManager.setPodControl(on)
    this.podDrag = null
    this.podWheelPx = 0
    if (!on) return
    // With a Maverick selected the left display turns to the pod picture by itself.
    const hidden = this.cameraManager.getMode() === 'COCKPIT' && !this.cockpit.showsPodPage() &&
      !(this.player.getMaverickSeeker() && this.cockpit.showsMaverickPage())
    this.hud.showCaption(hidden ? 'TGP CONTROL · F1 FOR THE FLIR PAGE' : 'TGP CONTROL', 1)
  }

  private exitPodControl(): void {
    this.player?.targetingPod?.setControlMode(false)
    this.syncPodControl()
  }

  private onThrottleWheel(event: WheelEvent): void {
    if (this.pauseMenu || this.paused || this.player.state.ejected ||
        !this.desk.root.hidden || event.ctrlKey || !event.deltaY) return
    const podZoom = this.podControlOn === true
    if (!podZoom && !preferences.wheelThrottle) return
    event.preventDefault()
    event.stopPropagation()
    if (podZoom) {
      // In TGP control the wheel is the zoom, never the throttle.
      const { steps, carryPx } = wheelNotches(event.deltaY, event.deltaMode, this.podWheelPx || 0)
      this.podWheelPx = carryPx
      if (steps) this.player.targetingPod.zoom(steps)
      return
    }
    const scale = event.deltaMode === 1 ? 100 / 3 : event.deltaMode === 2 ? 100 : 1
    this.wheelPixels -= event.deltaY * scale
    const steps = Math.trunc(this.wheelPixels / 100)
    this.wheelPixels -= steps * 100
    this.inputManager.stepThrottle(steps)
  }

  private paused = false
  private pauseMenu: PauseMenu | null = null
  private onRestart: (() => void) | null

  // ── Sortie telemetry / mission progress ────────────────────────────────────
  private sortieStats = new SortieStats()
  private startedOnRunway = false
  private hasBeenAirborne = false
  /** The jet was lost before a word of its brief was heard. */
  private briefUnheard = false
  private landedSafely = false
  /** In the air at some time since the shared mission's leg began. */
  private flownThisLeg = false
  /** In a session the match ends the flight, so finishing the carrier mission is only announced. */
  private carrierQualified = false
  private seenInboundMissileIds = new Set<string>()

  // ── Kill attribution ───────────────────────────────────────────────────────
  /** The last pilot, or AI, to damage the jet; ground fire leaves these alone. */
  private lastDamageSourceId: string | null = null
  private lastDamageAtMs = 0
  /** A ground unit's hit is what destroyed this jet, so nobody is credited with it. */
  private shotDownByGround = false
  /** Deaths this session, including multiplayer respawns, so debrief is honest. */
  private sessionDeaths = 0
  /**
   * How long a hit stays "responsible" for a death. Long enough to cover a
   * mortally damaged aircraft spiralling into the ground, short enough that a
   * scratch taken minutes earlier does not steal the credit from terrain.
   */
  private static readonly KILL_CREDIT_WINDOW_MS = 10_000
  /**
   * The window when the hit left the jet past saving — a wing or the fins
   * shot off, or no engine — and the pilot may ride it down for a long time
   * before the ground or the ejection seat settles it.
   */
  private static readonly CRIPPLED_KILL_CREDIT_WINDOW_MS = 90_000

  private onComplete: (result: FlightResult) => void
  /**
   * Called when a sortie that was meant to be multiplayer could not reach the
   * session. Never fires for single-player.
   */
  private onMultiplayerFailed: ((message: string) => void) | null
  /** Drops the disconnect subscription when the sortie ends. */
  private unsubscribeDisconnect: (() => void) | null = null
  /** Ids of replicated AI currently in the world, so departures can be reaped. */
  private trackedAIIds = new Set<string>()
  /** The mission's unknown aircraft: this pilot's attempts at contact, and the objective they meet now. */
  private readonly contactSteps = new ContactSteps()
  private contactMet: string | null = null
  /** Nobody is cleared to fire on this leg. */
  private weaponsHeld = false
  /** Where another pilot's game last had it. */
  private unknownPose: { positionNED: Vec3; velocityNED: Vec3 } | null = null
  /** The leg it was cleared to be shot down on. */
  private unknownFlownFor = ''
  private _aiIdSwap = new Set<string>()
  /** The handover count the ground fire on screen belongs to. */
  private groundFireEpoch = 0
  /** The match it belongs to, by its start stamp. */
  private groundFireMatch = 0
  /** The others still hold ground fire of ours, so they must hear that it has ended. */
  private groundFireSent = false
  /** Throttle for outbound AI snapshots, matching the player state rate. */
  private aiSendAccumSec = 0
  /** Per-AI flare/chaff signature and time since its last full send. */
  private aiCmSync = new Map<string, { sig: string; sinceSec: number }>()
  /** AI already reported destroyed, so a wreck is not reported every tick. */
  private reportedAIDeaths = new Set<string>()
  /** The handover count at which this flight last took over the battlefield. */
  private simEpochHeld: number | null = null
  /** Where this flight would lay out the session's opening AI; null once that is settled. */
  private openingOrigin: SpawnOptions['origin'] | null = null
  /**
   * Who last damaged each local AI, so a kill can be credited when the AI
   * finally comes apart. Hits and deaths are separate events: an aircraft that
   * takes a wing off and spirals in for ten seconds still owes its kill to
   * whoever hit it.
   */
  private aiLastDamageBy = new Map<string, string>()

  constructor(
    spec: AircraftSpec,
    stores: LoadedStore[],
    scenario: ScenarioDescriptor,
    multiplayer: MultiplayerConfig,
    existingMultiplayerClient: MultiplayerClient | null,
    onComplete: (result: FlightResult) => void,
    options: FlightOptions = DEFAULT_FLIGHT_OPTIONS,
    onRestart: (() => void) | null = null,
    onMultiplayerFailed: ((message: string) => void) | null = null
  ) {
    this.loop = this.loop.bind(this)
    this.onVisibility = this.onVisibility.bind(this)
    this.onCockpitClick = this.onCockpitClick.bind(this)
    this.onThrottleWheel = this.onThrottleWheel.bind(this)
    this.onPodMouseMove = this.onPodMouseMove.bind(this)
    this.onPodMouseUp = this.onPodMouseUp.bind(this)
    this.onPodBlur = this.onPodBlur.bind(this)
    this.onComplete = onComplete
    this.onRestart = onRestart
    this.onMultiplayerFailed = onMultiplayerFailed
    this.custom = multiplayer.mode === 'single' && scenario.id === 'free_flight' && plan.custom
    if (this.custom) {
      options = { ...options, autoRudder: plan.coordination,
        preflight: { ...(options.preflight ?? DEFAULT_PREFLIGHT), fuelFraction: plan.fuel / 100 },
        weather: plan.weather === 'Loadout' ? options.weather : plan.weather,
        timeOfDay: plan.light === 'Loadout' ? options.timeOfDay : plan.light }
      this.nav.route = [...routes[plan.route]]
      scenario = { ...scenario, playerSpawn: cruiseStart(plan),
        wingmen: Array.from({ length: plan.traffic }, (_, i) => ({
          aircraftId: 'player_match', offsetM: { forward: -160 * (i + 1), right: (i % 2 ? -1 : 1) * (180 + 80 * i), up: 50 },
        })) }
    }
    const approach = multiplayer.mode === 'single' && scenario.id === 'free_flight'
      ? FIELDS.find(field => field.name === preferences.approach) : undefined
    if (approach) {
      const kg = computeTotalMass(spec, spec.mass.fuelCapacityKg * (options.preflight?.fuelFraction ?? 1), stores)
      scenario = { ...scenario, playerSpawn: approachStart(approach, referenceKts(spec, kg)) }
    }
    const toCarrier = multiplayer.mode === 'single' && scenario.id === 'free_flight' &&
      preferences.approach === CARRIER.name && isCarrierJet(spec.id)
    if (toCarrier) {
      const kg = computeTotalMass(spec, spec.mass.fuelCapacityKg * (options.preflight?.fuelFraction ?? 1), stores)
      scenario = { ...scenario, playerSpawn: carrierApproachStart(referenceKts(spec, kg) + 6 - DECK_WIND.surfaceWindMS * 1.94384) }
    }
    this.scenario = scenario
    this.glocEnabled = options.glocEnabled
    this.autoRudder = options.autoRudder
    this.aiSkill = options.aiSkill
    this.multiplayerConfig = multiplayer
    this.multiplayer = existingMultiplayerClient
    // A shelter start is a ground start too: it enables the takeoff objective.
    this.startedOnRunway = Boolean(scenario.playerSpawn.onRunway || scenario.playerSpawn.inShelter || scenario.playerSpawn.onCarrier)

    // `options` already carries the scenario defaults (seeded in the Loadout
    // screen) plus any player override. Weather must be applied before the scene
    // reads it for fog / clouds.
    applyWeatherPreset(options.weather)
    if (toCarrier || scenario.playerSpawn.onCarrier) setWeather(DECK_WIND)
    if (this.custom) setWeather({ surfaceWindFromDeg: plan.direction, surfaceWindMS: plan.wind,
      upperWindFromDeg: plan.direction, upperWindMS: plan.wind })

    const threeCanvas = document.getElementById('three-canvas') as HTMLCanvasElement
    const hudCanvas = document.getElementById('hud-canvas') as HTMLCanvasElement

    this.sceneManager = new SceneManager(threeCanvas, options.timeOfDay, options.postFXQuality)
    this.cameraManager = new CameraManager(this.sceneManager.camera)
    this.desk = new FlightDesk(spec.id, this.nav, multiplayer.mode === 'single', {
      'FLYBY': () => { this.cameraManager.flyby(); this.desk.toggle() },
      'GEAR': () => { this.switches.toggleGear = true },
      'FLAPS': () => { this.switches.cycleFlaps = true },
      'SPEED BRAKE': () => { this.switches.speedBrakeToggle = true },
      'PARKING BRAKE': () => { this.switches.parkingBrakeToggle = true },
      ...(isCarrierJet(spec.id) ? {
        'TAILHOOK': () => { this.switches.tailhookToggle = true },
        'LAUNCH BAR / FIRE': () => { this.switches.catapultAction = true },
      } : {}),
    })
    this.cameraManager.profile = this.desk.camera
    threeCanvas.addEventListener('wheel', this.onThrottleWheel, { passive: false })
    threeCanvas.addEventListener('mousedown', this.onCockpitClick)
    window.addEventListener('mousemove', this.onPodMouseMove)
    window.addEventListener('mouseup', this.onPodMouseUp)
    window.addEventListener('blur', this.onPodBlur)
    this.inputManager = new InputManager({ invertPitch: options.invertPitch })
    this.audioManager = new AudioManager()
    this.audioManager.setMasterVolume(options.masterVolume)
    // Attempt to load real sound files from public/sounds/. Falls back to synthesis silently.
    void this.audioManager.loadSounds('sounds/')
    this.radioVoice = this.audioManager.createRadioVoice(start => this.presentRadio(start))

    setExplosionAudioHook((worldPos, family, surface) => {
      const cam = this.sceneManager.camera
      // Where the blast is relative to the listener's ears, for left/right.
      _toBlast.copy(worldPos).sub(cam.position)
      const distanceM = _toBlast.length()
      _toBlast.applyQuaternion(_camInverse.copy(cam.quaternion).invert())
      this.audioManager.playExplosionAt(distanceM, family, surface, panFor(_toBlast.x, distanceM))
      // Big detonations near the jet are worth finding again in the replay.
      if (family !== 'cannon' && family !== 'heavyCannon' && !this.player.state.ejected) {
        const fromJet = nedToThree(this.player.state.positionNED).distanceTo(worldPos)
        if (fromJet < IMPACT_MARK_RANGE_M) {
          const what = family === 'bomb' ? 'Bomb' : 'Missile'
          const where = surface === 'air' || surface === 'skin' ? 'burst' : 'impact'
          this.replay.mark(this.simTimeSec, 'impact', `${what} ${where} ${fromJet < 1000 ? Math.round(fromJet) + ' m' : (fromJet / 1000).toFixed(1) + ' km'}`)
        }
      }
    })
    setNearMissListener({
      position: () => (this.player.state.ejected || this.paused ? null : this.player.state.positionNED),
      onNearMiss: ({ kind, distanceM, pointNED }) => {
        const s = this.player.state
        const rel: [number, number, number] = [
          pointNED[0] - s.positionNED[0], pointNED[1] - s.positionNED[1], pointNED[2] - s.positionNED[2],
        ]
        // Body axes: +y is the pilot's right.
        const body = quatRotateVec(quatConjugate(s.attitudeQuat), rel)
        this.audioManager.playNearMiss(kind, distanceM, panFor(body[1], distanceM))
        this.replay.mark(this.simTimeSec, 'near-miss', kind === 'round'
          ? `Rounds passed ${Math.round(distanceM)} m`
          : `Missile passed ${Math.round(distanceM)} m`)
      },
    })

    this.player = new PlayerAircraft(
      spec, stores, this.sceneManager.scene, this.autoRudder, this.glocEnabled, options.preflight,
    )
    this.player.maverickNight = options.timeOfDay === 'NIGHT'
    this.player.aimingPicture.mode = loadSettings().sightMode
    // Every weapon in the session (the player's, the AI's, the SAM sites')
    // reports releases, hits, impacts and kills on this bus. The presentation
    // consumers (combatFeedback and the local credit subscriber) are attached
    // once the HUD and replay exist, further down.
    this.combatEvents = new CombatEventBus(() => this.simTimeSec)
    this.player.setCombatEventBus(this.combatEvents, LOCAL_PLAYER_SOURCE_ID)
    this.player.marks = this.marks
    this.player.setOnMissileRadarStateChange((_missileId, mode) => {
      if (mode === 'ACTIVE') this.audioManager.play('PITBULL')
    })
    this.player.onDeckEvent = event => {
      this.audioManager.playDeckEvent(event)
      const call = deckCall(event, this.player.state.deck?.trappedWire ?? 0, this.deckKeys())
      if (!call) return
      if (call.spoken && preferences.crew) this.audioManager.speakUtterance(call.spoken)
      if (preferences.captions) this.hud.showCaption(call.text, 1)
    }
    this.player.setOnGPWSEvent(event => {
      this.audioManager.play(event)
    })
    this.entityManager = new EntityManager(this.sceneManager.scene, this.player, options.aiSkill)
    // AI and SAM weapons, kill credit and DESTROYED events all run on the
    // session bus; combatFeedback announces the kills.
    this.entityManager.setCombatEventBus(this.combatEvents)
    this.entityManager.onWingmanRadio = (callsign, call) => {
      this.transmit(radioCalls.wingman(callsign, call))
    }
    // A lost wingman used to just disappear: no call, no feed line.
    this.entityManager.onWingmanLost = ({ entityId, callsign, ejected }) => {
      this.transmit(radioCalls.wingman(callsign, ejected ? 'Hit, ejecting!' : 'Going down!'))
      // A bandit's kill is applied and the wingman retired inside the same AI
      // update, so publishAI never saw it down and the session never heard of
      // it. Report it here; the server's echo is everyone's feed line.
      this.reportAIDeath(entityId)
    }
    // The DECOY cue and `decoyDefeats` stat are for the player's countermeasures
    // beating an incoming missile. This used to hang off the player's own
    // MissileSystem, so it fired when an enemy's flares spoofed *our* shot and
    // stayed silent when our flares worked.
    this.entityManager.onAIMissileDecoyed = (type, defendedId) => {
      if (defendedId !== 'player') return
      this.hud.notifyDecoySuccess(type)
      this.sortieStats.onDecoySuccess()
    }
    // Receiving side: the damage model already drove real flight consequences,
    // the player just had no way to know they had been hit.
    this.player.onHitTaken = (zone, severity) => {
      this.hud.notifyHitTaken(zone, severity)
      this.pendingDamageSound = true
      this.replay.mark(this.simTimeSec, 'hit-taken', `Hit: ${ZONE_LABELS[zone].toLowerCase()}`, zone, severity)
      this.replay.weapons.hitTaken(this.simTimeSec, this.player.state.positionNED)
    }

    this.postFX = new PostFXManager(
      this.sceneManager.renderer,
      this.sceneManager.scene,
      this.sceneManager.camera,
      options.postFXQuality,
    )
    this.postFX.setSize(window.innerWidth, window.innerHeight)
    this.postFX.setBloomStrength(this.sceneManager.getBloomStrength())
    setLODCamera(this.sceneManager.camera)

    this.flareEffect = new FlareEffect(this.sceneManager.scene)
    this.chaffEffect = new ChaffEffect(this.sceneManager.scene)

    this.cockpit = new CockpitController(this.sceneManager.scene, spec, options.timeOfDay)

    this.hud = new HUD(hudCanvas, this.player, this.entityManager)
    // Both HUDs hold the same slot object, so track-owned state written once
    // reaches the 2-D HUD and the cockpit glass alike.
    this.hud.setTrackSlots(this.hudTrackSlots)
    this.cockpit.setHudTrackSlots(this.hudTrackSlots)

    // Warning captions for muted players (roadmap 6).

    this.audioManager.onCaption = (text, priority) => {

      if (preferences.captions) this.hud.showCaption(text, priority)

    }

    this.replay = new Replay(spec.id, options.timeOfDay)

    // The local pilot's hits: feedback first, then credit and replication.
    this.combatFeedback = createCombatFeedback(this.combatEvents, {
      hud: this.hud,
      audio: this.audioManager,
      stats: this.sortieStats,
      replay: this.replay,
      localShooterId: LOCAL_PLAYER_SOURCE_ID,
      localDisplayName: () => this.localDisplayName(),
      announceSplash: () => this.transmit(radioCalls.playerSplashOne(this.localDisplayName())),
      killerName: id => this.entityManager.getSimulatedAI().find(a => a.entityId === id)?.spec.displayName ?? id,
      isMultiplayerLive: () => this.isMultiplayerLive(),
      slots: this.hudTrackSlots,
    })
    this.combatEvents.on('HIT', e => this.replay.weapons.hit(e, LOCAL_PLAYER_SOURCE_ID))
    this.wireHitReports()

    this.lowFlight = new LowFlight(this.sceneManager.scene, options.timeOfDay)
    this.airfieldLife = new AirfieldLife(this.sceneManager.scene)
    this.debugOverlay = new DebugOverlay(this.player, this.entityManager, this.sceneManager.scene)
    this.debugVisuals = new DebugVisuals(this.sceneManager.scene)

    this.awacs.onBRACallout = c => this.transmit(radioCalls.awacsContact(c))

    // Size the HUD canvas to fill the window (it defaults to 300×150)
    this.hud.resize(window.innerWidth, window.innerHeight)
    window.addEventListener('resize', this.onResize)

    // F12 toggles debug overlay
    window.addEventListener('keydown', this.onKeyDown)

    // Position spawn from scenario (a session's line-up is applied in startInternal)
    applyPlayerSpawn(this.player, scenario, !!approach || toCarrier)
    if (approach) this.inputManager.setThrottle(0.3)
  }

  private onResize = (): void => {
    this.hud.resize(window.innerWidth, window.innerHeight)
    this.postFX.setSize(window.innerWidth, window.innerHeight)
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.pauseMenu && !e.repeat && e.code === 'NumpadEnter') {
      this.hud.acknowledgeDamage()
      this.pendingDamageSound = false
      return
    }
    if (!this.pauseMenu && !this.player.state.ejected && !e.repeat && e.code === 'Insert') {
      e.preventDefault()
      this.desk.toggle()
      return
    }
    if (!this.pauseMenu && !this.player.state.ejected && !e.repeat && preferences.crew &&
        (e.code === 'Home' || e.code === 'End')) {
      e.preventDefault()
      if (e.code === 'Home') {
        this.requestIndex = (this.requestIndex + 1) % REQUESTS.length
      } else if (this.requestIndex >= 0) {
        const request = REQUESTS[this.requestIndex]!
        const a = approachData(this.player.state)
        this.radioText = towerReply(request, this.player.state, this.runwayBusy(a.field), getWeather())
        this.audioManager.speakUtterance(this.radioText)
        this.radioUntil = this.simTimeSec + 6
        this.requestIndex = -1
        if (request === 'Go around' || (request === 'Landing' && a.onFinal && this.player.state.gearDown)) this.towerCalls.add('final')
      }
      this.practiceClockSec = 0
      return
    }
    if (e.code === 'F12') {
      e.preventDefault()
      this.debugOverlay.toggle()
      return
    }
    if (e.code === 'F1') {
      e.preventDefault()
      this.cockpit.cycleLeftMFD()
      return
    }
    if (e.code === 'F2') {
      e.preventDefault()
      this.cockpit.cycleRightMFD()
      return
    }
    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && this.ejection?.canSkip) {
      e.preventDefault()
      this.ejection.skip()
      return
    }
    if (e.code === 'Escape' && !this.completionScheduled) {
      e.preventDefault()
      this.togglePause()
    }
  }

  /** Open/close the pause menu. Single-player freezes the sim; LAN keeps running. */
  private togglePause(): void {
    if (this.pauseMenu) {
      this.resumeFromPause()
      return
    }
    this.exitPodControl()
    const isSingle = this.multiplayerConfig.mode === 'single'
    this.checklistPanel?.setVisible(false)
    this.paused = isSingle
    if (isSingle) this.audioManager.setPaused(true)
    this.pauseMenu = new PauseMenu(
      { multiplayer: !isSingle, masterVolume: this.audioManager.getMasterVolume() },
      {
        onResume: () => this.resumeFromPause(),
        onRestart: () => {
          this.resumeFromPause()
          this.onRestart?.()
        },
        onAbort: () => {
          this.resumeFromPause()
          if (!this.completionScheduled) this.missionAbortRequested = true
        },
        onVolumeChange: volume => {
          this.audioManager.setMasterVolume(volume)
          saveSettings({ masterVolume: volume })
        },
      }
    )
  }

  private resumeFromPause(): void {
    this.pauseMenu?.dispose()
    this.pauseMenu = null
    this.checklistPanel?.setVisible(true)
    if (this.paused) {
      this.paused = false
      this.audioManager.setPaused(false)
    }
  }

  start(): void {
    void this.startInternal()
  }

  private async startInternal(): Promise<void> {
    const mpError = await this.initMultiplayer()
    if (this.disposed) return
    if (mpError !== null) {
      // Bail before building a world nobody else is in. Continuing here is what
      // used to drop the player into a silent, empty solo sortie.
      this.onMultiplayerFailed?.(mpError)
      return
    }
    // initMultiplayer has resolved by here, so `multiplayer` is settled.
    const multiplayer = this.isMultiplayerLive()
    // What was fired while he sat in the lobby is long gone.
    if (multiplayer) {
      this.multiplayer!.consumeGroundFire()
      this.multiplayer!.consumeWeaponFx()
      // So is the end of a match he was not in. One that came while this flight loaded is his.
      if (this.multiplayer!.getMatchState().phase !== 'ENDED') this.multiplayer!.consumeMatchEnd()
    }
    // Most bandits are down and gone between two of publishAI's frames.
    this.entityManager.onEnemyLost = id => this.reportAIDeath(id)
    // In a session the server names who runs the AI only after this pilot's first
    // state, by when the session spawn has moved him. Keep the scenario start,
    // which the AI is placed around.
    if (multiplayer) {
      const { positionNED, velocityNED } = this.player.state
      this.openingOrigin = { positionNED: [...positionNED], velocityNED: [...velocityNED] }
    }
    const spawnCounts = spawnScenario(this.scenario, this.entityManager, this.player, {
      suppressAI: multiplayer,
      multiplayer,
    })
    const mpSpawn = this.multiplayerSpawnInput()
    if (mpSpawn && this.isSharedMission()) this.spawnForMission(mpSpawn, true)
    else if (mpSpawn && this.scenario.playerSpawn.onCarrier) this.spawnOnDeck(mpSpawn.slot)
    else if (mpSpawn && this.scenario.playerSpawn.onRunway) this.spawnOnRunway(mpSpawn.slot)
    else if (mpSpawn) this.applySpawnPose(initialSpawn(mpSpawn))
    // Taken here, before anything is spent from the load.
    this.groundService = new GroundService(this.player, multiplayer ? SESSION_SERVICE : SOLO_SERVICE)
    this.attackAssessor = this.scenario.cas
      ? new AttackAssessor({
        bus: this.combatEvents,
        shooterId: LOCAL_PLAYER_SOURCE_ID,
        radio: this.radioVoice,
        onText: start => this.presentJtacCall(start),
        takeoff: { stores: this.player.snapshotLoadout(), gunRounds: this.player.gun.getRoundsRemaining() },
        skill: this.aiSkill,
        parUnits: this.scenario.cas.parUnits,
        simRate: () => this.desk.rate,
        ...(multiplayer && { onNearMiss: () => {
          this.casBda?.ownNearMiss()
          this.multiplayer?.sendCasCheckFire()
        } }),
      })
      : null
    this.missionTracker = new MissionTracker(this.scenario, spawnCounts)
    this.watchObjectiveDeaths()
    const joined = this.joinCasTeam()
    if (this.isSharedMission()) this.updateSharedMission()
    else this.announcePhase()
    this.openChecklist()
    this.sessionStartTime = performance.now()
    this.lastTime = this.sessionStartTime
    document.addEventListener('visibilitychange', this.onVisibility)
    if (this.isMultiplayerLive()) {
      window.fsim?.multiplayer.setFlightActive?.(true)
      window.addEventListener('blur', this.onVisibility)
      window.addEventListener('focus', this.onVisibility)
      this.multiplayer?.refreshNextState()
    }
    this.onVisibility()
    this.loop(this.sessionStartTime)
    this.startBriefing(this.scenario.cas?.tasks[joined.task], false, joined.late)
  }

  /** A co-op CAS mission is taken up where the team stands, before anything is shown or said. */
  private joinCasTeam(): { task: number; late: boolean } {
    const { cas } = this.scenario
    this.casSync = cas && this.isMultiplayerLive() ? new CasSync(cas.tasks.map(t => t.targetIds)) : null
    if (!this.casSync) return { task: 0, late: false }
    const client = this.multiplayer!
    const joined = this.casSync.launch(client.getMatchState(), client.matchSeconds(), this.lostGround())
    this.updateCasTeam()
    // Now rather than on the first tick: a unit lost in between is then news like any other.
    this.syncBattlefield(client)
    // What was said before he came is not news to him.
    client.consumeCasReports()
    client.consumeCasCheckFire()
    return joined
  }

  /** The ground units the server holds as destroyed. */
  private lostGround(): string[] {
    return this.multiplayer!.getGroundSnapshot().filter(([, , destroyed]) => destroyed).map(([id]) => id)
  }

  /** Solo only: a target set is met by its units' confirmed deaths, not by a kill count. */
  private watchObjectiveDeaths(): void {
    if (this.multiplayerConfig.mode !== 'single' ||
        !this.scenario.objectives.some(o => o.type === 'destroy_target_set')) return
    this.offObjectiveDeaths = this.combatEvents.on('DESTROYED', e => {
      if (e.targetKind !== 'GROUND') return
      // A friendly caught by the enemy's own fire is not the pilot's fratricide.
      if (e.friendlyToLocal && e.killerId !== null && e.killerId !== LOCAL_PLAYER_SOURCE_ID) return
      this.missionTracker?.recordGroundDestroyed(e.targetId)
    })
  }

  /** Put a combat call on the shared radio. Its text follows from presentRadio. */
  private transmit(call: RadioRequest): Promise<RadioOutcome> {
    if (this.casEnd) return Promise.resolve('cancelled')
    if (this.awayTimer) {
      // Audio is suspended while a multiplayer pilot is away but the fight goes on.
      // Queued calls would all play, long stale, on their return.
      this.presentRadio({ speaker: call.speaker, text: call.text, audible: false, durationSec: TEXT_HOLD_SEC })
      return Promise.resolve('unavailable')
    }
    return this.radioVoice.play(call)
  }

  /** An abort or a check-fire cuts this off, so it is said again while there is still a missile to warn of. */
  private async warnOfMissile(): Promise<void> {
    while (await this.transmit(radioCalls.awacsIncomingMissile()) === 'interrupted') {
      if (this.disposed || !this.missileInbound) return
    }
  }

  /** Show a call's comms text as it goes on the air, for at least as long as it is spoken. */
  private presentRadio(start: RadioStart): void {
    // The brief has its own comms line; a caption would repeat it over the gunsight as a CAUTION.
    if (start.speaker === 'jtac') return
    const holdSec = Math.max(TEXT_HOLD_SEC, start.durationSec)
    this.radioText = start.text
    this.radioUntil = this.simTimeSec + holdSec
    this.practiceClockSec = 0  // Redraw the comms line now, not at its next refresh.
    this.hud.showCaption(start.text, 2, holdSec)
  }

  /** A JTAC call outside the brief: on the comms line, with no caption over the gunsight. */
  private presentJtacCall(start: RadioStart): void {
    this.radioText = start.text
    this.radioUntil = this.simTimeSec + Math.max(TEXT_HOLD_SEC, start.durationSec)
    this.practiceClockSec = 0
  }

  /** The jet as the JTAC sees it when marking; null once there is nobody to mark for. */
  private casJet(): CasJet | null {
    const { positionNED, velocityNED, onGround, ejected } = this.player.state
    if (ejected || this.completionScheduled || this.missionAccomplished) return null
    return { positionNED, velocityNED, airborne: !onGround }
  }

  /** What the JTAC can see for a damage report: our weapons still in the air, the units and the wrecks. */
  private casField(): CasFieldState {
    const p = this.player
    return {
      outstanding: p.gun.activeRoundCount + p.bombs.outstandingCount +
        p.rockets.getRockets().length + p.missiles.getMissiles().length,
      live: this.entityManager.getGroundTargets(),
      wrecks: this.entityManager.getGroundWrecks(),
    }
  }

  /**
   * Read a tasking's 9-line, if it has one. Controls are not involved.
   * `inFlight`: it replaces the tasking now being flown, and is read at once.
   * `late`: the team has heard it, and it is not read again.
   */
  private startBriefing(task = this.scenario.cas?.tasks[0], inFlight = false, late = false): void {
    const brief = task?.brief ?? this.scenario.brief
    if (!brief || this.disposed) return
    this.endTasking(inFlight)
    // The navigation cues are up from the start; only the spoken lines arrive in turn.
    const tasking = briefNavigation(brief)
    this.taskingNav = tasking
    if (this.player) {
      const { north, east } = tasking.target
      this.player.podCueNED = [north, east, -getTerrainHeightAtNED([north, east, 0])]
      // Once per tasking: a say again must not undo the pilot's own setting. In flight the same
      // code, or a weapon still out, leaves the pod and its laser alone.
      const pod = this.player.targetingPod
      if (!inFlight || (pod?.state.laserCode !== brief.laserCode && this.casField().outstanding === 0)) {
        pod?.loadCode(brief.laserCode)
      }
    }
    this.taskingPoints = briefSteerpoints(tasking)
    this.loadSteerpoints()
    this.desk.setTasking(tasking, this.taskingPoints, () => this.loadSteerpoints())
    const hint = `${keyLabel(preferences.keys.kneeboard)} close · ${keyLabel(preferences.keys.sayAgain)} say again`
    const kneeboard = new BriefKneeboard(brief, hint)
    this.kneeboard = kneeboard
    const sequencer = new BriefSequencer(this.radioVoice, () => {
      // Redraw the comms lines on the next tick, so the text arrives with the voice.
      this.practiceClockSec = 0
      kneeboard.update(sequencer)
    })
    this.briefing = sequencer
    // A CAS mission's 9-line is read at the IP; the cues above are up already.
    // The outer jets of a large team start too far to the side ever to pass the IP: a start in the air counts as there.
    const atIP = !!this.casSync && !inFlight && !this.startedOnRunway
    if (late) sequencer.takeAsRead(brief)
    else if (this.scenario.cas && !inFlight) {
      sequencer.hold(brief, atIP ? { ...brief.ip, airborne: true } : this.briefApproach())
    } else sequencer.start(brief)
    if (task) {
      this.casMarks = this.marksFor(task, inFlight || atIP)
      const first = !this.casBda
      this.casBda ??= new CasBda({
        bus: this.combatEvents,
        shooterId: LOCAL_PLAYER_SOURCE_ID,
        radio: this.radioVoice,
        onText: (start, lost) => {
          this.presentJtacCall(start)
          // Out of the jet the comms line is no longer drawn.
          if (lost) this.hud.showCaption(start.text, 2, start.durationSec)
        },
        simRate: () => this.desk.rate,
        ...(this.casSync && { team: this.casReportTeam(this.casSync, this.multiplayer!) }),
        onPassClosed: (...closed) => this.attackAssessor?.onPassClosed(...closed),
        onCheckFire: () => this.attackAssessor?.onCheckFire(),
        correctionFor: passId => this.attackAssessor?.correctionFor(passId) ?? null,
      })
      // Joining late: the friendlies and defences of the taskings before still count.
      const { tasks } = this.scenario.cas!
      const gone = this.casSync ? this.lostGround() : []
      if (first) for (const earlier of tasks.slice(0, tasks.indexOf(task))) {
        this.casBda.startTask(earlier)
        this.attackAssessor?.startTask(earlier)
      }
      this.casBda.startTask(task, gone)
      this.attackAssessor?.startTask(task, gone)
      this.casRetask ??= new CasRetask()
    }
  }

  private marksFor(task: CasTask, inFlight: boolean): CasMarks {
    return new CasMarks(task, {
      scene: this.sceneManager.scene,
      radio: this.radioVoice,
      onText: start => this.presentJtacCall(start),
      marks: this.player.marks,
      inFlight,
      ...(this.casSync && { team: this.casMarkTeam(this.casSync, this.multiplayer!) }),
    })
  }

  /** In a session the server gives the marks. */
  private casMarkTeam(sync: CasSync, client: MultiplayerClient): CasMarkTeam {
    return {
      mark: () => sync.mark(client.getMatchState(), client.matchStateAgeSec()),
      ask: aimId => client.sendCasMarkRequest(sync.task, aimId),
    }
  }

  /** In a session a pilot's damage reports go to everybody. */
  private casReportTeam(sync: CasSync, client: MultiplayerClient): CasBdaTeam {
    return {
      callsign: () => this.localDisplayName(),
      onReport: ({ effect, destroyed, correction }) => {
        if (effect) client.sendCasReport({ task: sync.task, effect, destroyed, ...(correction && { correction }) })
      },
    }
  }

  /** What the JTAC tells the team of the others' passes and near misses. */
  private hearCasTeam(client: MultiplayerClient): void {
    if (client.consumeCasCheckFire()) this.casBda?.teamNearMiss()
    for (const report of client.consumeCasReports()) {
      const task = this.scenario.cas!.tasks[report.task]
      if (task) this.casBda?.heardFromTeam(teamReport(task, this.displayNameFor(report.playerId) ?? report.playerId, report))
    }
  }

  private briefApproach(): BriefApproach {
    const [north, east] = this.player.state.positionNED
    return { north, east, airborne: !this.startedOnRunway || this.hasBeenAirborne }
  }

  private loadSteerpoints(): void {
    if (!this.taskingNav) return
    this.nav.route = [...this.taskingPoints]
  }

  /** Each frame: hide the card when something covers it, and mark the active steerpoint. */
  private showTasking(pilotOut: boolean): void {
    this.kneeboard?.setSuppressed(pilotOut || !!this.pauseMenu || !this.desk.root.hidden)
    const next = this.nav.route[0]
    this.hud.setSteerpoint(next && this.taskingPoints.includes(next)
      ? { north: next.north, east: next.east, label: next.name } : null)
  }

  /**
   * The tasking is over: silence the brief and take its cues off every view.
   * `replacing`: the next one follows at once, so the pod and the frame are left.
   */
  private endTasking(replacing = false): void {
    this.briefing?.stop()
    this.casMarks?.dispose()
    this.casMarks = null
    this.casBda?.silence()
    this.attackAssessor?.silence()
    if (!this.taskingNav) return
    this.taskingNav = null
    if (this.player) {
      this.player.podCueNED = null
      if (!replacing) this.player.targetingPod?.loadCode(null)
    }
    unloadSteerpoints(this.nav, this.taskingPoints)
    this.taskingPoints = []
    this.desk.setTasking(null)
    this.kneeboard?.dispose()
    this.kneeboard = null
    this.hud.setSteerpoint(null)
    this.hud.setPracticeLines([])
    this.practiceClockSec = 0
    // The debrief freezes the last frame behind it; redraw it without the cues.
    if (!replacing) this.hud.render(this.sceneManager.camera, this.cameraManager.getMode())
  }

  /**
   * Where this pilot sits in the session's line-up, or null outside a live
   * session. Recomputed at each spawn so teams and arrivals are current.
   */
  private multiplayerSpawnInput(): MultiplayerSpawnInput | null {
    const kind = this.scenario.multiplayer
    if (!this.isMultiplayerLive() || !this.localNetworkId || kind === 'none') return null
    const mp = this.multiplayer!
    const team = mp.getProfile().team ?? DEFAULT_TEAM
    const freeForAll = this.isFreeForAll()
    // Versus: a line per side. Co-op and free-for-all: one line-up for everyone.
    const sharing = mp.getRemoteSnapshots()
      .filter(s => kind === 'coop' || freeForAll || (s.profile.team ?? DEFAULT_TEAM) === team)
      .map(s => s.playerId)
    const spawn = this.scenario.playerSpawn
    return {
      kind,
      freeForAll,
      team,
      slot: spawnSlot(this.localNetworkId, sharing),
      scenarioPositionNED: spawn.positionNED ?? [0, 0, -5000],
      scenarioVelocityNED: spawn.velocityNED ?? [250, 0, 0],
      maxSpeedMS: this.player.spec.airStartSpeedMS,
    }
  }

  /**
   * Every pilot for themselves. Only a versus scenario can be one: co-op is a
   * side against the AI by definition.
   */
  private isFreeForAll(): boolean {
    return this.scenario.multiplayer === 'versus' &&
      this.multiplayer?.getMatchConfig().mode === 'FFA'
  }

  /** Everyone gets their own spot on the ship; jets already there keep theirs. */
  private spawnOnDeck(slot: number): void {
    applyPlayerSpawn(this.player, this.scenario, false, freeDeckSpot(slot, this.remoteJets(), noseGearM(this.player.spec.id)))
  }

  /** Likewise on the runway. */
  private spawnOnRunway(slot: number): void {
    applyRunwaySpawn(this.player, freeRunwayPlace(slot, this.remoteJets()))
  }

  /** A co-op mission: with the team, on the leg it is flying. */
  private spawnForMission(input: MultiplayerSpawnInput, first: boolean): void {
    const leg = this.multiplayer!.getMatchState().mission?.leg ?? 0
    if (leg === 0 && this.scenario.playerSpawn.onRunway) {
      this.spawnOnRunway(input.slot)
      return
    }
    if (leg === 0 && this.scenario.playerSpawn.inShelter) {
      applyShelterSpawn(this.player, freeParkingSpot(input.slot, this.player.spec.mass.wingspanM, this.remoteJets()))
      return
    }
    if (leg === 0 && first) {
      this.applySpawnPose(initialSpawn(input))
      return
    }
    // A runway mission has set the jet up for takeoff by now.
    Object.assign(this.player.state, { onGround: false, gearDown: false, gearPosition: 0, flaps: 0 })
    this.hasBeenAirborne = true
    this.applySpawnPose(legStart(
      this.scenario, leg, input.slot, Math.min(230, input.maxSpeedMS ?? 230), this.unknownAircraft()?.state.positionNED))
  }

  /** Where the other pilots' jets are. */
  private remoteJets(): Vec3[] {
    return this.multiplayer!.getRemoteSnapshots().flatMap(r => r.state && !r.state.ejected ? [r.state.positionNED] : [])
  }

  private applySpawnPose(pose: SpawnPose): void {
    const st = this.player.state
    const [n, e, d] = pose.positionNED
    const [vn, ve, vd] = pose.velocityNED
    const q = pose.attitudeQuat
    st.positionNED = [n, e, d]
    st.velocityNED = [vn, ve, vd]
    st.attitudeQuat = [q[0], q[1], q[2], q[3]]
    st.sv = [n, e, d, vn, ve, vd, q[0], q[1], q[2], q[3], 0, 0, 0]
  }

  /** Pass on to the session what this machine's weapons did to other pilots. */
  private wireHitReports(): void {
    // The simulator is the only client that knows an AI or a ground unit connected:
    // remote players are invincible locally, so the victim has to be told.
    this.entityManager.onAIHitRemotePlayer = (sourceId, targetId, zone, severity, weapon, extraHits) => {
      if (!this.isSimulator()) return
      this.combatBatcher.add({ sourceId, targetId, zone, severity, weapon }, extraHits)
    }
    this.combatEvents.on('HIT', e => {
      this.replicateLocalHit(e)
      // Fire from the defences on this machine. A weapon never strikes a jet
      // already destroyed, so a jet that is lost now was lost to this hit.
      if (e.targetId === this.player.entityId && (e.weaponClass === 'AAA' || e.weaponClass === 'SAM')) {
        this.noteDamage(e.shooterId, e.weaponClass, false)
      }
    })
    this.combatEvents.on('RELEASE', e => this.reportWeaponFx(e))
    this.combatEvents.on('IMPACT', e => this.reportWeaponFx(e))
  }

  /** The local pilot's bombs and rockets, for the others to see. */
  private reportWeaponFx(e: Extract<CombatEvent, { kind: 'RELEASE' | 'IMPACT' }>): void {
    if (e.shooterId !== LOCAL_PLAYER_SOURCE_ID || !this.isMultiplayerLive()) return
    const { bombs, rockets } = this.player
    this.weaponFxBatcher.add(e, e.weaponClass === 'BOMB' ? bombs.getBombs() : rockets.getRockets())
  }

  /** Remember what hurt the jet, for the death report. `wasLost`: it was destroyed before this hit. */
  private noteDamage(sourceId: string, weapon: AirHit['weapon'], wasLost: boolean): void {
    if (weapon === 'AAA' || weapon === 'SAM') {
      if (!wasLost && isAirframeLost(this.player.damage)) this.shotDownByGround = true
      return
    }
    this.lastDamageSourceId = sourceId
    this.lastDamageAtMs = performance.now()
  }

  /**
   * Who to credit for the local player's death, or null for ground fire,
   * terrain, a stall or a voluntary eject. The server re-validates that the id is a live peer.
   */
  private resolveKillerId(): string | null {
    if (this.shotDownByGround || !this.lastDamageSourceId) return null
    const ageMs = performance.now() - this.lastDamageAtMs
    const d = this.player.damage
    const crippled = d.wingLeftLost || d.wingRightLost || d.tailLost || (d.engineFailed && this.player.state.fuelKg > 0)
    const windowMs = crippled ? FlightSession.CRIPPLED_KILL_CREDIT_WINDOW_MS : FlightSession.KILL_CREDIT_WINDOW_MS
    if (ageMs > windowMs) return null
    return this.lastDamageSourceId
  }

  /**
   * True when this client runs the battlefield: AI, ground units and air
   * defences. The server names one flying player and refuses the rest.
   */
  private isSimulator(): boolean {
    return this.isMultiplayerLive() && this.multiplayer!.isSimulator()
  }

  /** The role can arrive mid-flight: drop the copies of the last owner's AI and speak for the field. */
  private takeOverBattlefield(handover: boolean): void {
    for (const id of this.trackedAIIds) this.entityManager.removeRemotePlayer(id)
    this.trackedAIIds.clear()
    this.reportedAIDeaths.clear()
    this.aiLastDamageBy.clear()
    this.manifestSentFor = null
    // The first wave of a new owner comes after the usual breather.
    this.coopWaveTimerSec = FlightSession.COOP_WAVE_DELAY_SEC
    // Nobody is hit by what was fired before the change, and gets a moment before more is.
    if (handover && this.multiplayer?.getMatchState().phase === 'LIVE') {
      this.entityManager.airDefence.clearInFlight()
      this.entityManager.airDefence.holdFire(HANDOVER_HOLD_FIRE_SEC)
    }

    const origin = this.openingOrigin
    this.openingOrigin = null
    // A battlefield taken from another pilot has already opened.
    if (handover || !origin) return
    const { enemies } = spawnScenario(this.scenario, this.entityManager, this.player, {
      multiplayer: true, aiOnly: true, wingmenOnly: this.isSharedMission(), origin,
    })
    this.missionTracker?.recordOpeningEnemies(enemies)
  }

  /** The role has passed to another pilot, whose AI is the only set from now on. */
  private giveUpBattlefield(): void {
    this.simEpochHeld = null
    this.entityManager.removeSimulatedAI()
    this.entityManager.airDefence.clearInFlight()
    this.groundFireSent = false
  }

  /** True only when a LAN session was requested *and* the socket is up. */
  private isMultiplayerLive(): boolean {
    return (
      this.multiplayerConfig.mode !== 'single' &&
      this.multiplayer !== null &&
      this.multiplayer.isConnected()
    )
  }

  /**
   * Returns null on success, or a player-readable reason the session could not
   * be reached.
   *
   * It used to swallow every failure into a `console.warn` and continue, so a
   * player whose host had gone away launched into an empty sky with no way to
   * tell that from "nobody else has taken off yet".
   */
  private async initMultiplayer(): Promise<string | null> {
    if (this.multiplayerConfig.mode === 'single') return null
    try {
      if (this.multiplayer && this.multiplayer.isConnected()) {
        this.localNetworkId = this.multiplayer.getLocalPlayerId()
        this.watchForDisconnect()
        return null
      }
      if (this.multiplayerConfig.mode === 'host') {
        const bridge = window.fsim?.multiplayer
        if (!bridge) throw new Error('The desktop bridge is not loaded, so a session cannot be hosted.')
        await bridge.startHost(this.multiplayerConfig.port)
      }
      const connectHost = this.multiplayerConfig.mode === 'host' ? '127.0.0.1' : this.multiplayerConfig.host
      this.multiplayer = new MultiplayerClient({ aircraftId: this.player.spec.id })
      await this.multiplayer.connect({
        mode: this.multiplayerConfig.mode,
        host: connectHost,
        port: this.multiplayerConfig.port,
      })
      this.localNetworkId = this.multiplayer.getLocalPlayerId()
      this.watchForDisconnect()
      return null
    } catch (err) {
      this.multiplayer?.disconnect()
      this.multiplayer = null
      this.localNetworkId = null
      return err instanceof Error ? err.message : 'Could not reach the session.'
    }
  }

  /**
   * End the sortie when the session goes away, rather than leaving the player
   * flying against remote aircraft that have quietly stopped updating.
   *
   * Returning to the lobby preserves the in-memory resume ticket. A pilot
   * can rejoin the same live session for 60 seconds after a network drop.
   */
  private watchForDisconnect(): void {
    this.unsubscribeDisconnect?.()
    this.unsubscribeDisconnect = this.multiplayer?.onDisconnected(info => {
      this.unsubscribeDisconnect?.()
      this.unsubscribeDisconnect = null
      this.entityManager.remoteGroundFire.clear()
      if (info.hostEnded) this.endWithoutHost()
      else this.onMultiplayerFailed?.(info.message)
    }) ?? null
  }

  /**
   * The host has quit, and the server with him (D-16). The debrief is made here,
   * from this flight alone. A match that was over keeps its result: its board
   * stays up, and a CAS team reads the outcome it was waiting to have graded.
   */
  private endWithoutHost(): void {
    // The end of the match may have come since the last step.
    const ended = this.multiplayer?.consumeMatchEnd()
    if (ended) this.takeMatchEnd(ended)
    this.endRespawnWait()
    if (this.completionTimer !== null) clearTimeout(this.completionTimer)
    this.completionTimer = null
    // Behind the board the flight goes on, and must not reach a verdict of its own.
    this.completionScheduled = true
    this.player.weaponsSafe = true
    const sessionNotice = HOST_ENDED_REASON
    if (this.matchEndScreen) this.matchEndScreen.sessionGone(sessionNotice)
    else if (this.casEnd) this.finishMission(this.casEnd.outcome, false, { sessionNotice })
    else this.finishMission('aborted', false, { incomplete: true, sessionNotice })
  }

  // Solo waits for an explicit Resume. Multiplayer stays live hands-off,
  // including simulator AI. Only one of the timer and RAF may advance the world.
  private onVisibility(): void {
    if (this.disposed) return
    if (this.multiplayerConfig.mode === 'single') {
      if (document.hidden && !this.paused && !this.completionScheduled) this.togglePause()
      return
    }
    const away = document.hidden || !document.hasFocus()
    if (away === (this.awayTimer !== null)) return
    if (away) this.exitPodControl()
    this.inputManager.releaseAllKeys()
    this.audioManager.setPaused(away)
    if (away) {
      this.awayTimer = setInterval(() => {
        if (this.disposed || this.awayTimer === null) return
        this.advance(performance.now())
        // An unfocused window can still be visible on a second monitor.
        if (!document.hidden && !this.disposed) this.drawFrame()
      }, 1000 / 30)
    } else {
      this.stopAwayTimer()
      this.multiplayer?.refreshNextState()
    }
  }

  private stopAwayTimer(): void {
    if (this.awayTimer !== null) clearInterval(this.awayTimer)
    this.awayTimer = null
  }

  private loop(timestamp: number): void {
    if (this.disposed) return
    this.rafId = requestAnimationFrame(this.loop)
    if (this.awayTimer !== null) return

    // Poll the controller once per frame — even while paused, so the Menu button
    // can resume and the View button can still swap cameras.
    this.inputManager.beginFrame()
    const nav = this.inputManager.getFrameActions()
    if (nav.cameraToggle) this.cameraManager.toggleMode()
    if (nav.pauseToggle && !this.completionScheduled) this.togglePause()

    // Single-player pause: freeze the fixed-step sim but keep painting the frozen
    // frame so the scene stays visible behind the DOM overlay.
    if (this.paused) {
      this.lastTime = timestamp
      // The part-step already owed is kept: dropping it would jerk the picture back.
      this.drawFrame()
      return
    }

    this.advance(timestamp)
    if (!this.disposed) this.drawFrame()
  }

  /** Every visible render path can produce the first frame, including pause and blur. */
  private drawFrame(): void {
    if (!this.firstFrameDrawn) this.warmupShaders()
    this.render()
    if (!this.firstFrameDrawn && !this.disposed) {
      this.firstFrameDrawn = true
      this.onFirstFrame?.()
    }
  }

  /** Compile what the fight will need while the loading screen still covers it. */
  private warmupShaders(): void {
    const { renderer, scene, camera } = this.sceneManager
    const peers = this.multiplayer?.getRemoteSnapshots().map(s => s.profile.aircraftId) ?? []
    warmupSceneShaders(renderer, scene, camera, [
      ...missionModels(missionAircraftIds(this.scenario, this.player.spec.id, peers), missionGroundIds(this.scenario)),
      missileWarmupModels(...this.player.missiles.getWarmupMaterials()),
      unclippedCopy(this.player.mesh),
      ...getAircraftExplosions(scene).warmupMeshes(),
    ])
  }

  private advance(timestamp: number): void {
    // A queued animation timestamp can precede the final background tick.
    if (timestamp <= this.lastTime) return
    const dt = snapToSteps(Math.min((timestamp - this.lastTime) / 1000, 0.1))
    this.frameDt = dt
    this.lastTime = timestamp
    this.accumulator += dt * this.desk.rate

    while (!this.disposed && this.accumulator >= FIXED_DT) {
      // Only the frame's last step is drawn from.
      if (this.accumulator - FIXED_DT < FIXED_DT) {
        this.poses.record(v => this.visitMovers(v))
        Object.assign(this.previousHead, this.feedback.head)
      }
      this.tick(FIXED_DT)
      this.recordShots()
      this.accumulator -= FIXED_DT
    }
  }

  /**
   * One fixed simulation step. The per-tick work runs in this order, and
   * FlightSession.tickOrder.test.ts pins it; each step is marked `// [n]` in
   * the body below.
   *
   *  [1]  Input, switches and wingman commands (plus throttle cue, view aids).
   *  [2]  stepExplosionPool / stepAircraftExplosions: the only place the
   *       shared explosion pools are stepped, once per tick, never inside a
   *       weapon system's own update().
   *  [3]  player.update, then jettisoned stores, pilot-out, practice and
   *       autothrottle.
   *  [4]  syncMultiplayer.
   *  [5]  entityManager.update (AI, their weapons, ground units, credit).
   *  [5b] Insertion point: AirDefence.tick (Track 2, Phase 7).
   *  [6]  CasMarks.update: the CAS JTAC's run watch, mark flight and smoke.
   *  [7]  AWACS picture, inbound-missile RWR and CMDS notifications, sortie
   *       incoming count.
   *  [8]  The JTAC: BriefSequencer.tick, CasBda.update, then CasMarks.transmit.
   *       They run after [5]-[7] so they consume this tick's CombatEvents.
   *  [9]  audioManager.update and the SHOOT cue.
   *  [10] Mission tracking and end: sampleFlightState, updateCoopWaves,
   *       updateMissionEnd, updateGroundService.
   *
   * New session systems go in at their named point; do not reorder the steps.
   */
  private tick(dt: number): void {
    if (this.leaveOtherMission()) return
    // [1] Input, switches and wingman commands.
    this.simTimeSec += dt
    setAirTime(this.isMultiplayerLive() ? this.multiplayer!.matchSeconds() : this.simTimeSec)
    const controls = Object.assign(this.inputManager.getControls(dt), this.switches)
    if (!this.player.enginesStarted) {
      controls.throttle = 0
      controls.brakeHeld = true
    }
    const previous = this.previousThrottle
    const lever = controls.throttle
    const military = this.player.spec.engine.afterburnerThrottleMin
    if (previous !== null && previous !== lever && this.player.enginesStarted && !this.player.state.ejected) {
      let cue = ''
      if (lever === 0) cue = 'IDLE'
      else if (lever === 1) cue = 'MAX'
      else if ((previous < military && lever >= military) || (previous > military && lever <= military)) cue = 'MIL POWER'
      if (cue) {
        this.hud.showCaption('THROTTLE ' + cue, 0)
        this.audioManager.playThrottleClick()
      }
    }
    this.previousThrottle = lever
    // The radar-mode key in a jet with no radar does nothing but say so. The key
    // arrives as a one-frame edge, so holding it reports once and each fresh press reports again.
    if (controls.radarAirGroundToggle && !hasOnboardRadar(this.player.spec)) {
      controls.radarAirGroundToggle = false
      this.hud.showCaption(NO_RADAR_KEY_MESSAGE, 1)
    }
    delete this.switches.toggleGear
    delete this.switches.cycleFlaps
    delete this.switches.speedBrakeToggle
    delete this.switches.parkingBrakeToggle
    delete this.switches.tailhookToggle
    delete this.switches.catapultAction
    // Wingman radio commands — issued before update so the wingman responds this tick.
    if (controls.wingmanEngage) this.entityManager.commandWingmen('ENGAGE')
    if (controls.wingmanCover)  this.entityManager.commandWingmen('COVER')
    if (controls.wingmanRTB)    this.entityManager.commandWingmen('RTB')
    if (controls.wingmanRejoin) this.entityManager.commandWingmen('REJOIN')
    if (controls.sayAgain) this.briefing?.sayAgain()
    if (controls.kneeboardToggle) this.kneeboard?.toggle()
    // View aids. The target itself is resolved in render(), where the camera runs.
    this.updateAimingControls(controls)
    // [2] Explosion pools.
    // Explosion particle pool is shared per-scene across every MissileSystem/BombSystem
    // (player, AI, SAMs, debug) — step it exactly once per tick here, not inside each
    // weapon system's own update().
    stepExplosionPool(this.sceneManager.scene, dt)
    stepAircraftExplosions(this.sceneManager.scene, dt)
    // [3] Player aircraft.
    this.player.autopilot.navTarget = this.nav.route[0] ?? null
    this.player.deckInUse = this.isMultiplayerLive() ? deckInUse(this.entityManager.getRemotePlayers()) : null
    this.player.update(dt, controls, this.entityManager.getHostiles(), this.localNetworkId ?? undefined, this.entityManager.getGroundTargets())
    this.player.stepJettisoned(dt)
    this.syncPodControl()
    const podNote = this.player.targetingPod?.takeCaption?.()
    if (typeof podNote === 'string') this.hud.showCaption(podNote, 1)
    this.updatePilotOut(dt)
    this.updatePractice(dt, controls)
    // Autothrottle drives the lever, so it is where the pilot finds it on disconnect.
    if (this.player.autopilot.spdActive) this.inputManager.setThrottle(this.player.state.throttle)
    // [4] Multiplayer sync.
    this.syncMultiplayer(dt)
    if (this.disposed) return
    // [5] Entities: AI aircraft, their weapons, ground units and kill credit.
    this.entityManager.update(dt, this.player)
    // [5b] Insertion point: AirDefence.tick (Track 2, Phase 7).
    // [6] The CAS JTAC's mark (Track 2).
    this.casMarks?.update(dt, this.casJet(), this.entityManager.getGroundTargets(),
      this.briefing?.delivered.some(line => line.number === 7) === true)
    // [7] Awareness: AWACS picture, RWR and CMDS threat notifications.
    // AWACS builds the whole picture and colours it itself, so it needs both
    // sides — handing it only hostiles would erase teammates from the datalink.
    this.awacs.update(
      dt,
      this.entityManager.getAllAircraft(),
      'player',
      this.player.state.positionNED,
      this.player.spec.nation,
      this.entityManager.getLocalTeam(),
      id => this.entityManager.teamOf(id),
      this.missionTracker?.currentPhase?.weaponsHold ? this.unknownAircraft()?.entityId : null,
    )
    this.updateThreatWarnings()
    // [8] The JTAC (Track 2), after this tick's CombatEvents.
    if (!this.casEnd?.record) {
      this.attackAssessor?.tick(attackSnapshot(
        this.simTimeSec, this.player, this.entityManager.getGroundTargets(), this.casBda?.openPassId ?? null))
      if (this.casEnd) this.closeCasRecord(this.casEnd)
    }
    if (!this.casEnd) {
      if (!this.completionScheduled && !this.missionAccomplished && !this.casBda?.allTargetsDown) {
        this.briefing?.tick(dt, this.briefApproach())
      }
      this.casBda?.update(this.simTimeSec, this.casField())
      this.casMarks?.transmit()
      this.tellCasPasses()
    }
    // [9] Audio and the SHOOT cue.
    this.audioManager.update(this.player, controls, this.entityManager.getHostiles(),
      [...this.entityManager.getAllAircraft(), ...this.entityManager.getWingmen()])
    const radarShootCueActive = this.hud.isRadarShootCueActive()
    if (radarShootCueActive && !this.wasRadarShootCueActive) {
      this.audioManager.play('SHOOT')
    }
    this.wasRadarShootCueActive = radarShootCueActive

    // G-LOC physiology (oxygen debt / AGSM / incapacitation) is advanced inside
    // PlayerAircraft.update() so it can gate the pilot's control inputs.

    // [10] Mission tracking and end.
    this.sampleFlightState()
    this.updateCoopWaves(dt)
    this.updateMissionEnd(dt)
    this.updateGroundService(dt)
  }

  /** The missiles coming at the pilot: HUD, RWR, countermeasure program and radio. */
  private updateThreatWarnings(): void {
    const targetIds = this.localNetworkId ? ['player', this.localNetworkId] : ['player']
    const inboundMissiles = this.entityManager.getInboundMissiles(targetIds)
    this.hud.setInboundPicture(inboundMissiles)
    this.missileInbound = inboundMissiles.length > 0
    if (this.pendingDamageSound && !inboundMissiles.length) {
      this.audioManager.play('HIT')
      this.pendingDamageSound = false
    }
    this.player.rwr.addMissileThreats(inboundMissiles, this.player.state)
    // MWS picture for SEMI-mode countermeasures; acted on next tick.
    this.player.cmdsProgrammer.notifyThreats(
      inboundMissiles.map(m => ({
        id: m.id,
        positionNED: m.positionNED,
        guidance: m.spec?.category === 'IR_MISSILE' ? 'IR' as const
          : m.spec?.category === 'ARH_MISSILE' ? 'RADAR' as const
          : undefined,
      })),
      this.player.state.positionNED,
    )
    if (inboundMissiles.some(m => !this.seenInboundMissileIds.has(m.id))) {
      void this.warnOfMissile()
    }
    for (const m of inboundMissiles) {
      if (!this.seenInboundMissileIds.has(m.id)) {
        this.seenInboundMissileIds.add(m.id)
        this.sortieStats.onIncomingMissile()
      }
    }
  }

  /**
   * Co-op: once the last bandit is down, send another wave after a breather.
   * Without it a co-op session ran out of things to do minutes into a twelve
   * minute match. Simulator only — it owns the AI, and the wave replicates.
   */
  private updateCoopWaves(dt: number): void {
    if (this.scenario.multiplayer !== 'coop' || this.scenario.enemies.length === 0 || this.isSharedMission()) return
    if (!this.isSimulator()) return
    if (this.entityManager.getEnemyCount() > 0) {
      this.coopWaveTimerSec = FlightSession.COOP_WAVE_DELAY_SEC
      return
    }
    this.coopWaveTimerSec -= dt
    if (this.coopWaveTimerSec > 0) return
    this.coopWaveTimerSec = FlightSession.COOP_WAVE_DELAY_SEC
    spawnEnemies(this.scenario, this.entityManager, this.player.state.positionNED, this.player.state.velocityNED)
  }

  /** Per-tick sortie telemetry + takeoff/landing progress. */
  private sampleFlightState(): void {
    const s = this.player.state
    // After a pull of the handle the jet flies on empty: nothing it does is the pilot's.
    if (s.ejected) return
    const elapsed = this.simTimeSec
    const aglM = getAGLM(s.positionNED)

    this.sortieStats.onTick(
      { gCurrent: s.gCurrent, mach: s.mach, iasKts: s.iasKts },
      aglM,
      elapsed,
      this.entityManager.killCount + this.entityManager.playerGroundKillCount,
    )

    if (!s.onGround && aglM > 30) this.hasBeenAirborne = this.flownThisLeg = true

    this.landedSafely = overDeck(s.positionNED[0], s.positionNED[1]) ? safeTrap(s) : safeLanding(s, this.landingRecord.last)
  }

  private updateGroundService(dt: number): void {
    const service = this.groundService
    if (!service) return
    const s = this.player.state
    const caption = service.update(dt, {
      jet: s, aglM: getAGLM(s.positionNED), safe: this.landedSafely, touchdown: this.landingRecord.last,
      // Closed while a mission is being decided, a CAS win's last report included, and open again after Continue Flying.
      open: !this.completionScheduled && !this.missionAbortRequested && !this.respawning && !this.matchEndScreen &&
        (!this.casWon || this.missionAccomplished),
    })
    if (caption) this.hud.showCaption(caption, 1)
  }

  /** What the whole sortie used, for the debrief. */
  private expended(): Expended {
    return this.groundService?.expended() ?? { gunRoundsFired: 0, flaresUsed: 0, chaffUsed: 0 }
  }

  private updateMissionEnd(dt: number): void {
    if (this.completionScheduled) return
    // The others fly on while this pilot is down, so his world keeps up with them.
    const sharedMission = this.isSharedMission()
    if (sharedMission) this.updateSharedMission()
    this.updateUnknown(dt)
    this.updateCasTeam()
    if (this.respawning) return

    const elapsed = this.simTimeSec
    const playerKilled = this.player.state.ejected && !this.player.voluntaryEject
    const playerEjected = this.player.state.ejected && this.player.voluntaryEject

    if (this.missionAbortRequested) {
      // Leaving during the last damage report does not undo the win; a friendly death or a lost jet does.
      const won = playerKilled ? 'killed' : playerEjected ? 'ejected' : 'success'
      this.scheduleMissionEnd(
        this.missionTracker?.friendlyLost ? 'failure' : this.casWon ? won : 'aborted', 0.5)
      return
    }

    if (sharedMission) {
      this.hud.setMissionStatus(this.missionStatusForHud())
    } else if (this.missionTracker && !this.missionAccomplished) {
      const evaluation = this.missionTracker.evaluate({
        elapsedSec: elapsed,
        enemyKills: this.entityManager.enemiesDestroyed,
        groundKills: this.entityManager.groundKillCount,
        enemiesRemaining: this.entityManager.getEnemyCount(),
        groundRemaining: this.entityManager.getGroundTargetCount(),
        playerEjected,
        playerKilled,
        startedOnRunway: this.startedOnRunway,
        hasBeenAirborne: this.hasBeenAirborne,
        landedSafely: this.landedSafely,
        playerPositionNED: this.player.state.positionNED,
        contactMet: this.contactMet,
        nextTaskReady: !!this.casBda && !!this.casRetask?.due(elapsed, this.casBda),
      })

      if (evaluation.phaseToStart !== null) this.beginPhase(evaluation.phaseToStart)
      this.hud.setMissionStatus(this.missionStatusForHud())

      // In a session the match ends the sortie, for everyone at once. A
      // scenario's own verdict is reached on one machine only — the simulator is
      // the only one that counts AI kills — and acting on it sent that pilot to the
      // debrief and took every bandit with it, while the others flew on alone.
      // A CAS team wins and loses together (D-09): see finishCasMatch.
      const sessionOwnsEnd = this.isMultiplayerLive()
      if (evaluation.outcome === 'success' && !sessionOwnsEnd) {
        if (!this.casBda) {
          this.scheduleMissionEnd('success', 2)
          return
        }
        // A CAS win is latched now and shown after its report; a loss can still overtake it.
        this.casWon = true
        if (this.casBda.readyToEnd) this.scheduleMissionEnd('success', 0)
        return
      }
      if (evaluation.outcome === 'success' && this.scenario.playerSpawn.onCarrier && !this.carrierQualified) {
        this.carrierQualified = true
        this.hud.notifyPhase('CARRIER QUALIFIED', 'Raise the hook, taxi clear and launch again, or leave from the pause menu.')
      }
      if (evaluation.outcome === 'failure' && !sessionOwnsEnd) {
        this.casBda?.lose(true)
        this.scheduleMissionEnd('failure', 2)
        return
      }
      if (evaluation.outcome === 'killed' || evaluation.outcome === 'ejected') {
        this.casBda?.lose()
        this.handlePlayerDown(evaluation.outcome)
        return
      }
    }

    // Unconditional fallback. This used to be the `else` of the branch above,
    // but startInternal always constructs a tracker, so the branch was dead —
    // and a scenario with no lose conditions (Free Flight) returns outcome null
    // forever. Dying there left the player sitting in the wreck with no debrief
    // and no way out except the pause menu's abort, if they thought to look.
    if (this.player.state.ejected) {
      this.handlePlayerDown(playerKilled ? 'killed' : 'ejected')
    }
  }

  /** A mission everyone in the session flies together, kept by the server. */
  private isSharedMission(): boolean {
    return this.isMultiplayerLive() && scenarioRules(this.scenario.id).kind === 'MISSION'
  }

  private sharedProgress(): MissionProgress | undefined {
    return this.isSharedMission() ? this.multiplayer!.getMatchState().mission : undefined
  }

  /** Bring this game to the server's leg, and tell the server what only this pilot can. */
  private updateSharedMission(): void {
    const tracker = this.missionTracker
    const { mission, phase, startedAtMs } = this.multiplayer!.getMatchState()
    if (!tracker || !mission) return
    tracker.setShared(mission.leg, mission.done)
    if (phase !== 'LIVE') return

    const newMatch = this.sharedMatch !== startedAtMs
    if (newMatch) {
      this.sharedMatch = startedAtMs
      this.sharedLeg = 0
      this.objectivesReported.clear()
    }
    const newLeg = this.sharedLeg < mission.leg
    // Every leg in between as well: its units stand there as wrecks. The first is there from the start.
    while (this.sharedLeg < mission.leg) {
      spawnPhase(this.scenario.phases![++this.sharedLeg]!, this.entityManager, this.player, this.scenario.id, {
        multiplayerScenario: this.scenario, suppressAI: true,
      })
    }
    if (newMatch || newLeg) {
      this.flownThisLeg = !this.player.state.onGround
      this.announcePhase()
    }
    if (this.isSimulator()) this.spawnLegBandits(mission, startedAtMs)
    if (!this.respawning && !this.player.state.ejected) this.reportObjectives(mission, startedAtMs)
  }

  /** The unknown aircraft of the mission, whoever flies it, or null while there is none. */
  private unknownAircraft(): Aircraft | null {
    if (!this.scenario.phases?.some(p => p.unknown)) return null
    return this.entityManager.getSimulatedAI()[0] ??
      this.entityManager.getRemotePlayers().find(r =>
        // Until it is first drawn, a mirrored jet stands at the base.
        this.trackedAIIds.has(r.entityId) && r.state.positionNED[2] !== 0) ?? null
  }

  /** The unknown aircraft's leg: who may fire, what it does, and this pilot's attempts at contact. */
  private updateUnknown(dt: number): void {
    const tracker = this.missionTracker
    const phase = tracker?.currentPhase
    if (!tracker || !phase || !this.scenario.phases?.some(p => p.unknown)) return
    const match = this.isMultiplayerLive() ? this.multiplayer!.getMatchState() : null
    if (match && match.phase !== 'LIVE') return
    if (phase.weaponsHold || this.weaponsHeld) {
      this.weaponsHeld = this.player.weaponsSafe = phase.weaponsHold === true
    }
    if (!match) this.flyUnknown(tracker, phase, phase.id)
    else if (this.isSimulator()) {
      this.flyUnknown(tracker, phase, `${match.startedAtMs}:${phase.id}:${this.multiplayer!.getSimEpoch()}`)
    }

    const unknown = this.unknownAircraft()
    if (match && !this.isSimulator() && unknown) {
      // Should this game have to fly it on, it is from here.
      const { positionNED, velocityNED } = unknown.state
      this.unknownPose = { positionNED: [...positionNED], velocityNED: [...velocityNED] }
    }
    const step = phase.objectives.find(o => isContactType(o.type) && !tracker.isLatched(o.id)) ?? null
    const { state } = this.player
    const met = this.contactSteps.update(step, {
      dt, rollDeg: state.rollDeg, flares: this.player.cmds.flareCount,
      rangeM: unknown && !state.ejected && !this.respawning
        ? v3dist(state.positionNED, unknown.state.positionNED) : Infinity,
    })
    this.contactMet = met ? step!.id : null
  }

  /** This game runs the AI: there is one unknown in the air for as long as the mission needs it. */
  private flyUnknown(tracker: MissionTracker, phase: MissionPhase, leg: string): void {
    const mine = this.entityManager.getSimulatedAI()[0]
    if (!phase.unknown) {
      // Left over from the match before this one.
      if (mine && tracker.currentPhaseIndex === 0) this.entityManager.removeSimulatedAI()
      this.unknownPose = null
      return
    }
    const next = this.scenario.phases![tracker.currentPhaseIndex + 1]
    const runs = phase.unknown === 'RUN' ||
      (next?.unknown === 'RUN' && phase.objectives.every(o => tracker.isLatched(o.id)))
    const behavior = runs ? 'UNKNOWN_RUN' : 'UNKNOWN_LOITER'
    const cleared = !phase.weaponsHold
    if (mine) mine.behavior = behavior
    // Lost before anyone may fire, it is replaced. After that it is gone for good.
    else if (!cleared || (this.unknownFlownFor !== leg && !phase.objectives.every(o => tracker.isLatched(o.id)))) {
      const { positionNED, velocityNED } = this.unknownPose ?? loopPose([0, 0])
      this.entityManager.spawnEnemy(SU27, [], behavior, positionNED, velocityNED)
    }
    this.unknownPose = null
    if (cleared) this.unknownFlownFor = leg
  }

  /** Bring this game to the team's tasking: its units at once, its brief after this pilot's own last report. */
  private updateCasTeam(): void {
    if (!this.casSync || !this.isMultiplayerLive()) return
    const match = this.multiplayer!.getMatchState()
    const { spawn, begin } = this.casSync.update(match, this.readyForTasking())
    for (const index of spawn) {
      spawnPhase(this.scenario.phases![index]!, this.entityManager, this.player, this.scenario.id, {
        multiplayerScenario: this.scenario, suppressAI: true,
      })
    }
    if (match.mission) this.missionTracker?.setShared(this.casSync.task, match.mission.done)
    if (begin === null) return
    this.announcePhase()
    this.startBriefing(this.scenario.cas!.tasks[begin], true)
  }

  /**
   * Back in the air (D-11), on the tasking the team has open. One that changed
   * while he was out is news to him, and is read. The one he was flying is not
   * read again, unless he was lost before he heard any of it, and goes on: its
   * cues are still up, and what is waiting to be said to him stays.
   */
  private rejoinCasTeam(sync: CasSync, slot: number): void {
    const last = sync.task
    this.updateCasTeam()
    const { tasks, starts } = this.scenario.cas!
    const task = tasks[sync.task]!
    this.hasBeenAirborne = true
    this.applySpawnPose(casRespawn({
      task, earlierTasks: tasks.slice(0, sync.task), slot,
      airStart: starts.air, specSpeedMS: this.player.spec.airStartSpeedMS ?? Infinity,
    }))
    if (sync.task !== last) return
    // This is his arrival at the IP, however far short of it the air defences keep him.
    if (this.briefUnheard) this.briefing?.hold(task.brief, { ...task.brief.ip, airborne: true })
    else this.briefing?.takeAsRead(task.brief)
    this.loadSteerpoints()
    this.casMarks?.dispose()
    this.casMarks = this.marksFor(task, true)
    this.casBda?.resume()
    this.attackAssessor?.resume()
  }

  private readyForTasking(): boolean {
    if (this.respawning || this.player.state.ejected) return false
    // The last one went down with his jet: there is no report to wait for.
    if (!this.briefing?.brief) return true
    return !!this.casBda && !!this.casRetask?.due(this.simTimeSec, this.casBda)
  }

  /** The bandits of the leg that are still to be beaten, once for each turn as owner of the battlefield. */
  private spawnLegBandits({ leg, bandits, airKills }: MissionProgress, startedAtMs: number): void {
    const key = `${startedAtMs}:${leg}:${this.multiplayer!.getSimEpoch()}`
    if (key === this.legBanditsFor) return
    this.legBanditsFor = key
    const { id, name, message, objectives, enemies = [], anchor } = this.scenario.phases?.[leg] ??
      { ...this.scenario, message: '', anchor: undefined }
    const { positionNED, ejected } = this.player.state
    const team = ejected ? this.remoteJets() : [positionNED, ...this.remoteJets()]
    spawnPhase({
      id, name, message, objectives, ...(anchor && { anchor }), enemies: legBandits(enemies, bandits).slice(airKills),
    }, this.entityManager, this.player, this.scenario.id, {
      aiOnly: true,
      // This pilot may be rearming at base while the others fight. A world anchor takes only the height.
      origin: fightOrigin(this.scenario, leg, team),
    })
  }

  /**
   * A jet that stood at base when the leg began, to rearm, has not flown it. Counted at once it would
   * start the wait for the last landings while the others are still far out.
   */
  private landingCounts(mission: MissionProgress): boolean {
    return this.flownThisLeg || mission.landed.length > 0 || !this.multiplayer!.getRemoteSnapshots().some(({ state }) =>
      state && (state.ejected || state.structuralFailure || getAGLM(state.positionNED) > 30))
  }

  private reportObjectives(mission: MissionProgress, startedAtMs: number): void {
    const { leg } = mission
    const met = this.missionTracker!.personalObjectivesMet({
      elapsedSec: this.simTimeSec, enemyKills: 0, groundKills: 0, enemiesRemaining: 0, groundRemaining: 0,
      playerEjected: false, playerKilled: false,
      startedOnRunway: this.startedOnRunway,
      hasBeenAirborne: this.hasBeenAirborne,
      landedSafely: this.landedSafely && this.landingCounts(mission),
      contactMet: this.contactMet,
      playerPositionNED: this.player.state.positionNED,
    })
    for (const id of met) {
      const key = `${startedAtMs}:${leg}:${id}`
      if (this.objectivesReported.has(key)) continue
      this.objectivesReported.add(key)
      this.multiplayer!.sendObjectiveMet(leg, id)
    }
  }

  /** Spawn the next leg of a chained mission and hand it to the tracker. */
  private beginPhase(index: number): void {
    const tracker = this.missionTracker
    const phase = this.scenario.phases?.[index]
    if (!tracker || !phase) return
    const multiplayer = this.isMultiplayerLive()
    const counts = spawnPhase(phase, this.entityManager, this.player, this.scenario.id, {
      multiplayerScenario: multiplayer ? this.scenario : undefined,
      suppressAI: multiplayer && !this.isSimulator(),
    })
    tracker.startPhase(index, counts, {
      enemyKills: this.entityManager.enemiesDestroyed,
      groundKills: this.entityManager.groundKillCount,
    })
    this.announcePhase()
    // A CAS phase is a tasking: its brief, map, steerpoints and marks replace the last one's.
    const task = this.scenario.cas?.tasks.find(t => t.id === phase.id)
    if (task) this.startBriefing(task, true)
  }

  /** Banner + radio call for the phase now being flown. */
  private announcePhase(): void {
    const tracker = this.missionTracker
    const phase = tracker?.currentPhase
    if (!tracker || !phase) return
    // Worded for this jet at display time; the shared mission data is never edited.
    const message = phaseMessageFor(phase, this.player.spec)
    this.hud.notifyPhase(
      `PHASE ${tracker.currentPhaseIndex + 1}/${tracker.phaseCount} — ${phase.name.toUpperCase()}`,
      message,
    )
    // In a CAS mission the only voice is the JTAC's, and it must not be talked over.
    if (!this.scenario.cas) this.audioManager.speakUtterance(message, { rate: 1.0, pitch: 0.95 })
  }

  private missionStatusForHud(): MissionHudStatus | null {
    const relay = this.relayState()
    const gate = relay ? gates[relay.gate] : undefined
    if (relay && gate) {
      const through = relay.crossed.includes(this.localNetworkId ?? '')
      return {
        title: 'FORMATION RELAY',
        objectives: [{
          text: `Both pilots through gate ${relay.gate + 1} of ${gates.length}`,
          done: false, optional: false, detail: through ? 'YOU ARE THROUGH, WAIT FOR WINGMAN' : undefined,
        }],
        waypoint: { north: gate[0], east: gate[1], radiusM: gateRadius, altitudeM: relayAltitude, label: `G${relay.gate + 1}` },
      }
    }
    const tracker = this.missionTracker
    if (!tracker || tracker.activeObjectives.length === 0) return null
    const p = this.player.state.positionNED
    const unknown = tracker.currentPhase?.unknown ? this.unknownAircraft() : null
    const mission = this.sharedProgress()
    return {
      title: tracker.currentPhase
        ? `PHASE ${tracker.currentPhaseIndex + 1}/${tracker.phaseCount} ${tracker.currentPhase.name.toUpperCase()}`
        : 'OBJECTIVES',
      objectives: tracker.activeObjectives.map(o => {
        let detail = mission && killTally(o, mission)
        if (o.type === 'reach_waypoint' && o.waypoint && !tracker.isLatched(o.id)) {
          const dN = o.waypoint.north - p[0]
          const dE = o.waypoint.east - p[1]
          const brg = Math.round(((Math.atan2(dE, dN) * 180) / Math.PI + 360) % 360)
          detail = `${o.waypoint.label} ${String(brg).padStart(3, '0')}° ${(Math.hypot(dN, dE) / 1852).toFixed(1)}NM`
        } else if (unknown && !tracker.isLatched(o.id) && (isContactType(o.type) || o.type === 'destroy_enemies')) {
          const at = unknown.state.positionNED
          const brg = Math.round(((Math.atan2(at[1] - p[1], at[0] - p[0]) * 180) / Math.PI + 360) % 360)
          const rangeM = v3dist(p, at)
          const range = rangeM < 2000 ? `${Math.round(rangeM / 10) * 10} M` : `${(rangeM / 1852).toFixed(1)}NM`
          detail = `UNKNOWN ${String(brg).padStart(3, '0')}° ${range} ${isContactType(o.type) ? this.contactSteps.hint(o.type) : ''}`.trim()
        }
        return { text: o.description, done: tracker.isLatched(o.id), optional: Boolean(o.optional), detail }
      }),
      waypoint: tracker.activeObjectives.find(
        o => o.type === 'reach_waypoint' && o.waypoint && !tracker.isLatched(o.id),
      )?.waypoint ?? (!unknown || unknown.state.ejected ? null : {
        north: unknown.state.positionNED[0], east: unknown.state.positionNED[1],
        altitudeM: -unknown.state.positionNED[2], label: 'UNKNOWN',
      }),
    }
  }

  private relayState(): RelayStatus | undefined {
    return this.isMultiplayerLive() ? this.multiplayer?.getMatchState().relay : undefined
  }

  /**
   * Optional preflight checklist: solo ground starts only (roadmap 21). A mission
   * with a cold start has it for everyone who starts on the ground.
   */
  private openChecklist(): void {
    if (this.scenario.coldStart) {
      // A jet that comes back in the air has no use for the one he left.
      this.checklistPanel?.dispose()
      this.player.enginesStarted = true
      if (!this.player.state.onGround) return
    } else if (!preferences.checklist || this.multiplayerConfig.mode !== 'single' || !this.startedOnRunway) return
    this.player.enginesStarted = false
    const spec = this.player.spec
    const items = startupItems(spec.displayName, spec.engineCount ?? 1, () => {
      this.player.enginesStarted = true
      this.inputManager.setThrottle(0)
    })
    const checklist = new Checklist({
      state: this.player.state,
      radarMode: () => this.player.radar.state.mode,
      setRadarOn: () => { this.player.radar.state.mode = 'RWS' },
      setThrottle: value => this.inputManager.setThrottle(value),
    }, items)
    this.checklistPanel = new PreflightChecklist(checklist, () => { this.checklistPanel = null })
  }

  /** The replay's record of missiles and gunfire, once everything has moved and hit this step. */
  private recordShots(): void {
    if (this.disposed) return
    // Not stopped by an ejection: the hit that caused it still has to be taken down.
    this.replay.weapons.sample(this.simTimeSec, this.player.state.positionNED, v => this.entityManager.visitShots(this.player, v))
  }

  /** Per-tick practice features: landing record, replay, live weather, airfield, HUD aids. */
  private updatePractice(dt: number, controls: ControlInputs): void {
    const s = this.player.state
    if (s.ejected) return
    const partner = this.entityManager.getWingmen()[0] ?? (this.scenario.id === 'formation'
      ? this.entityManager.getAllAircraft().find(a => !a.state.ejected) : undefined)
    this.nav.step(s, this.player.totalFuelKg, dt, partner?.state)
    this.feedback.step(s, this.player.spec.maxAoADeg, this.player.gust, dt, preferences)
    this.landingRecord.sample(s, dt)
    this.replay.record(this.simTimeSec, s, controls, encodeDamageParts(this.player.damage), this.player.gunSight.solution)
    this.hud.setStickIndicator(controls.pitch, controls.roll, this.inputManager.precisionHeld)
    this.airfieldLife.update(dt, s.positionNED)
    this.practiceClockSec -= dt
    if (this.practiceClockSec > 0) return
    this.practiceClockSec = 0.25
    const id = this.scenario.id
    if (id === 'front' || id === 'formation') {
      // Weather is a function of place and shared match time, so every pilot
      // flying through the same spot at the same moment sees the same sky.
      const seconds = this.isMultiplayerLive() ? this.multiplayer!.matchSeconds() : this.simTimeSec
      this.applyLiveWeather(routeWeather(s.positionNED[0], seconds))
    } else if (this.custom && plan.events) {
      setWeather(eventWind(this.simTimeSec, plan.wind, plan.direction))
    } else if (id === 'crosswind') {
      setWeather(crosswind(this.simTimeSec, preferences.gust))
    }
    this.checklistPanel?.update()
    if (this.replay.landing && this.multiplayerConfig.mode === 'single') {
      this.desk.offerLanding(() => {
        if (this.completionScheduled || this.pauseMenu || !this.replay.landing) return
        this.desk.root.hidden = true
        this.inputManager.releaseAllKeys()
        this.togglePause()
        viewReplay(this.replay.landing, () => this.resumeFromPause(), { marks: this.replay.marks(), shots: this.replay.weapons.shots() })
      })
    }
    const info = this.nav.lines(s, this.player.totalFuelKg, partner?.state)
    if (this.replay.landing && s.onGround && this.multiplayerConfig.mode === 'single') info.push('INSERT   Replay landing')
    if (this.desk.rate > 1) info.unshift('TIME ' + this.desk.rate + 'x')
    if (this.custom && plan.events && getWeather().surfaceWindMS > plan.wind + 1) info.push('WIND SHIFT')
    if (plan.instructor === 'Coach') {
      if (s.gearDown && s.velocityNED[2] > 5 && getAGLM(s.positionNED) < 300) info.push('Reduce descent rate')
      else if (Math.abs(s.betaDeg) > 6 && !s.onGround) info.push('Check sideslip')
      else if (s.gearDown && s.iasKts > 250) info.push('Check gear and speed')
    }
    this.hud.setPracticeLines([...this.practiceLines(), ...info, ...this.feedback.lines(preferences.energy)])
    this.towerRadio()
  }

  private applyLiveWeather(patch: Partial<WeatherConfig>): void {
    setWeather(patch)
    const cover = getWeather().cloudCover
    if (cover !== this.appliedCloudCover) {
      this.appliedCloudCover = cover
      this.sceneManager.refreshWeatherVisuals()
    } else {
      this.sceneManager.applyWeatherFog()
    }
  }

  private runwayBusy(field: Field): boolean {
    return runwayOccupied(
      this.entityManager.getAllAircraft().filter(a => !a.state.ejected).map(a => a.state.positionNED), field,
    )
  }

  private deckKeys(): { hook: string; catapult: string; brake: string } {
    const { tailhook, catapult, parkingBrake } = preferences.keys
    return { hook: keyLabel(tailhook).toUpperCase(), catapult: keyLabel(catapult).toUpperCase(), brake: keyLabel(parkingBrake).toUpperCase() }
  }

  private practiceLines(): string[] {
    const lines: string[] = []
    // Connection status must remain visible even when voice captions are disabled.
    const notice = this.multiplayer?.getNotice()
    if (notice) lines.push(notice)
    const s = this.player.state
    if (this.scenario.id === 'crosswind') {
      const w = getWeather()
      lines.push(
        `WIND ${String(Math.round(w.surfaceWindFromDeg)).padStart(3, '0')}° ${Math.round(w.surfaceWindMS * 1.94384)} KT` +
        `   GUST PEAK ${Math.round(preferences.gust * 1.94384)} KT`,
      )
    }
    const relay = this.relayState()
    if (relay) {
      const inFormation = relay.gap >= 100 && relay.gap <= 900
      lines.push(`RELAY GATE ${Math.min(relay.gate + 1, gates.length)}/${gates.length}   ${relay.lead === this.localNetworkId ? 'YOU LEAD' : 'YOU FOLLOW'}`)
      if (relay.waiting) lines.push('WAITING FOR BOTH PILOTS')
      else lines.push(`SPACING ${relay.gap} M   ${inFormation ? 'IN FORMATION' : relay.gap < 100 ? 'TOO CLOSE' : 'TOO WIDE'}`)
      lines.push(`TOGETHER ${Math.round(relay.seconds)} S   HANDOFF BONUS +${relay.bonus}`)
      if (relay.gate === 2) lines.push('LEAD SWAPS AFTER THIS GATE')
    }
    const mission = this.sharedProgress()
    const landing = mission && landingLine(mission, this.multiplayer!.serverNowMs(), this.localNetworkId)
    if (landing) lines.push(landing)
    if (this.requestIndex >= 0) lines.push('HOME  ' + REQUESTS[this.requestIndex] + '    END  Send')
    else if (this.simTimeSec < this.radioUntil) lines.push(this.radioText)
    if (this.taskingNav) {
      lines.push(targetHudLine(this.taskingNav), `${keyLabel(preferences.keys.kneeboard)} KNEEBOARD   ` +
        `${keyLabel(preferences.keys.sayAgain)} SAY AGAIN`)
    }
    const briefLine = this.briefing?.onAir
    if (briefLine) lines.push(briefLine.text)
    if (this.groundService?.line) lines.push(this.groundService.line)
    const atCarrier = nearCarrier(s.positionNED[0], s.positionNED[1])
    if (atCarrier && (s.onGround || (preferences.guidance && plan.instructor !== 'Quiet'))) {
      const near = catapultInReach(s, noseGearM(this.player.spec.id))
      lines.push(...carrierLines(s, referenceKts(this.player.spec, s.totalMassKg), this.deckKeys(),
        this.player.deckInUse?.cats.has(near) ? near : -1))
    }
    if (s.gearDown && !atCarrier) {
      const a = approachData(s)
      if (a.range < 15000) {
        lines.push(a.field.name + '  RWY ' + a.runway + (this.runwayBusy(a.field) ? ' OCCUPIED' : ' CLEAR'))
        if (preferences.guidance && plan.instructor !== 'Quiet' && a.onFinal) {
          lines.push(...approachLines(s, referenceKts(this.player.spec, s.totalMassKg),
            getGroundClearance(this.player.spec.id, true), preferences.flareCue))
        }
      }
    }
    return lines
  }

  private towerRadio(): void {
    if (!preferences.crew) return
    const s = this.player.state
    // The ship talks to its own traffic, not the nearest airfield's tower.
    if (nearCarrier(s.positionNED[0], s.positionNED[1])) return
    const a = approachData(s)
    if (!a.onFinal || a.height > 850) this.towerCalls.delete('final')
    if (!s.onGround && a.height > 30) this.towerCalls.delete('rollout')
    if (a.range > 15000 || this.simTimeSec < this.radioUntil) return
    const say = (key: string, text: string): void => {
      if (this.towerCalls.has(key)) return
      this.towerCalls.add(key)
      this.audioManager.speakUtterance(text)
      if (preferences.captions) this.hud.showCaption(text.toUpperCase(), 1)
    }
    if (s.onGround && Math.abs(a.offset) < 40 && a.range <= a.field.half) {
      if (!this.hasBeenAirborne && this.startedOnRunway && !this.checklistPanel) {
        say('takeoff', towerReply('Departure', s, this.runwayBusy(a.field), getWeather()))
      } else if (this.hasBeenAirborne && s.iasKts < 40) {
        say('rollout', a.field.name + ' ground. Welcome back. ' +
          (this.groundService?.line ? 'Stop to rearm and refuel.' : 'Taxi to the apron.'))
      }
    }
    if (a.onFinal && s.gearDown && a.height < 600 && a.distance > -300) {
      say('final', towerReply('Landing', s, this.runwayBusy(a.field), getWeather()))
    }
  }

  /**
   * Single-player: death ends the sortie. Multiplayer: stay in the session and
   * respawn after a short overlay so a four-player dogfight is not two menus.
   */
  private handlePlayerDown(outcome: 'killed' | 'ejected'): void {
    if (this.isMultiplayerLive()) {
      this.beginRespawn(outcome)
      return
    }
    // Called every tick until the end is scheduled, so an ejection simply
    // waits here until the seat is on the ground.
    const ejection = this.ejection
    if (ejection) {
      if (!ejection.finished) return
      // Out too low, too fast or upside down: the seat hit the ground first.
      const fate = ejection.outcome === 'killed' ? 'killed' : 'ejected'
      this.scheduleMissionEnd(fate, FlightSession.EJECTION_END_DELAY_SEC)
      return
    }
    this.scheduleMissionEnd(outcome, outcome === 'killed' ? FlightSession.KILLED_END_DELAY_SEC : 4)
  }

  /**
   * The moment the pilot leaves the jet, start what the player watches next:
   * the ejection sequence for a pulled handle, or the jet blowing up with the
   * pilot still in it. Then step both until the sortie ends or a respawn.
   */
  private updatePilotOut(dt: number): void {
    const player = this.player
    if (player.state.ejected && !this.pilotOutHandled) {
      this.pilotOutHandled = true
      this.briefUnheard = this.briefing?.delivered.length === 0
      // Nobody is in the jet to hear the rest, and Say Again has nothing to repeat.
      this.briefing?.stop()
      if (player.voluntaryEject) {
        this.ejection = new EjectionSequence(this.sceneManager.scene, {
          positionNED: [...player.state.positionNED] as [number, number, number],
          velocityNED: [...player.state.velocityNED] as [number, number, number],
          attitudeQuat: [...player.state.attitudeQuat] as [number, number, number, number],
          pilotEyePointM: player.spec.pilotEyePointM,
          canopy: player.takeCanopy(),
        })
      } else {
        // The pilot went down with the jet: the local player's own DESTROYED.
        this.combatEvents.emit({
          kind: 'DESTROYED',
          targetId: LOCAL_PLAYER_SOURCE_ID,
          targetKind: 'AIR',
          targetDisplayName: this.localDisplayName(),
          friendlyToLocal: true,
          ...this.entityManager.getKillCredit(player.entityId),
        })
        this.wreckFocus = nedToThree(player.state.positionNED)
        this.entityManager.wreckAircraft(player, true)
      }
    }
    this.ejection?.update(dt)
    // The empty jet hit the ground (or came apart in the air).
    if (player.consumePilotlessImpact()) this.entityManager.wreckAircraft(player, true)
  }

  /** Back in a jet (multiplayer respawn): clear the seat, chute and death camera away. */
  private clearPilotOut(): void {
    this.ejection?.dispose()
    this.ejection = null
    disposeAircraftExplosions(this.sceneManager.scene)
    this.wreckFocus = null
    this.pilotOutHandled = false
    this.cameraManager.setOverrideFocus(null)
    this.hud.setEjectionView(null)
  }

  private beginRespawn(outcome: 'killed' | 'ejected'): void {
    if (this.respawning) return
    this.respawning = true
    this.sessionDeaths++
    this.flushPendingCombat()
    this.multiplayer?.sendDeath(this.resolveKillerId())

    this.respawnOverlay = new RespawnOverlay({
      killerName: this.displayNameFor(this.resolveKillerId()),
      outcome,
      delaySec: FlightSession.RESPAWN_DELAY_SEC,
      getStandings: () => this.collectStandings(),
    })

    this.respawnTimer = setTimeout(() => {
      if (this.disposed) return
      this.completeRespawn()
    }, FlightSession.RESPAWN_DELAY_SEC * 1000)
  }

  private endRespawnWait(): void {
    if (this.respawnTimer !== null) clearTimeout(this.respawnTimer)
    this.respawnTimer = null
    this.respawnOverlay?.dispose()
    this.respawnOverlay = null
  }

  private completeRespawn(): void {
    this.endRespawnWait()

    this.clearPilotOut()
    this.groundService?.newJet()
    this.player.respawn({ keepBombs: true })
    this.hud.acknowledgeDamage(true)
    this.pendingDamageSound = false
    this.feedback = new FlightFeedback()
    // A CAS pilot comes back in the air, wherever he started.
    applyPlayerSpawn(this.player, this.casSync
      ? { ...this.scenario, playerSpawn: this.scenario.cas!.starts.air } : this.scenario)
    const mpSpawn = this.multiplayerSpawnInput()
    if (mpSpawn && this.isSharedMission()) {
      this.spawnForMission(mpSpawn, false)
    } else if (mpSpawn && this.scenario.playerSpawn.onCarrier) {
      this.spawnOnDeck(0)
    } else if (mpSpawn && !this.casSync) {
      const enemies = this.entityManager.getHostiles().map(a => a.state.positionNED)
      this.applySpawnPose(respawnPose(mpSpawn, enemies))
    }

    this.seenInboundMissileIds.clear()
    this.lastDamageSourceId = null
    this.lastDamageAtMs = 0
    this.shotDownByGround = false
    this.respawning = false
    if (this.scenario.coldStart) this.openChecklist()
    if (this.casSync) this.rejoinCasTeam(this.casSync, mpSpawn?.slot ?? 0)
  }

  private updateAimingControls(controls: Pick<ControlInputs, 'lookBack' | 'padlockToggle'>): void {
    const aiming = this.inputManager.pollAimingActions()
    if (aiming.visualTargetCycle) this.player.aimingPicture.requestTargetCycle()
    this.cameraManager.setPadlockHeld(aiming.padlockHold)
    if (aiming.sightMode) saveSettings({ sightMode: this.player.aimingPicture.cycleMode() })
    this.cameraManager.setLookBack(controls.lookBack)
    if (controls.padlockToggle) this.cameraManager.togglePadlock()
  }

  private resolvePadlockTargetNED(): [number, number, number] | null {
    const target = this.player.aimingPicture.target
    if (!target || target.state.ejected || target.damage.structuralFailure ||
        !this.entityManager.getHostiles().includes(target)) return null
    return target.state.positionNED
  }

  /** What to call the local pilot in the kill feed. Falls back to "You" solo. */
  private localDisplayName(): string {
    return this.multiplayer?.getProfile().callsign || 'You'
  }

  private displayNameFor(playerId: string | null): string | null {
    if (!playerId || !this.multiplayer) return null
    if (playerId === this.localNetworkId) {
      return this.multiplayer.getProfile().callsign || 'You'
    }
    const snap = this.multiplayer.getRemoteSnapshots().find(s => s.playerId === playerId)
    if (snap) return snap.profile.callsign || playerId

    // AI, which is not in the peer roster. The simulator has the real aircraft;
    // everyone else has the label the simulator sent.
    const localAI = this.entityManager.getSimulatedAI().find(a => a.entityId === playerId)
    if (localAI) return localAI.spec.displayName
    const remoteAI = this.multiplayer.getRemoteAI().find(e => e.id === playerId)
    if (remoteAI) return remoteAI.label || playerId

    return playerId
  }

  private collectStandings(): ScoreboardRow[] {
    if (!this.multiplayer) return []
    const localId = this.localNetworkId
    const rows: ScoreboardRow[] = []
    if (localId) {
      const score = this.multiplayer.getScore(localId)
      rows.push({
        playerId: localId,
        name: this.multiplayer.getProfile().callsign || 'You',
        aircraft: this.player.spec.displayName,
        kills: score.kills,
        groundKills: score.groundKills,
        deaths: score.deaths,
        isLocal: true,
        team: this.multiplayer.getProfile().team ?? DEFAULT_TEAM,
      })
    }
    for (const snap of this.multiplayer.getRemoteSnapshots()) {
      const score = this.multiplayer.getScore(snap.playerId)
      const spec = getAircraftById(snap.profile.aircraftId)
      rows.push({
        playerId: snap.playerId,
        name: snap.profile.callsign || snap.playerId,
        aircraft: spec?.displayName ?? snap.profile.aircraftId.toUpperCase(),
        kills: score.kills,
        groundKills: score.groundKills,
        deaths: score.deaths,
        isLocal: false,
        team: snap.profile.team ?? DEFAULT_TEAM,
      })
    }
    // Join order, so that pilots level on every count rank the same on every screen.
    return rows.sort((a, b) => a.playerId.localeCompare(b.playerId, undefined, { numeric: true }))
  }

  private groundScoring(): boolean {
    const { kind } = scenarioRules(this.scenario.id)
    return kind === 'GROUND_WAR' || kind === 'MISSION' || kind === 'CAS'
  }

  private scheduleMissionEnd(outcome: MissionOutcome, delaySec: number): void {
    if (this.completionScheduled) return
    this.completionScheduled = true
    let heldSec = 0
    const end = () => {
      if (this.disposed) return
      // The debrief takes the radio, so a failure lets the check-fire that explains it finish first.
      if (outcome === 'failure' && this.casBda?.checkFireOnAir && heldSec < FlightSession.CHECK_FIRE_HOLD_SEC) {
        heldSec += 0.1
        this.completionTimer = setTimeout(end, 100)
        return
      }
      this.finishMission(outcome)
    }
    this.completionTimer = setTimeout(end, delaySec * 1000)
  }

  private finishMission(
    outcome: MissionOutcome, fromMatchEnd = false,
    session: Pick<FlightResult, 'incomplete' | 'sessionNotice'> = {},
  ): void {
    if (this.disposed) return
    this.exitPodControl()
    // Flying on after completing the mission does not undo it.
    if (this.missionAccomplished) outcome = 'success'
    const canContinue =
      outcome === 'success' &&
      !fromMatchEnd &&
      this.multiplayerConfig.mode === 'single' &&
      !this.player.state.ejected
    const elapsed = this.simTimeSec
    const tracker = this.missionTracker
    const tickState = {
      elapsedSec: elapsed,
      enemyKills: this.entityManager.enemiesDestroyed,
      groundKills: this.entityManager.groundKillCount,
      enemiesRemaining: this.entityManager.getEnemyCount(),
      groundRemaining: this.entityManager.getGroundTargetCount(),
      playerEjected: outcome === 'ejected',
      playerKilled: outcome === 'killed',
      startedOnRunway: this.startedOnRunway,
      hasBeenAirborne: this.hasBeenAirborne,
      landedSafely: this.landedSafely,
    }
    const completedIds = tracker?.evaluate(tickState).completedObjectiveIds ?? []
    const objectivesTotal = tracker?.primaryObjectiveCount ?? 0
    const deaths = this.sessionDeaths + (outcome === 'killed' || outcome === 'ejected' ? 1 : 0)

    const s = this.player.state
    const stats = this.sortieStats.finalize(this.expended())
    const goArounds = this.landingRecord.goArounds
    const touchdown = this.landingRecord.last
    const field = nearestField(s.positionNED[0], s.positionNED[1])
    const landing: Touchdown | undefined =
      s.onGround && s.lastTouchdownSinkMS !== null
        ? touchdown
          ? { ...touchdown, goArounds }
          : {
              offsetM: s.positionNED[1] - field.east, runwayLengthM: field.half * 2,
              thresholdM: s.positionNED[0] - field.north + field.half, bounces: 0, goArounds,
              sinkMS: s.lastTouchdownSinkMS, gearIntact: !s.gearCollapsed,
            }
        : undefined

    // A sortie the pilot can fly on from keeps its tasking, paused with the rest.
    if (!canContinue) this.endTasking()
    this.onComplete({
      fromMatchEnd,
      kills: this.entityManager.killCount,
      groundKills: this.entityManager.playerGroundKillCount,
      deaths,
      flightTimeSec: elapsed,
      aircraftName: this.player.spec.displayName,
      missionName: this.scenario.name,
      outcome,
      objectivesCompleted: completedIds.filter(id =>
        this.scenario.objectives.some(o => o.id === id && !o.optional)
      ).length,
      objectivesTotal,
      objectiveLabels: tracker?.getObjectiveLabels(completedIds) ?? [],
      stats,
      landing,
      goArounds,
      distanceM: this.nav.distance,
      recording: this.replay.recording(),
      landingClip: this.replay.landing,
      replay: this.replay.snapshot(),
      marks: this.replay.marks(),
      shots: this.replay.weapons.shots(),
      damage: damageReport(this.player.damage),
      // One pilot's grade is not the team's.
      cas: this.casSync ? this.casTeamDebrief(this.casSync, elapsed)
        : this.multiplayerConfig.mode === 'single' ? this.attackAssessor?.verdict(outcome, elapsed) : undefined,
      canContinue,
      ...session,
    })

    // Keep the session alive but frozen behind the debrief, so CONTINUE FLYING
    // can pick up exactly where the pilot left off.
    if (canContinue && !this.disposed) {
      this.paused = true
      this.audioManager.setPaused(true)
    }
  }

  /** Debrief "CONTINUE FLYING": resume a completed solo sortie as free flight. */
  continueFlying(): void {
    if (this.disposed) return
    this.missionAccomplished = true
    this.completionScheduled = false
    this.missionAbortRequested = false // It has been answered; the pilot may have left during the last report.
    if (this.completionTimer !== null) {
      clearTimeout(this.completionTimer)
      this.completionTimer = null
    }
    this.paused = false
    this.audioManager.setPaused(false)
  }

  private syncMultiplayer(dt: number): void {
    if (!this.multiplayer || !this.multiplayer.isConnected()) return

    this.localNetworkId = this.multiplayer.getLocalPlayerId() ?? this.localNetworkId
    // Our own side comes from the profile we joined with, and is re-read each
    // tick so a lobby-side switch takes effect without relaunching the flight.
    this.entityManager.setLocalTeam(this.multiplayer.getProfile().team ?? DEFAULT_TEAM)
    this.entityManager.setFreeForAll(this.isFreeForAll())
    const radarState = this.player.radar.state
    this.multiplayer.queueState({
      positionNED: [...this.player.state.positionNED] as [number, number, number],
      velocityNED: [...this.player.state.velocityNED] as [number, number, number],
      attitudeQuat: [...this.player.state.attitudeQuat] as [number, number, number, number],
      throttle: this.player.state.throttle,
      ejected: this.player.state.ejected,
      structuralFailure: this.player.damage.structuralFailure,
      flaps: this.player.state.flaps,
      fuelDumping: this.player.state.fuelDumping,
      gearDown: this.player.state.gearDown,
      speedBrake: this.player.state.speedBrake,
      deckGear: encodeDeckGear(this.player.state.deck),
      openBays: this.player.bayDoors.openMask,
      damageParts: encodeDamageParts(this.player.damage),
      gunRounds: (this.player.spec.gunSpec?.totalRounds ?? 0) - this.player.gun.getRoundsRemaining(),
      stores: netStores(this.player.state.loadedStores),
      radar: {
        mode: radarState.mode,
        sttTargetId: radarState.sttTargetId,
        trackIds: radarTrackIds(radarState.tracks, id => id),
      },
      missiles: this.player.missiles.getMissiles()
        .filter(m => m.active)
        .map(m => ({
          id: m.id,
          positionNED: [...m.positionNED] as [number, number, number],
          velocityNED: [...m.velocityNED] as [number, number, number],
          targetEntityId: m.targetEntityId,
          active: m.active,
          weaponId: m.spec.id,
          motorSec: m.ageSec - (m.launch?.igniteSec ?? 0),
        })),
      countermeasures: {
        flares: this.player.cmds.getActiveFlares().map(f => ({
          positionNED: [...f.positionNED] as [number, number, number],
          velocityNED: [...f.velocityNED] as [number, number, number],
          heatSignatureKW: f.heatSignatureKW,
          ageSec: f.ageSec,
          ...(f.burnSec !== undefined ? { burnSec: f.burnSec } : {}),
        })),
        chaffClouds: this.player.cmds.getActiveChaffClouds().map(c => ({
          positionNED: [...c.positionNED] as [number, number, number],
          velocityNED: [...c.velocityNED] as [number, number, number],
          rcsM2: c.rcsM2,
          ageSec: c.ageSec,
        })),
      },
    })
    this.multiplayer.flushStateSend(dt)

    this.syncRemotePlayers(this.multiplayer)
    this.syncSessionEvents(dt)
  }

  private syncRemotePlayers(client: MultiplayerClient): void {
    const snapshots = client.getRemoteSnapshots()

    // Swap-buffer pattern: reuse two pre-allocated Sets instead of allocating one per tick.
    const prev = this.trackedRemoteIds
    const seen = this._remoteIdSwap
    seen.clear()
    for (const snap of snapshots) {
      // A lobby member has a roster entry but no aircraft.
      if (!snap.state) continue
      const remoteSpec = getAircraftById(snap.profile.aircraftId)
      if (!remoteSpec) continue
      seen.add(snap.playerId)
      this.entityManager.upsertRemotePlayer(
        snap.playerId,
        remoteSpec,
        snap.state,
        snap.profile.callsign,
        snap.profile.team ?? DEFAULT_TEAM,
      )
    }
    for (const trackedId of prev) {
      if (!seen.has(trackedId)) this.entityManager.removeRemotePlayer(trackedId)
    }
    this._remoteIdSwap       = prev   // reclaim for next tick
    this.trackedRemoteIds    = seen
  }

  private syncSessionEvents(dt: number): void {
    if (!this.multiplayer) return
    let tookOver = false
    if (this.isSimulator()) {
      const epoch = this.multiplayer.getSimEpoch()
      if (epoch !== this.simEpochHeld) {
        tookOver = true
        this.simEpochHeld = epoch
        this.takeOverBattlefield(this.multiplayer.wasHandedOver())
      }
      this.publishAI(dt)
    } else {
      if (typeof this.simEpochHeld === 'number') this.giveUpBattlefield()
      this.receiveAI()
    }
    const batch = this.combatBatcher.flush(dt)
    if (batch) this.multiplayer.sendCombatBatch(batch)
    this.clearLastMatchWeapons(this.multiplayer)
    const weaponFx = this.weaponFxBatcher.flush(dt)
    if (weaponFx) this.multiplayer.sendWeaponFx(weaponFx)

    if (!this.localNetworkId) return
    const groundLosses = this.syncBattlefield(this.multiplayer)
    // Once the field is in place: a new match rebuilds it with full magazines.
    if (tookOver) this.entityManager.restoreGroundAmmo(this.multiplayer.getGroundAmmo())
    this.receiveGroundFire(this.multiplayer)
    for (const { playerId, ...fx } of this.multiplayer.consumeWeaponFx()) this.entityManager.applyWeaponFx(playerId, fx)
    if (this.casSync) this.hearCasTeam(this.multiplayer)
    // One machine runs the air defences. A fresh field comes with them off.
    // Before and after a match the server has no units, and could pass on no hit of theirs.
    this.entityManager.setGroundDefenceEnabled(
      this.isSimulator() && this.multiplayer.getMatchState().phase === 'LIVE',
    )
    this.hud.setLocalNetworkId(this.localNetworkId)
    this.standings = this.collectStandings()
    this.hud.setScoreboard(this.standings, this.groundScoring())

    for (const hit of this.multiplayer.consumeInboundHits()) this.applyInboundAirHit(hit)

    for (const death of this.multiplayer.consumeInboundDeaths()) {
      const ownKill = death.killerId === this.localNetworkId
      this.hud.notifyKill(
        this.displayNameFor(death.killerId),
        this.displayNameFor(death.victimId) ?? death.victimId,
        ownKill,
        death.victimId === this.localNetworkId,
      )
      // Same confirmation a bandit kill gets — the server is just the one
      // telling us this time.
      if (ownKill) this.confirmKill()
    }

    for (const aiDeath of this.multiplayer.consumeInboundAIDeaths()) {
      const ownKill = aiDeath.killerId === this.localNetworkId
      this.hud.notifyKill(
        this.displayNameFor(aiDeath.killerId),
        this.displayNameFor(aiDeath.aiId) ?? aiDeath.aiId,
        ownKill,
        false,
      )
      if (ownKill) this.confirmKill()
    }

    for (const loss of groundLosses) {
      // Destroying a unit of one's own side is nothing to celebrate.
      const friendly = !this.isFreeForAll() && loss.team === this.entityManager.getLocalTeam()
      const ownKill = !friendly && loss.killerId === this.localNetworkId
      this.hud.notifyKill(this.displayNameFor(loss.killerId), loss.name, ownKill, false)
      if (ownKill) this.confirmKill()
    }

    // Live team score on the HUD, so the closing kills of a match feel like
    // they matter rather than disappearing into a held-N tally.
    // Ping plus a stall timer. A healthy RTT with no snapshots arriving is the
    // case worth showing: remote aircraft are being extrapolated and will jump
    // when the real position lands.
    this.hud.setLinkQuality(
      this.multiplayer.getRttMs(),
      // Only meaningful while someone else is out there; alone in a session,
      // no snapshots arriving is correct rather than a stall.
      this.trackedRemoteIds.size > 0 ? this.multiplayer.secondsSinceLastPeerState() : 0,
    )

    const matchState = this.multiplayer.getMatchState()
    let ffaScore: { ownKills: number; leaderKills: number } | null = null
    if (this.isFreeForAll() && matchState.phase === 'LIVE') {
      const own = this.multiplayer.getScore(this.localNetworkId)?.kills ?? 0
      let leader = own
      for (const snap of this.multiplayer.getRemoteSnapshots()) {
        leader = Math.max(leader, this.multiplayer.getScore(snap.playerId)?.kills ?? 0)
      }
      ffaScore = { ownKills: own, leaderKills: leader }
    }
    this.hud.setMatchStatus(
      // A mission is not a race, so it has no score to show.
      matchState.phase === 'LIVE' && !matchState.mission ? matchState.teamScores : null,
      this.entityManager.getLocalTeam(),
      this.multiplayer.getMatchConfig().scoreLimit,
      ffaScore,
    )

    this.takeCasResult(this.multiplayer)
    if (this.disposed) return // The debrief puts the flight away at once.
    const ended = this.multiplayer.consumeMatchEnd()
    if (ended) this.takeMatchEnd(ended)
  }

  private takeMatchEnd(ended: MatchState): void {
    if (scenarioRules(this.scenario.id).kind === 'CAS') this.finishCasMatch(ended)
    else this.showMatchEnd(ended)
  }

  /** A new match starts with an empty sky. Ahead of the flush, which would send the last one's weapons as its own. */
  private clearLastMatchWeapons(client: MultiplayerClient): void {
    if (!this.battlefield || this.battlefield.startedAtMs === client.getMatchState().startedAtMs) return
    const { bombs, rockets } = this.player
    this.weaponFxBatcher.clear([...bombs.getBombs(), ...rockets.getRockets()])
    this.entityManager.remoteOrdnance.clear()
  }

  /** The server's word that the local pilot got one. */
  private confirmKill(): void {
    this.transmit(radioCalls.playerSplashOne(this.localDisplayName()))
    this.hud.notifyKillScored()
    this.audioManager.play('KILL_CONFIRMED')
    this.replay.mark(this.simTimeSec, 'kill', 'Kill confirmed')
  }

  /** Tell the session, once, that an aircraft this machine simulates is lost, and who last hit it. */
  private reportAIDeath(entityId: string): void {
    if (!this.isSimulator() || this.reportedAIDeaths.has(entityId)) return
    this.reportedAIDeaths.add(entityId)
    this.multiplayer!.sendAIDeath(entityId, this.aiLastDamageBy.get(entityId) ?? null)
    this.aiLastDamageBy.delete(entityId)
  }

  /**
   * Send the live AI set at the same rate as player state.
   *
   * The whole set every frame rather than deltas: a client that missed one
   * corrects itself on the next, and "absent" is an unambiguous despawn.
   */
  private publishAI(dtSec: number): void {
    if (!this.multiplayer) return
    this.aiSendAccumSec += dtSec
    if (this.aiSendAccumSec < FlightSession.AI_SEND_INTERVAL_SEC) return
    this.aiSendAccumSec = 0

    // An AI that died from local damage — terrain, a wingman, or the simulator's own
    // guns — still owes everyone a kill-feed line, and owes the simulator the credit
    // for its own kills. Without the damage map every such kill was reported
    // with no killer at all. Sent ahead of the frame: the server takes a death only
    // from an aircraft it still knows, and the frame leaves the dead out.
    for (const ai of this.entityManager.getSimulatedAI()) {
      if (ai.state.ejected || ai.damage.structuralFailure) this.reportAIDeath(ai.entityId)
    }

    // Our own aircraft is 'player' locally but has a network id everywhere
    // else. Sent untranslated, an AI missile at the host read as inbound on
    // every client — each one is 'player' to itself.
    const toNetId = (id: string | null): string | null => this.toNetId(id)
    const entities: NetAIEntity[] = []
    for (const ai of this.entityManager.getSimulatedAI()) {
      if (ai.state.ejected || ai.damage.structuralFailure) continue
      entities.push({
        id: ai.entityId,
        aircraftId: ai.spec.id,
        // A wingman fights for our side; a bandit for the other one.
        team: ai.side === 'WINGMAN'
          ? this.entityManager.getLocalTeam()
          : opposingTeam(this.entityManager.getLocalTeam()),
        label: ai.spec.displayName,
        state: quantizePlayerState({
          positionNED: [...ai.state.positionNED] as [number, number, number],
          velocityNED: [...ai.state.velocityNED] as [number, number, number],
          attitudeQuat: [...ai.state.attitudeQuat] as [number, number, number, number],
          throttle: ai.state.throttle,
          ejected: ai.state.ejected,
          structuralFailure: ai.damage.structuralFailure,
          gearDown: ai.state.gearDown,
          openBays: ai.bayDoors.openMask,
          damageParts: encodeDamageParts(ai.damage),
          stores: netStores(ai.state.loadedStores),
          // Real radar state, so a pilot the AI has locked gets an RWR warning.
          radar: {
            mode: ai.radar.state.mode,
            sttTargetId: toNetId(ai.radar.state.sttTargetId),
            trackIds: radarTrackIds(ai.radar.state.tracks, toNetId),
          },
          missiles: ai.missiles.getMissiles().map(m => ({
            id: m.id,
            positionNED: [...m.positionNED] as [number, number, number],
            velocityNED: [...m.velocityNED] as [number, number, number],
            targetEntityId: toNetId(m.targetEntityId) ?? m.targetEntityId,
            active: true,
            weaponId: m.spec.id,
            motorSec: m.ageSec - (m.launch?.igniteSec ?? 0),
          })),
          countermeasures: this.aiCountermeasures(ai.entityId, ai.cmds, FlightSession.AI_SEND_INTERVAL_SEC),
        }),
      })
    }
    this.multiplayer.sendAIState(entities)
    this.publishGroundFire()
    if (this.aiCmSync.size > entities.length) {
      const live = new Set(entities.map(e => e.id))
      for (const id of this.aiCmSync.keys()) if (!live.has(id)) this.aiCmSync.delete(id)
    }
  }

  /** Ground fire at the same rate as the AI, and one empty frame when it is over. */
  private publishGroundFire(): void {
    const { missiles, tracks, bursts, ammo = [] } = this.entityManager.takeGroundFire()
    const active = missiles.length > 0 || tracks.length > 0 || bursts.length > 0
    if (!active && !this.groundFireSent && ammo.length === 0) return
    this.groundFireSent = active
    const sent = this.multiplayer!.sendGroundFire({
      missiles: missiles.map(m => ({ ...m, targetEntityId: this.toNetId(m.targetEntityId) ?? m.targetEntityId })),
      tracks: tracks.map(t => ({ ...t, targetId: this.toNetId(t.targetId) ?? t.targetId })),
      bursts,
      ammo,
    })
    if (sent) this.entityManager.confirmGroundAmmo(ammo)
  }

  /** Our own aircraft is 'player' here and has a network id everywhere else. */
  private toNetId(id: string | null): string | null {
    return id === this.player.entityId ? this.localNetworkId : id
  }

  /** Show what the simulator's ground units are firing; it goes with the role, and with the match. */
  private receiveGroundFire(client: MultiplayerClient): void {
    const epoch = client.getSimEpoch()
    const { startedAtMs } = client.getMatchState()
    if (epoch !== this.groundFireEpoch || startedAtMs !== this.groundFireMatch) {
      this.groundFireEpoch = epoch
      this.groundFireMatch = startedAtMs
      this.entityManager.remoteGroundFire.clear()
    }
    const frame = client.consumeGroundFire()
    if (!frame || this.isSimulator()) return
    this.entityManager.remoteGroundFire.apply(frame, id => id === this.localNetworkId ? this.player.entityId : id)
  }

  /**
   * An AI's flares and chaff for its `ai-state` entry, throttled like our own
   * (MultiplayerClient): sent when one is dispensed or expires and on a 0.5 s
   * re-sync while any are live, `null` ("unchanged") otherwise. Without this
   * the simulator's AI dispensed flares nobody else could see or be decoyed by.
   */
  private aiCountermeasures(
    id: string,
    cmds: { getActiveFlares(): readonly FlareContact[]; getActiveChaffClouds(): readonly ChaffCloud[] },
    dtSec: number,
  ): NetCountermeasureState | null {
    const flares = cmds.getActiveFlares()
    const chaff = cmds.getActiveChaffClouds()
    const sig = `${flares.length}:${chaff.length}`
    const sync = this.aiCmSync.get(id) ?? { sig: '', sinceSec: Infinity }
    sync.sinceSec += dtSec
    const active = flares.length > 0 || chaff.length > 0
    const due = sig !== sync.sig || (active && sync.sinceSec >= FlightSession.CM_RESYNC_SEC)
    this.aiCmSync.set(id, sync)
    if (!due) return null
    sync.sig = sig
    sync.sinceSec = 0
    return {
      flares: flares.map(f => ({
        positionNED: [...f.positionNED] as [number, number, number],
        velocityNED: [...f.velocityNED] as [number, number, number],
        heatSignatureKW: f.heatSignatureKW,
        ageSec: f.ageSec,
        ...(f.burnSec !== undefined ? { burnSec: f.burnSec } : {}),
      })),
      chaffClouds: chaff.map(c => ({
        positionNED: [...c.positionNED] as [number, number, number],
        velocityNED: [...c.velocityNED] as [number, number, number],
        rcsM2: c.rcsM2,
        ageSec: c.ageSec,
      })),
    }
  }

  /** Mirror the simulator's AI as ordinary remote aircraft. */
  private receiveAI(): void {
    if (!this.multiplayer) return
    const prev = this.trackedAIIds
    const seen = this._aiIdSwap
    seen.clear()

    for (const entity of this.multiplayer.getRemoteAI()) {
      const spec = getAircraftById(entity.aircraftId)
      if (!spec) continue
      seen.add(entity.id)
      this.entityManager.upsertRemoteAI(entity.id, spec, entity.state, entity.label, entity.team)
    }
    for (const id of prev) {
      if (!seen.has(id)) this.entityManager.removeRemotePlayer(id)
    }
    this._aiIdSwap = prev
    this.trackedAIIds = seen
  }

  /**
   * Freeze the fight and put the board up. The session stays connected, because
   * REMATCH has to come back to the same lobby — that flow already exists for
   * the debrief and is what makes "again" a single click.
   */
  private showMatchEnd(match: MatchState): void {
    if (this.matchEndScreen || !this.multiplayer) return
    // Nobody gets a post-buzzer kill.
    this.player.weaponsSafe = true
    this.exitPodControl()

    const stats = this.sortieStats.finalize(this.expended())

    this.matchResult = match.outcome ?? 'aborted'
    this.matchEndScreen = new MatchEndScreen(
      {
        match,
        standings: this.isMultiplayerLive() ? this.collectStandings() : this.standings,
        sessionNotice: match.relay ? this.multiplayer.getNotice() : undefined,
        ownStats: stats,
        isHost: this.multiplayer.isHost(),
        freeForAll: this.isFreeForAll(),
        groundScoring: this.groundScoring(),
        ...(match.mission && { objectives: this.missionTracker?.getObjectiveLabels(match.mission.done) ?? [] }),
      },
      {
        onRematch: () => {
          this.multiplayer?.requestRematch()
          this.leaveToLobby(this.matchResult)
        },
        onShuffleAndRematch: () => {
          this.shuffleOwnTeam()
          this.multiplayer?.requestRematch()
          this.leaveToLobby('aborted')
        },
        onLeave: () => this.leaveToLobby(this.matchResult),
      },
    )
  }

  /** Tell the server of this pilot's passes that have closed, or changed since. Nobody else hears of them. */
  private tellCasPasses(): void {
    const now = performance.now()
    if (!this.casSync || !this.isMultiplayerLive() || now - this.casPassesCheckedAtMs < FlightSession.CAS_PASSES_EVERY_MS) return
    this.casPassesCheckedAtMs = now
    const open = this.casBda?.openPassId
    const passes = this.casSync.untold(
      this.attackAssessor!.buildDebrief().passes.filter(pass => pass.passId !== open).map(toNetPass))
    if (passes.length > 0) this.multiplayer!.sendCasPasses({ sortie: this.casSync.sortie, passes, final: false })
  }

  /** The mission is over for this pilot too: his attacks stay as they are, and the server gets the last of them. */
  private closeCasRecord(end: NonNullable<FlightSession['casEnd']>): void {
    end.record = this.attackAssessor!.buildDebrief()
    this.endTasking()
    const { sortie } = this.casSync!
    this.multiplayer?.sendCasPasses({ sortie, passes: this.casSync!.untold(end.record.passes.map(toNetPass)), final: true })
  }

  /** Out of the cockpit while the team flies on: his passes so far are the team's, and so is the jet he lost on the way. */
  private leaveCasTeam(): void {
    const client = this.multiplayer
    // Another match has no use for them.
    if (!client || !this.casSync || this.casEnd || this.casSync.over(client.getMatchState())) return
    if (this.player.state.ejected && !this.respawning) client.sendDeath(this.resolveKillerId())
    const { passes } = this.attackAssessor!.buildDebrief()
    client.sendCasPasses({ sortie: this.casSync.sortie, passes: this.casSync.untold(passes.map(toNetPass)), final: true })
  }

  /** The same passes reach every game, and each works out the same grade. */
  private takeCasResult(client: MultiplayerClient): void {
    // Without the timer the debrief is open already.
    if (!this.casEnd?.record || this.completionTimer === null) return
    const result = client.consumeCasResult()
    if (!result) return
    clearTimeout(this.completionTimer)
    this.completionTimer = null
    this.casEnd.score = scoreTeam(result.passes, this.scenario.cas!.parUnits, result.outcome, result.lostJets)
    this.finishMission(this.casEnd.outcome)
  }

  /** The team's grade, if there is one, and its targets, with this pilot's own passes. */
  private casTeamDebrief(sync: CasSync, elapsed: number): CasDebrief {
    const tasks = this.scenario.cas!.tasks.slice(0, sync.open(this.multiplayer!.getMatchState()) + 1)
    return {
      ...(this.casEnd?.record ?? this.attackAssessor!.buildDebrief()),
      ...teamTargets(tasks, this.entityManager.getGroundWrecks().map(wreck => wreck.entityId)),
      team: { score: this.casEnd?.score ?? null, groundKills: this.entityManager.playerGroundKillCount },
      verdictTimeSec: elapsed,
    }
  }

  /** The server has ended a CAS match. Its debrief takes the place of the board. */
  private finishCasMatch({ outcome, mission }: MatchState): void {
    // Whatever this pilot was waiting for is overtaken: a new jet, or his own way out.
    this.endRespawnWait()
    if (this.completionTimer !== null) clearTimeout(this.completionTimer)
    this.completionScheduled = true
    if (mission) this.missionTracker?.setShared(mission.leg, mission.done)
    this.player.weaponsSafe = true
    this.exitPodControl()
    // The record is closed later this step, with what this step has still to judge.
    const end = this.casEnd = { outcome: outcome ?? 'aborted', record: null, score: null }
    this.completionTimer = setTimeout(() => {
      this.completionTimer = null
      // Not `fromMatchEnd`: that skips the debrief on the way to the lobby.
      this.finishMission(end.outcome)
    }, FlightSession.CAS_RESULT_WAIT_SEC * 1000)
  }

  /**
   * Flip our own side. Each client shuffles itself rather than the host
   * dictating a full assignment — the roster is small, and a peer that owns its
   * own profile field is one less thing for the protocol to arbitrate.
   */
  private shuffleOwnTeam(): void {
    if (!this.multiplayer) return
    // Co-op is one side against the AI, and FFA has no sides at all.
    if (this.scenario.multiplayer === 'coop' || this.isFreeForAll()) return
    const current = this.multiplayer.getProfile().team ?? DEFAULT_TEAM
    this.multiplayer.updateProfile({ team: opposingTeam(current) })
  }

  /**
   * A flight left up from another mission, or from practice, has no place in the
   * match that has now started. If its pilot ran the battlefield, he would run
   * the wrong one for everybody. The same goes for a mission that has started again:
   * this flight is far along, and would report the new one's legs as flown. A CAS
   * flight ends with its match, also when that only goes back to the lobby.
   */
  private leaveOtherMission(): boolean {
    if (!this.isMultiplayerLive()) return false
    const client = this.multiplayer!
    const match = client.getMatchState()
    if (this.casSync?.over(match)) {
      // Nobody will grade it now, but how it ended is known.
      this.leaveToLobby(this.casEnd?.outcome ?? 'aborted')
      return true
    }
    const { phase, startedAtMs } = match
    if (phase !== 'LIVE') return false
    const again = this.isSharedMission() && this.sharedMatch !== null && this.sharedMatch !== startedAtMs
    if (!again && getMultiplayerScenario(client.getMatchConfig().scenarioId).id === this.scenario.id) return false
    this.leaveToLobby(again ? this.matchResult : 'aborted')
    return true
  }

  private leaveToLobby(outcome: MissionOutcome): void {
    this.flushPendingCombat()
    this.matchEndScreen?.dispose()
    this.matchEndScreen = null
    this.finishMission(outcome, true)
  }

  /** Everything the simulation moves. Anything left out jitters against the rest. */
  private visitMovers(v: PoseVisitor): void {
    this.player.visitMovers(v)
    this.entityManager.visitMovers(v)
    peekAircraftExplosions(this.sceneManager.scene)?.visitMovers(v)
    this.ejection?.visitMovers(v)
    this.airfieldLife.visitMovers(v)
  }

  /** Draw the world between the last two steps, then give the simulation its own poses back. */
  private render(): void {
    const now = performance.now()
    this.frameIntervalMs = now - this.lastDrawAtMs
    this.lastDrawAtMs = now
    const alpha = this.accumulator / FIXED_DT
    this.poses.apply(alpha, v => this.visitMovers(v))
    try {
      this.drawWorld(alpha)
    } finally {
      this.poses.restore()
    }
  }

  private drawWorld(alpha: number): void {
    const playerState = this.player.state
    const { scene } = this.sceneManager
    // Out of the jet, the view follows the seat (or watches the wreck) instead.
    const ejection = this.ejection
    ejection?.draw()
    if (ejection) this.cameraManager.setOverrideFocus(ejection.focus, 'seat')
    else if (this.wreckFocus) this.cameraManager.setOverrideFocus(this.wreckFocus, 'wreck')
    const pilotOut = this.cameraManager.isOverrideActive()
    this.hud.setEjectionView(pilotOut ? {
      fade: ejection?.fade ?? 0,
      hint: ejection?.canSkip && !this.completionScheduled ? 'ENTER  SKIP TO DEBRIEF' : null,
    } : null)
    const cockpitView = this.cameraManager.getMode() === 'COCKPIT' && !pilotOut
    this.player.setCockpitViewActive(cockpitView)
    this.audioManager.setCockpitView(cockpitView)
    this.cameraManager.setPadlockTarget(this.resolvePadlockTargetNED(), playerState)
    this.cameraManager.update(this.player, this.paused ? 0 : this.frameDt, headBetween(this.previousHead, this.feedback.head, alpha))
    this.player.hms.setHeadDir(this.cameraManager.getHeadAzDeg(), this.cameraManager.getHeadElDeg())
    // The helmet sight only works while we are looking out of the cockpit.
    this.player.hms.state.enabled = cockpitView

    // Sync mesh transforms
    this.player.updateMesh(this.frameDt)
    this.entityManager.updateMeshes(playerState.positionNED, this.frameDt, this.lastTime)
    peekAircraftExplosions(scene)?.layTrails()
    drawExplosionPool(scene, this.poses.behindSec)
    if (!playerState.ejected) this.lowFlight.update(playerState, this.simTimeSec - this.poses.behindSec, this.entityManager.getRemotePlayers().map(jet => jet.state))

    // In-cockpit 3D HUD / MFD pages
    const maverick = this.player.getMaverickSeeker()
    const { renderer } = this.sceneManager
    const groundTargets = this.entityManager.getGroundTargets()
    // Outside the cockpit the HUD draws the pod picture; inside, only an open page needs one.
    const flir = !cockpitView || this.cockpit.showsPodPage()
      ? this.podCamera.render(renderer, scene, this.player, groundTargets) : null
    const maverickImage = cockpitView && maverick && this.cockpit.showsMaverickPage()
      ? this.maverickCamera.render(renderer, scene, this.player, groundTargets, maverick) : null
    this.hud.setFlirImage(flir)
    this.cockpit.setFlirImage(flir)
    this.cockpit.setMaverickImage(maverickImage)
    this.cockpit.setCinematic(this.desk.cinematic)
    this.cockpit.update(this.player, this.entityManager, this.awacs.picture, cockpitView,
      this.simTimeSec, this.sceneManager.sunDir, this.sceneManager.sunlightIntensity, maverick)

    // Countermeasure visual effects: ours, local AI, other players and the simulator's AI
    // Frozen while paused: render() still runs then, but frameDt is stale.
    const fxDt = this.paused ? 0 : this.frameDt
    this.hearSonicBooms(fxDt)
    this.flareEffect.update([
      ...this.player.cmds.getActiveFlares(),
      ...this.entityManager.getAllAIFlares(),
      ...this.entityManager.getAllRemoteFlares(),
    ], fxDt)
    this.chaffEffect.update([
      ...this.player.cmds.getActiveChaffClouds(),
      ...this.entityManager.getAllAIChaff(),
      ...this.entityManager.getAllRemoteChaff(),
    ], fxDt)
    // Contrails, missile smoke, vapour and damage smoke — one shared pool, stepped once per frame.
    stepTrailFields(this.sceneManager.scene, fxDt)

    // Keep sky centred on camera and shadow frustum centred on player
    this.sceneManager.updateSky(this.sceneManager.camera, fxDt)
    this.sceneManager.updateSunFollow(this.sceneManager.camera.position)

    // G-effect post processing — greyout / blackout / redout from the G-LOC model
    const gloc = this.player.gloc.state
    this.postFX.setGEffect(pilotOut
      ? { greyout: 0, blackout: 0, redout: 0 }
      : { greyout: gloc.greyout, blackout: gloc.blackout, redout: gloc.redout })
    this.sceneManager.cullSea()
    this.postFX.render(this.frameIntervalMs)
    this.sceneManager.showSea()

    // Canvas HUD
    if (pilotOut || this.pauseMenu) this.desk.root.hidden = true
    this.desk.update(playerState)
    this.showTasking(pilotOut)
    this.hud.setCinematic(this.desk.cinematic && !pilotOut)
    this.hud.render(this.sceneManager.camera, this.cameraManager.getMode())

    // Debug overlay telemetry (cheap — only updates text when visible)
    this.debugOverlay.update(playerState)

    // 3-D debug visuals (velocity vector, radar cone, seeker cones)
    this.debugVisuals.update(
      playerState,
      this.player.radar.state,
      this.player.missiles.getMissiles()
    )
  }

  /** Play the boom of any jet whose shock cone reaches the camera this frame. */
  private hearSonicBooms(dt: number): void {
    if (dt <= 0) return
    const cam = this.sceneManager.camera
    const ears = [-cam.position.z, cam.position.x, -cam.position.y] as const
    for (const jet of [this.player, ...this.entityManager.getAllAircraft(), ...this.entityManager.getWingmen()]) {
      const s = jet.state
      const riding = jet === this.player && this.cameraManager.ridesWithJet()
      if (!this.sonicBooms.step(jet, s.positionNED, s.velocityNED, s.mach, ears, riding, dt)) continue
      _toBlast.copy(nedToThree(s.positionNED)).sub(cam.position)
      const distanceM = _toBlast.length()
      _toBlast.applyQuaternion(_camInverse.copy(cam.quaternion).invert())
      this.audioManager.playSonicBoom(distanceM, riding ? 0 : panFor(_toBlast.x, distanceM))
    }
  }

  /**
   * Kill credit and multiplayer replication for a hit the local pilot dealt,
   * driven by the HIT subscriber above (gun and missile alike).
   */
  private creditAndReplicateLocalHit(
    targetId: string, zone: DamageZone, severity: number, weapon: AirHit['weapon'], extraHits?: readonly ExtraHit[],
  ): void {
    // Kill credit (who hit it last) is recorded by EntityManager's own HIT
    // subscriber; what is left here is replication.
    if (!this.multiplayer || !this.localNetworkId) return
    // Peers, and replicated AI belonging to the simulator. A local AI needs no
    // message: on the simulator the damage has already been applied directly.
    const isRemoteTarget = targetId.startsWith('peer_') || this.trackedAIIds.has(targetId)
    if (!isRemoteTarget) {
      // A local AI, which only the simulator has. The damage is already applied;
      // what is missing is the credit when it dies, which is reported from
      // the sweep in publishAI.
      if (this.localNetworkId) this.aiLastDamageBy.set(targetId, this.localNetworkId)
      return
    }
    this.combatBatcher.add({
      sourceId: this.localNetworkId,
      targetId,
      zone,
      severity,
      weapon,
    }, extraHits)
  }

  /** The local pilot's hits, as far as the session has to hear of them. */
  private replicateLocalHit(e: Extract<CombatEvent, { kind: 'HIT' }>): void {
    if (e.shooterId !== LOCAL_PLAYER_SOURCE_ID) return
    if (e.targetKind === 'GROUND') {
      if (e.rawDamage === undefined || e.damageKind === undefined) return
      if (!this.entityManager.getGroundTargets().some(u => u.entityId === e.targetId && u.serverOwned)) return
      this.combatBatcher.addGround({ targetId: e.targetId, kind: e.damageKind, raw: e.rawDamage, rounds: 1 })
      return
    }
    // Every replicated air hit carries a damage zone.
    if ((e.weaponClass !== 'GUN' && e.weaponClass !== 'MISSILE') || e.zone === undefined) return
    this.creditAndReplicateLocalHit(e.targetId, e.zone, e.damage, e.weaponClass, e.extraHits)
  }

  /** Shared ground units: the simulator lists them once per match, everyone applies what the server confirms. */
  private syncBattlefield(client: MultiplayerClient): GroundLoss[] {
    const { phase, startedAtMs } = client.getMatchState()
    if (phase === 'LIVE' && this.manifestSentFor !== startedAtMs && this.isSimulator()) {
      this.manifestSentFor = startedAtMs
      const units = groundPlacements(this.scenario)
      if (units.length > 0) client.sendGroundManifest(units)
    }
    const current = this.battlefield
    if (current?.startedAtMs !== startedAtMs) {
      // Unit ids repeat from match to match, so the next one starts on a fresh field.
      if (current && phase === 'LIVE') respawnSharedGroundTargets(this.scenario, this.entityManager)
      const sync = new BattlefieldSync(this.entityManager, LOCAL_PLAYER_SOURCE_ID)
      // A world just built has to be told what happened before it.
      if (!current) sync.restore(client.getGroundSnapshot())
      this.battlefield = { startedAtMs, sync }
    }
    const changes = client.consumeGroundDeltas()
    for (const { id } of changes) this.casBda?.friendlyDamaged(id)
    return this.battlefield!.sync.sync(changes, this.localNetworkId)
  }

  private applyInboundAirHit(hit: AirHit): void {
    const { sourceId, targetId, weapon, parts } = hit
    if (targetId === this.localNetworkId) {
      const wasLost = isAirframeLost(this.player.damage)
      let notify = true
      for (const [zone, severity, repeats] of parts) {
        for (let index = 0; index < repeats; index++) {
          // As on the shooter's side, a blast is spent once the airframe is lost.
          if (!notify && isAirframeLost(this.player.damage)) break
          this.player.applyIncomingHit(zone, severity, notify)
          notify = false
        }
      }
      this.entityManager.recordHit(this.player.entityId, sourceId, weapon)
      this.noteDamage(sourceId, weapon, wasLost)
      return
    }

    // The simulator owns AI damage and is the only peer that can report an AI death.
    if (!this.isSimulator()) return
    this.aiLastDamageBy.set(targetId, sourceId)
    for (const [zone, severity, repeats] of parts) {
      for (let index = 0; index < repeats; index++) {
        const destroyed = this.entityManager.applyHitToAI(targetId, zone, severity, sourceId)
        if (destroyed && !this.reportedAIDeaths.has(targetId)) {
          this.reportedAIDeaths.add(targetId)
          this.multiplayer?.sendAIDeath(targetId, sourceId)
        }
        if (destroyed) return
      }
    }
  }

  private flushPendingCombat(): void {
    const client = this.multiplayer
    if (!client) return
    for (let batch = this.combatBatcher.flushNow(); batch; batch = this.combatBatcher.flushNow()) {
      client.sendCombatBatch(batch)
    }
  }

  dispose(options?: { preserveMultiplayer?: boolean }): LobbyRestoreBundle | undefined {
    this.flushPendingCombat()
    this.leaveCasTeam()
    // A shot since the last frame still has to be counted, while the role is ours.
    if (this.isSimulator()) this.publishGroundFire()
    this.disposed = true
    this.player.aimingPicture.clear()
    this.cameraManager.setPadlockTarget(null)
    this.paused = false
    this.pauseMenu?.dispose()
    this.pauseMenu = null
    this.respawnOverlay?.dispose()
    this.respawnOverlay = null
    this.matchEndScreen?.dispose()
    this.matchEndScreen = null
    cancelAnimationFrame(this.rafId)
    this.stopAwayTimer()
    this.audioManager.onCaption = undefined
    this.exitPodControl()
    this.endTasking()
    this.casBda?.dispose()
    this.attackAssessor?.dispose()
    this.groundService = null
    this.checklistPanel?.dispose()
    this.checklistPanel = null
    setAirTime(null)
    this.lowFlight.dispose()
    this.airfieldLife.dispose()
    document.removeEventListener('visibilitychange', this.onVisibility)
    if (this.multiplayerConfig.mode !== 'single') {
      window.removeEventListener('blur', this.onVisibility)
      window.removeEventListener('focus', this.onVisibility)
      window.fsim?.multiplayer.setFlightActive?.(false)
    }
    if (this.completionTimer !== null) {
      clearTimeout(this.completionTimer)
      this.completionTimer = null
    }
    if (this.respawnTimer !== null) {
      clearTimeout(this.respawnTimer)
      this.respawnTimer = null
    }
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('resize',  this.onResize)
    // Module-level, so it must be released or it closes over a dead session.
    setExplosionAudioHook(null)
    setNearMissListener(null)
    document.getElementById('three-canvas')?.removeEventListener('wheel', this.onThrottleWheel)
    document.getElementById('three-canvas')?.removeEventListener('mousedown', this.onCockpitClick)
    window.removeEventListener('mousemove', this.onPodMouseMove)
    window.removeEventListener('mouseup', this.onPodMouseUp)
    window.removeEventListener('blur', this.onPodBlur)
    this.inputManager.dispose()
    this.combatFeedback.dispose()
    this.offObjectiveDeaths?.()
    this.player.setCombatEventBus(null, LOCAL_PLAYER_SOURCE_ID)
    this.entityManager.dispose()
    this.player.dispose()
    this.cameraManager.dispose()
    this.desk.dispose()
    this.hud.dispose()
    this.debugOverlay.dispose()
    this.debugVisuals.dispose()
    this.flareEffect.dispose()
    this.chaffEffect.dispose()
    this.ejection?.dispose()
    this.ejection = null
    disposeTrailFields(this.sceneManager.scene)
    this.cockpit.dispose()
    this.podCamera.dispose()
    this.maverickCamera.dispose()
    this.postFX.dispose()
    this.sceneManager.dispose()
    this.audioManager.dispose()

    const preserve = Boolean(options?.preserveMultiplayer) && this.isMultiplayerLive()

    this.unsubscribeDisconnect?.()
    this.unsubscribeDisconnect = null

    let restored: LobbyRestoreBundle | undefined
    if (preserve && this.multiplayer) {
      // Out of the air from now, not only once the lobby screen opens: the
      // others must not wait on a debrief for the battlefield to move on.
      this.multiplayer.returnToLobby()
      restored = { client: this.multiplayer, config: this.multiplayerConfig }
      this.multiplayer = null
    } else {
      this.multiplayer?.disconnect()
      this.multiplayer = null
      if (this.multiplayerConfig.mode === 'host') void window.fsim?.multiplayer?.stopHost()
    }

    return restored
  }
}
