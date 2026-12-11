import * as THREE from 'three'
import type { AircraftSpec } from '../types/aircraft'
import type { NetPlayerState, NetRadarState, NetMissileState, NetStore, Team } from '../network/MultiplayerTypes'
import type { LoadedStore } from '../types/weapons'
import { isWeaponCategory } from '../data/weapons/netStores'
import { DEFAULT_TEAM } from '../network/MultiplayerTypes'
import { cloneNetPlayerState } from '../../shared/network/MultiplayerTypes'
import { Aircraft } from './Aircraft'
import { advanceFlare, advanceChaff, type ChaffCloud } from '../avionics/CMDS'
import type { FlareContact } from '../types/ir'
import { RemoteMissileVisual } from '../weapons/RemoteMissileVisual'
import { ArrivalJitterTracker } from '../network/interpolationDelay'
import { reconcileAged } from '../network/countermeasureSync'
import { ExplosionManager } from '../scene/ExplosionEffect'
import { RemoteControlEstimator, type ControlSurfaceCommand } from '../scene/ControlSurfaces'

// Reusable temporaries — avoids per-frame Quaternion allocations
const _interpQuatA   = new THREE.Quaternion()
const _interpQuatB   = new THREE.Quaternion()
const _interpQuatOut = new THREE.Quaternion()

interface TimedSnapshot {
  receivedAtMs: number
  state: NetPlayerState
}

export class NetworkAircraft extends Aircraft {
  private _netRadarState: NetRadarState | null = null
  private _netMissiles: NetMissileState[] = []
  private _netFlares: FlareContact[] = []
  private _netChaffClouds: ChaffCloud[] = []
  private _missileVisuals = new Map<string, RemoteMissileVisual>()
  private _explosions: ExplosionManager
  private _snapshotBuffer: TimedSnapshot[] = []
  /** Last position pushed to the buffer — dedupes the 60 Hz re-delivery of a 20 Hz stream. */
  private _lastBufferedPos: [number, number, number] | null = null
  /**
   * Per-peer arrival pattern. The render delay follows what this link actually
   * does rather than a constant: a fixed LAN-sized delay is too short for a Pi
   * across the internet, and the interpolator answers by extrapolating, which
   * is what rubber-banding is.
   */
  private _jitter = new ArrivalJitterTracker()
  /** Peers send no stick inputs; surfaces are inferred from the interpolated pose. */
  private _controlEstimate = new RemoteControlEstimator()

  // A deeper buffer than a LAN needs, so a WAN delay near the ceiling still has
  // snapshots on both sides of the render time to interpolate between.
  private static readonly MAX_SNAPSHOTS = 24
  // Covers roughly one dropped snapshot at the worst tolerated delay. Past this
  // the aircraft is guessing, and it is better to stop than to invent a flight
  // path that snaps when the truth arrives.
  private static readonly MAX_EXTRAP_MS = 400

  /** Current render delay in ms — exposed for the HUD's link readout. */
  get interpolationDelayMs(): number {
    return this._jitter.delayMs()
  }

  readonly cmds = {
    getActiveFlares: (): ReadonlyArray<FlareContact> => this._netFlares,
    getActiveChaffClouds: (): ReadonlyArray<ChaffCloud> => this._netChaffClouds,
  }

  /** Sanitized display name from the peer's profile; null falls back to the id. */
  callsign: string | null = null

  /**
   * Side this peer is fighting for. Drives whether we can lock and shoot them —
   * see [EntityManager.getHostiles]. Defaults to BLUE so a peer on an older
   * build that sends no team is still classified deterministically rather than
   * being hostile on one client and friendly on another.
   */
  team: Team = DEFAULT_TEAM

  /** What to label this contact with on the HUD and in the kill feed. */
  get displayName(): string {
    return this.callsign ?? this.entityId
  }

  constructor(spec: AircraftSpec, scene: THREE.Scene, entityId: string) {
    super(spec, [], scene, entityId)
    this.state.invincible = true
    // Spawn-only handle onto the scene-wide explosion pool. The pool is a scene
    // singleton that the missile systems already step every frame, so this
    // instance never calls update()/dispose() — it would double-advance shared
    // particles or clear detonations it doesn't own.
    this._explosions = new ExplosionManager(scene)
  }

  private _storesKey = ''

  /** Redraw the rails when what the peer is carrying changes. */
  private applyNetStores(stores: readonly NetStore[]): void {
    const key = stores.map(t => t.join(':')).join('|')
    if (key === this._storesKey) return
    this._storesKey = key
    const loaded: LoadedStore[] = []
    for (const [hardpointId, weaponId, category] of stores) {
      if (!isWeaponCategory(category) || category === 'EMPTY') continue
      // Mass and drag are irrelevant here: a peer's jet is not integrated locally.
      loaded.push({ hardpointId, weaponId, category, massKg: 0, dragPenalty: 0, remainingRounds: 1 })
    }
    this.replaceStores(loaded)
  }

  applyNetworkState(net: NetPlayerState): void {
    // The session loop hands us the latest known snapshot every sim tick (~60 Hz)
    // even though new ones only arrive at the send rate (~20 Hz). Ingesting the
    // duplicates would pack the interpolation buffer with identical frames and
    // collapse the interpolation window. Position equality is a reliable "same
    // snapshot" test — two distinct updates from a moving jet never round-trip
    // to the exact same quantised position.
    const p = net.positionNED
    const isDuplicate =
      this._lastBufferedPos !== null &&
      this._lastBufferedPos[0] === p[0] &&
      this._lastBufferedPos[1] === p[1] &&
      this._lastBufferedPos[2] === p[2]
    if (isDuplicate) return

    const arrivedAtMs = performance.now()
    this._jitter.record(arrivedAtMs)
    this._lastBufferedPos = [p[0], p[1], p[2]]
    this._snapshotBuffer.push({ receivedAtMs: arrivedAtMs, state: cloneNetPlayerState(net) })
    while (this._snapshotBuffer.length > NetworkAircraft.MAX_SNAPSHOTS) {
      this._snapshotBuffer.shift()
    }

    this.state.throttle = net.throttle
    this.state.ejected = net.ejected
    this.damage.structuralFailure = net.structuralFailure
    this.state.flaps = net.flaps ?? 0
    this.state.fuelDumping = net.fuelDumping ?? false
    this.state.gearDown = net.gearDown ?? false
    this.state.speedBrake = net.speedBrake ?? false
    if (net.stores !== undefined) this.applyNetStores(net.stores)
    this._netRadarState = net.radar ?? null
    this._netMissiles = net.missiles ?? []

    for (const m of this._netMissiles) {
      const existing = this._missileVisuals.get(m.id)
      if (existing) {
        existing.onNetUpdate(m.positionNED, m.velocityNED)
      } else {
        this._missileVisuals.set(m.id, new RemoteMissileVisual(this.scene, m.positionNED, m.velocityNED, m.weaponId))
      }
    }
    const live = new Set(this._netMissiles.map(m => m.id))
    for (const [id, visual] of this._missileVisuals) {
      if (!live.has(id)) {
        visual.explode(this._explosions)
        visual.dispose()
        this._missileVisuals.delete(id)
      }
    }

    // `countermeasures: null` means "unchanged" — keep aging the clouds we have.
    // A re-sync updates the copies we have rather than replacing them, so a
    // flare's smoke trail and a chaff bloom are not restarted every 0.5 s.
    if (net.countermeasures) {
      this._netFlares = reconcileAged(this._netFlares, net.countermeasures.flares, f => ({
        positionNED: [...f.positionNED] as [number, number, number],
        velocityNED: [...f.velocityNED] as [number, number, number],
        heatSignatureKW: f.heatSignatureKW,
        ageSec: f.ageSec,
      }), (t, f) => { t.heatSignatureKW = f.heatSignatureKW })
      this._netChaffClouds = reconcileAged(this._netChaffClouds, net.countermeasures.chaffClouds, c => ({
        positionNED: [...c.positionNED] as [number, number, number],
        velocityNED: [...c.velocityNED] as [number, number, number],
        rcsM2: c.rcsM2,
        ageSec: c.ageSec,
      }), (t, c) => { t.rcsM2 = c.rcsM2 })
    }
  }

  protected override surfaceCommand(dt: number): ControlSurfaceCommand {
    const est = this._controlEstimate.update(this.state.attitudeQuat, this.state.velocityNED, dt)
    this.state.alphaDeg = est.alphaDeg
    return { pitch: est.pitch, roll: est.roll, yaw: est.yaw, flaps: this.state.flaps, alphaDeg: est.alphaDeg }
  }

  override updateMesh(dt?: number): void {
    const step = dt ?? 1 / 60
    this.applySnapshotInterpolation()
    // A remote jet never integrates, so its gear travel is advanced here.
    this.advanceGear(step)
    super.updateMesh(dt)
    this.ageCountermeasures(step)
    for (const visual of this._missileVisuals.values()) visual.update(step)
  }

  /**
   * Local decay of remote flares / chaff between the (now infrequent) full
   * countermeasure snapshots — mirrors CMDS.update so IR/chaff seduction logic
   * against this aircraft stays smooth instead of stepping at the re-sync rate.
   */
  private ageCountermeasures(dt: number): void {
    for (let i = this._netFlares.length - 1; i >= 0; i--) {
      if (!advanceFlare(this._netFlares[i]!, dt)) this._netFlares.splice(i, 1)
    }
    for (let i = this._netChaffClouds.length - 1; i >= 0; i--) {
      if (!advanceChaff(this._netChaffClouds[i]!, dt)) this._netChaffClouds.splice(i, 1)
    }
  }

  private applySnapshotInterpolation(): void {
    const buf = this._snapshotBuffer
    if (buf.length === 0) return

    const targetMs = performance.now() - this._jitter.delayMs()
    const first = buf[0]!
    const last = buf[buf.length - 1]!

    if (buf.length === 1 || targetMs <= first.receivedAtMs) {
      this.copyPoseFromSnapshot(first.state, targetMs, first.receivedAtMs, first.state.velocityNED)
      return
    }

    if (targetMs >= last.receivedAtMs) {
      this.copyPoseFromSnapshot(last.state, targetMs, last.receivedAtMs, last.state.velocityNED)
      return
    }

    for (let i = 1; i < buf.length; i++) {
      const older = buf[i - 1]!
      const newer = buf[i]!
      if (targetMs > newer.receivedAtMs) continue

      const spanMs = newer.receivedAtMs - older.receivedAtMs
      const t = spanMs > 0 ? (targetMs - older.receivedAtMs) / spanMs : 0
      this.lerpPose(older.state, newer.state, t)
      return
    }

    this.copyPoseFromSnapshot(last.state, targetMs, last.receivedAtMs, last.state.velocityNED)
  }

  private copyPoseFromSnapshot(
    snap: NetPlayerState,
    targetMs: number,
    snapshotMs: number,
    velocityNED: [number, number, number],
  ): void {
    const extrapSec = Math.min(
      Math.max(0, (targetMs - snapshotMs) / 1000),
      NetworkAircraft.MAX_EXTRAP_MS / 1000,
    )
    this.state.positionNED = extrapSec > 0
      ? this.extrapolatePosition(snap.positionNED, velocityNED, extrapSec)
      : [...snap.positionNED]
    this.state.velocityNED = [...snap.velocityNED]
    this.state.attitudeQuat = [...snap.attitudeQuat]
  }

  private lerpPose(from: NetPlayerState, to: NetPlayerState, t: number): void {
    const u = Math.max(0, Math.min(1, t))
    this.state.positionNED = [
      from.positionNED[0] + (to.positionNED[0] - from.positionNED[0]) * u,
      from.positionNED[1] + (to.positionNED[1] - from.positionNED[1]) * u,
      from.positionNED[2] + (to.positionNED[2] - from.positionNED[2]) * u,
    ]
    this.state.velocityNED = [
      from.velocityNED[0] + (to.velocityNED[0] - from.velocityNED[0]) * u,
      from.velocityNED[1] + (to.velocityNED[1] - from.velocityNED[1]) * u,
      from.velocityNED[2] + (to.velocityNED[2] - from.velocityNED[2]) * u,
    ]
    this.state.attitudeQuat = this.slerpQuat(from.attitudeQuat, to.attitudeQuat, u)
  }

  private extrapolatePosition(
    pos: [number, number, number],
    vel: [number, number, number],
    dtSec: number,
  ): [number, number, number] {
    return [
      pos[0] + vel[0] * dtSec,
      pos[1] + vel[1] * dtSec,
      pos[2] + vel[2] * dtSec,
    ]
  }

  private slerpQuat(
    a: [number, number, number, number],
    b: [number, number, number, number],
    t: number,
  ): [number, number, number, number] {
    _interpQuatA.set(a[1], a[2], a[3], a[0])
    _interpQuatB.set(b[1], b[2], b[3], b[0])
    _interpQuatOut.copy(_interpQuatA).slerp(_interpQuatB, t)
    return [_interpQuatOut.w, _interpQuatOut.x, _interpQuatOut.y, _interpQuatOut.z]
  }

  override getRadarInfo(): { mode: string; sttTargetId: string | null; tracksPlayer: (id: string) => boolean } | null {
    const s = this._netRadarState
    if (!s || s.mode === 'OFF') return null
    return {
      mode: s.mode,
      sttTargetId: s.sttTargetId,
      // Same rule as a local radar: any track is a TRACK on the RWR.
      tracksPlayer: (id) => s.sttTargetId === id || (s.trackIds?.includes(id) ?? false),
    }
  }

  getNetMissiles(): NetMissileState[] {
    return this._netMissiles
  }

  override dispose(): void {
    for (const visual of this._missileVisuals.values()) visual.dispose()
    this._missileVisuals.clear()
    this._snapshotBuffer.length = 0
    super.dispose()
  }
}
