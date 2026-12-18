import { threatPicture } from './ThreatPicture'
import type { InboundMissile } from '../entities/EntityManager'
import { ZONE_LABELS } from '../mission/DamageReport'
import { plan } from '../mission/Excursion'
import { preferences } from '../input/PilotPreferences'
import * as THREE from 'three'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import type { EntityManager } from '../entities/EntityManager'
import type { Aircraft } from '../entities/Aircraft'
import { NetworkAircraft } from '../entities/NetworkAircraft'
import { drawAttitudeIndicator } from './HUDElements/AttitudeIndicator'
import { drawAirspeed }          from './HUDElements/Airspeed'
import { drawAltimeter }         from './HUDElements/Altimeter'
import { drawGMeter }            from './HUDElements/GMeter'
import { drawHeadingTape }       from './HUDElements/HeadingTape'
import { drawRadarScope, type RadarDLZ } from './HUDElements/RadarScope'
import { drawWeaponsStatus }     from './HUDElements/WeaponsStatus'
import { drawThrottleBar }       from './HUDElements/ThrottleBar'
import { drawFuelGauge }         from './HUDElements/FuelGauge'
import { drawThreatDisplay, createRWRDisplayState, type RWRDisplayState } from './HUDElements/ThreatDisplay'
import { drawLandingAids } from './HUDElements/LandingAids'
import { drawDamagePanel } from './HUDElements/DamagePanel'
import { drawKillFeed, KILL_FEED_LINE_SEC, KILL_FEED_MAX_LINES, type KillFeedEntry } from './HUDElements/KillFeed'
import { drawScoreboard, type ScoreboardRow } from './HUDElements/Scoreboard'
import { overallDamage } from '../systems/DamageModel'
import type { DamageZone } from '../types/damage'
import type { Team, TeamScores } from '../network/MultiplayerTypes'
import { FLAP_PLACARD_KTS } from '../physics/FlapModel'
import { getAGLM, getTerrainHeightAtNED } from '../scene/Terrain'
import {
  computeRelativeKinematics,
  resolveShootCue,
  isShootCue,
  formatAspect,
  type ShootCue,
} from './HUDElements/TargetGeometry'
import type { CameraMode } from '../camera/CameraManager'
import { drawFLIRPage } from '../cockpit/MFDPages/FLIRPage'
import type { PodImage } from '../scene/PodCamera'
import type { HudTrackSlots } from './hudSlots'
import type { LoadedStore } from '../types/weapons'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import { computeAtmosphere } from '../physics/Atmosphere'
import type { MissionWaypoint } from '../types/mission'

/** What the mission panel shows: the objectives of the leg being flown. */
export interface MissionHudStatus {
  title: string
  objectives: { text: string; done: boolean; optional: boolean; detail?: string }[]
  /** Next waypoint to steer to, drawn in the world as a diamond. */
  waypoint: MissionWaypoint | null
}
import { quatRotateVec, v3len } from '../utils/MathUtils'
import {
  computeLARInfo,
  computeMissileLeadSolution,
  computeMissileOptimalLaunchAngleDeg,
  recommendedLoftDeg,
  getMissileSeekerLimitDeg,
  collectWeaponTTI,
  type WeaponTTIEntry,
} from './HUDElements/TargetingComputer'
import { HelmetDisplay } from './HelmetDisplay'

/**
 * HUD colour language (F/A-18/F-16 style):
 *   HUD_GREEN  primary symbology, in-parameters / valid
 *   HUD_AMBER  caution / advisory / marginal geometry
 *   HUD_RED    warning / hostile hard lock / defensive
 *   HUD_BLUE   friendly / own missile in mid-course
 *   HUD_PITBULL own ARH missile gone active
 */
let HUD_GREEN = '#00ff44'
const HUD_AMBER = '#ffb000'
const HUD_RED = '#ff2020'
const HUD_BLUE = '#66ccff'
const HUD_PITBULL = '#ffe66d'
/** Teammate markers. Distinct from HUD_BLUE so a wingman is not read as a missile. */
const HUD_FRIENDLY = '#4d9dff'

const MAX_HUD_TTI_LINES = 4
/** Duration of the gun-funnel "just entered a firing zone" attention flash. */
const GUN_FUNNEL_ENTER_FLASH_SEC = 0.45

export class HUD {
  private canvas: HTMLCanvasElement
  private flirImage: PodImage | null = null
  private ctx: CanvasRenderingContext2D
  private player: PlayerAircraft
  private entityManager: EntityManager
  /** Remaining display time (sec) for the decoy-success flash cue. */
  private decoyFlashRemainSec = 0
  private decoyFlashType: 'FLARE' | 'CHAFF' | null = null
  private wmCmdFlashRemainSec = 0
  private lastWmCmdSeen: string | null = null
  /** Remaining display time (sec) for the red edge vignette after taking a hit. */
  private hitFlashRemainSec = 0
  /** Severity of the hit driving the current flash, for vignette intensity. */
  private hitFlashSeverity = 0
  /** Remaining display time (sec) for the marker confirming a hit we landed. */
  private hitDealtRemainSec = 0
  /** The full duration the current marker started with, so it can fade proportionally. */
  private hitDealtHoldSec = 0.25
  private hitDealtWeapon: 'GUN' | 'MISSILE' = 'GUN'
  /** Remaining display time (sec) for the kill confirmation. */
  private killFlashRemainSec = 0
  private static readonly KILL_FLASH_SEC = 1.4
  private killFeed: KillFeedEntry[] = []
  private missionStatus: MissionHudStatus | null = null
  /** Track-owned HUD state shared with the GlassHUD; set by FlightSession. */
  private trackSlots: HudTrackSlots = {}
  /** Phase-change banner: title, radio line, and seconds left on screen. */
  private phaseBanner: { title: string; message: string; remainSec: number } | null = null
  private static readonly PHASE_BANNER_SEC = 7
  /** Short text captions for audio warnings (roadmap 6). Highest priority first. */
  private captions: Array<{ text: string; priority: number; remainSec: number }> = []
  private static readonly CAPTION_SEC = 3
  /** Stick position for the precision-input indicator (roadmap 3). */
  private stick = { pitch: 0, roll: 0, fine: false }
  /** Lines for practice activities: formation relay, crosswind, runway status. */
  private practiceLines: string[] = []
  private scoreboardRows: ScoreboardRow[] = []
  private scoreboardHeld = false
  /** Team score while a match is LIVE; null in single-player or in the lobby. */
  private matchScores: TeamScores | null = null
  private ffaScore: { ownKills: number; leaderKills: number } | null = null
  private localTeam: Team = 'BLUE'
  private matchScoreLimit = 0
  /** Smoothed round-trip time to the session, or null in single-player. */
  private linkRttMs: number | null = null
  /** Seconds since the newest snapshot from any peer. Rises when the link stalls. */
  private linkStaleSec = 0
  /** Local peer id so inbound-missile markers resolve MP shots aimed at `peer_N`. */
  private localNetworkId: string | null = null
  private lastRenderMs = 0
  /** Set while the pilot is out of the jet; see {@link setEjectionView}. */
  private ejectionView: { fade: number; hint: string | null } | null = null
  private lastDrawMs = 0
  /** Minimum interval between full HUD repaints (~30 Hz). */
  private static readonly MIN_DRAW_INTERVAL_MS = 1000 / 30
  private forceRedraw = true
  /** True while the active camera is the external/chase view. */
  private isExternal = false
  /** First-person helmet-mounted display; toggled with I. */
  private readonly hmd = new HelmetDisplay()
  /** Tracks the current STT lock so the acquisition animation plays once. */
  private sttAcquire: { id: string | null; startMs: number } = { id: null, startMs: 0 }
  private rwrDisplayState: RWRDisplayState = createRWRDisplayState()
  private gunFunnelState: {
    x: number
    y: number
    fitY: number
    rangeM: number
    tofSec: number
    lastTsMs: number
    initialized: boolean
    /** Last frame's range tier, to detect the entry into a firing zone. */
    prevTier: 'FAR' | 'IN' | 'PK' | null
    /** Countdown (sec) for the "just entered range" attention flash. */
    enterFlashSec: number
    /** Expanding-ring phase [0,1) for the in-range pulse animation. */
    pulsePhase: number
  } = {
    x: 0,
    y: 0,
    fitY: 0,
    rangeM: 0,
    tofSec: 0,
    lastTsMs: 0,
    initialized: false,
    prevTier: null,
    enterFlashSec: 0,
    pulsePhase: 0,
  }

  /** Latest targeting-pod camera frame, or null while the pod is off. */
  setFlirImage(image: PodImage | null): void {
    this.flirImage = image
  }

  constructor(canvas: HTMLCanvasElement, player: PlayerAircraft, entityManager: EntityManager) {
    this.canvas = canvas
    HUD_GREEN = plan.tint === 'Cyan' ? '#5ffaff' : plan.tint === 'Amber' ? '#ffc052' : '#00ff44'
    canvas.style.filter = 'brightness(' + plan.brightness + '%)'
    this.ctx = canvas.getContext('2d')!
    this.player = player
    this.entityManager = entityManager
    window.addEventListener('keydown', this.onScoreboardKey)
    window.addEventListener('keyup', this.onScoreboardKey)
  }

  private onScoreboardKey = (e: KeyboardEvent): void => {
    if (e.code === 'KeyI' && e.type === 'keydown' && !e.repeat) {
      this.hmd.toggle()
      this.forceRedraw = true
      return
    }
    if (e.code !== 'KeyN' || e.repeat) return
    this.scoreboardHeld = e.type === 'keydown'
    this.forceRedraw = true
  }

  /** Called by the missile system when a decoy (flare or chaff) successfully seduces a missile. */
  notifyDecoySuccess(type: 'FLARE' | 'CHAFF'): void {
    this.decoyFlashRemainSec = 2.0
    this.decoyFlashType = type
    this.forceRedraw = true
  }

  /**
   * Out of the jet: the flight symbology goes, leaving only a black fade (for
   * the descent cut) and a line of hints. Null brings the HUD back.
   */
  setEjectionView(view: { fade: number; hint: string | null } | null): void {
    if (!view && this.ejectionView) this.forceRedraw = true
    this.ejectionView = view
  }

  private drawEjectionView(view: { fade: number; hint: string | null }): void {
    const { canvas: c, ctx } = this
    const W = c.width / this.pixelScale, H = c.height / this.pixelScale
    ctx.clearRect(0, 0, W, H)
    if (view.fade > 0) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(1, view.fade)})`
      ctx.fillRect(0, 0, W, H)
    }
    if (!view.hint) return
    const uiScale = THREE.MathUtils.clamp(Math.min(W / 1920, H / 1080), 0.75, 1.35)
    ctx.save()
    ctx.font = `bold ${Math.round(15 * uiScale)}px monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    const w = ctx.measureText(view.hint).width + 20 * uiScale
    const h = Math.round(24 * uiScale)
    const y = H - Math.round(48 * uiScale)
    ctx.fillStyle = 'rgba(0,0,0,0.6)'
    ctx.fillRect(W / 2 - w / 2, y - h, w, h)
    ctx.fillStyle = '#a8ffc8'
    ctx.fillText(view.hint, W / 2, y - 4 * uiScale)
    ctx.restore()
  }

  setMissionStatus(status: MissionHudStatus | null): void {
    this.missionStatus = status
  }

  /** Show a short caption for a warning that is also heard. Repeats refresh it. */
  showCaption(text: string, priority: number): void {
    const existing = this.captions.find(c => c.text === text)
    if (existing) {
      existing.remainSec = HUD.CAPTION_SEC
      existing.priority = Math.max(existing.priority, priority)
    } else {
      this.captions.push({ text, priority, remainSec: HUD.CAPTION_SEC })
    }
    this.captions.sort((a, b) => b.priority - a.priority)
    this.captions.length = Math.min(this.captions.length, 3)
    this.forceRedraw = true
  }

  setStickIndicator(pitch: number, roll: number, fine: boolean): void {
    this.stick.pitch = pitch
    this.stick.roll = roll
    this.stick.fine = fine
  }

  setPracticeLines(lines: string[]): void {
    this.practiceLines = lines
  }

  /** Big centre-top banner when a chained mission moves to its next leg. */
  notifyPhase(title: string, message: string): void {
    this.phaseBanner = { title, message, remainSec: HUD.PHASE_BANNER_SEC }
    this.forceRedraw = true
  }

  setLocalNetworkId(id: string | null): void {
    this.localNetworkId = id
  }

  setScoreboard(rows: ScoreboardRow[]): void {
    this.scoreboardRows = rows
  }

  /**
   * Live team score, or null outside a running match.
   *
   * Without this the score only existed behind a held key, so the kills that
   * decided a match felt no different from the first one of the session.
   */
  setMatchStatus(
    scores: TeamScores | null,
    localTeam: Team,
    scoreLimit: number,
    /** Free-for-all: own kills against the leader's, in place of team scores. */
    ffa: { ownKills: number; leaderKills: number } | null = null,
  ): void {
    const changed =
      this.matchScores?.BLUE !== scores?.BLUE || this.matchScores?.RED !== scores?.RED ||
      this.ffaScore?.ownKills !== ffa?.ownKills || this.ffaScore?.leaderKills !== ffa?.leaderKills
    this.matchScores = scores
    this.ffaScore = ffa
    this.localTeam = localTeam
    this.matchScoreLimit = scoreLimit
    if (changed) this.forceRedraw = true
  }

  /**
   * Connection quality, drawn as a small readout in the corner.
   *
   * Over a LAN this is noise; across the internet to a Pi it is the difference
   * between "my aim is off" and "the link is 300 ms behind", which the player
   * otherwise has no way to tell apart.
   */
  setLinkQuality(rttMs: number | null, staleSec: number): void {
    this.linkRttMs = rttMs
    this.linkStaleSec = staleSec
  }

  /**
   * The session's shared track slots (see ui/hudSlots). The GlassHUD holds
   * the same object. Not drawn yet: each track renders its own slot later.
   */
  setTrackSlots(slots: HudTrackSlots): void {
    this.trackSlots = slots
  }

  getTrackSlots(): Readonly<HudTrackSlots> {
    return this.trackSlots
  }

  notifyKill(killer: string | null, victim: string, ownKill: boolean, ownDeath: boolean): void {
    this.killFeed.unshift({
      victim,
      killer,
      ownKill,
      ownDeath,
      remainSec: KILL_FEED_LINE_SEC,
    })
    if (this.killFeed.length > KILL_FEED_MAX_LINES) this.killFeed.length = KILL_FEED_MAX_LINES
    this.forceRedraw = true
  }

  /**
   * Called on the *delivering* side of a hit — see `ui/combatFeedback.ts`.
   *
   * The damage we take has always flashed the screen and thumped; the damage we
   * deal did nothing at all, which made our own weapons feel weaker than they
   * are modelled to be. A gun round is a quick tick so a burst reads as a
   * stream; a missile impact holds longer.
   */
  notifyHitDealt(weapon: 'GUN' | 'MISSILE'): void {
    const holdSec = weapon === 'GUN' ? 0.25 : 0.6
    this.hitDealtRemainSec = Math.max(this.hitDealtRemainSec, holdSec)
    this.hitDealtHoldSec = holdSec
    this.hitDealtWeapon = weapon
    this.forceRedraw = true
  }

  /** Called when something we shot at came apart. */
  notifyKillScored(): void {
    this.killFlashRemainSec = HUD.KILL_FLASH_SEC
    this.forceRedraw = true
  }

  /** Called on the receiving side of a hit — see `Aircraft.onHitTaken`. */
  private damageCautions = new Set<DamageZone>()
  private urgentMissile?: InboundMissile
  private inboundCount = 0

  setInboundPicture(missiles: InboundMissile[]): void {
    const picture = threatPicture(missiles, this.player.state.positionNED, this.player.state.velocityNED)
    this.urgentMissile = picture.first
    this.inboundCount = picture.count
  }

  acknowledgeDamage(): void {
    this.damageCautions.clear()
    this.forceRedraw = true
  }

  notifyHitTaken(zone: DamageZone, severity: number): void {
    this.damageCautions.add(zone)
    this.hitFlashRemainSec = 0.45
    // Keep the worst severity if hits land inside one flash window, so a
    // burst of cannon fire does not dim the flash from the missile that
    // arrived with it.
    this.hitFlashSeverity = Math.max(this.hitFlashSeverity, severity)
    this.forceRedraw = true
  }

  render(camera?: THREE.PerspectiveCamera, cameraMode: CameraMode = 'COCKPIT'): void {
    if (this.ejectionView) {
      this.drawEjectionView(this.ejectionView)
      return
    }
    this.isExternal = cameraMode === 'EXTERNAL'
    const nowMs = performance.now()
    const needsFlash =
      this.decoyFlashRemainSec > 0 ||
      this.wmCmdFlashRemainSec > 0 ||
      this.hitFlashRemainSec > 0 ||
      this.hitDealtRemainSec > 0 ||
      this.killFlashRemainSec > 0 ||
      this.killFeed.length > 0 ||
      this.phaseBanner !== null ||
      this.captions.length > 0 ||
      this.scoreboardHeld
    if (
      !this.forceRedraw &&
      !needsFlash &&
      nowMs - this.lastDrawMs < HUD.MIN_DRAW_INTERVAL_MS
    ) {
      return
    }
    this.forceRedraw = false
    this.lastDrawMs = nowMs

    const { canvas: c, ctx, player } = this
    const state = player.state
    const radar = player.radar.state
    const rwr   = player.rwr.state
    const stores = state.loadedStores
    const selectedWeapon = player.getSelectedWeaponName()
    const gunRounds = player.gun.getRoundsRemaining()

    // Advance decoy flash timer using wall-clock delta
    const dtSec = Math.min((nowMs - this.lastRenderMs) / 1000, 0.1)
    this.lastRenderMs = nowMs
    if (this.decoyFlashRemainSec > 0) this.decoyFlashRemainSec = Math.max(0, this.decoyFlashRemainSec - dtSec)
    if (this.wmCmdFlashRemainSec > 0) this.wmCmdFlashRemainSec = Math.max(0, this.wmCmdFlashRemainSec - dtSec)
    if (this.hitFlashRemainSec > 0) {
      this.hitFlashRemainSec = Math.max(0, this.hitFlashRemainSec - dtSec)
      if (this.hitFlashRemainSec === 0) this.hitFlashSeverity = 0
    }
    if (this.hitDealtRemainSec > 0) this.hitDealtRemainSec = Math.max(0, this.hitDealtRemainSec - dtSec)
    if (this.killFlashRemainSec > 0) this.killFlashRemainSec = Math.max(0, this.killFlashRemainSec - dtSec)
    if (this.phaseBanner) {
      this.phaseBanner.remainSec -= dtSec
      if (this.phaseBanner.remainSec <= 0) this.phaseBanner = null
    }
    if (this.captions.length > 0) {
      for (const c of this.captions) c.remainSec -= dtSec
      this.captions = this.captions.filter(c => c.remainSec > 0)
    }
    if (this.killFeed.length > 0) {
      for (const entry of this.killFeed) entry.remainSec -= dtSec
      this.killFeed = this.killFeed.filter(e => e.remainSec > 0)
    }

    ctx.clearRect(0, 0, c.width / this.pixelScale, c.height / this.pixelScale)
    ctx.strokeStyle = '#00ff44'
    ctx.fillStyle   = '#00ff44'
    ctx.lineWidth   = 1.5
    ctx.font        = '12px monospace'
    // Dark halo under every stroke and glyph: green and amber symbology
    // otherwise disappears against sunlit terrain and a bright sky.
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)'
    ctx.shadowBlur = preferences.outline ? 4 : 0
    if (!preferences.outline) ctx.shadowColor = 'transparent'

    const W = c.width / this.pixelScale, H = c.height / this.pixelScale
    const cx = W / 2, cy = H / 2
    const uiScale = THREE.MathUtils.clamp(Math.min(W / 1920, H / 1080), 0.75, 1.35)
    const edgePadX = Math.round(THREE.MathUtils.clamp(W * 0.014, 10, 34))
    const edgePadY = Math.round(THREE.MathUtils.clamp(H * 0.014, 8, 24))
    const headingBandH = Math.round(THREE.MathUtils.clamp(30 * uiScale, 22, 38))
    const bottomInfoReserve = Math.round(THREE.MathUtils.clamp(68 * uiScale, 52, 92))
    const sideTapeOffset = Math.round(THREE.MathUtils.clamp(W * 0.24, 170, 370))
    const airspeedX = Math.max(edgePadX, Math.round(cx - sideTapeOffset - 22))
    const altimeterX = Math.min(W - edgePadX - 44, Math.round(cx + sideTapeOffset - 22))
    const gMeterX = airspeedX + 2
    const leftInfoX = airspeedX + 2
    const radarW = Math.round(THREE.MathUtils.clamp(230 * uiScale, 200, 290))
    const radarH = Math.round(THREE.MathUtils.clamp(180 * uiScale, 160, 230))
    // Sensors flank the aircraft, just below it: close enough to read without
    // leaving the fight, while the chase-view airframe itself stays clear.
    const sensorOffsetX = Math.round(THREE.MathUtils.clamp(250 * uiScale, 205, 330))
    const sensorCy = Math.round(H * 0.77)
    const radarX = Math.round(cx + sensorOffsetX - radarW / 2)
    const radarY = Math.round(sensorCy - radarH / 2)
    const threatR = Math.round(radarH / 2 - 6)
    const threatCx = Math.round(cx - sensorOffsetX)
    const threatCy = sensorCy
    // The targeting-pod FLIR square owns the top-right corner while the pod is
    // on, so the weapon TTI panel steps left of it instead of hiding under it.
    const flirSize = Math.round(180 * uiScale)
    const ttiPanelX = player.targetingPod.state.active
      ? W - edgePadX - flirSize - Math.round(8 * uiScale) - 146
      : W - edgePadX - 146
    const ttiPanelY = edgePadY + headingBandH + 6
    const larX = THREE.MathUtils.clamp(
      Math.round(altimeterX - THREE.MathUtils.clamp(58 * uiScale, 44, 74)),
      Math.round(cx + 68),
      W - edgePadX - 12
    )
    const larY = THREE.MathUtils.clamp(
      Math.round(cy - 118 * uiScale),
      ttiPanelY + 66,
      H - bottomInfoReserve - 134 - 16
    )
    const weaponsY = H - edgePadY
    const cmdsY = weaponsY - Math.round(36 * uiScale)

    const fuelFrac = state.fuelKg / Math.max(player.spec.mass.fuelCapacityKg, 1)

    // First-person reads its information off the modelled cockpit displays
    // (glass HUD combiner + MFDs). The flat canvas only carries the can't-miss
    // safety cues that have no natural home on glass.
    // Autopilot status reads the same in both views.
    this.drawAutopilotStatus(ctx, edgePadX, edgePadY, uiScale)

    this.drawCombatAlerts(ctx, camera, W, H)
    if (!this.isExternal) {
      this.drawCockpitSafetyNet(ctx, cx, edgePadY, headingBandH, fuelFrac, selectedWeapon, gunRounds)
      // Guidance a pilot needs without leaving the cockpit: where to fly next,
      // the current leg, warning captions and practice cues.
      if (this.missionStatus) {
        this.drawMissionPanel(ctx, W - edgePadX, headingBandH + edgePadY + 4, uiScale)
        if (camera && this.missionStatus.waypoint) {
          this.drawWaypointMarker(ctx, camera, this.missionStatus.waypoint, W, H, uiScale)
        }
      }
      if (this.phaseBanner) {
        this.drawPhaseBanner(ctx, cx, edgePadY + headingBandH + Math.round(60 * uiScale), uiScale)
      }
      this.drawCaptions(ctx, cx, H * 0.56, uiScale)
      this.drawStickIndicator(ctx, edgePadX, H * 0.55, uiScale)
      this.drawPracticeLines(ctx, edgePadX, H * 0.22, uiScale)
      if (camera) {
        if (this.hmd.enabled) {
          this.hmd.draw({
            ctx, camera, W, H,
            player,
            entityManager: this.entityManager,
            localNetworkId: this.localNetworkId,
          })
        } else {
          this.drawHelmetCue(ctx, camera, W, H)
        }
      }
      return
    }

    // ── Primary flight/status overlay (external / chase view) ────────────────
    // Heading tape — top center
    drawHeadingTape(ctx, cx, edgePadY, state.headingDeg)

    // Attitude indicator — center
    // Windowed so only the rungs near the nose show; a full-height ladder
    // reads as a lattice painted over the aircraft in the chase view.
    drawAttitudeIndicator(ctx, cx, cy, state.pitchDeg, state.rollDeg, 6, { windowDeg: 16 })

    // IAS tape — left (iasKts → convert to m/s for drawAirspeed which shows knots internally)
    drawAirspeed(ctx, airspeedX, cy, state.iasKts * 0.51444)

    // Altimeter tape — right (radar altitude when low, baro above the RA ceiling)
    drawAltimeter(ctx, altimeterX, cy, state.altitudeM, getAGLM(state.positionNED))

    // G-meter — lower left
    // Fixed below the airspeed tape (120 px tall) so it never runs into its labels.
    drawGMeter(ctx, gMeterX, cy + 80, state.gCurrent, state.gMax, {
      reserveFraction: player.gloc.state.reserveFraction,
      agsmStrain: player.gloc.state.agsmStrain,
      incapacitated: player.gloc.state.incapacitated,
    })
    if (state.gLimiterOff) {
      // Under the G readout and physio bar, so the number it explains is right above it.
      ctx.save()
      ctx.fillStyle = HUD_AMBER
      ctx.font = 'bold 11px monospace'
      ctx.fillText('G-LIM OFF', gMeterX, cy + 80 + 40)
      ctx.restore()
    }

    // Engine column — throttle and fuel bars stand just outboard of the
    // airspeed tape, out of the centre of the screen.
    const engineBarH = Math.round(80 * uiScale)
    const engineY = Math.round(cy - engineBarH / 2)
    const throttleX = Math.max(edgePadX + 4, airspeedX - 58)
    drawThrottleBar(
      ctx,
      throttleX,
      engineY,
      state.throttle,
      player.spec.engine.afterburnerThrottleMin,
      uiScale,
    )

    drawFuelGauge(
      ctx,
      throttleX + 28,
      engineY,
      state.fuelKg,
      player.spec.mass.fuelCapacityKg,
      uiScale,
      state.fuelDumping,
      player.externalFuelKg,
    )

    // Thrust-to-weight under the engine column: above 1.0 the jet can accelerate going straight up.
    ctx.save()
    ctx.font = 'bold 11px monospace'
    ctx.fillStyle = HUD_GREEN
    ctx.fillText(`T/W ${player.thrustToWeight().toFixed(2)}`, throttleX, engineY + engineBarH + 28)
    ctx.restore()

    // Mach — beside the airspeed tape
    ctx.fillStyle = HUD_GREEN
    ctx.fillText(`M ${state.mach.toFixed(2)}`, leftInfoX, cy - 66)

    // VVI — beside the altimeter tape
    const vvi = Math.round(state.vviMps * 196.85)
    ctx.fillText(`VVI ${vvi >= 0 ? '+' : ''}${vvi}`, altimeterX + 2, cy + 80 * uiScale)

    // Flight path marker — screen-fixed from alpha/beta, matches the fixed ladder.
    const betaPx  = (state.betaDeg  / 60) * (W / 2)
    const alphaPx = (state.alphaDeg / 40) * (H / 2)
    this.drawFpmGlyph(ctx, cx + betaPx, cy - alphaPx)

    // Chase view only: a world-anchored nose reticle so the airframe's true
    // pointing is readable against the screen-fixed ladder.
    if (camera && this.isExternal) this.drawNoseReticle(ctx, camera, W, H)

    // Master caution / warning — consolidated advisory line under the heading tape.
    this.drawMasterCaution(ctx, cx, edgePadY + headingBandH + 4, fuelFrac)

    // Weapons status — bottom left
    drawWeaponsStatus(ctx, edgePadX, weaponsY, stores, selectedWeapon, gunRounds)

    // Dim backing so both scopes read against a bright sky or terrain.
    ctx.save()
    ctx.fillStyle = 'rgba(0, 12, 4, 0.45)'
    ctx.fillRect(radarX, radarY, radarW, radarH)
    ctx.beginPath()
    ctx.arc(threatCx, threatCy, threatR + 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // Radar B-scope — right of the aircraft (with DLZ staple for the selected missile)
    drawRadarScope(ctx, radarX, radarY, radarW, radarH, radar, state.positionNED, state.attitudeQuat, state.velocityNED, this.computeRadarDLZ(), this.datalinkGuidedTrackIds())

    // RWR threat ring — left of the aircraft
    drawThreatDisplay(ctx, threatCx, threatCy, rwr, performance.now() / 1000, this.rwrDisplayState, threatR)
    this.drawMissileTTIPanel(ctx, ttiPanelX, ttiPanelY)
    this.drawLAR(ctx, larX, larY)

    // Targeting pod FLIR view — top-right corner overlay when active
    if (player.targetingPod.state.active) {
      const flirX = W - edgePadX - flirSize
      const flirY = headingBandH + edgePadY + 4
      // Draw into a temporary offscreen canvas to keep coordinate math local
      ctx.save()
      ctx.translate(flirX, flirY)
      // Border
      ctx.strokeStyle = '#00ff44'
      ctx.lineWidth = 1
      ctx.strokeRect(0, 0, flirSize, flirSize)
      ctx.beginPath()
      ctx.rect(0, 0, flirSize, flirSize)
      ctx.clip()
      drawFLIRPage(ctx, flirSize, flirSize, player.targetingPod.state, state.positionNED, this.entityManager.getGroundTargets(), state.attitudeQuat, this.flirImage)
      ctx.restore()
    }

    // ── Bottom-center status strip (gear / flaps / brakes) ──────────────────
    // Dark-cockpit rule: an item only appears when it is out of its clean
    // cruise state. Gear up, flaps up, brakes off is the normal fighting
    // configuration and earns no ink.
    {
      const items: { label: string; color: string }[] = []
      if (state.gearDown) items.push({ label: 'GEAR', color: '#00ff44' })
      if (state.flaps > 0) {
        const blownBack = state.iasKts > FLAP_PLACARD_KTS[state.flaps]
        items.push({ label: state.flaps === 1 ? 'FLAP TO' : 'FLAP LDG', color: blownBack ? '#ffaa00' : '#00ff44' })
      }
      if (state.speedBrake) items.push({ label: 'SB', color: '#00ff44' })
      if (state.brakeHeld) items.push({ label: 'BRK', color: '#00ff44' })

      if (items.length > 0) {
        ctx.save()
        ctx.font = '11px monospace'
        ctx.textBaseline = 'alphabetic'
        ctx.textAlign = 'left'
        const boxH = 16, padX = 5, gap = 4
        const widths = items.map(it => Math.ceil(ctx.measureText(it.label).width) + padX * 2)
        const total = widths.reduce((sum, w) => sum + w, 0) + gap * (items.length - 1)
        const stripY = H - Math.max(10, edgePadY - 2)
        let x = Math.round(cx - total / 2)
        items.forEach((it, i) => {
          const w = widths[i]!
          ctx.fillStyle = it.color
          ctx.fillRect(x, stripY - boxH + 2, w, boxH)
          ctx.fillStyle = '#000'
          ctx.fillText(it.label, x + padX, stripY - 1)
          x += w + gap
        })
        ctx.restore()
      }
    }

    // ── CMDS counters (lower left, above weapons panel) ───────────────────────
    ctx.font = '11px monospace'
    const cmdsX = edgePadX
    const flareCount = player.cmds.flareCount
    const chaffCount = player.cmds.chaffCount
    const flareColor = flareCount === 0 ? '#ff4444' : flareCount <= 5 ? '#ffaa00' : '#00ff44'
    const chaffColor = chaffCount === 0 ? '#ff4444' : chaffCount <= 5 ? '#ffaa00' : '#00ff44'
    ctx.fillStyle = '#88bb88'
    ctx.fillText('FLARE', cmdsX, cmdsY)
    ctx.fillStyle = flareColor
    ctx.fillText(String(flareCount).padStart(3, ' '), cmdsX + 40, cmdsY)
    ctx.fillStyle = '#88bb88'
    ctx.fillText('CHAFF', cmdsX, cmdsY + 14)
    ctx.fillStyle = chaffColor
    ctx.fillText(String(chaffCount).padStart(3, ' '), cmdsX + 40, cmdsY + 14)

    // Selected program and mode beside the counters. SEMI is amber because the
    // jet will spend stock on its own; the program flashes while it runs.
    const prog = player.cmdsProgrammer
    ctx.fillStyle = prog.running ? '#ffffff' : '#88bb88'
    ctx.fillText(prog.program.name, cmdsX + 70, cmdsY)
    ctx.fillStyle = prog.mode === 'SEMI' ? '#ffaa00' : '#88bb88'
    ctx.fillText(prog.mode, cmdsX + 70, cmdsY + 14)

    // Decoy-success flash: "DECOY" in bright amber with fade-out
    if (this.decoyFlashRemainSec > 0 && this.decoyFlashType) {
      const alpha = Math.min(1, this.decoyFlashRemainSec * 2)
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.font = 'bold 13px monospace'
      ctx.fillStyle = '#ffcc00'
      ctx.fillText('DECOY', cmdsX, cmdsY + 30)
      ctx.restore()
    }

    // ── Wingman command indicator (upper-left, below heading tape) ───────────
    if (this.entityManager.getWingmen().length > 0) {
      const wmCmd = this.entityManager.getLastWingmanCommand()
      const wmCmdKey = wmCmd ?? '----'
      if (wmCmdKey !== this.lastWmCmdSeen) {
        if (wmCmd !== null) this.wmCmdFlashRemainSec = 2.0
        this.lastWmCmdSeen = wmCmdKey
      }
      const wmFlashing = this.wmCmdFlashRemainSec > 0
      const wmX = edgePadX
      const wmY = edgePadY + headingBandH + 18
      const badgeW = 56, badgeH = 16
      ctx.font = '11px monospace'
      ctx.fillStyle = '#226644'
      ctx.textAlign = 'left'
      ctx.fillText('WM', wmX, wmY - 1)
      const badgeX = wmX + 22
      if (wmFlashing) {
        ctx.fillStyle = '#00ff44'
        ctx.fillRect(badgeX, wmY - badgeH + 2, badgeW, badgeH)
        ctx.fillStyle = '#000'
        ctx.fillText(wmCmdKey, badgeX + 4, wmY - 1)
      } else {
        ctx.strokeStyle = wmCmd !== null ? '#00ff44' : '#226644'
        ctx.lineWidth = 1
        ctx.strokeRect(badgeX, wmY - badgeH + 2, badgeW, badgeH)
        ctx.fillStyle = wmCmd !== null ? '#00ff44' : '#226644'
        ctx.fillText(wmCmdKey, badgeX + 4, wmY - 1)
      }
    }

    // ── Airframe damage readout (upper-left, clear of the wingman badge) ─────
    const dmg = player.damage
    if (overallDamage(dmg) > 0.01 || dmg.onFire || dmg.engines.some(e => e.failed) ||
        dmg.wingLeftLost || dmg.wingRightLost || dmg.tailLost) {
      const dmgY = edgePadY + headingBandH + (this.entityManager.getWingmen().length > 0 ? 46 : 26)
      drawDamagePanel(ctx, edgePadX, dmgY, player.damage, uiScale)
    }

    ctx.strokeStyle = '#00ff44'
    ctx.fillStyle   = '#00ff44'
    ctx.font        = '12px monospace'

    // STT lock cues — world-space projection
    if (camera && radar.mode === 'STT' && radar.sttTargetId) {
      const enemies = this.entityManager.getHostiles()
      const target = enemies.find(e => e.entityId === radar.sttTargetId)
      // Play the lock-acquisition animation once when a new STT lock is taken.
      if (radar.sttTargetId !== this.sttAcquire.id) {
        this.sttAcquire = { id: radar.sttTargetId, startMs: performance.now() }
      }
      if (target) {
        this.drawTargetDesignator(ctx, camera, target, W, H)
        this.drawMissileLeadIndicator(ctx, camera, target, W, H)
      }
    } else if (this.sttAcquire.id !== null) {
      this.sttAcquire = { id: null, startMs: 0 }
    }

    // The gunsight does not need a radar lock.
    if (camera) this.drawGunFunnel(ctx, camera, W, H)
    if (camera) this.drawSituationalMarkers(ctx, camera, W, H)
    if (camera) this.drawTGPMarker(ctx, camera, W, H)

    // Landing aids — AoA indexer (gear down) + radar altitude (low)
    drawLandingAids(ctx, cx, cy, uiScale, state, getAGLM(state.positionNED), player.spec.approachAoADeg)

    // Kill feed sits below the FLIR's maximum extent so it is never covered
    // when a player turns the targeting pod on.
    drawKillFeed(
      ctx,
      W - edgePadX,
      headingBandH + edgePadY + 4 + flirSize + Math.round(10 * uiScale),
      this.killFeed,
      uiScale,
    )

    if (this.missionStatus) {
      const feedBottom =
        headingBandH + edgePadY + 4 + flirSize + Math.round(10 * uiScale) +
        this.killFeed.length * Math.round(15 * uiScale)
      const panelY = player.targetingPod.state.active || this.killFeed.length > 0
        ? feedBottom + Math.round(8 * uiScale)
        : headingBandH + edgePadY + 4
      this.drawMissionPanel(ctx, W - edgePadX, panelY, uiScale)
      if (camera && this.missionStatus.waypoint) {
        this.drawWaypointMarker(ctx, camera, this.missionStatus.waypoint, W, H, uiScale)
      }
    }
    if (this.phaseBanner) {
      this.drawPhaseBanner(ctx, cx, edgePadY + headingBandH + Math.round(60 * uiScale), uiScale)
    }
    this.drawCaptions(ctx, cx, H - Math.round(110 * uiScale), uiScale)
    this.drawPracticeLines(ctx, edgePadX, H * 0.22, uiScale)

    if (this.matchScores) {
      this.drawMatchScore(ctx, cx, edgePadY + headingBandH + Math.round(18 * uiScale), uiScale)
    }

    if (this.linkRttMs !== null) {
      // Above the CMDS counters; the bottom line belongs to the weapons readout.
      this.drawLinkQuality(ctx, edgePadX, cmdsY - Math.round(18 * uiScale), uiScale)
    }

    if (this.scoreboardHeld) {
      drawScoreboard(
        ctx, cx, edgePadY + headingBandH + Math.round(48 * uiScale), this.scoreboardRows, uiScale,
        this.ffaScore !== null,
      )
    }

    // Drawn last so nothing paints over them.
    if (this.hitDealtRemainSec > 0) this.drawHitDealtMarker(ctx, cx, cy, uiScale)
    if (this.killFlashRemainSec > 0) this.drawKillConfirmation(ctx, cx, cy, uiScale)
    if (this.hitFlashRemainSec > 0) this.drawHitFlash(ctx, W, H)
  }

  /**
   * Confirmation that our rounds connected: four ticks converging on the aim
   * point. Deliberately the inverse of [drawHitFlash] — that one is red and at
   * the edges, this one is white and at the centre — so "I hit him" and "he hit
   * me" can never be confused at a glance.
   */
  private drawHitDealtMarker(ctx: CanvasRenderingContext2D, cx: number, cy: number, uiScale: number): void {
    const t = this.hitDealtRemainSec / this.hitDealtHoldSec
    const missile = this.hitDealtWeapon === 'MISSILE'
    // The marker springs outward as it fades, so overlapping gun hits still read
    // as separate impacts rather than one static cross.
    const inner = Math.round((missile ? 13 : 8) * uiScale) + (1 - t) * 5 * uiScale
    const len = Math.round((missile ? 11 : 6) * uiScale)

    ctx.save()
    ctx.globalAlpha = Math.min(1, t * 1.4)
    ctx.strokeStyle = missile ? '#ffdd55' : '#ffffff'
    ctx.lineWidth = Math.max(1, Math.round((missile ? 2.5 : 1.6) * uiScale))
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const x = cx + sx * inner
      const y = cy + sy * inner
      ctx.moveTo(x, y)
      ctx.lineTo(x + sx * len, y + sy * len)
    }
    ctx.stroke()
    ctx.restore()
  }

  /**
   * `BLUE 12 — 9 RED  /25` under the heading tape. Our own side is brightened
   * so the number that matters is findable without reading both.
   */
  private drawMatchScore(ctx: CanvasRenderingContext2D, cx: number, y: number, uiScale: number): void {
    const scores = this.matchScores
    if (!scores) return
    const fontPx = Math.round(14 * uiScale)

    if (this.ffaScore) {
      const { ownKills, leaderKills } = this.ffaScore
      ctx.save()
      ctx.font = `bold ${fontPx}px monospace`
      ctx.textBaseline = 'alphabetic'
      ctx.textAlign = 'center'
      ctx.fillStyle = ownKills >= leaderKills ? '#00ff88' : '#cceecc'
      ctx.fillText(`YOU ${ownKills}  ·  LEADER ${leaderKills}`, cx, y + fontPx)
      if (this.matchScoreLimit > 0) {
        ctx.font = `${Math.round(9 * uiScale)}px monospace`
        ctx.fillStyle = '#66aa88'
        ctx.fillText(`FIRST TO ${this.matchScoreLimit}`, cx, y + fontPx + Math.round(11 * uiScale))
      }
      ctx.restore()
      return
    }

    ctx.save()
    ctx.font = `bold ${fontPx}px monospace`
    ctx.textBaseline = 'alphabetic'
    const gap = Math.round(10 * uiScale)

    ctx.textAlign = 'right'
    ctx.fillStyle = this.localTeam === 'BLUE' ? '#9ccbff' : '#5f86b5'
    ctx.fillText(`\u25c6 BLUE ${scores.BLUE}`, cx - gap, y + fontPx)

    ctx.textAlign = 'center'
    ctx.fillStyle = '#66aa88'
    ctx.fillText('—', cx, y + fontPx)

    ctx.textAlign = 'left'
    ctx.fillStyle = this.localTeam === 'RED' ? '#ffa0a0' : '#b56f6f'
    ctx.fillText(`${scores.RED} RED \u25c7`, cx + gap, y + fontPx)

    if (this.matchScoreLimit > 0) {
      ctx.textAlign = 'center'
      ctx.font = `${Math.round(9 * uiScale)}px monospace`
      ctx.fillStyle = '#66aa88'
      ctx.fillText(`FIRST TO ${this.matchScoreLimit}`, cx, y + fontPx + Math.round(11 * uiScale))
    }
    ctx.restore()
  }

  /**
   * `LINK 42ms` bottom-left, amber then red as it degrades.
   *
   * The stale timer matters as much as the ping: a link can show a healthy RTT
   * while snapshots have stopped arriving, and that is exactly when remote
   * aircraft are being extrapolated and will jump when the truth lands.
   */
  private drawLinkQuality(ctx: CanvasRenderingContext2D, x: number, y: number, uiScale: number): void {
    const rtt = this.linkRttMs
    if (rtt === null) return
    const stalled = this.linkStaleSec > 1
    const fontPx = Math.round(10 * uiScale)

    ctx.save()
    ctx.font = `${fontPx}px monospace`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = stalled || rtt > 250 ? '#ff6666' : rtt > 120 ? '#ffcc66' : '#66aa88'
    const label = stalled
      ? `LINK ${Math.round(rtt)}ms  NO DATA ${this.linkStaleSec.toFixed(1)}s`
      : `LINK ${Math.round(rtt)}ms`
    ctx.fillText(label, x, y)
    ctx.restore()
  }

  /** Expanding ring + callout when something we shot at comes apart. */
  /** Right-aligned list of the current leg's objectives. */
  private drawMissionPanel(ctx: CanvasRenderingContext2D, right: number, top: number, uiScale: number): void {
    const status = this.missionStatus
    if (!status) return
    const lineH = Math.round(14 * uiScale)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'top'
    ctx.font = `bold ${Math.round(11 * uiScale)}px monospace`
    ctx.fillStyle = '#aaffcc'
    ctx.fillText(status.title, right, top)
    let y = top + lineH + 2
    ctx.font = `${Math.round(11 * uiScale)}px monospace`
    for (const o of status.objectives) {
      ctx.fillStyle = o.done ? '#448855' : o.optional ? '#99bb99' : '#00ff44'
      ctx.fillText(`${o.text}${o.optional ? ' (opt)' : ''} ${o.done ? '■' : '□'}`, right, y)
      y += lineH
      if (o.detail) {
        ctx.fillStyle = '#ffe66d'
        ctx.fillText(o.detail, right, y)
        y += lineH
      }
    }
    ctx.restore()
  }

  /** Steering diamond over the next waypoint, at the pilot's own altitude. */
  private drawWaypointMarker(
    ctx: CanvasRenderingContext2D,
    camera: THREE.PerspectiveCamera,
    wp: MissionWaypoint,
    W: number,
    H: number,
    uiScale: number,
  ): void {
    const p = this.player.state.positionNED
    const screen = this.projectNEDToScreen(camera, [wp.north, wp.east, p[2]], W, H)
    if (!screen || screen.x < 0 || screen.x > W || screen.y < 0 || screen.y > H) return
    const r = Math.round(9 * uiScale)
    ctx.save()
    ctx.strokeStyle = '#ffe66d'
    ctx.fillStyle = '#ffe66d'
    ctx.lineWidth = Math.max(1, Math.round(1.5 * uiScale))
    ctx.beginPath()
    ctx.moveTo(screen.x, screen.y - r)
    ctx.lineTo(screen.x + r, screen.y)
    ctx.lineTo(screen.x, screen.y + r)
    ctx.lineTo(screen.x - r, screen.y)
    ctx.closePath()
    ctx.stroke()
    ctx.font = `bold ${Math.round(11 * uiScale)}px monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    const nm = Math.hypot(wp.north - p[0], wp.east - p[1]) / 1852
    ctx.fillText(`${wp.label} ${nm.toFixed(1)}`, screen.x, screen.y + r + 3)
    ctx.restore()
  }

  private drawCaptions(ctx: CanvasRenderingContext2D, cx: number, y: number, uiScale: number): void {
    if (this.captions.length === 0) return
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.font = `bold ${Math.round(15 * uiScale)}px monospace`
    let ly = y
    for (const c of this.captions) {
      const label = c.priority >= 3 ? `WARNING  ${c.text}` : c.priority === 2 ? `CAUTION  ${c.text}` : c.text
      const w = ctx.measureText(label).width + 16 * uiScale
      const h = Math.round(22 * uiScale)
      ctx.globalAlpha = Math.min(1, c.remainSec / 0.5)
      ctx.fillStyle = 'rgba(0,0,0,0.7)'
      ctx.fillRect(cx - w / 2, ly - h, w, h)
      ctx.fillStyle = c.priority >= 3 ? '#ff5544' : c.priority === 2 ? '#ffc040' : '#a8ffc8'
      ctx.fillText(label, cx, ly - 3 * uiScale)
      ly -= h + 4 * uiScale
    }
    ctx.restore()
  }

  /** Small box showing where the keyboard has put the stick. Amber while fine-adjusting. */
  private drawStickIndicator(ctx: CanvasRenderingContext2D, x: number, y: number, uiScale: number): void {
    if (this.isExternal) return
    const size = Math.round(44 * uiScale)
    const color = this.stick.fine ? '#ffc040' : '#00ff44'
    ctx.save()
    ctx.globalAlpha = 0.8
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.strokeRect(x, y, size, size)
    ctx.beginPath()
    ctx.moveTo(x + size / 2, y + 3)
    ctx.lineTo(x + size / 2, y + size - 3)
    ctx.moveTo(x + 3, y + size / 2)
    ctx.lineTo(x + size - 3, y + size / 2)
    ctx.globalAlpha = 0.3
    ctx.stroke()
    ctx.globalAlpha = 1
    const px = x + size / 2 + this.stick.roll * (size / 2 - 4)
    const py = y + size / 2 + this.stick.pitch * (size / 2 - 4)
    ctx.fillStyle = color
    ctx.fillRect(px - 3, py - 3, 6, 6)
    ctx.font = `${Math.round(10 * uiScale)}px monospace`
    ctx.textBaseline = 'top'
    ctx.fillText(this.stick.fine ? 'STICK  FINE' : 'STICK', x, y + size + 3)
    ctx.restore()
  }

  private drawPracticeLines(ctx: CanvasRenderingContext2D, x: number, y: number, uiScale: number): void {
    if (this.practiceLines.length === 0) return
    ctx.save()
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.font = `bold ${Math.round(12 * uiScale)}px monospace`
    ctx.fillStyle = '#ffe66d'
    this.practiceLines.forEach((line, i) => ctx.fillText(line, x, y + i * Math.round(16 * uiScale)))
    ctx.restore()
  }

  private drawPhaseBanner(ctx: CanvasRenderingContext2D, cx: number, y: number, uiScale: number): void {
    const b = this.phaseBanner
    if (!b) return
    const fadeIn = Math.min(1, (HUD.PHASE_BANNER_SEC - b.remainSec) / 0.4)
    const fadeOut = Math.min(1, b.remainSec / 1.0)
    ctx.save()
    ctx.globalAlpha = Math.max(0, Math.min(fadeIn, fadeOut))
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.font = `bold ${Math.round(18 * uiScale)}px monospace`
    ctx.fillStyle = '#ffe66d'
    ctx.fillText(b.title, cx, y)
    ctx.font = `${Math.round(12 * uiScale)}px monospace`
    ctx.fillStyle = '#cceecc'
    // Radio lines can be long: wrap at ~70 characters.
    const words = b.message.split(' ')
    let line = ''
    let ly = y + Math.round(26 * uiScale)
    for (const w of words) {
      if ((line + ' ' + w).length > 70 && line) {
        ctx.fillText(line, cx, ly)
        ly += Math.round(16 * uiScale)
        line = w
      } else {
        line = line ? `${line} ${w}` : w
      }
    }
    if (line) ctx.fillText(line, cx, ly)
    ctx.restore()
  }

  private drawKillConfirmation(ctx: CanvasRenderingContext2D, cx: number, cy: number, uiScale: number): void {
    const t = this.killFlashRemainSec / HUD.KILL_FLASH_SEC
    ctx.save()
    ctx.globalAlpha = t
    ctx.strokeStyle = '#ffdd55'
    ctx.lineWidth = Math.max(1, Math.round(2 * uiScale))
    ctx.beginPath()
    ctx.arc(cx, cy, (18 + (1 - t) * 46) * uiScale, 0, Math.PI * 2)
    ctx.stroke()

    ctx.fillStyle = '#ffdd55'
    ctx.font = `bold ${Math.round(15 * uiScale)}px monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('SPLASH', cx, cy - Math.round(74 * uiScale))
    ctx.restore()
  }

  /**
   * Red edge vignette on taking damage. Around the border rather than over the
   * centre so it cannot hide the target you are fighting, and short enough that
   * a sustained gun burst reads as a stutter of impacts.
   */
  private drawHitFlash(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const t = this.hitFlashRemainSec / 0.45
    const peak = 0.20 + Math.min(0.35, this.hitFlashSeverity * 0.35)
    const alpha = peak * t * t

    const inset = Math.min(W, H) * 0.34
    const grad = ctx.createRadialGradient(W / 2, H / 2, inset, W / 2, H / 2, Math.max(W, H) * 0.62)
    grad.addColorStop(0, 'rgba(255,32,32,0)')
    grad.addColorStop(1, `rgba(255,32,32,${alpha.toFixed(3)})`)

    ctx.save()
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }

  private drawGunFunnel(
    ctx: CanvasRenderingContext2D,
    camera: THREE.PerspectiveCamera,
    W: number,
    H: number
  ): void {
    const gunSpec = this.player.spec.gunSpec
    const lead = this.player.gunSight.solution
    if (!gunSpec || !lead || this.player.gun.getRoundsRemaining() <= 0) {
      // Snap to the next target rather than sweeping across from the last one.
      this.gunFunnelState.initialized = false
      this.gunFunnelState.prevTier = null
      return
    }
    const target = lead.target

    const leadScreen = this.projectNEDToScreen(camera, lead.aimPointNED, W, H)
    if (!leadScreen) return

    const rangeM = lead.slantRangeM
    const tofSec = lead.timeOfFlightSec
    // Range tier drives colour + animation: amber, green pulse, then SHOOT.
    const tier = lead.tier
    const wingspanM = Math.max(4, target.spec.mass.wingspanM)
    const horizontalFovRad = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5) * camera.aspect)
    const pxPerRad = W / horizontalFovRad
    const nearRangeM = 180
    const farRangeM = THREE.MathUtils.clamp(gunSpec.maxRangeM * 0.8, 800, 1600)
    const nowMs = performance.now()
    const dtSec = this.gunFunnelState.lastTsMs > 0
      ? Math.min(0.1, Math.max(0.001, (nowMs - this.gunFunnelState.lastTsMs) / 1000))
      : 1 / 60
    this.gunFunnelState.lastTsMs = nowMs

    // Lighter smoothing up close where the geometry changes fastest, heavier at
    // long range where the solution is noisier and less urgent.
    const pipperTimeConstant = THREE.MathUtils.clamp(0.05 + tofSec * 0.05, 0.05, 0.12)
    const pipperTrackAlpha = this.computeSmoothingAlpha(dtSec, pipperTimeConstant)
    const rangeTrackAlpha = this.computeSmoothingAlpha(dtSec, 0.18)

    if (!this.gunFunnelState.initialized) {
      this.gunFunnelState.x = leadScreen.x
      this.gunFunnelState.y = leadScreen.y
      this.gunFunnelState.fitY = leadScreen.y
      this.gunFunnelState.rangeM = rangeM
      this.gunFunnelState.tofSec = tofSec
      this.gunFunnelState.initialized = true
    } else {
      this.gunFunnelState.x = THREE.MathUtils.lerp(this.gunFunnelState.x, leadScreen.x, pipperTrackAlpha)
      this.gunFunnelState.y = THREE.MathUtils.lerp(this.gunFunnelState.y, leadScreen.y, pipperTrackAlpha)
      this.gunFunnelState.rangeM = THREE.MathUtils.lerp(this.gunFunnelState.rangeM, rangeM, rangeTrackAlpha)
      this.gunFunnelState.tofSec = THREE.MathUtils.lerp(this.gunFunnelState.tofSec, tofSec, rangeTrackAlpha)
    }

    // ── Animation timers ────────────────────────────────────────────────────
    const tierRank = { FAR: 0, IN: 1, PK: 2 }
    if (
      this.gunFunnelState.prevTier !== null &&
      tierRank[tier] > tierRank[this.gunFunnelState.prevTier]
    ) {
      this.gunFunnelState.enterFlashSec = GUN_FUNNEL_ENTER_FLASH_SEC
    }
    this.gunFunnelState.prevTier = tier
    this.gunFunnelState.enterFlashSec = Math.max(0, this.gunFunnelState.enterFlashSec - dtSec)
    const pulseHz = tier === 'PK' ? 2.8 : 1.3
    this.gunFunnelState.pulsePhase = (this.gunFunnelState.pulsePhase + dtSec * pulseHz) % 1
    const pulse = 0.5 - 0.5 * Math.cos(this.gunFunnelState.pulsePhase * Math.PI * 2) // 0→1→0
    const enterFlash = this.gunFunnelState.enterFlashSec / GUN_FUNNEL_ENTER_FLASH_SEC // 1→0

    const baseColor = tier === 'FAR' ? HUD_AMBER : HUD_GREEN
    const fx = this.gunFunnelState.x
    const fy = this.gunFunnelState.y

    const funnelTopY = fy - 12
    const funnelHeightPx = THREE.MathUtils.clamp(H * 0.2, 95, 165)
    const railSteps = 18
    const leftRail: Array<{ x: number; y: number }> = []
    const rightRail: Array<{ x: number; y: number }> = []
    for (let i = 0; i < railSteps; i++) {
      const t = i / (railSteps - 1)
      const sampleRangeM = THREE.MathUtils.lerp(farRangeM, nearRangeM, t)
      const halfWidthPx = THREE.MathUtils.clamp(Math.atan2(wingspanM * 0.5, sampleRangeM) * pxPerRad, 9, W * 0.34)
      const y = funnelTopY + t * funnelHeightPx
      leftRail.push({ x: fx - halfWidthPx, y })
      rightRail.push({ x: fx + halfWidthPx, y })
    }

    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.textAlign = 'left'

    const tracePath = (pts: Array<{ x: number; y: number }>) => {
      ctx.beginPath()
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.stroke()
    }

    // Faint fill so the funnel shape reads at a glance against the world.
    ctx.beginPath()
    leftRail.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    for (let i = rightRail.length - 1; i >= 0; i--) ctx.lineTo(rightRail[i]!.x, rightRail[i]!.y)
    ctx.closePath()
    ctx.fillStyle = baseColor
    ctx.globalAlpha = tier === 'FAR' ? 0.04 : 0.07 + 0.03 * pulse
    ctx.fill()

    // Reference rails — quiet backdrop.
    ctx.globalAlpha = tier === 'FAR' ? 0.5 : 0.4
    ctx.strokeStyle = baseColor
    ctx.lineWidth = 1.5
    tracePath(leftRail)
    tracePath(rightRail)

    // Range reference gates.
    for (const gateRangeM of [1200, 900, 600, 400]) {
      const gateT = THREE.MathUtils.clamp((farRangeM - gateRangeM) / Math.max(1, farRangeM - nearRangeM), 0, 1)
      const gateY = funnelTopY + gateT * funnelHeightPx
      const gateHalfWidthPx = THREE.MathUtils.clamp(Math.atan2(wingspanM * 0.5, Math.max(nearRangeM, gateRangeM)) * pxPerRad, 9, W * 0.34)
      ctx.beginPath()
      ctx.moveTo(fx - gateHalfWidthPx, gateY)
      ctx.lineTo(fx - 9, gateY)
      ctx.moveTo(fx + 9, gateY)
      ctx.lineTo(fx + gateHalfWidthPx, gateY)
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // ── Sliding range caret: the stadiametric "fit" line + where-am-I marker ──
    const rangeT = THREE.MathUtils.clamp((farRangeM - this.gunFunnelState.rangeM) / Math.max(1, farRangeM - nearRangeM), 0, 1)
    const desiredFitY = funnelTopY + rangeT * funnelHeightPx
    this.gunFunnelState.fitY = THREE.MathUtils.lerp(this.gunFunnelState.fitY, desiredFitY, rangeTrackAlpha)
    const fitY = this.gunFunnelState.fitY
    const fitHalfPx = THREE.MathUtils.clamp(Math.atan2(wingspanM * 0.5, Math.max(nearRangeM, this.gunFunnelState.rangeM)) * pxPerRad, 9, W * 0.34)
    ctx.strokeStyle = baseColor
    ctx.fillStyle = baseColor
    ctx.lineWidth = tier === 'PK' ? 3 : 2
    ctx.globalAlpha = tier === 'FAR' ? 0.8 : 0.75 + 0.25 * pulse
    ctx.beginPath()
    ctx.moveTo(fx - fitHalfPx, fitY)
    ctx.lineTo(fx + fitHalfPx, fitY)
    ctx.stroke()
    // Inward chevrons at each end of the caret.
    const chev = tier === 'FAR' ? 5 : 6 + 2 * pulse
    for (const dir of [-1, 1]) {
      const ex = fx + dir * fitHalfPx
      ctx.beginPath()
      ctx.moveTo(ex + dir * chev, fitY - chev)
      ctx.lineTo(ex, fitY)
      ctx.lineTo(ex + dir * chev, fitY + chev)
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // ── Pipper: the aim point. Ring + cross ticks + state-coded centre. ──────
    const r = 9
    ctx.strokeStyle = baseColor
    ctx.fillStyle = baseColor
    ctx.lineWidth = tier === 'PK' ? 3 : 2.2

    // In-range pulse ring expanding out of the pipper.
    if (tier !== 'FAR') {
      ctx.save()
      ctx.globalAlpha = 0.55 * (1 - this.gunFunnelState.pulsePhase)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(fx, fy, r + 3 + this.gunFunnelState.pulsePhase * 12, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
    // "Just entered a firing zone" attention burst.
    if (enterFlash > 0) {
      ctx.save()
      ctx.globalAlpha = enterFlash
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(fx, fy, r + (1 - enterFlash) * 46, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    ctx.beginPath()
    ctx.arc(fx, fy, r, 0, Math.PI * 2)
    ctx.moveTo(fx - 15, fy); ctx.lineTo(fx - 5, fy)
    ctx.moveTo(fx + 5, fy); ctx.lineTo(fx + 15, fy)
    ctx.moveTo(fx, fy - 15); ctx.lineTo(fx, fy - 5)
    ctx.moveTo(fx, fy + 5); ctx.lineTo(fx, fy + 15)
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(fx, fy, 2.4, 0, Math.PI * 2)
    if (tier === 'FAR') ctx.stroke()
    else ctx.fill()

    // ── Labels: range, time-of-flight, and a firing cue. ────────────────────
    ctx.font = 'bold 12px monospace'
    ctx.fillStyle = baseColor
    ctx.fillText(`${Math.round(this.gunFunnelState.rangeM)}`, fx + 15, fy - 13)
    ctx.font = 'bold 11px monospace'
    ctx.fillText(`T${this.gunFunnelState.tofSec.toFixed(1)}`, fx + 15, fy - 1)

    const flashOn = (Math.floor(performance.now() / 125) & 1) === 0
    if (tier === 'PK' && flashOn) {
      ctx.font = 'bold 13px monospace'
      ctx.fillStyle = HUD_GREEN
      ctx.textAlign = 'center'
      ctx.fillText('SHOOT', fx, fy + 26)
    } else if (tier === 'IN') {
      ctx.font = 'bold 11px monospace'
      ctx.fillStyle = HUD_GREEN
      ctx.textAlign = 'center'
      ctx.fillText('IN RNG', fx, fy + 25)
    }
    ctx.restore()
  }

  private computeSmoothingAlpha(dtSec: number, timeConstantSec: number): number {
    return 1 - Math.exp(-dtSec / Math.max(0.001, timeConstantSec))
  }

  /** Standard "winged circle" flight-path-marker glyph at a screen point. */
  private drawFpmGlyph(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save()
    ctx.strokeStyle = HUD_GREEN
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(x, y, 5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x - 14, y); ctx.lineTo(x - 5, y)
    ctx.moveTo(x + 5, y);  ctx.lineTo(x + 14, y)
    ctx.moveTo(x, y - 5);  ctx.lineTo(x, y - 12)
    ctx.stroke()
    ctx.restore()
  }

  /** Where the nose is pointing — the key reference in the orbit camera. */
  private drawNoseReticle(
    ctx: CanvasRenderingContext2D,
    camera: THREE.PerspectiveCamera,
    W: number,
    H: number,
  ): void {
    const p = this.projectNose(camera, this.player.gunSight.solution?.slantRangeM ?? 1000, W, H)
    if (!p) return
    ctx.save()
    ctx.strokeStyle = HUD_GREEN
    ctx.fillStyle = HUD_GREEN
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(p.x, p.y, 7, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(p.x, p.y - 11); ctx.lineTo(p.x, p.y - 7)
    ctx.moveTo(p.x - 11, p.y); ctx.lineTo(p.x - 7, p.y)
    ctx.moveTo(p.x + 7, p.y);  ctx.lineTo(p.x + 11, p.y)
    ctx.stroke()
    ctx.font = 'bold 10px monospace'
    ctx.textAlign = 'left'
    ctx.fillText('NOSE', p.x + 10, p.y - 8)
    ctx.restore()
  }

  /** Screen position of the point `rangeM` down our own nose. */
  private projectNose(
    camera: THREE.PerspectiveCamera,
    rangeM: number,
    W: number,
    H: number,
  ): { x: number; y: number } | null {
    const s = this.player.state
    const nose = quatRotateVec(s.attitudeQuat, [rangeM, 0, 0])
    return this.projectNEDToScreen(camera, [
      s.positionNED[0] + nose[0],
      s.positionNED[1] + nose[1],
      s.positionNED[2] + nose[2],
    ], W, H)
  }

  /** Single consolidated caution/warning line — highest severity wins. */
  private drawMasterCaution(
    ctx: CanvasRenderingContext2D,
    cx: number,
    topY: number,
    fuelFrac: number,
  ): void {
    const rwr = this.player.rwr.state
    const s = this.player.state
    // Explicit numeric priority rather than sorting on `warn`: several cues
    // share a severity, and only one line is ever shown, so ties would resolve
    // by push order and could hide a BREAK behind an advisory.
    const cues: Array<{ text: string; warn: boolean; flash: boolean; priority: number }> = []

    const inboundMsl = rwr.threats.filter(t => t.type === 'MISSILE')
    if (inboundMsl.length > 0) {
      const closest = Math.min(...inboundMsl.map(t => t.distanceM ?? Infinity))
      if (closest < 6000) cues.push({ text: 'BREAK', warn: true, flash: true, priority: 100 })
      else cues.push({ text: 'MISSILE', warn: true, flash: true, priority: 90 })
    }
    if (fuelFrac < 0.1) cues.push({ text: 'FUEL EMERG', warn: true, flash: true, priority: 80 })
    // Bingo counts what is left in the drop tanks too; FUEL EMERG is internal only.
    else if (this.player.totalFuelKg / Math.max(this.player.spec.mass.fuelCapacityKg, 1) <= this.player.bingoFuelFraction)
      cues.push({ text: 'BINGO FUEL', warn: false, flash: true, priority: 40 })
    // Above the airframe advisories because it explains a trigger pull that did
    // nothing, but below anything that will kill the player in seconds.
    if (this.player.weaponInhibitRemainSec > 0)
      cues.push({ text: 'NO LOCK', warn: false, flash: false, priority: 50 })
    // The airframe is taking fatigue right now: ease off. Below anything that
    // kills in seconds, above the advisories.
    if (this.player.overGStressed) cues.push({ text: 'OVER G', warn: true, flash: true, priority: 60 })
    if (s.alphaDeg > 25) cues.push({ text: 'AOA', warn: false, flash: false, priority: 30 })
    if (s.gearDown && s.iasKts > 300) cues.push({ text: 'GEAR', warn: false, flash: false, priority: 20 })

    if (cues.length === 0) return
    cues.sort((a, b) => b.priority - a.priority)
    const top = cues[0]!
    const flashOn = (Math.floor(performance.now() / 250) & 1) === 0
    if (top.flash && !flashOn) return

    ctx.save()
    ctx.font = 'bold 15px monospace'
    ctx.fillStyle = top.warn ? HUD_RED : HUD_AMBER
    ctx.textAlign = 'center'
    ctx.fillText(top.text, cx, topY + 12)
    ctx.restore()
  }

  /** Ring on the bandit the helmet sight has designated; it follows head look. */
  private drawHelmetCue(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, W: number, H: number): void {
    const id = this.player.hms.state.lockedEntityId
    // A radar lock outranks the helmet, so do not mark a second target.
    if (!id || this.player.radar.getSttTargetId() || !this.getSelectedMissileStore()) return
    const target = this.entityManager.getHostiles().find(e => e.entityId === id)
    const p = target && this.projectNEDToScreen(camera, target.state.positionNED, W, H)
    if (!p) return
    ctx.save()
    ctx.strokeStyle = HUD_GREEN
    ctx.fillStyle = HUD_GREEN
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(p.x, p.y, 16, 0, Math.PI * 2)
    ctx.stroke()
    ctx.font = 'bold 11px monospace'
    ctx.textAlign = 'center'
    ctx.fillText('HMS', p.x, p.y - 20)
    ctx.restore()
  }

  /**
   * First-person flat-canvas layer: everything else lives on the glass HUD and
   * the MFDs, so this only draws the cues a pilot must not miss even when not
   * looking through the combiner.
   */
  /**
   * Autopilot annunciator, top-left: "AP" plus each engaged mode and its
   * target, and a flashing "AP OFF" for a few seconds after a disconnect the
   * pilot did not ask for from the panel.
   */
  private drawAutopilotStatus(ctx: CanvasRenderingContext2D, x: number, y: number, uiScale: number): void {
    const ap = this.player.autopilot
    if (!ap.engaged && ap.disconnectWarnSec <= 0 && !ap.notice) return
    const fontPx = Math.round(14 * uiScale)
    const flashOn = (Math.floor(performance.now() / 250) & 1) === 0
    let lineY = y
    const line = (text: string, colour: string): void => {
      ctx.fillStyle = colour
      ctx.fillText(text, x, lineY)
      lineY += fontPx + 4
    }
    ctx.save()
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.font = `bold ${fontPx}px monospace`
    if (ap.engaged) {
      // Protections taking over are amber: the jet is not doing what was selected.
      line(`AP  ${ap.annunciation()}`, ap.flyUp || ap.recovering ? HUD_AMBER : HUD_GREEN)
    }
    if (ap.flyUp) line('AP  TERRAIN — FLY-UP', HUD_AMBER)
    if (ap.speedProtect) line('AP  SPEED — NOSE DOWN', HUD_AMBER)
    if (ap.notice) {
      const text: Record<string, string> = {
        'LIMITS': 'AP  NOT ENGAGED — LIMITS',
        'WOW': 'AP  NOT ENGAGED — ON GROUND',
        'NO WPT': 'AP  NAV — NO WAYPOINT',
        'ROUTE END': 'AP  NAV — ROUTE END, HDG HOLD',
        'TERRAIN CLR': 'AP  TERRAIN CLEAR — ALT HOLD',
      }
      line(text[ap.notice] ?? ap.notice, HUD_AMBER)
    }
    if (ap.disconnectWarnSec > 0 && flashOn) {
      const why = ap.lastDisconnect === 'ENVELOPE' ? ' — LIMITS' : ap.lastDisconnect === 'GROUND' ? ' — WOW' : ''
      line(`AP OFF${why}`, HUD_AMBER)
    }
    ctx.restore()
  }

  private drawCockpitSafetyNet(
    ctx: CanvasRenderingContext2D,
    cx: number,
    edgePadY: number,
    headingBandH: number,
    fuelFrac: number,
    selectedWeapon: string,
    gunRounds: number,
  ): void {
    // Consolidated caution / warning (includes the MISSILE / BREAK launch cue).
    this.drawMasterCaution(ctx, cx, edgePadY + headingBandH + 4, fuelFrac)

    // Big can't-miss missile-launch banner, independent of the caution priority.
    const rwr = this.player.rwr.state
    const inbound = rwr.threats.filter(t => t.type === 'MISSILE')
    if (inbound.length > 0 && (Math.floor(performance.now() / 200) & 1) === 0) {
      const brg = Math.round(((inbound[0]!.azimuthDeg % 360) + 360) % 360).toString().padStart(3, '0')
      ctx.save()
      ctx.font = 'bold 20px monospace'
      ctx.fillStyle = HUD_RED
      ctx.textAlign = 'center'
      ctx.fillText(`◄ MISSILE ${brg} ►`, cx, edgePadY + headingBandH + 34)
      ctx.restore()
    }

    // Selected weapon + rounds, bottom-centre.
    const stores = this.player.state.loadedStores
    const sel = selectedWeapon.toLowerCase()
    let label: string
    if (sel === 'gun' || sel === 'm61a1' || sel === 'gsh301') {
      label = `GUN ${gunRounds}`
    } else {
      const rounds = stores
        .filter(s => s.weaponId === sel)
        .reduce((n, s) => n + s.remainingRounds, 0)
      label = `${selectedWeapon.toUpperCase()}  x${rounds}`
    }
    ctx.save()
    ctx.font = 'bold 13px monospace'
    ctx.fillStyle = HUD_GREEN
    ctx.textAlign = 'center'
    ctx.fillText(label, cx, ctx.canvas.height - Math.max(10, edgePadY))
    ctx.restore()
  }

  /**
   * Target-designator box for the STT lock: a range-scaled corner-bracket box
   * that frames the bandit, a lock-acquisition animation, a kinematics data
   * block, the staged shoot cue, and an off-boresight locator when the bandit
   * leaves the HUD field of view.
   */
  private drawTargetDesignator(
    ctx: CanvasRenderingContext2D,
    camera: THREE.PerspectiveCamera,
    target: Aircraft,
    W: number,
    H: number,
  ): void {
    const own = this.player.state
    const k = computeRelativeKinematics(
      own.positionNED, own.velocityNED,
      target.state.positionNED, target.state.velocityNED,
    )
    const cue = this.computeShootCue(target)
    const screen = this.projectNEDToScreen(camera, target.state.positionNED, W, H)

    const margin = 56
    const offscreen = !screen ||
      screen.x < margin || screen.x > W - margin ||
      screen.y < margin || screen.y > H - margin
    if (offscreen) this.drawOffBoresightLocator(ctx, camera, target, W, H, k.rangeM)
    if (!screen) return

    const horizontalFovRad = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5) * camera.aspect)
    const pxPerRad = W / horizontalFovRad
    const wingspanM = Math.max(4, target.spec.mass.wingspanM)
    const halfBox = THREE.MathUtils.clamp(Math.atan2(wingspanM, Math.max(60, k.rangeM)) * pxPerRad, 8, 46)

    // Acquisition animation — brackets converge over ~0.45 s once per new lock.
    const acqT = THREE.MathUtils.clamp((performance.now() - this.sttAcquire.startMs) / 450, 0, 1)
    const b = halfBox + (1 - acqT) * Math.min(W, H) * 0.13
    const corner = Math.max(5, b * 0.42)
    const sx = screen.x, sy = screen.y

    ctx.save()
    ctx.strokeStyle = HUD_RED
    ctx.lineWidth = 2
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      ctx.beginPath()
      ctx.moveTo(sx + dx * b, sy + dy * (b - corner))
      ctx.lineTo(sx + dx * b, sy + dy * b)
      ctx.lineTo(sx + dx * (b - corner), sy + dy * b)
      ctx.stroke()
    }
    if (acqT >= 1) {
      ctx.fillStyle = HUD_RED
      ctx.beginPath()
      ctx.arc(sx, sy, 2, 0, Math.PI * 2)
      ctx.fill()
    }

    // ── Kinematics data block, right of the box ────────────────────────────────
    const tgtAltM = -target.state.positionNED[2]
    const sosMS = computeAtmosphere(Math.max(0, tgtAltM), k.targetSpeedMps).speedOfSoundMS
    const vcKts = Math.round(k.closureMps * 1.94384)
    const altDeltaKft = (k.altDeltaM * 3.28084) / 1000
    const lines = [
      `${(k.rangeM / 1852).toFixed(1)}NM`,
      `VC ${vcKts >= 0 ? '+' : ''}${vcKts}`,
      `ASP ${formatAspect(k)}`,
      `${altDeltaKft >= 0 ? '+' : ''}${altDeltaKft.toFixed(1)}K M${(k.targetSpeedMps / Math.max(1, sosMS)).toFixed(2)}`,
    ]
    ctx.font = '11px monospace'
    ctx.textAlign = 'left'
    ctx.fillStyle = HUD_GREEN
    const blockX = sx + b + 8
    let blockY = sy - 16
    for (const line of lines) {
      ctx.fillText(line, blockX, blockY)
      blockY += 13
    }

    // ── Staged shoot cue, below the box ──────────────────────────────────────
    const cueSpec: Record<Exclude<ShootCue, 'NONE'>, { text: string; color: string; flash: boolean }> = {
      TOO_CLOSE: { text: 'TOO CLOSE', color: HUD_AMBER, flash: false },
      IN_RNG:    { text: 'IN RNG',    color: HUD_GREEN, flash: false },
      SHOOT:     { text: 'SHOOT',     color: HUD_GREEN, flash: false },
      SHOOT_NEZ: { text: 'SHOOT',     color: HUD_GREEN, flash: true  },
    }
    if (cue !== 'NONE') {
      const spec = cueSpec[cue]
      const flashOn = (Math.floor(performance.now() / 125) & 1) === 0
      if (!spec.flash || flashOn) {
        ctx.font = 'bold 13px monospace'
        ctx.fillStyle = spec.color
        ctx.textAlign = 'center'
        ctx.fillText(spec.text, sx, sy + b + 16)
      }
    }
    ctx.restore()
  }

  /** Dashed steering line + arrow toward a locked bandit outside the HUD FOV. */
  private drawOffBoresightLocator(
    ctx: CanvasRenderingContext2D,
    camera: THREE.PerspectiveCamera,
    target: Aircraft,
    W: number,
    H: number,
    rangeM: number,
  ): void {
    const p = target.state.positionNED
    const local = new THREE.Vector3(p[1], -p[2], -p[0]).project(camera)
    let dx = local.x, dy = -local.y
    if (local.z > 1) { dx = -dx; dy = -dy } // behind the camera
    if (dx === 0 && dy === 0) return
    const ang = Math.atan2(dy, dx)
    const cx = W / 2, cy = H / 2
    const rad = Math.min(W, H) * 0.3
    const ex = cx + Math.cos(ang) * rad
    const ey = cy + Math.sin(ang) * rad

    // Off-boresight angle relative to own nose.
    const bore = quatRotateVec(this.player.state.attitudeQuat, [1, 0, 0])
    const own = this.player.state.positionNED
    const los: [number, number, number] = [p[0] - own[0], p[1] - own[1], p[2] - own[2]]
    const losLen = Math.max(1e-6, v3len(los))
    const dot = THREE.MathUtils.clamp(
      (bore[0] * los[0] + bore[1] * los[1] + bore[2] * los[2]) / losLen,
      -1, 1,
    )
    const offDeg = Math.round(THREE.MathUtils.radToDeg(Math.acos(dot)))

    ctx.save()
    ctx.strokeStyle = HUD_RED
    ctx.fillStyle = HUD_RED
    ctx.lineWidth = 2
    ctx.setLineDash([6, 4])
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(ang) * 38, cy + Math.sin(ang) * 38)
    ctx.lineTo(ex, ey)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.moveTo(ex, ey)
    ctx.lineTo(ex - Math.cos(ang - 0.4) * 12, ey - Math.sin(ang - 0.4) * 12)
    ctx.lineTo(ex - Math.cos(ang + 0.4) * 12, ey - Math.sin(ang + 0.4) * 12)
    ctx.closePath()
    ctx.fill()
    ctx.font = 'bold 11px monospace'
    ctx.textAlign = 'center'
    ctx.fillText(`${offDeg}°  ${(rangeM / 1852).toFixed(0)}NM`, ex, ey + (Math.sin(ang) > 0 ? 16 : -10))
    ctx.restore()
  }

  /** DLZ (Rmin/Rne/Rmax + current range) for the selected missile vs the current target. */
  /** Tracks with one of our radar missiles in flight on them that the radar is still guiding. */
  private datalinkGuidedTrackIds(): Set<string> {
    const ids = new Set<string>()
    for (const m of this.player.missiles.getMissiles()) {
      if (m.active && m.guidanceMode === 'DATALINK') ids.add(m.targetEntityId)
    }
    return ids
  }

  private computeRadarDLZ(): RadarDLZ | undefined {
    const store = this.getSelectedMissileStore()
    const target = this.getCurrentTargetForLAR()
    if (!store || !target) return undefined
    const spec = MISSILE_SPECS[store.weaponId]
    if (!spec) return undefined
    const lar = computeLARInfo(spec, this.player.state, target.state)
    if (!lar) return undefined
    return { rMinM: lar.rMinM, rNeM: lar.rNeM, rMaxM: lar.rMaxM, rangeM: lar.rangeM }
  }

  /** Resolve the staged air-to-air shoot cue for a candidate target. */
  private computeShootCue(target: Aircraft): ShootCue {
    const store = this.getSelectedMissileStore()
    if (!store) return 'NONE'
    const spec = MISSILE_SPECS[store.weaponId]
    if (!spec) return 'NONE'
    const lar = computeLARInfo(spec, this.player.state, target.state)
    const solution = computeMissileLeadSolution(spec, this.player.state, target.state)
    return resolveShootCue({
      hasMissileSelected: true,
      lar: lar
        ? { rangeM: lar.rangeM, rMinM: lar.rMinM, rMaxM: lar.rMaxM, inRange: lar.inRange, inNoEscapeZone: lar.inNoEscapeZone }
        : null,
      offBoresightDeg: solution ? solution.offBoresightDeg : null,
      seekerLimitDeg: getMissileSeekerLimitDeg(spec),
    })
  }

  private drawMissileLeadIndicator(
    ctx: CanvasRenderingContext2D,
    camera: THREE.PerspectiveCamera,
    target: Aircraft,
    W: number,
    H: number
  ): void {
    const selectedStore = this.getSelectedMissileStore()
    if (!selectedStore) return
    const missileSpec = MISSILE_SPECS[selectedStore.weaponId]
    if (!missileSpec) return

    const solution = computeMissileLeadSolution(missileSpec, this.player.state, target.state)
    if (!solution) return

    const leadScreen = this.projectNEDToScreen(camera, solution.aimPointNED, W, H)
    if (!leadScreen) return

    const targetScreen = this.projectNEDToScreen(camera, target.state.positionNED, W, H)
    if (!targetScreen) return

    const seekerLimitDeg = getMissileSeekerLimitDeg(missileSpec)
    const optimalLaunchDeg = computeMissileOptimalLaunchAngleDeg(missileSpec, solution.targetRangeM)
    const hardLimitDeg = Math.max(optimalLaunchDeg + 1, seekerLimitDeg)
    const cueColor =
      solution.offBoresightDeg <= optimalLaunchDeg ? '#00ff44' :
      solution.offBoresightDeg <= hardLimitDeg ? '#ffb000' : '#ff4040'

    const horizontalFovDeg = THREE.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5) * camera.aspect)
    )
    const pxPerDeg = W / Math.max(1, horizontalFovDeg)
    // Steering is drawn from where the nose points, not from screen centre.
    const noseScreen = this.projectNose(camera, solution.targetRangeM, W, H)
    const centerX = noseScreen?.x ?? W * 0.5
    const centerY = noseScreen?.y ?? H * 0.5
    const optRadiusPx = THREE.MathUtils.clamp(optimalLaunchDeg * pxPerDeg, 18, Math.min(W, H) * 0.18)
    const maxRadiusPx = THREE.MathUtils.clamp(hardLimitDeg * pxPerDeg, optRadiusPx + 8, Math.min(W, H) * 0.28)

    ctx.save()
    ctx.strokeStyle = cueColor
    ctx.fillStyle = cueColor
    ctx.lineWidth = 1.7
    ctx.font = '11px monospace'

    // Steering line from boresight to dynamic lead point.
    ctx.setLineDash([5, 4])
    ctx.beginPath()
    ctx.moveTo(centerX, centerY)
    ctx.lineTo(leadScreen.x, leadScreen.y)
    ctx.stroke()
    ctx.setLineDash([])

    // Predicted missile lead pipper.
    this.drawDiamond(ctx, leadScreen.x, leadScreen.y, 10)
    ctx.beginPath()
    ctx.moveTo(leadScreen.x - 5, leadScreen.y)
    ctx.lineTo(leadScreen.x + 5, leadScreen.y)
    ctx.moveTo(leadScreen.x, leadScreen.y - 5)
    ctx.lineTo(leadScreen.x, leadScreen.y + 5)
    ctx.stroke()

    // Lightweight target marker to align with lead pipper.
    ctx.globalAlpha = 0.75
    this.drawDiamond(ctx, targetScreen.x, targetScreen.y, 7)
    ctx.globalAlpha = 1.0

    // Launch-angle tick around boresight.
    const angleNorm = THREE.MathUtils.clamp(solution.offBoresightDeg / Math.max(1, hardLimitDeg), 0, 1)
    const angleRadiusPx = THREE.MathUtils.lerp(optRadiusPx, maxRadiusPx, Math.pow(angleNorm, 1.2))
    const theta = Math.atan2(leadScreen.y - centerY, leadScreen.x - centerX)
    const tickHalfLen = 8
    const tx = centerX + Math.cos(theta) * angleRadiusPx
    const ty = centerY + Math.sin(theta) * angleRadiusPx
    const nx = -Math.sin(theta)
    const ny = Math.cos(theta)
    ctx.beginPath()
    ctx.moveTo(tx - nx * tickHalfLen, ty - ny * tickHalfLen)
    ctx.lineTo(tx + nx * tickHalfLen, ty + ny * tickHalfLen)
    ctx.stroke()

    const angleText = `${solution.offBoresightDeg.toFixed(0)}°`
    ctx.fillText(`ANG ${angleText}`, leadScreen.x + 12, leadScreen.y - 4)
    ctx.restore()
  }

  /** True while a valid launch solution exists on the STT or TWS launch target (drives the SHOOT callout). */
  isRadarShootCueActive(): boolean {
    const launchId = this.player.radar.getLaunchTrackId()
    if (!launchId) return false
    const target = this.entityManager.getHostiles().find(e => e.entityId === launchId)
    if (!target) return false
    return isShootCue(this.computeShootCue(target))
  }

  private drawLAR(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const selectedStore = this.getSelectedMissileStore()
    if (!selectedStore) return
    const missileSpec = MISSILE_SPECS[selectedStore.weaponId]
    if (!missileSpec) return

    const target = this.getCurrentTargetForLAR()
    const barH = 134
    const barW = 12

    ctx.save()
    ctx.lineWidth = 1.2
    ctx.font = 'bold 11px monospace'

    // Base frame and labels stay visible whenever a missile is selected.
    ctx.strokeStyle = '#00ff44'
    ctx.fillStyle = '#00ff44'
    ctx.strokeRect(x, y, barW, barH)
    ctx.fillText('LAR', x - 20, y - 6)
    ctx.fillText(missileSpec.id.toUpperCase(), x - 46, y + barH + 12)

    if (!target) {
      ctx.fillStyle = '#b8f0c4'
      ctx.fillText('NO TGT', x - 44, y + barH + 25)
      ctx.restore()
      return
    }

    const lar = computeLARInfo(missileSpec, this.player.state, target.state)
    if (!lar) {
      ctx.restore()
      return
    }

    // Draw no-escape region (Rmin..Rne) as a solid filled segment.
    const yRMin = y + barH
    const yRNe = this.rangeToLARY(lar.rNeM, lar.rMinM, lar.rMaxM, y, barH)
    ctx.fillStyle = 'rgba(0, 255, 68, 0.25)'
    ctx.fillRect(x + 1, yRNe, barW - 2, yRMin - yRNe)

    // Reference lines.
    ctx.strokeStyle = '#00ff44'
    this.drawHorizontalTick(ctx, x - 6, x + barW + 6, y, 'RMAX')
    this.drawHorizontalTick(ctx, x - 6, x + barW + 6, yRNe, 'RNE')
    this.drawHorizontalTick(ctx, x - 6, x + barW + 6, yRMin, 'RMIN')

    // Target range caret.
    const targetY = this.rangeToLARY(lar.rangeM, lar.rMinM, lar.rMaxM, y, barH)
    const caretY = THREE.MathUtils.clamp(targetY, y - 8, y + barH + 8)
    const caretColor = lar.inRange ? '#00ff44' : '#ffb000'
    ctx.strokeStyle = caretColor
    ctx.fillStyle = caretColor
    ctx.beginPath()
    ctx.moveTo(x - 10, caretY)
    ctx.lineTo(x - 2, caretY - 4)
    ctx.lineTo(x - 2, caretY + 4)
    ctx.closePath()
    ctx.stroke()
    ctx.fill()

    const statusText = lar.inNoEscapeZone ? 'IN NEZ' : lar.inRange ? 'IN LAR' : lar.rangeM > lar.rMaxM ? 'OUT RNG' : 'TOO CLOSE'
    ctx.fillText(statusText, x - 45, y - 18)
    ctx.fillText(`${(lar.rangeM / 1000).toFixed(1)}km`, x - 45, y - 30)
    const loftDeg = recommendedLoftDeg(missileSpec, lar.rangeM, lar.rMaxM)
    if (loftDeg > 0) ctx.fillText(`LOFT ${loftDeg}°`, x - 45, y + barH + 25)
    ctx.restore()
  }

  private drawHorizontalTick(
    ctx: CanvasRenderingContext2D,
    x0: number,
    x1: number,
    y: number,
    label: string
  ): void {
    ctx.beginPath()
    ctx.moveTo(x0, y)
    ctx.lineTo(x1, y)
    ctx.stroke()
    ctx.fillText(label, x1 + 3, y + 3)
  }

  private rangeToLARY(rangeM: number, rMinM: number, rMaxM: number, y: number, barH: number): number {
    const norm = THREE.MathUtils.clamp((rangeM - rMinM) / Math.max(1, rMaxM - rMinM), 0, 1)
    return y + barH - norm * barH
  }

  private getCurrentTargetForLAR(): Aircraft | null {
    // STT lock, else the TWS system target a radar missile would go at, else the helmet.
    const radarTargetId = this.player.radar.getLaunchTrackId()
    const hmsTargetId = this.player.hms.state.lockedEntityId
    const targetId = radarTargetId ?? hmsTargetId
    if (!targetId) return null
    return this.entityManager.getHostiles().find(e => e.entityId === targetId) ?? null
  }

  private getSelectedMissileStore(): LoadedStore | null {
    const selectedWeaponId = this.player.getSelectedWeaponName().toLowerCase()
    return this.player.state.loadedStores.find(s =>
      s.weaponId === selectedWeaponId &&
      (s.category === 'IR_MISSILE' || s.category === 'ARH_MISSILE') &&
      s.remainingRounds > 0
    ) ?? null
  }

  private drawSituationalMarkers(
    ctx: CanvasRenderingContext2D,
    camera: THREE.PerspectiveCamera,
    W: number,
    H: number
  ): void {
    const ownPos = this.player.state.positionNED

    ctx.save()
    ctx.lineWidth = 1.5
    ctx.font = 'bold 11px monospace'

    // Enemy aircraft markers: yellow square + range text.
    for (const enemy of this.entityManager.getHostiles()) {
      const screen = this.projectNEDToScreen(camera, enemy.state.positionNED, W, H)
      if (!screen) continue

      const dx = enemy.state.positionNED[0] - ownPos[0]
      const dy = enemy.state.positionNED[1] - ownPos[1]
      const dz = enemy.state.positionNED[2] - ownPos[2]
      const rangeM = Math.hypot(dx, dy, dz)
      if (rangeM > 120000) continue

      const r = THREE.MathUtils.clamp(12 - rangeM / 12000, 5, 12)
      ctx.strokeStyle = '#ffd54d'
      ctx.beginPath()
      ctx.rect(screen.x - r, screen.y - r, r * 2, r * 2)
      ctx.stroke()
      ctx.fillStyle = '#ffd54d'
      ctx.fillText(`${(rangeM / 1000).toFixed(1)}km`, screen.x + r + 4, screen.y - r - 2)

      // Label human opponents. Knowing who you are about to merge with is most
      // of what makes a LAN dogfight fun, and AI contacts have no name worth
      // showing, so this is deliberately only for remote players.
      if (enemy instanceof NetworkAircraft) {
        ctx.fillText(enemy.displayName, screen.x + r + 4, screen.y + r + 9)
      }
    }

    // Teammates: blue circle + callsign. They are filtered out of the hostile
    // list so they cannot be locked or shot, which would also have erased them
    // from the screen entirely — and a team you cannot see is not a team.
    for (const friendly of this.entityManager.getFriendlies()) {
      const screen = this.projectNEDToScreen(camera, friendly.state.positionNED, W, H)
      if (!screen) continue

      const dx = friendly.state.positionNED[0] - ownPos[0]
      const dy = friendly.state.positionNED[1] - ownPos[1]
      const dz = friendly.state.positionNED[2] - ownPos[2]
      const rangeM = Math.hypot(dx, dy, dz)
      if (rangeM > 120000) continue

      const r = THREE.MathUtils.clamp(11 - rangeM / 12000, 4, 11)
      ctx.strokeStyle = HUD_FRIENDLY
      ctx.beginPath()
      ctx.arc(screen.x, screen.y, r, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = HUD_FRIENDLY
      ctx.fillText(`${(rangeM / 1000).toFixed(1)}km`, screen.x + r + 4, screen.y - r - 2)
      if (friendly instanceof NetworkAircraft) {
        ctx.fillText(friendly.displayName, screen.x + r + 4, screen.y + r + 9)
      }
    }

    // Missiles: own missiles and inbound-to-player missiles get distinct marker colors.
    const ownMissiles = this.player.missiles.getMissiles().filter(m => m.active)
    for (const m of ownMissiles) {
      const screen = this.projectNEDToScreen(camera, m.positionNED, W, H)
      if (!screen) continue
      const pitbull = m.spec.category === 'ARH_MISSILE' && m.guidanceMode === 'ACTIVE'
      ctx.strokeStyle = pitbull ? HUD_PITBULL : HUD_BLUE
      ctx.fillStyle = pitbull ? HUD_PITBULL : HUD_BLUE
      if (pitbull) {
        this.fillDiamond(ctx, screen.x, screen.y, 7)
      } else {
        this.drawDiamond(ctx, screen.x, screen.y, 7)
      }
    }

    ctx.restore()
  }

  private drawCombatAlerts(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera | undefined, W: number, H: number): void {
    ctx.save()
    ctx.textAlign = 'center'
    ctx.font = 'bold 13px monospace'
    if (this.damageCautions.size) {
      ctx.fillStyle = HUD_AMBER
      const zones = [...this.damageCautions].map(zone => ZONE_LABELS[zone]).join(', ')
      ctx.fillText('MASTER CAUTION  ' + zones + '  [NUM ENTER: ACK]', W / 2, H * 0.27)
    }
    if (camera && this.urgentMissile) {
      const pos = this.urgentMissile.positionNED
      const screen = this.projectNEDToScreen(camera, pos, W, H)
      const local = camera.worldToLocal(new THREE.Vector3(pos[1], -pos[2], -pos[0]))
      const angle = Math.atan2(local.x, local.y || 0.00001)
      const inside = screen && screen.x >= 18 && screen.x <= W - 18 && screen.y >= 18 && screen.y <= H - 18
      const x = inside ? screen.x : W / 2 + (W / 2 - 35) * Math.sin(angle)
      const y = inside ? screen.y : H / 2 - (H / 2 - 45) * Math.cos(angle)
      ctx.strokeStyle = ctx.fillStyle = '#ff6aa8'
      this.drawDiamond(ctx, x, y, 8)
      ctx.fillText('MSL ' + this.inboundCount, x, y + 23)
    }
    ctx.restore()
  }

  private drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.beginPath()
    ctx.moveTo(x, y - r)
    ctx.lineTo(x + r, y)
    ctx.lineTo(x, y + r)
    ctx.lineTo(x - r, y)
    ctx.closePath()
    ctx.stroke()
  }

  private fillDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.beginPath()
    ctx.moveTo(x, y - r)
    ctx.lineTo(x + r, y)
    ctx.lineTo(x, y + r)
    ctx.lineTo(x - r, y)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  private drawMissileTTIPanel(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const ttiEntries = this.collectWeaponTTIInfo()
    if (ttiEntries.length === 0) return

    const panelW = 146
    const panelH = 20 + MAX_HUD_TTI_LINES * 14

    ctx.save()
    ctx.strokeStyle = '#00ff44'
    ctx.fillStyle = '#00ff44'
    ctx.lineWidth = 1.2
    ctx.font = '11px monospace'
    ctx.strokeRect(x, y, panelW, panelH)
    ctx.fillText('WPN TTI', x + 6, y + 12)

    const visible = ttiEntries.slice(0, MAX_HUD_TTI_LINES)
    for (let i = 0; i < visible.length; i++) {
      const entry = visible[i]!
      const ttiTxt = entry.timeToImpactSec === null
        ? '--.-'
        : Math.max(0, Math.min(99.9, entry.timeToImpactSec)).toFixed(1)
      ctx.fillStyle = entry.pitbull ? HUD_PITBULL : HUD_GREEN
      ctx.fillText(`${entry.symbol}${i + 1} ${ttiTxt}s ${entry.mode}`, x + 6, y + 26 + i * 14)
    }

    ctx.restore()
  }

  /** Own missiles (air and ground) and bombs in flight, soonest impact first. */
  private collectWeaponTTIInfo(): WeaponTTIEntry[] {
    const enemies = this.entityManager.getHostiles()
    const ground = this.entityManager.getGroundTargets()
    return collectWeaponTTI(
      this.player.missiles.getMissiles(),
      this.player.bombs.getBombs().map(b => ({
        positionNED: b.positionNED, velocityNED: b.velocityNED, guided: b.spec.laserGuided === true,
      })),
      id => enemies.find(e => e.entityId === id)?.state ?? ground.find(g => g.entityId === id)?.state ?? null,
      (n, e) => getTerrainHeightAtNED([n, e, 0]),
    )
  }

  /**
   * Diamond where the targeting pod is looking, filled when it holds a lock.
   * Off the HUD it sits on the edge, pointing the way to slew.
   */
  private drawTGPMarker(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, W: number, H: number): void {
    const s = this.player.state
    const look = this.player.targetingPod.lookPointNED(
      s.positionNED, s.attitudeQuat, this.entityManager.getGroundTargets(),
    )
    if (!look) return
    const locked = this.player.targetingPod.state.lockedEntityId !== null
    const ndc = new THREE.Vector3(look[1], -look[2], -look[0]).project(camera)
    const behind = ndc.z > 1
    let x = (ndc.x + 1) * 0.5 * W
    let y = (1 - ndc.y) * 0.5 * H
    const margin = 40
    const onScreen = !behind && x > margin && x < W - margin && y > margin && y < H - margin
    if (!onScreen) {
      // Push to the HUD edge along the direction from centre.
      let dx = ndc.x, dy = -ndc.y
      if (behind) { dx = -dx; dy = -dy }
      if (dx === 0 && dy === 0) dy = 1
      const hx = W / 2 - margin, hy = H / 2 - margin
      const k = Math.min(hx / Math.max(Math.abs(dx), 1e-6), hy / Math.max(Math.abs(dy), 1e-6))
      x = W / 2 + dx * k
      y = H / 2 + dy * k
    }

    const r = 8
    ctx.save()
    ctx.strokeStyle = HUD_GREEN
    ctx.fillStyle = HUD_GREEN
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath()
    ctx.stroke()
    if (locked) {
      ctx.beginPath()
      ctx.arc(x, y, 2.2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.font = '10px monospace'
    ctx.textAlign = 'center'
    ctx.fillText('TGP', x, y + r + 11)
    if (locked) {
      const rangeNm = Math.hypot(look[0] - s.positionNED[0], look[1] - s.positionNED[1], look[2] - s.positionNED[2]) / 1852
      ctx.fillText(`${rangeNm.toFixed(1)}NM`, x, y + r + 22)
    }
    ctx.restore()
  }

  private projectNEDToScreen(
    camera: THREE.PerspectiveCamera,
    posNED: readonly [number, number, number],
    W: number,
    H: number
  ): { x: number; y: number } | null {
    // NED -> Three.js: x=East, y=Up, z=South.
    const worldVec = new THREE.Vector3(posNED[1], -posNED[2], -posNED[0])
    worldVec.project(camera)
    if (worldVec.z < -1 || worldVec.z > 1) return null
    const x = (worldVec.x + 1) * 0.5 * W
    const y = (1 - worldVec.y) * 0.5 * H
    return { x, y }
  }

  private pixelScale = 1

  resize(w: number, h: number): void {
    const scale = preferences.hud / 100
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    this.pixelScale = scale * ratio
    this.canvas.width = Math.round(w * ratio)
    this.canvas.height = Math.round(h * ratio)
    this.canvas.style.width = w + 'px'
    this.canvas.style.height = h + 'px'
    this.ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0)
    this.forceRedraw = true
  }

  setCinematic(hidden: boolean): void { this.canvas.style.visibility = hidden ? 'hidden' : '' }

  dispose(): void {
    this.canvas.style.visibility = ''
    this.canvas.style.filter = ''
    window.removeEventListener('keydown', this.onScoreboardKey)
    window.removeEventListener('keyup', this.onScoreboardKey)
  }
}
