/**
 * Near misses on the local pilot: a round or missile that passes close
 * without hitting.
 *
 * Every weapon system in the scene (the player's, each AI's, SAMs) reports
 * the path its projectiles flew this tick. Only the session's one listener —
 * the player's jet — is tested, so the cost is one segment test per live
 * projectile. A projectile is reported at most once.
 */

export type NearMissKind = 'round' | 'missile'
type Vec3 = readonly [number, number, number]

export interface NearMissEvent {
  kind: NearMissKind
  /** Closest approach to the listener, metres. */
  distanceM: number
  /** Where the projectile passed closest, NED metres. */
  pointNED: [number, number, number]
}

export interface NearMissListener {
  /** The listener's position this tick (NED), or null when no one is listening. */
  position(): Vec3 | null
  onNearMiss(event: NearMissEvent): void
}

/** Outside the gun's 5 m hit sphere, inside where a round is heard to crack past. */
export const ROUND_NEAR_MISS_M = 22
/** A missile passing this close is heard and felt, fused or not. */
export const MISSILE_NEAR_MISS_M = 90
/**
 * Projectiles younger than this are still leaving their own launcher: a round
 * covers more than 100 m in this time, so the pilot's own gun never counts.
 */
const MIN_ROUND_AGE_SEC = 0.12
const MIN_MISSILE_AGE_SEC = 0.8

let listener: NearMissListener | null = null

export function setNearMissListener(l: NearMissListener | null): void {
  listener = l
}

/** Closest point on segment a→b to p, and its distance. */
export function closestApproach(a: Vec3, b: Vec3, p: Vec3): { point: [number, number, number]; distanceM: number; t: number } {
  const ab0 = b[0] - a[0], ab1 = b[1] - a[1], ab2 = b[2] - a[2]
  const len2 = ab0 * ab0 + ab1 * ab1 + ab2 * ab2
  const t = len2 > 1e-9
    ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab0 + (p[1] - a[1]) * ab1 + (p[2] - a[2]) * ab2) / len2))
    : 0
  const point: [number, number, number] = [a[0] + ab0 * t, a[1] + ab1 * t, a[2] + ab2 * t]
  const d0 = point[0] - p[0], d1 = point[1] - p[1], d2 = point[2] - p[2]
  return { point, distanceM: Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2), t: len2 > 1e-9 ? t : 0 }
}

/**
 * Test one projectile's path this tick (`from` → `to`) against the listener.
 * `hitRadiusM` is the weapon's own hit radius: anything inside it is a hit,
 * which the weapon reports itself. A zero-length path (`from` equal to `to`)
 * is a detonation at that point. Returns true when a near miss was reported,
 * so the caller can stop testing that projectile.
 */
export function reportNearMiss(kind: NearMissKind, from: Vec3, to: Vec3, ageSec: number, hitRadiusM = 0): boolean {
  if (!listener) return false
  if (ageSec < (kind === 'round' ? MIN_ROUND_AGE_SEC : MIN_MISSILE_AGE_SEC)) return false
  const p = listener.position()
  if (!p) return false
  const radius = kind === 'round' ? ROUND_NEAR_MISS_M : MISSILE_NEAR_MISS_M
  // Cheap reject: neither end of a short segment is anywhere near.
  const reach = radius + Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
  if (Math.abs(from[0] - p[0]) > reach || Math.abs(from[1] - p[1]) > reach || Math.abs(from[2] - p[2]) > reach) return false
  const { point, distanceM, t } = closestApproach(from, to, p)
  if (distanceM > radius || distanceM < hitRadiusM) return false
  // Still closing at the end of the tick: it may yet hit. Judge it once it has
  // passed (or fused: a zero-length path is a detonation where it stands).
  if (t >= 1 && (from[0] !== to[0] || from[1] !== to[1] || from[2] !== to[2])) return false
  listener.onNearMiss({ kind, distanceM, pointNED: point })
  return true
}
