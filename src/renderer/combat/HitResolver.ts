/**
 * Pure hit checks for every weapon. No three, no DOM, no side effects: a check
 * returns a contact, and the weapon system decides what to do with it.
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
function closestPointOnSegment(a: Vec3, b: Vec3, p: Vec3): Vec3 {
  const seg: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const segLenSq = seg[0] * seg[0] + seg[1] * seg[1] + seg[2] * seg[2]
  const ap: Vec3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]
  const raw = segLenSq > 1e-9 ? (ap[0] * seg[0] + ap[1] * seg[1] + ap[2] * seg[2]) / segLenSq : 0
  const t = Math.max(0, Math.min(1, raw))
  return [a[0] + seg[0] * t, a[1] + seg[1] * t, a[2] + seg[2] * t]
}

function distance(a: Vec3, b: Vec3): number {
  const d0 = a[0] - b[0]
  const d1 = a[1] - b[1]
  const d2 = a[2] - b[2]
  return Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2)
}

/**
 * Swept test for one gun round over one tick: the round flies p0 → p1, and the
 * target counts as hit when its centre is strictly closer than its volume's
 * radius to that segment.
 *
 * The target is sampled at one instant (its current position) on purpose:
 * Phase 1 keeps exact parity with the old GunSystem test, gun tunnelling
 * included. HIT-01 in Phase 2 switches this to the relative frame.
 */
export function sweepRound(p0: Vec3, p1: Vec3, target: Hittable): HitContact | null {
  const centre = target.positionNED
  const closest = closestPointOnSegment(p0, p1, centre)
  const missDistanceM = distance(closest, centre)
  if (!(missDistanceM < target.volume.radiusM)) return null
  return { targetId: target.entityId, missDistanceM, impactNED: closest }
}
