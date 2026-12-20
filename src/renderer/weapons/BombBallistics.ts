/**
 * Free-fall bomb ballistics, shared by BombSystem (the bombs that fly) and the
 * HUD's CCIP and CCRP solutions, so the pipper can never disagree with where
 * the bomb lands (WPN-05, WPN-06).
 *
 * Drag uses the local air density and the bomb's own Cd and diameter;
 * integration is semi-implicit Euler, the same as BombSystem.
 */
import type { Vec3 } from '../types/common'
import type { BombSpec } from '../data/weapons/bombs'
import { computeAtmosphere } from '../physics/Atmosphere'

const G0 = 9.80665

/** Terrain height above sea level (m) at a NED point. */
export type BombHeightAt = (ned: Vec3) => number

/** Acceleration from drag and gravity on a free-falling bomb. */
export function bombAcceleration(spec: BombSpec, positionNED: Vec3, velocityNED: Vec3): Vec3 {
  const speed = Math.hypot(velocityNED[0], velocityNED[1], velocityNED[2])
  if (speed < 0.1) return [0, 0, G0]
  const altM = Math.max(0, -positionNED[2])
  const rho = computeAtmosphere(altM, speed).densityKgM3
  const area = Math.PI * (spec.bodyDiameterM / 2) ** 2
  const dragAccel = (0.5 * rho * spec.dragCd * area * speed * speed) / spec.massKg
  const k = -dragAccel / speed
  return [k * velocityNED[0], k * velocityNED[1], k * velocityNED[2] + G0]
}

export interface BombImpact {
  /** Where the bomb meets the terrain (NED). */
  impactNED: Vec3
  /** Seconds from now to impact. */
  timeSec: number
  /** Velocity at impact (NED). */
  velocityNED: Vec3
}

/**
 * Fly a free-fall bomb from `positionNED` / `velocityNED` until it meets the
 * terrain. Steps at `dt` (BombSystem's 1/60 s by default) and interpolates the
 * last step to the surface. Null if it has not landed within `maxSec`.
 */
export function predictBombImpact(
  spec: BombSpec, positionNED: Vec3, velocityNED: Vec3, heightAt: BombHeightAt,
  dt = 1 / 60, maxSec = 90,
): BombImpact | null {
  let p: Vec3 = [positionNED[0], positionNED[1], positionNED[2]]
  let v: Vec3 = [velocityNED[0], velocityNED[1], velocityNED[2]]
  for (let t = 0; t < maxSec; t += dt) {
    const a = bombAcceleration(spec, p, v)
    const nv: Vec3 = [v[0] + a[0] * dt, v[1] + a[1] * dt, v[2] + a[2] * dt]
    const np: Vec3 = [p[0] + nv[0] * dt, p[1] + nv[1] * dt, p[2] + nv[2] * dt]
    const h = heightAt(np)
    if (-np[2] <= h) {
      // Interpolate to the surface between the two samples.
      const above0 = -p[2] - heightAt(p)
      const above1 = -np[2] - h
      const f = above0 > 0 ? above0 / Math.max(1e-6, above0 - above1) : 0
      return {
        impactNED: [p[0] + (np[0] - p[0]) * f, p[1] + (np[1] - p[1]) * f, -(heightAt(np))],
        timeSec: t + dt * f,
        velocityNED: nv,
      }
    }
    p = np
    v = nv
  }
  return null
}

/**
 * Where a CCRP release now would put the bomb, relative to the designated
 * target, in the aircraft's ground-track frame.
 */
export interface CcrpSolution {
  /** Predicted impact now. */
  impact: BombImpact
  /** Target ahead of the predicted impact along the ground track (m). Release when it reaches zero. */
  alongTrackM: number
  /** Target right of the ground track through the impact point (m): steer toward it. */
  crossTrackM: number
  /** Seconds until release at the present ground speed (0 once due). */
  timeToReleaseSec: number
  /** Ground-track bearing from the aircraft to fly to put the impact on the target (rad, from north). */
  steerBearingRad: number
}

/** The CCRP solution for releasing from `releaseNED` with `velocityNED` on `targetNED`. */
export function ccrpSolution(
  spec: BombSpec, releaseNED: Vec3, velocityNED: Vec3, targetNED: Vec3, heightAt: BombHeightAt,
): CcrpSolution | null {
  const impact = predictBombImpact(spec, releaseNED, velocityNED, heightAt, 1 / 30)
  if (!impact) return null
  const gs = Math.hypot(velocityNED[0], velocityNED[1])
  if (gs < 1) return null
  const tn = velocityNED[0] / gs
  const te = velocityNED[1] / gs
  const dn = targetNED[0] - impact.impactNED[0]
  const de = targetNED[1] - impact.impactNED[1]
  const along = dn * tn + de * te
  const cross = -dn * te + de * tn
  // Fly toward the point the target would be if the bomb's throw were added
  // to the aircraft's present position: aircraft → target, less the throw.
  const throwN = impact.impactNED[0] - releaseNED[0]
  const throwE = impact.impactNED[1] - releaseNED[1]
  const aimN = targetNED[0] - throwN - releaseNED[0]
  const aimE = targetNED[1] - throwE - releaseNED[1]
  return {
    impact,
    alongTrackM: along,
    crossTrackM: cross,
    timeToReleaseSec: Math.max(0, along / gs),
    steerBearingRad: Math.atan2(aimE, aimN),
  }
}

/** Footprint radius of a cluster munition opened at `aglM`. */
export function clusterRadiusM(spec: BombSpec, aglM: number): number {
  const c = spec.cluster
  if (!c) return 0
  return Math.min(c.maxRadiusM, Math.max(c.minRadiusM, c.radiusPerAglM * aglM))
}
