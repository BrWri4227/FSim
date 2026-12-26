import { isAirframeLost } from '../types/damage'
import type { AircraftSpec, AircraftState } from '../types/aircraft'
import type { RadarState, RadarTrack } from '../types/radar'
import type { Vec3 } from '../types/common'
import type { Aircraft } from '../entities/Aircraft'
import type { GroundTarget } from '../entities/GroundTarget'
import { computeDetectionRange, isInScanBeam, isWithinAntennaLimits, scanAngles } from './RadarDetection'
import { v3dist, v3sub } from '../utils/MathUtils'

/** A lock rides out this long outside the antenna limits before it breaks. */
const STT_MEMORY_SEC = 1
/** Scope scales: 10 / 20 / 40 / 80 / 120 nm. */
const RANGE_SCALES_M = [18520, 37040, 74080, 148160, 222240]
const SEARCH_RANGE_SCALE_M = 74080
/** Search azimuth limit, ± degrees off the nose heading. */
const SCAN_AZ_LIMIT_DEG = 60
/**
 * Search elevation bars, top to bottom. With ±6° per bar they tile -24°..+24° about the
 * horizon (the nose, in a steep climb or dive — see `scanCentreElDeg`) —
 * the old ±10° cone lost any bandit a few thousand feet above or below at mid range.
 */
const SCAN_BARS_EL_DEG = [18, 6, -6, -18]
/** 80°/s × 120° sweep × 4 bars ≈ 6 s per full frame (track memory is ~9.5 s). */
const SCAN_RATE_DEG_S = 80
/**
 * A TWS track supports missiles in flight while its last beam hit is this recent. One full
 * scan frame is ~6 s, so a firm track is revisited inside it; a contact the scan has lost
 * (outside the bars, notching, out of range) stops feeding datalink after one missed frame.
 */
const TWS_DATALINK_MAX_AGE_SEC = 8

function cloneVec3(v: Vec3): Vec3 {
  return [v[0], v[1], v[2]]
}

/** Aircraft integration replaces state Vec3 arrays each tick — tracks must own copies. */
function syncTrackKinematics(track: RadarTrack, positionNED: Vec3, velocityNED: Vec3): void {
  track.positionNED[0] = positionNED[0]
  track.positionNED[1] = positionNED[1]
  track.positionNED[2] = positionNED[2]
  track.velocityNED[0] = velocityNED[0]
  track.velocityNED[1] = velocityNED[1]
  track.velocityNED[2] = velocityNED[2]
}

export class Radar {
  state: RadarState
  private spec: AircraftSpec
  private time = 0
  /** Seconds the STT target has been somewhere the antenna cannot follow. */
  private sttUnseenSec = 0
  private ownState: AircraftState | null = null
  /** O(1) track lookup — kept in sync with state.tracks at all mutation points. */
  private trackById = new Map<string, RadarTrack>()

  constructor(spec: AircraftSpec) {
    this.spec = spec
    this.state = {
      mode: 'RWS',
      azimuthDeg: -SCAN_AZ_LIMIT_DEG,
      elevationBarDeg: SCAN_BARS_EL_DEG[0]!,
      barIndex: 0,
      scanBarsElDeg: [...SCAN_BARS_EL_DEG],
      scanRateDegs: SCAN_RATE_DEG_S,
      tracks: [],
      sttTargetId: null,
      selectedTrackId: null,
      rangeModeM: SEARCH_RANGE_SCALE_M,
      lastFullScanSec: 0,
    }
  }

  /**
   * @param skipBeamCheck — When true (AI prosecuting a priority bandit), any target in kinematic range
   *   can be tracked without lying in the instantaneous scan beam, and STT is not bound by the
   *   antenna limits. Player radar keeps default false.
   */
  update(dt: number, ownState: AircraftState, enemies: Aircraft[], skipBeamCheck = false, groundTargets: GroundTarget[] = []): void {
    this.ownState = ownState
    this.scan(dt, ownState, enemies, skipBeamCheck, groundTargets)
    this.updateRangeScale(ownState)
  }

  private scan(dt: number, ownState: AircraftState, enemies: Aircraft[], skipBeamCheck: boolean, groundTargets: GroundTarget[]): void {
    this.time += dt

    if (this.state.mode === 'OFF') return

    // GMTI mode: scan ground targets only. Aircraft tracks are dropped while in GMTI.
    if (this.state.mode === 'GMTI') {
      this.updateGMTI(dt, ownState, groundTargets, skipBeamCheck)
      return
    }

    // Build live-trackable map in a single pass (avoids filter + separate map calls)
    const liveTrackable = new Map<string, Aircraft>()
    for (const e of enemies) {
      if (this.isRadarTrackable(e)) liveTrackable.set(e.entityId, e)
    }

    // Advance scan bar. The beam covers prevAz → azimuthDeg this frame (clamped at the edge,
    // so the last slice of a bar is still searched before stepping to the next one).
    const prevAz = this.state.azimuthDeg
    const barEl = this.state.elevationBarDeg
    this.state.azimuthDeg = Math.min(SCAN_AZ_LIMIT_DEG, prevAz + this.state.scanRateDegs * dt)
    const sweepEndAz = this.state.azimuthDeg
    if (prevAz >= SCAN_AZ_LIMIT_DEG) {
      this.state.azimuthDeg = -SCAN_AZ_LIMIT_DEG
      this.state.barIndex = (this.state.barIndex + 1) % this.state.scanBarsElDeg.length
      this.state.elevationBarDeg = this.state.scanBarsElDeg[this.state.barIndex] ?? 0
    }

    // STT: the locked target is updated every tick. The sweep below goes on behind it, so the
    // other contacts stay current, or age off, instead of freezing until the lock ends. Only
    // the locked one gets datalink (see [getDatalinkTrack]).
    if (this.state.mode === 'STT' && this.state.sttTargetId) {
      const target = liveTrackable.get(this.state.sttTargetId)
      if (target) {
        const held = skipBeamCheck || this.canHoldLock(ownState, target.state.positionNED, this.getTargetRCS(target))
        this.sttUnseenSec = held ? 0 : this.sttUnseenSec + dt
        if (this.sttUnseenSec > STT_MEMORY_SEC) {
          this.unlockSTT()
          return
        }
        this.updateTrack(target, ownState)
      } else {
        this.setLock(null)
        this.state.mode = 'TWS'
      }
    }

    // Sweep detection
    for (const [, enemy] of liveTrackable) {
      const dist = v3dist(ownState.positionNED, enemy.state.positionNED)

      const rcs = this.getTargetRCS(enemy)
      const maxRange = computeDetectionRange(this.spec, rcs)
      if (dist > maxRange) continue

      const beam = { ...this.state, azimuthDeg: sweepEndAz, elevationBarDeg: barEl }
      if (skipBeamCheck || isInScanBeam(beam, ownState, enemy.state, prevAz)) {
        this.updateTrack(enemy, ownState)
      }
    }

    this.refreshLiveTrackKinematics(liveTrackable)

    this.pruneTracks(dt, liveTrackable)
  }

  /** Drop dead contacts, age the rest, and keep the lock and cursor on contacts that still exist. */
  private pruneTracks(dt: number, live: ReadonlyMap<string, unknown>): void {
    this.state.tracks = this.state.tracks.filter(t => {
      t.confidence = Math.max(0, t.confidence - dt * 0.1)
      if (live.has(t.entityId) && t.confidence > 0.05) return true
      this.trackById.delete(t.entityId)
      return false
    })
    // A ground lock ends with its track. An air lock has its own rules (see [scan]).
    if (this.state.mode === 'GMTI' && this.state.sttTargetId && !this.trackById.has(this.state.sttTargetId)) this.setLock(null)
    if (!this.state.selectedTrackId || !this.trackById.has(this.state.selectedTrackId)) {
      this.state.selectedTrackId = this.state.sttTargetId ?? this.state.tracks[0]?.entityId ?? null
    }
  }

  private isRadarTrackable(target: Aircraft): boolean {
    // A jet with an engine or a wing shot away is still in the air and still
    // on the scope; only a wreck or an empty seat drops off.
    return !target.state.ejected && !isAirframeLost(target.damage)
  }

  selectNextTrack(): void {
    if (this.state.tracks.length === 0) { this.state.selectedTrackId = null; return }
    const ids = this.state.tracks.map(t => t.entityId)
    const idx = this.state.selectedTrackId !== null ? ids.indexOf(this.state.selectedTrackId) : -1
    this.state.selectedTrackId = ids[(idx + 1) % ids.length]!
  }

  lockSelectedTarget(): void {
    if (!this.state.selectedTrackId) return
    // GMTI lock-on stays in GMTI — STT is the aircraft-tracking mode and would
    // immediately drop a ground entity (it isn't in the aircraft live-track set).
    if (this.state.mode === 'GMTI') {
      this.setLock(this.state.selectedTrackId)
      return
    }
    const track = this.trackById.get(this.state.selectedTrackId)
    // Refuse a stale track the antenna cannot point at, or it could be re-locked from astern.
    if (track && this.ownState && !this.canHoldLock(this.ownState, track.positionNED, track.rcsM2)) return
    this.lockSTT(this.state.selectedTrackId)
  }

  private canHoldLock(ownState: AircraftState, targetPosNED: Vec3, rcsM2: number): boolean {
    const toTarget = v3sub(targetPosNED, ownState.positionNED)
    return v3dist(targetPosNED, ownState.positionNED) <= computeDetectionRange(this.spec, rcsM2)
      && isWithinAntennaLimits(ownState.attitudeQuat, toTarget)
  }

  /** Fit the scope to the locked target, else to the farthest contact. */
  private updateRangeScale(ownState: AircraftState): void {
    const locked = this.state.sttTargetId ? this.trackById.get(this.state.sttTargetId) : undefined
    const shown = locked ? [locked] : this.state.tracks
    if (shown.length === 0) {
      this.state.rangeModeM = SEARCH_RANGE_SCALE_M
      return
    }
    const farthest = Math.max(...shown.map(t => v3dist(ownState.positionNED, t.positionNED)))
    let i = Math.max(0, RANGE_SCALES_M.indexOf(this.state.rangeModeM))
    // The gap between the two thresholds stops the scale flickering at a boundary.
    while (i < RANGE_SCALES_M.length - 1 && farthest > RANGE_SCALES_M[i]! * 0.95) i++
    while (i > 0 && farthest < RANGE_SCALES_M[i - 1]! * 0.85) i--
    this.state.rangeModeM = RANGE_SCALES_M[i]!
  }

  /** Release the lock, air or ground. A ground lock is released without leaving GMTI. */
  unlockSTT(): void {
    if (this.state.mode !== 'STT' && this.state.mode !== 'GMTI') return
    const prevLocked = this.state.sttTargetId
    if (this.state.mode === 'STT') this.state.mode = 'TWS'
    this.setLock(null)
    // Keep the cursor on the just-unlocked target so the player can see it
    if (prevLocked) this.state.selectedTrackId = prevLocked
  }

  /** Point the lock at one target, or at none. */
  private setLock(entityId: string | null): void {
    this.state.sttTargetId = entityId
    for (const t of this.state.tracks) t.isSTT = t.entityId === entityId
  }

  private refreshLiveTrackKinematics(liveTrackable: Map<string, Aircraft>): void {
    for (const t of this.state.tracks) {
      const live = liveTrackable.get(t.entityId)
      if (live) syncTrackKinematics(t, live.state.positionNED, live.state.velocityNED)
    }
  }

  private updateTrack(enemy: Aircraft, _ownState: AircraftState): void {
    const existing = this.trackById.get(enemy.entityId)
    if (existing) {
      syncTrackKinematics(existing, enemy.state.positionNED, enemy.state.velocityNED)
      existing.lastUpdateSec = this.time
      existing.confidence = 1.0
    } else if (this.state.tracks.length < 8) {
      const track: RadarTrack = {
        entityId: enemy.entityId,
        positionNED: cloneVec3(enemy.state.positionNED),
        velocityNED: cloneVec3(enemy.state.velocityNED),
        rcsM2: this.getTargetRCS(enemy),
        lastUpdateSec: this.time,
        confidence: 1.0,
        isSTT: false,
      }
      this.state.tracks.push(track)
      this.trackById.set(enemy.entityId, track)
      // Auto TWS on first contact
      if (this.state.mode === 'RWS') this.state.mode = 'TWS'
    }
  }

  private getTargetRCS(enemy: Aircraft): number {
    return enemy.spec.rcsTableM2[0] ?? 5.0  // head-on RCS
  }

  /**
   * Air ⇄ ground search toggle — the only radar mode control the pilot needs.
   *
   * This replaces a five-state ring (`OFF → RWS → TWS → STT → GMTI`) that could
   * blind the radar or drop every aircraft track with one extra keypress in a
   * merge. Nothing is lost: RWS auto-promotes to TWS on first contact (see
   * [updateTrack]), and STT is entered and left through [lockSelectedTarget] /
   * [unlockSTT], so those three were never worth a manual cycle.
   */
  toggleAirGround(): void {
    this.state.mode = this.state.mode === 'GMTI' ? 'RWS' : 'GMTI'
    // Air and ground tracks must not mix on screen, so the previous set is dropped.
    this.state.tracks = []
    this.trackById.clear()
    this.state.selectedTrackId = null
    this.state.sttTargetId = null
  }

  /** GMTI scan: detects ground targets within range (uses ground RCS, ignores aspect). */
  private updateGMTI(dt: number, ownState: AircraftState, groundTargets: GroundTarget[], skipBeamCheck: boolean): void {
    // Advance the scan bar like RWS but with a wider effective beam.
    this.state.azimuthDeg += this.state.scanRateDegs * dt
    if (this.state.azimuthDeg > 60) this.state.azimuthDeg = -60

    const live = new Map<string, GroundTarget>()
    for (const g of groundTargets) {
      if (g.state.destroyed) continue
      live.set(g.entityId, g)
    }

    for (const [, gt] of live) {
      const dist = v3dist(ownState.positionNED, gt.state.positionNED)
      const maxRange = computeDetectionRange(this.spec, gt.spec.rcsM2)
      if (dist > maxRange) continue
      // GMTI uses an azimuth-only scan check — real GMTI radars sweep a wide elevation
      // cone aimed at the ground, so the standard ±4° elevation bar from `isInScanBeam`
      // would never catch targets directly below the aircraft.
      if (skipBeamCheck || this.isInGMTIBeam(ownState, gt.state.positionNED)) {
        this.upsertGroundTrack(gt)
      }
    }

    for (const t of this.state.tracks) {
      const gt = live.get(t.entityId)
      if (gt) syncTrackKinematics(t, gt.state.positionNED, gt.state.velocityNED)
    }

    this.pruneTracks(dt, live)
  }

  /** Azimuth-only scan check for GMTI — accepts any depression angle. */
  private isInGMTIBeam(ownState: AircraftState, targetPosNED: [number, number, number]): boolean {
    const { azDeg } = scanAngles(ownState.attitudeQuat, v3sub(targetPosNED, ownState.positionNED))
    return Math.abs(azDeg - this.state.azimuthDeg) < 4   // 4° beam width — wider than standard
  }

  private upsertGroundTrack(gt: GroundTarget): void {
    const existing = this.trackById.get(gt.entityId)
    if (existing) {
      syncTrackKinematics(existing, gt.state.positionNED, gt.state.velocityNED)
      existing.lastUpdateSec = this.time
      existing.confidence = 1.0
    } else if (this.state.tracks.length < 8) {
      const track: RadarTrack = {
        entityId: gt.entityId,
        positionNED: cloneVec3(gt.state.positionNED),
        velocityNED: cloneVec3(gt.state.velocityNED),
        rcsM2: gt.spec.rcsM2,
        lastUpdateSec: this.time,
        confidence: 1.0,
        isSTT: false,
      }
      this.state.tracks.push(track)
      this.trackById.set(gt.entityId, track)
    }
  }

  /** O(1) track lookup — preferred over iterating state.tracks when only one track is needed. */
  getTrack(entityId: string): RadarTrack | undefined {
    return this.trackById.get(entityId)
  }

  /**
   * Track that can feed midcourse datalink to a missile on `entityId`. STT puts all its
   * energy on one target, so it supports that target only; TWS supports every firm track,
   * which is how several missiles at several bandits are guided at once.
   */
  getDatalinkTrack(entityId: string): RadarTrack | undefined {
    const t = this.trackById.get(entityId)
    if (!t) return undefined
    if (this.state.mode === 'STT') return entityId === this.state.sttTargetId ? t : undefined
    if (this.state.mode === 'TWS') return this.time - t.lastUpdateSec <= TWS_DATALINK_MAX_AGE_SEC ? t : undefined
    return undefined
  }

  /**
   * Track a radar-guided missile fired now would go at: the STT lock, else the TWS
   * system (selected) target when it is firm and inside the antenna limits. Lets the
   * pilot step the cursor through TWS tracks and put a missile on each.
   */
  getLaunchTrackId(): string | null {
    if (this.state.mode === 'STT') return this.state.sttTargetId
    const id = this.state.selectedTrackId
    if (this.state.mode !== 'TWS' || !id) return null
    const t = this.getDatalinkTrack(id)
    if (!t || !this.ownState || !this.canHoldLock(this.ownState, t.positionNED, t.rcsM2)) return null
    return id
  }

  /** The hard-locked aircraft, or null. A TWS/RWS contact is not a lock. */
  getSttTargetId(): string | null {
    return this.state.mode === 'STT' ? this.state.sttTargetId : null
  }

  lockSTT(entityId: string): void {
    this.state.mode = 'STT'
    this.setLock(entityId)
    this.sttUnseenSec = 0
  }
}
