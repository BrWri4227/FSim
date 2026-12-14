import { isAirframeLost } from '../types/damage'
import type { AircraftSpec, AircraftState } from '../types/aircraft'
import type { RadarState, RadarTrack } from '../types/radar'
import type { Vec3 } from '../types/common'
import type { Aircraft } from '../entities/Aircraft'
import type { GroundTarget } from '../entities/GroundTarget'
import { computeDetectionRange, isInScanBeam } from './RadarDetection'
import { v3dist, v3sub, quatRotateVec, quatConjugate } from '../utils/MathUtils'

/** How far off the nose (azimuth and elevation) the antenna can follow a locked target. */
const STT_GIMBAL_LIMIT_DEG = 60
/** A lock rides out this long outside the limits before it breaks. */
const STT_MEMORY_SEC = 1
/** Scope scales: 10 / 20 / 40 / 80 / 120 nm. */
const RANGE_SCALES_M = [18520, 37040, 74080, 148160, 222240]
const SEARCH_RANGE_SCALE_M = 74080
/** Search azimuth limit, ± degrees off the nose. */
const SCAN_AZ_LIMIT_DEG = 60
/**
 * Search elevation bars, top to bottom. With ±6° per bar they tile -24°..+24° off the nose —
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

    // STT: full energy on one target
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
        this.refreshLiveTrackKinematics(liveTrackable)
      } else {
        // Remove the lost STT track using the Map for O(1) lookup
        const lostId = this.state.sttTargetId
        this.state.tracks = this.state.tracks.filter(t => t.entityId !== lostId)
        this.trackById.delete(lostId)
        if (this.state.selectedTrackId === lostId) this.state.selectedTrackId = null
        this.state.sttTargetId = null
        this.state.mode = 'TWS'
      }
      return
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

    // Single-pass: remove dead contacts AND decay confidence (was two separate filter calls)
    this.state.tracks = this.state.tracks.filter(t => {
      if (!liveTrackable.has(t.entityId)) {
        this.trackById.delete(t.entityId)
        return false
      }
      t.confidence = Math.max(0, t.confidence - dt * 0.1)
      if (t.confidence <= 0.05) {
        this.trackById.delete(t.entityId)
        return false
      }
      return true
    })

    // Keep selectedTrackId valid — use Map for O(1) existence check
    if (this.state.selectedTrackId && !this.trackById.has(this.state.selectedTrackId)) {
      this.state.selectedTrackId = this.state.tracks[0]?.entityId ?? null
    }
    // Auto-select first contact if none selected
    if (!this.state.selectedTrackId && this.state.tracks.length > 0) {
      this.state.selectedTrackId = this.state.tracks[0]!.entityId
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
      const t = this.trackById.get(this.state.selectedTrackId)
      if (t) t.isSTT = true
      this.state.sttTargetId = this.state.selectedTrackId
      return
    }
    const track = this.trackById.get(this.state.selectedTrackId)
    // Refuse a stale track the antenna cannot point at, or it could be re-locked from astern.
    if (track && this.ownState && !this.canHoldLock(this.ownState, track.positionNED, track.rcsM2)) return
    this.lockSTT(this.state.selectedTrackId)
  }

  private canHoldLock(ownState: AircraftState, targetPosNED: Vec3, rcsM2: number): boolean {
    const body = quatRotateVec(quatConjugate(ownState.attitudeQuat), v3sub(targetPosNED, ownState.positionNED))
    const range = Math.hypot(body[0], body[1], body[2])
    if (range < 1) return true
    if (range > computeDetectionRange(this.spec, rcsM2)) return false
    const azDeg = Math.atan2(body[1], body[0]) * (180 / Math.PI)
    const elDeg = Math.asin(-body[2] / range) * (180 / Math.PI)
    return Math.abs(azDeg) <= STT_GIMBAL_LIMIT_DEG && Math.abs(elDeg) <= STT_GIMBAL_LIMIT_DEG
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

  unlockSTT(): void {
    if (this.state.mode !== 'STT') return
    const prevSelected = this.state.sttTargetId
    this.state.mode = 'TWS'
    this.state.sttTargetId = null
    for (const t of this.state.tracks) t.isSTT = false
    // Keep the cursor on the just-unlocked target so the player can see it
    if (prevSelected) this.state.selectedTrackId = prevSelected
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

    // Decay / prune
    this.state.tracks = this.state.tracks.filter(t => {
      if (!live.has(t.entityId)) {
        this.trackById.delete(t.entityId)
        return false
      }
      t.confidence = Math.max(0, t.confidence - dt * 0.1)
      if (t.confidence <= 0.05) {
        this.trackById.delete(t.entityId)
        return false
      }
      return true
    })

    if (this.state.selectedTrackId && !this.trackById.has(this.state.selectedTrackId)) {
      this.state.selectedTrackId = this.state.tracks[0]?.entityId ?? null
    }
    if (!this.state.selectedTrackId && this.state.tracks.length > 0) {
      this.state.selectedTrackId = this.state.tracks[0]!.entityId
    }
  }

  /** Azimuth-only scan check for GMTI — accepts any depression angle. */
  private isInGMTIBeam(ownState: AircraftState, targetPosNED: [number, number, number]): boolean {
    const dx = targetPosNED[0] - ownState.positionNED[0]
    const dy = targetPosNED[1] - ownState.positionNED[1]
    const dz = targetPosNED[2] - ownState.positionNED[2]
    // Rotate to body frame (inline conjugate-rotation)
    const q = ownState.attitudeQuat
    const conj: [number, number, number, number] = [q[0], -q[1], -q[2], -q[3]]
    // 2 * cross(conj.xyz, v)
    const tx = 2 * (conj[2] * dz - conj[3] * dy)
    const ty = 2 * (conj[3] * dx - conj[1] * dz)
    const tz = 2 * (conj[1] * dy - conj[2] * dx)
    const bx = dx + conj[0] * tx + (conj[2] * tz - conj[3] * ty)
    const by = dy + conj[0] * ty + (conj[3] * tx - conj[1] * tz)
    if (bx <= 0) return false   // behind us
    const azDeg = Math.atan2(by, bx) * (180 / Math.PI)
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
    this.state.sttTargetId = entityId
    this.sttUnseenSec = 0
    const t = this.trackById.get(entityId)
    if (t) t.isSTT = true
  }
}
