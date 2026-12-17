/**
 * The shape a hit check tests against, around a target's centre.
 *
 * Only spheres for now. The air sphere is the gun's 5 m hit radius, unchanged.
 *
 * Render-free.
 */

export interface HitVolume {
  shape: 'SPHERE'
  radiusM: number
}

/** The 5 m sphere the gun has always tested aircraft against (GunSystem HIT_RADIUS). */
export const DEFAULT_AIR_HIT_VOLUME: HitVolume = Object.freeze({ shape: 'SPHERE', radiusM: 5 })

/** A ground target as a point: weapons that reach it use their own fuze or blast radius. */
export const GROUND_POINT_VOLUME: HitVolume = Object.freeze({ shape: 'SPHERE', radiusM: 0 })
