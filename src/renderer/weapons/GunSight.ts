import type { AircraftState, GunSpec } from '../types/aircraft'
import type { Aircraft } from '../entities/Aircraft'
import type { Vec3 } from '../types/common'
import { solveGunLead, type GunLeadSolution } from '../physics/Ballistics'
import { v3sub, v3len, quatRotateVec, offAxisDeg } from '../utils/MathUtils'

/** An unlocked bandit gets a pipper inside this range and cone (visual ranging). */
const ACQUIRE_RANGE_M = 2000
const ACQUIRE_CONE_DEG = 30
/** Smoothing on the estimated target acceleration. */
const ACCEL_TAU_SEC = 0.15
const MAX_ACCEL_MS2 = 100

/** FAR: out of a practical shot. IN: a tracking burst connects. PK: high kill probability. */
export type GunTier = 'FAR' | 'IN' | 'PK'

export interface GunSightSolution extends GunLeadSolution {
  target: Aircraft
  tier: GunTier
}

export function gunTier(lead: GunLeadSolution, gun: GunSpec): GunTier {
  const speedFrac = lead.impactSpeedMS / Math.max(1, gun.muzzleVelocityMS)
  if (lead.slantRangeM <= gun.maxRangeM * 0.4 && lead.timeOfFlightSec <= 0.95 && speedFrac >= 0.6) return 'PK'
  if (lead.slantRangeM <= gun.maxRangeM && lead.timeOfFlightSec <= 1.6 && speedFrac >= 0.45) return 'IN'
  return 'FAR'
}

/**
 * Lead-computing gunsight shared by the cockpit combiner and the chase-view HUD.
 * Picks a target, estimates how hard it is turning, and solves the lead for it.
 */
export class GunSight {
  solution: GunSightSolution | null = null
  private targetId: string | null = null
  private prevVel: Vec3 = [0, 0, 0]
  private accel: Vec3 = [0, 0, 0]

  update(
    dt: number,
    own: AircraftState,
    enemies: Aircraft[],
    gun: GunSpec | null,
    lockedId: string | null,
    selectedId: string | null,
  ): void {
    this.updateTarget(dt, own, gun, gun ? this.pickTarget(own, enemies, gun, lockedId, selectedId) : null)
  }

  clear(): void {
    this.solution = null
    this.targetId = null
  }

  updateTarget(dt: number, own: AircraftState, gun: GunSpec | null, target: Aircraft | null): void {
    if (!gun || !target) {
      this.clear()
      return
    }

    this.estimateAccel(dt, target)
    const lead = solveGunLead({
      ownPositionNED: own.positionNED,
      ownVelocityNED: own.velocityNED,
      targetPositionNED: target.state.positionNED,
      targetVelocityNED: target.state.velocityNED,
      targetAccelNED: this.accel,
      muzzleVelocityMS: gun.muzzleVelocityMS,
      ballistics: gun,
    })
    this.solution = lead ? { ...lead, target, tier: gunTier(lead, gun) } : null
  }

  private pickTarget(
    own: AircraftState,
    enemies: Aircraft[],
    gun: GunSpec,
    lockedId: string | null,
    selectedId: string | null,
  ): Aircraft | null {
    const nose = quatRotateVec(own.attitudeQuat, [1, 0, 0])
    const rangeTo = (e: Aircraft) => v3len(v3sub(e.state.positionNED, own.positionNED))
    const angleTo = (e: Aircraft) => offAxisDeg(nose, v3sub(e.state.positionNED, own.positionNED))

    for (const id of [lockedId, selectedId]) {
      const e = id ? enemies.find(x => x.entityId === id) : undefined
      if (e && rangeTo(e) <= gun.maxRangeM && angleTo(e) <= 90) return e
    }

    let best: Aircraft | null = null
    for (const e of enemies) {
      if (rangeTo(e) > ACQUIRE_RANGE_M || angleTo(e) > ACQUIRE_CONE_DEG) continue
      if (!best || rangeTo(e) < rangeTo(best)) best = e
    }
    return best
  }

  private estimateAccel(dt: number, target: Aircraft): void {
    const v = target.state.velocityNED
    if (target.entityId !== this.targetId || dt <= 0) {
      this.targetId = target.entityId
      this.accel = [0, 0, 0]
    } else {
      const k = 1 - Math.exp(-dt / ACCEL_TAU_SEC)
      const next: Vec3 = [0, 1, 2].map(i => {
        const raw = (v[i]! - this.prevVel[i]!) / dt
        return this.accel[i]! + (raw - this.accel[i]!) * k
      }) as Vec3
      const mag = v3len(next)
      const s = mag > MAX_ACCEL_MS2 ? MAX_ACCEL_MS2 / mag : 1
      this.accel = [next[0] * s, next[1] * s, next[2] * s]
    }
    this.prevVel = [v[0], v[1], v[2]]
  }
}
