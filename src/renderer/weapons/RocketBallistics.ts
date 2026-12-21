/**
 * Unguided rocket flight, shared by RocketSystem and the HUD's rocket CCIP so
 * the pipper and the rockets agree. Thrust along the velocity while the motor
 * burns, quadratic drag, gravity; semi-implicit Euler.
 */
import type { Vec3 } from '../types/common'
import type { RocketSpec } from '../data/weapons/rockets'

const G0 = 9.80665
/** Sea-level-ish density: rockets fly low and briefly. */
const RHO = 1.15
/** Speed a rocket leaves the tube with, relative to the launcher (m/s). */
export const ROCKET_TUBE_SPEED_MS = 40

export function rocketMassAt(spec: RocketSpec, ageSec: number): number {
  if (ageSec >= spec.burnSec) return spec.burnoutMassKg
  return spec.massKg - (spec.massKg - spec.burnoutMassKg) * (ageSec / spec.burnSec)
}

/** One step of rocket flight. Returns the new position and velocity. */
export function stepRocket(spec: RocketSpec, p: Vec3, v: Vec3, ageSec: number, dt: number): { p: Vec3; v: Vec3 } {
  const speed = Math.hypot(v[0], v[1], v[2]) || 1
  const m = rocketMassAt(spec, ageSec)
  const area = Math.PI * (spec.bodyDiameterM / 2) ** 2
  const drag = (0.5 * RHO * spec.dragCd * area * speed * speed) / m
  const thrust = ageSec < spec.burnSec ? spec.thrustN / m : 0
  const k = (thrust - drag) / speed
  const nv: Vec3 = [v[0] + k * v[0] * dt, v[1] + k * v[1] * dt, v[2] + (k * v[2] + G0) * dt]
  return { p: [p[0] + nv[0] * dt, p[1] + nv[1] * dt, p[2] + nv[2] * dt], v: nv }
}

/** Launch velocity: the aircraft's, plus the tube speed along the nose. */
export function rocketLaunchVelocity(aircraftVel: Vec3, noseDir: Vec3): Vec3 {
  return [
    aircraftVel[0] + noseDir[0] * ROCKET_TUBE_SPEED_MS,
    aircraftVel[1] + noseDir[1] * ROCKET_TUBE_SPEED_MS,
    aircraftVel[2] + noseDir[2] * ROCKET_TUBE_SPEED_MS,
  ]
}

/** Fly a rocket to the terrain. Null if it has not landed in `maxSec`. */
export function predictRocketImpact(
  spec: RocketSpec, p0: Vec3, v0: Vec3, heightAt: (ned: Vec3) => number, dt = 1 / 60, maxSec = 20,
): { impactNED: Vec3; timeSec: number } | null {
  let p = p0
  let v = v0
  for (let t = 0; t < maxSec; t += dt) {
    const n = stepRocket(spec, p, v, t, dt)
    if (-n.p[2] <= heightAt(n.p)) return { impactNED: [n.p[0], n.p[1], -heightAt(n.p)], timeSec: t + dt }
    p = n.p
    v = n.v
  }
  return null
}
