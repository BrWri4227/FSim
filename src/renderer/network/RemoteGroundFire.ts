/**
 * Ground fire that another machine simulates, as this one draws it and warns of
 * it. Nothing here does damage: hits arrive in the combat batch.
 */
import type { Scene } from 'three'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import { SAM_MISSILE_SPECS } from '../data/weapons/samMissiles'
import type { InboundMissile } from '../entities/EntityManager'
import { RemoteMissileVisual } from '../weapons/RemoteMissileVisual'
import type { NetGroundFire, NetGroundMissile, NetGroundTrack } from './MultiplayerTypes'

interface Replica {
  net: NetGroundMissile
  visual: RemoteMissileVisual
}

export class RemoteGroundFire {
  private readonly missiles = new Map<string, Replica>()
  private tracks: NetGroundTrack[] = []

  constructor(private readonly scene: Scene) {}

  /** Take over a frame: the whole set, with the local pilot named as this game names him. */
  apply(frame: NetGroundFire, toLocalId: (id: string) => string): void {
    const live = new Set<string>()
    for (const m of frame.missiles) {
      live.add(m.id)
      const net = { ...m, targetEntityId: toLocalId(m.targetEntityId) }
      const replica = this.missiles.get(m.id)
      if (replica) {
        replica.net = net
        replica.visual.onNetUpdate(net.positionNED, net.velocityNED)
      } else {
        const visual = new RemoteMissileVisual(this.scene, net.positionNED, net.velocityNED, net.weaponId)
        this.missiles.set(m.id, { net, visual })
      }
    }
    for (const [id, replica] of this.missiles) {
      if (!live.has(id)) this.remove(id, replica)
    }
    this.tracks = frame.tracks.map(t => ({ ...t, targetId: toLocalId(t.targetId) }))
  }

  update(dtSec: number): void {
    for (const { visual } of this.missiles.values()) visual.update(dtSec)
  }

  /** The missiles in the air, as the warning systems read them. */
  getMissiles(): Array<InboundMissile & { targetEntityId: string }> {
    return [...this.missiles.values()].map(({ net }) => ({
      id: net.id,
      positionNED: net.positionNED,
      velocityNED: net.velocityNED,
      targetEntityId: net.targetEntityId,
      spec: SAM_MISSILE_SPECS[net.weaponId ?? ''] ?? MISSILE_SPECS[net.weaponId ?? ''],
    }))
  }

  /** Radar sites on a pilot. */
  getTracks(): readonly NetGroundTrack[] {
    return this.tracks
  }

  private remove(id: string, replica: Replica): void {
    replica.visual.dispose()
    this.missiles.delete(id)
  }
}
