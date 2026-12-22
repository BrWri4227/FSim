/**
 * Pure hit checks for every weapon. No three, no DOM, no side effects: a check
 * returns a contact, and the weapon system decides what to do with it.
 *
 * Value imports come only from './' and '../types/' (combatBoundary.test.ts
 * enforces it), so this module runs on a server with plain objects.
 *
 * The segment math is a local copy of `segmentPointDistance` in utils/MathUtils
 * (same operations, same order, so the same floats). MathUtils imports three,
 * and this folder must stay render-free.
 */
import type { Vec3 } from '../types/common'
import type { Hittable } from './Hittable'

export interface HitContact {
  targetId: string
  /** Distance from the target's centre to the closest point on the segment (m). */
  missDistanceM: number
  /** Closest point on the segment to the target's centre. */
  impactNED: Vec3
}

/** Closest point to `p` on segment a→b (clamped). Mirrors MathUtils.segmentPointDistance. */
function closestSegmentFraction(a: Vec3, b: Vec3, p: Vec3): number {
  const seg: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const segLenSq = seg[0] * seg[0] + seg[1] * seg[1] + seg[2] * seg[2]
  const ap: Vec3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]
  const raw = segLenSq > 1e-9 ? (ap[0] * seg[0] + ap[1] * seg[1] + ap[2] * seg[2]) / segLenSq : 0
  return Math.max(0, Math.min(1, raw))
}

function distance(a: Vec3, b: Vec3): number {
  const d0 = a[0] - b[0]
  const d1 = a[1] - b[1]
  const d2 = a[2] - b[2]
  return Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2)
}

function interpolate(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function subtract(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

/** Test one round against the target's motion during the same update interval. */
export function sweepRound(
  p0: Vec3, p1: Vec3, target: Hittable, dtSec = 0,
): (HitContact & { targetNED: Vec3 }) | null {
  if (target.isDestroyed()) return null
  const end = target.positionNED
  const velocity = target.velocityNED
  const start: Vec3 = [end[0] - velocity[0] * dtSec, end[1] - velocity[1] * dtSec, end[2] - velocity[2] * dtSec]
  const relativeStart = subtract(p0, start)
  const relativeEnd = subtract(p1, end)
  const t = closestSegmentFraction(relativeStart, relativeEnd, [0, 0, 0])
  const impactNED = interpolate(p0, p1, t)
  const targetNED = interpolate(start, end, t)
  const missDistanceM = distance(impactNED, targetNED)
  if (!(missDistanceM < target.volume.radiusM)) return null
  return { targetId: target.entityId, missDistanceM, impactNED, targetNED }
}

export interface FuseResult {
  /** True when the closest approach this tick is within the gate (`<=`). */
  detonate: boolean
  /** Closest relative approach distance (m) reached during this tick. */
  missDistanceM: number
  /** Time into the tick of the closest approach (s), clamped to [0, dtSec]. */
  tClosestSec: number
  /** Where the weapon is at `tClosestSec`, flying straight at `velNED`. */
  impactNED: Vec3
}

/**
 * Swept closest-approach proximity fuze, moved from Warhead.checkProximityFuse.
 *
 * Weapon and target fly straight lines for the tick; solve for the time of
 * closest relative approach, clamp it to [0, dtSec], and detonate when the
 * distance there is `<= gateM`. The operations are the ones the old code ran
 * through MathUtils (v3sub, v3dot, clamp, v3len), inlined in the same order so
 * the floats match bit for bit.
 *
 * Reads only the target's position and velocity.
 */
export function proximityFuse(
  posNED: Vec3,
  velNED: Vec3,
  target: Hittable,
  dtSec: number,
  gateM: number,
): FuseResult {
  const tp = target.positionNED
  const tv = target.velocityNED
  // v3sub(target.pos, weapon.pos) and v3sub(target.vel, weapon.vel)
  const rel: Vec3 = [tp[0] - posNED[0], tp[1] - posNED[1], tp[2] - posNED[2]]
  const relV: Vec3 = [tv[0] - velNED[0], tv[1] - velNED[1], tv[2] - velNED[2]]
  // v3dot(relV, relV)
  const relV2 = relV[0] * relV[0] + relV[1] * relV[1] + relV[2] * relV[2]
  // clamp(relV2 > 1e-6 ? -v3dot(rel, relV) / relV2 : 0, 0, dt)
  const raw = relV2 > 1e-6 ? -(rel[0] * relV[0] + rel[1] * relV[1] + rel[2] * relV[2]) / relV2 : 0
  const t = Math.max(0, Math.min(dtSec, raw))
  const closest: Vec3 = [
    rel[0] + relV[0] * t,
    rel[1] + relV[1] * t,
    rel[2] + relV[2] * t,
  ]
  // v3len(closest)
  const missDistanceM = Math.sqrt(closest[0] * closest[0] + closest[1] * closest[1] + closest[2] * closest[2])
  return {
    detonate: missDistanceM <= gateM,
    missDistanceM,
    tClosestSec: t,
    impactNED: [posNED[0] + velNED[0] * t, posNED[1] + velNED[1] * t, posNED[2] + velNED[2] * t],
  }
}

/**
 * Point test: is `pointNED` strictly inside `radiusM` of the target's centre?
 *
 * Operator copied from the two inline checks it replaces (plan 01-06 moves them):
 * - MissileSystem ground fuze (MissileSystem.ts:579-587):
 *   `dx*dx + dy*dy + dz*dz < fuseSq`, with fuseSq = groundFuse * groundFuse
 * - BombSystem proximity (no longer used; bombs detonate on impact):
 *   `d2 < lethalRadiusM * lethalRadiusM`, then `d = Math.sqrt(d2)`
 *
 * So a target exactly on the radius is outside. The deltas are point minus
 * target, as in both loops. A destroyed target is never a contact (both loops
 * `continue` past it first). `missDistanceM` is `Math.sqrt(d2)`, the same value
 * BombSystem feeds its falloff; `impactNED` is the point itself.
 */
export function pointProximity(pointNED: Vec3, target: Hittable, radiusM: number): HitContact | null {
  if (target.isDestroyed()) return null
  const c = target.positionNED
  const dx = pointNED[0] - c[0]
  const dy = pointNED[1] - c[1]
  const dz = pointNED[2] - c[2]
  const d2 = dx * dx + dy * dy + dz * dz
  if (!(d2 < radiusM * radiusM)) return null
  return {
    targetId: target.entityId,
    missDistanceM: Math.sqrt(d2),
    impactNED: [pointNED[0], pointNED[1], pointNED[2]],
  }
}

/**
 * Every live target strictly inside `radiusM` of a blast centre, in input order.
 *
 * - `horizontal: true` is the terrain-splash test, copied from the missile
 *   splash (MissileSystem.ts:606) and the bomb splash (BombSystem.ts:175):
 *   `Math.hypot(dx, dy) < lethalRadiusM`. Altitude is ignored.
 * - The default is 3-D: squared distance `< radiusM * radiusM`, the same
 *   comparison as pointProximity, with `distanceM = Math.sqrt(d2)`.
 *
 * A target exactly on the radius is outside. Destroyed targets are skipped,
 * as every inline loop does. An empty list returns [].
 */
export function blastTargets(
  centreNED: Vec3,
  radiusM: number,
  targets: readonly Hittable[],
  opts?: { horizontal?: boolean },
): Array<{ target: Hittable; distanceM: number }> {
  const horizontal = opts?.horizontal === true
  const out: Array<{ target: Hittable; distanceM: number }> = []
  for (const target of targets) {
    if (target.isDestroyed()) continue
    const c = target.positionNED
    const dx = centreNED[0] - c[0]
    const dy = centreNED[1] - c[1]
    if (horizontal) {
      const d = Math.hypot(dx, dy)
      if (d < radiusM) out.push({ target, distanceM: d })
    } else {
      const dz = centreNED[2] - c[2]
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 < radiusM * radiusM) out.push({ target, distanceM: Math.sqrt(d2) })
    }
  }
  return out
}
