/**
 * Terrain line of sight for ground sensors (GRND-06).
 *
 * A site sees an aircraft when the straight line from its sensor to the
 * aircraft clears the terrain everywhere along the way, with the earth's
 * curvature (4/3 radius, the usual radar horizon) dropping the far end. That
 * is what lets an aircraft fly low behind a ridge and stay masked.
 *
 * The terrain is sampled every `stepM` metres. Pure: the height function is
 * passed in, so tests can build a ridge out of a formula.
 */
import type { Vec3 } from '../types/common'

/** Terrain height above sea level (m) at a NED point (only north and east are read). */
export type HeightAt = (ned: Vec3) => number

/** Effective earth radius for radar propagation (4/3 of 6,371 km). */
const EFFECTIVE_EARTH_RADIUS_M = 6_371_000 * 4 / 3
/** Ignore the terrain this close to either end: the site sits on it, and the aircraft may be landing. */
const END_SKIP_M = 40

export interface LosOptions {
  /** Sample spacing along the line (m). */
  stepM?: number
  /** How far the line must clear the terrain (m). */
  clearanceM?: number
}

/**
 * True when the line from `from` to `to` (both NED, z down) clears the
 * terrain. `from` should already be at the sensor's height above its site.
 */
export function hasTerrainLOS(from: Vec3, to: Vec3, heightAt: HeightAt, opts: LosOptions = {}): boolean {
  const stepM = opts.stepM ?? 60
  const clearanceM = opts.clearanceM ?? 2
  const dn = to[0] - from[0]
  const de = to[1] - from[1]
  const horiz = Math.hypot(dn, de)
  if (horiz <= END_SKIP_M * 2) return true
  const fromAlt = -from[2]
  const toAlt = -to[2]
  const n = Math.ceil(horiz / stepM)
  const p: Vec3 = [0, 0, 0]
  for (let i = 1; i < n; i++) {
    const t = i / n
    const s = t * horiz
    if (s < END_SKIP_M || horiz - s < END_SKIP_M) continue
    p[0] = from[0] + dn * t
    p[1] = from[1] + de * t
    // The line's height above the local sea level, lowered by the bulge of the
    // earth between the two ends.
    const bulge = (s * (horiz - s)) / (2 * EFFECTIVE_EARTH_RADIUS_M)
    const lineAlt = fromAlt + (toAlt - fromAlt) * t - bulge
    if (heightAt(p) + clearanceM > lineAlt) return false
  }
  return true
}

/**
 * Caches one site's line of sight to its target and refreshes it a few times a
 * second, staggered by a per-site phase so many sites do not all raycast on the
 * same tick.
 */
export class LosCache {
  visible = false
  private untilNextSec: number

  constructor(private readonly periodSec = 0.2, phase = 0) {
    this.untilNextSec = (phase % 1) * periodSec
  }

  /** Step the cache; recompute through `compute` when the refresh is due. Returns the current answer. */
  step(dt: number, compute: () => boolean): boolean {
    this.untilNextSec -= dt
    if (this.untilNextSec <= 0) {
      this.visible = compute()
      this.untilNextSec += this.periodSec
      if (this.untilNextSec <= 0) this.untilNextSec = this.periodSec
    }
    return this.visible
  }

  /** Recompute on the next step. */
  invalidate(): void {
    this.untilNextSec = 0
  }
}
