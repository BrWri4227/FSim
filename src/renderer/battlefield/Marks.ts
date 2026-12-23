/**
 * Coded laser spots, keyed by whoever is lasing: the player's pod now, a JTAC
 * later. Lasers write here; displays and weapons read here, all through the
 * same match, so what the pilot is shown is what a weapon would see.
 *
 * Pure geometry: a spot is in view inside a cone and a range. Terrain and the
 * airframe are the looker's to test, through {@link LaserQuery.sees}.
 */
import type { Vec3 } from '../types/common'
import { RAD2DEG, v3dot, v3len, v3norm, v3sub } from '../utils/MathUtils'

/** The code the pod carries when no 9-line has briefed one. */
export const DEFAULT_LASER_CODE = 1688

/** The source id of the player's targeting pod. */
export const POD_LASER_SOURCE = 'pod'

export interface LaserMark {
  sourceId: string
  code: number
  positionNED: Vec3
}

/** Who is looking: from where, which way, how widely, how far, and on what code. */
export interface LaserQuery {
  code: number
  positionNED: Vec3
  axisNED: Vec3
  halfFovDeg: number
  maxRangeM: number
  /** Leave one source out, such as the looker's own laser. */
  ignoreSourceId?: string
  /** Line of sight from the looker to a spot; all clear when absent. */
  sees?: (positionNED: Vec3) => boolean
}

/** The digits a pilot can step. The first is always 1. */
export type LaserDigit = 2 | 3 | 4

/** The code with one digit stepped on: the second runs 1 to 7, the last two 1 to 8. */
export function stepLaserCode(code: number, digit: LaserDigit): number {
  const digits = String(code).split('').map(Number)
  const top = digit === 2 ? 7 : 8
  digits[digit - 1] = (digits[digit - 1]! % top) + 1
  return Number(digits.join(''))
}

export class Marks {
  private readonly spots = new Map<string, LaserMark>()

  /** Put or move a source's spot; null withdraws it. */
  set(sourceId: string, mark: Omit<LaserMark, 'sourceId'> | null): void {
    if (!mark) this.spots.delete(sourceId)
    else this.spots.set(sourceId, { sourceId, code: mark.code, positionNED: [...mark.positionNED] })
  }

  clear(): void { this.spots.clear() }

  /** Whether a spot exactly on this point carries the requested code. */
  hasCodeAt(code: number, pointNED: Vec3): boolean { return this.hasCodeNear(code, pointNED, 0) }

  /** Whether a spot within `withinM` of this point carries the requested code. */
  hasCodeNear(code: number, pointNED: Vec3, withinM: number): boolean {
    for (const mark of this.spots.values()) {
      if (mark.code === code && v3len(v3sub(mark.positionNED, pointNED)) <= withinM) return true
    }
    return false
  }

  /** The spot on the asked code that is in view, nearest the axis; null when there is none. */
  visibleLaser(q: LaserQuery): LaserMark | null {
    return this.nearest(q, code => code === q.code)
  }

  /** A spot on some other code is in view: the reason for an amber NO SPOT. */
  hasOtherCode(q: LaserQuery): boolean {
    return this.nearest(q, code => code !== q.code) !== null
  }

  private nearest(q: LaserQuery, wanted: (code: number) => boolean): LaserMark | null {
    const axis = v3norm(q.axisNED)
    let best: LaserMark | null = null
    let bestOff = q.halfFovDeg
    for (const spot of this.spots.values()) {
      if (!wanted(spot.code) || spot.sourceId === q.ignoreSourceId) continue
      const to = v3sub(spot.positionNED, q.positionNED)
      if (v3len(to) > q.maxRangeM) continue
      const off = Math.acos(Math.max(-1, Math.min(1, v3dot(v3norm(to), axis)))) * RAD2DEG
      if (off > bestOff || (q.sees && !q.sees(spot.positionNED))) continue
      best = spot
      bestOff = off
    }
    return best
  }
}
