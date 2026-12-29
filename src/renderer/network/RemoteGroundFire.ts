/**
 * Ground fire that another machine simulates, as this one draws it and warns of
 * it. Nothing here does damage: hits arrive in the combat batch.
 *
 * Gun rounds are drawn here from each burst's direction and count. They are not
 * the simulator's own rounds, and once drawn they fly on by themselves.
 */
import type { Scene } from 'three'
import { crossAxes, flakBurst, gauss, muzzleFlash, SENSOR_HEIGHT_M, TRACER_LENGTH_M, TRACER_STYLE } from '../battlefield/AirDefence'
import { defaultRng, type Rng } from '../combat/rng'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import { SAM_MISSILE_SPECS } from '../data/weapons/samMissiles'
import type { InboundMissile } from '../entities/EntityManager'
import type { GroundTarget } from '../entities/GroundTarget'
import { dragCoefficient, stepProjectile } from '../physics/Ballistics'
import { ExplosionManager } from '../scene/ExplosionEffect'
import { RoundRenderer } from '../scene/RoundRenderer'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { structureHit } from '../scene/StructureColliders'
import type { Vec3 } from '../types/common'
import type { GroundTeam } from '../types/groundTarget'
import { v3add, v3dist, v3dot, v3norm, v3scale, v3sub } from '../utils/MathUtils'
import { reportNearMiss } from '../weapons/NearMiss'
import { RemoteMissileVisual } from '../weapons/RemoteMissileVisual'
import type { NetGroundFire, NetGroundMissile, NetGroundTrack, NetGunBurst } from './MultiplayerTypes'

/** A second without a frame and nothing is shown: the sender has gone quiet. */
const SILENCE_LIMIT_SEC = 1
/** The usual time between frames. */
const FRAME_SEC = 0.05
/** How far ahead a missile is carried on, as RemoteMissileVisual does. */
const MAX_EXTRAP_SEC = 0.3
/** A missile that ends this close to a jet burst there; any other just goes. */
const BURST_SIGHT_M = 60
/** Most gun rounds in the air; a new one takes the oldest's place. */
const MAX_ROUNDS = 512

interface Round {
  side: GroundTeam
  positionNED: Vec3
  velocityNED: Vec3
  ageSec: number
  tracer: boolean
  /** Already reported as a near miss. */
  heard: boolean
  dragK: number
  selfDestructSec: number
}

interface Replica {
  net: NetGroundMissile
  visual: RemoteMissileVisual
  /** Seconds since `net` arrived. */
  sinceSec: number
}

function carriedOn({ positionNED, velocityNED }: NetGroundMissile, sec: number): Vec3 {
  return v3add(positionNED, v3scale(velocityNED, Math.min(sec, MAX_EXTRAP_SEC)))
}

function closestOnSegment(from: Vec3, to: Vec3, point: Vec3): Vec3 {
  const along = v3sub(to, from)
  const lengthSq = v3dot(along, along)
  const t = lengthSq > 0 ? Math.max(0, Math.min(1, v3dot(v3sub(point, from), along) / lengthSq)) : 0
  return v3add(from, v3scale(along, t))
}

export class RemoteGroundFire {
  private readonly missiles = new Map<string, Replica>()
  private tracks: NetGroundTrack[] = []
  private silentSec = 0
  private readonly explosions: ExplosionManager
  private readonly rounds: Round[] = []
  /** Rounds drawn for each gun, which places its tracers. */
  private readonly fired = new Map<string, number>()
  private renderer: RoundRenderer | null = null

  constructor(
    private readonly scene: Scene,
    private readonly jets: () => readonly Vec3[],
    /** This game's own copy of a ground unit, if it still has one. */
    private readonly units: (id: string) => Pick<GroundTarget, 'spec' | 'state' | 'team'> | undefined,
    private readonly rng: Rng = defaultRng,
  ) {
    this.explosions = new ExplosionManager(scene)
  }

  /** Take over a frame, with the local pilot named as this game names him. */
  apply(frame: NetGroundFire, toLocalId: (id: string) => string): void {
    const live = new Set<string>()
    for (const m of frame.missiles) {
      live.add(m.id)
      const net = { ...m, targetEntityId: toLocalId(m.targetEntityId) }
      const replica = this.missiles.get(m.id)
      if (replica) {
        replica.net = net
        replica.sinceSec = 0
        replica.visual.onNetUpdate(net.positionNED, net.velocityNED)
      } else {
        const visual = new RemoteMissileVisual(this.scene, net.positionNED, net.velocityNED, net.weaponId)
        this.missiles.set(m.id, { net, visual, sinceSec: 0 })
      }
    }
    for (const [id, replica] of this.missiles) {
      if (!live.has(id)) this.end(id, replica)
    }
    this.silentSec = 0
    this.tracks = frame.tracks.map(t => ({ ...t, targetId: toLocalId(t.targetId) }))
    for (const burst of frame.bursts) this.fire(burst)
  }

  update(dtSec: number): void {
    this.stepRounds(dtSec)
    this.silentSec += dtSec
    if (this.silentSec >= SILENCE_LIMIT_SEC) return this.dropSet()
    for (const replica of this.missiles.values()) replica.sinceSec += dtSec
  }

  /** The missiles in the air, as the warning systems read them. */
  getMissiles(): Array<InboundMissile & { targetEntityId: string; shooterEntityId: string }> {
    return [...this.missiles.values()].map(({ net, sinceSec }) => ({
      id: net.id,
      positionNED: carriedOn(net, sinceSec),
      velocityNED: net.velocityNED,
      targetEntityId: net.targetEntityId,
      shooterEntityId: net.shooterId,
      spec: SAM_MISSILE_SPECS[net.weaponId ?? ''] ?? MISSILE_SPECS[net.weaponId ?? ''],
    }))
  }

  /** Radar sites on a pilot. */
  getTracks(): readonly NetGroundTrack[] {
    return this.tracks
  }

  /** Everything goes at once, with nothing seen to burst. */
  clear(): void {
    this.dropSet()
    this.rounds.length = 0
    this.fired.clear()
  }

  /** Gun rounds in the air. */
  getRounds(): readonly Readonly<Round>[] {
    return this.rounds
  }

  /** Carry the missiles on and redraw the tracers. Call once per rendered frame. */
  updateMeshes(dtSec = 1 / 60): void {
    for (const { visual } of this.missiles.values()) visual.update(dtSec)
    if (!this.renderer) {
      if (this.rounds.length === 0) return
      this.renderer = new RoundRenderer(this.scene, { capacity: MAX_ROUNDS, ...TRACER_STYLE })
    }
    this.renderer.begin()
    for (const r of this.rounds) if (r.tracer) this.renderer.push(r.positionNED, r.velocityNED, TRACER_LENGTH_M)
    this.renderer.end()
  }

  dispose(): void {
    this.clear()
    this.renderer?.dispose()
    this.renderer = null
  }

  /** What the frames hold up: without them there are no missiles or tracks. */
  private dropSet(): void {
    for (const [id, replica] of this.missiles) this.remove(id, replica)
    this.tracks = []
    this.silentSec = 0
  }

  private fire({ unitId, direction, rounds }: NetGunBurst): void {
    const unit = this.units(unitId)
    const gun = unit?.spec.aaa
    if (!gun || unit.state.destroyed) return
    const [north, east, down] = unit.state.positionNED
    const muzzle: Vec3 = [north, east, down - SENSOR_HEIGHT_M]
    const [u, v] = crossAxes(direction)
    const spread = gun.dispersionMrad / 1000
    const dragK = dragCoefficient(gun)
    let fired = this.fired.get(unitId) ?? 0
    for (let i = 0; i < rounds; i++) {
      const eu = gauss(this.rng) * spread
      const ev = gauss(this.rng) * spread
      const velocityNED = v3scale(
        v3norm(v3add(direction, v3add(v3scale(u, eu), v3scale(v, ev)))), gun.muzzleVelocityMS,
      )
      // Spread over the time since the last frame, so they do not leave in one clump.
      const lag = FRAME_SEC * i / rounds
      if (this.rounds.length >= MAX_ROUNDS) this.rounds.shift()
      this.rounds.push({
        side: unit.team,
        positionNED: v3add(muzzle, v3scale(velocityNED, lag)),
        velocityNED,
        ageSec: lag,
        tracer: fired++ % gun.tracerEvery === 0,
        heard: false,
        dragK,
        selfDestructSec: gun.selfDestructSec,
      })
    }
    this.fired.set(unitId, fired)
    muzzleFlash(this.scene, muzzle)
  }

  private stepRounds(dtSec: number): void {
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const r = this.rounds[i]!
      const prev = r.positionNED
      const next = stepProjectile(prev, r.velocityNED, r.dragK, dtSec)
      const wall = structureHit(prev, next.positionNED)
      r.positionNED = wall ? wall.pointNED : next.positionNED
      r.velocityNED = next.velocityNED
      r.ageSec += dtSec
      if (!r.heard) r.heard = reportNearMiss('round', prev, r.positionNED, r.ageSec)
      if (!wall && r.ageSec >= r.selfDestructSec) flakBurst(this.scene, r.positionNED)
      else if (!wall && -r.positionNED[2] > getTerrainHeightAtNED(r.positionNED)) continue
      this.rounds.splice(i, 1)
    }
  }

  /** The missile has left the frame: detonated or spent, and the frame does not say which. */
  private end(id: string, replica: Replica): void {
    const { net, visual, sinceSec } = replica
    // It flew on after the last word of it, at least until the next was due.
    const reached = carriedOn(net, Math.max(sinceSec, FRAME_SEC))
    for (const jet of this.jets()) {
      const nearest = closestOnSegment(net.positionNED, reached, jet)
      if (v3dist(nearest, jet) > BURST_SIGHT_M) continue
      visual.onNetUpdate(nearest, net.velocityNED)
      visual.update(0)
      visual.explode(this.explosions)
      break
    }
    this.remove(id, replica)
  }

  private remove(id: string, replica: Replica): void {
    replica.visual.dispose()
    this.missiles.delete(id)
  }
}
