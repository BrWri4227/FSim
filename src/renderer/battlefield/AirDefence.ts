/**
 * Ground air defence: the session system that owns surface-to-air engagement.
 *
 * Each tick it walks the ground sites, lets every SAM site that can see the
 * player light up the RWR and, when in range and reloaded, put one round in
 * the air; then it steps those rounds and pushes the emitters onto the
 * player's RWR. Phase 7 adds AAA and line-of-sight shoot-back here, so that
 * work stays out of EntityManager.update.
 *
 * EntityManager still owns the SAM MissileSystem (its bus wiring, decoy
 * callback and threat collection) and the ground-unit lifecycle: it despawns
 * destroyed sites and steps the survivors before calling tick.
 */
import type { MissileSystem } from '../weapons/MissileSystem'
import type { GroundTarget } from '../entities/GroundTarget'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import type { Aircraft } from '../entities/Aircraft'
import type { AircraftState } from '../types/aircraft'

/** A SAM radar the player's RWR hears this tick. */
type SamEmitter = { entityId: string; positionNED: [number, number, number]; engaging: boolean }

export class AirDefence {
  constructor(private readonly samMissiles: MissileSystem) {}

  /**
   * Engage the player from every SAM site, step the SAM rounds, then push the
   * emitters onto the RWR. Sites are walked in reverse list order; destroyed
   * sites are skipped (the caller despawns them).
   */
  tick(dt: number, player: PlayerAircraft, groundTargets: readonly GroundTarget[]): void {
    const samEmitters: SamEmitter[] = []
    for (let i = groundTargets.length - 1; i >= 0; i--) {
      const gt = groundTargets[i]!
      if (gt.state.destroyed) continue

      if (gt.spec.category === 'SAM_SITE') {
        const dx = player.state.positionNED[0] - gt.state.positionNED[0]
        const dy = player.state.positionNED[1] - gt.state.positionNED[1]
        const dz = player.state.positionNED[2] - gt.state.positionNED[2]
        const dist = Math.hypot(dx, dy, dz)
        const detectR = gt.spec.samDetectionRangeM ?? 50000
        const engageR = gt.spec.samEngagementRangeM ?? 40000
        if (dist <= detectR) {
          // Same discipline the BVR brain follows: one round in the air at a
          // time. A site that re-fires on its reload timer regardless stacks
          // missiles on a target that is still defending the last one.
          const alreadyAirborne = this.samMissiles
            .getMissiles()
            .some(m => m.active && m.shooterEntityId === gt.entityId)
          const engaging = dist <= engageR && gt.samReadyToFire() && !alreadyAirborne
          samEmitters.push({
            entityId: gt.entityId,
            positionNED: [...gt.state.positionNED] as [number, number, number],
            engaging,
          })
          if (engaging) {
            // Build a synthetic shooter state — body +x rotated to world -z (straight up)
            // so the launch impulse and the missile mesh both align with the climb-out.
            // Quaternion: rotate +π/2 about +Y → (cos(π/4), 0, sin(π/4), 0).
            const samMissileId = gt.spec.samMissileId ?? 'r77'
            const halfAng = Math.PI / 4
            const upQuat: [number, number, number, number] = [Math.cos(halfAng), 0, Math.sin(halfAng), 0]
            const synthState = {
              positionNED: [gt.state.positionNED[0], gt.state.positionNED[1], gt.state.positionNED[2] - 6] as [number, number, number],
              velocityNED: [0, 0, 0] as [number, number, number],   // launch impulse adds 120 m/s along +x_body = up
              attitudeQuat: upQuat,
            } as unknown as AircraftState
            this.samMissiles.launch(
              samMissileId, synthState, 'player', gt.entityId,
              [...player.state.positionNED] as [number, number, number],
              [...player.state.velocityNED] as [number, number, number],
            )
            gt.triggerSamCooldown()
          }
        }
      }
    }

    // Step SAM missiles forward against the player. A site whose radar can
    // see the player feeds its rounds midcourse updates, as a fighter does.
    const samTracking = samEmitters.length > 0
    this.samMissiles.update(
      dt, player.state, [], player as unknown as Aircraft,
      samTracking ? id => (id === player.entityId ? player.state : undefined) : undefined,
      groundTargets as GroundTarget[],
    )

    // Push SAM emitters onto player RWR
    if (samEmitters.length > 0) player.rwr.addSAMEmitterThreats(samEmitters, player.state)
  }

  /** Nothing to release: the SAM MissileSystem belongs to EntityManager. */
  dispose(): void {}
}
