/** Where a line of sight meets the ground. Pure: the height function is passed in. */
import type { Vec3 } from '../types/common'
import type { HeightAt } from './TerrainLOS'

const STEP_M = 25

/**
 * The first ground point along `dirNED` (unit) from `originNED`, or null when
 * the line reaches `maxM` without touching ground, or starts below it.
 */
export function raycastTerrain(originNED: Vec3, dirNED: Vec3, heightAt: HeightAt, maxM: number): Vec3 | null {
  const at = (s: number): Vec3 => [
    originNED[0] + dirNED[0] * s, originNED[1] + dirNED[1] * s, originNED[2] + dirNED[2] * s,
  ]
  /** Height of the line above the ground at range `s`. */
  const clearance = (s: number): number => {
    const p = at(s)
    return -p[2] - heightAt(p)
  }
  if (clearance(0) <= 0) return null
  for (let s = STEP_M; s <= maxM; s += STEP_M) {
    if (clearance(s) > 0) continue
    let above = s - STEP_M, below = s
    for (let i = 0; i < 12; i++) {
      const mid = (above + below) / 2
      if (clearance(mid) > 0) above = mid; else below = mid
    }
    const hit = at(below)
    return [hit[0], hit[1], -heightAt(hit)]
  }
  return null
}
