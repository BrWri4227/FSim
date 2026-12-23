/**
 * Ground fire that another machine simulates, as this one draws it and warns of
 * it. Nothing here does damage: hits arrive in the combat batch.
 */
import type { Scene } from 'three'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import { SAM_MISSILE_SPECS } from '../data/weapons/samMissiles'
import type { InboundMissile } from '../entities/EntityManager'
import { ExplosionManager } from '../scene/ExplosionEffect'
import type { Vec3 } from '../types/common'
import { v3add, v3dist, v3dot, v3scale, v3sub } from '../utils/MathUtils'
import { RemoteMissileVisual } from '../weapons/RemoteMissileVisual'
import type { NetGroundFire, NetGroundMissile, NetGroundTrack } from './MultiplayerTypes'

/** A second without a frame and nothing is shown: the sender has gone quiet. */
const SILENCE_LIMIT_SEC = 1
/** The usual time between frames. */
const FRAME_SEC = 0.05
/** How far ahead a missile is carried on, as RemoteMissileVisual does. */
const MAX_EXTRAP_SEC = 0.3
/** A missile that ends this close to a jet burst there; any other just goes. */
const BURST_SIGHT_M = 60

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

  constructor(private readonly scene: Scene, private readonly jets: () => readonly Vec3[]) {
    this.explosions = new ExplosionManager(scene)
  }

  /** Take over a frame: the whole set, with the local pilot named as this game names him. */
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
  }

  update(dtSec: number): void {
    this.silentSec += dtSec
    if (this.silentSec >= SILENCE_LIMIT_SEC) return this.clear()
    for (const replica of this.missiles.values()) {
      replica.sinceSec += dtSec
      replica.visual.update(dtSec)
    }
  }

  /** The missiles in the air, as the warning systems read them. */
  getMissiles(): Array<InboundMissile & { targetEntityId: string }> {
    return [...this.missiles.values()].map(({ net, sinceSec }) => ({
      id: net.id,
      positionNED: carriedOn(net, sinceSec),
      velocityNED: net.velocityNED,
      targetEntityId: net.targetEntityId,
      spec: SAM_MISSILE_SPECS[net.weaponId ?? ''] ?? MISSILE_SPECS[net.weaponId ?? ''],
    }))
  }

  /** Radar sites on a pilot. */
  getTracks(): readonly NetGroundTrack[] {
    return this.tracks
  }

  /** Everything goes at once, with nothing seen to burst. */
  clear(): void {
    for (const [id, replica] of this.missiles) this.remove(id, replica)
    this.tracks = []
    this.silentSec = 0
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
