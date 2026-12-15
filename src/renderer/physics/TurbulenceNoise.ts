import { getWeather, turbulenceAmplitudeRadS, windNEDAt, type WeatherConfig } from './WeatherState'
import { clamp } from '../utils/MathUtils'
import type { StateVec } from '../types/common'

export const CLOUD_BASE_M = 1600
export const CLOUD_TOP_M = 3400

// Each renderer has one active flight. AI, player and RK stages read the same
// time. Standalone handling probes do not advance the weather.
let worldSeconds: number | null = null
export function setAirTime(seconds: number | null): void { worldSeconds = seconds }

function ramp(v: number): number {
  const x = clamp(v, 0, 1)
  return x * x * (3 - 2 * x)
}

export function separatedFlow(alphaDeg: number, maxAoA: number): number {
  return ramp((Math.abs(alphaDeg) / Math.max(maxAoA, 1) - 0.82) / 0.45)
}

export function sampleAir(
  north: number, east: number, altitude: number, agl: number, seconds: number,
  heightAt: (n: number, e: number) => number, weather: WeatherConfig = getWeather(),
) {
  const [wn, we] = windNEDAt(altitude, weather)
  // Advect the longer eddies with the prevailing wind. Nearby pilots see
  // similar disturbances, independent of the number of objects in the scene.
  const n = north - seconds * wn
  const e = east - seconds * we
  const phase = n / 155 + e / 230 + seconds * 0.7
  const ripple = 0.54 * Math.sin(phase) + 0.31 * Math.sin(n / 58 - e / 90 + seconds * 1.7)
    + 0.15 * Math.sin(phase * 4.9)
  const deck = ramp((altitude - CLOUD_BASE_M + 200) / 350) * ramp((CLOUD_TOP_M + 200 - altitude) / 350)
  const cover = { CLEAR: 0, SCATTERED: 0.35, BROKEN: 0.75, OVERCAST: 1 }[weather.cloudCover]
  const surface = 1 - ramp(agl / 450)
  const shear = surface * Math.min(1, Math.hypot(wn, we) / 12)
  const thermal = (1 - cover) * (1 - ramp(agl / 1800)) *
    ramp((Math.sin(n / 720) * Math.cos(e / 570) - 0.38) / 0.62)
  // One upwind terrain probe, only below the ridge layer.
  const ridge = shear > 0.01
    ? clamp((altitude - agl - heightAt(north - wn * 12, east - we * 12)) / 90, -1, 1) * shear : 0
  const fade = ramp((agl - 2) / 28)
  const strength = fade * (0.02 + turbulenceAmplitudeRadS(weather.turbulence) * 6 +
    0.16 * deck * cover + 0.24 * Math.abs(ridge) + 0.08 * shear)
  return {
    strength, ripple,
    lift: fade * (thermal * 0.62 + ridge * 1.15) + strength * ripple * 1.3,
    lateral: shear * fade * Math.sin(phase * 0.7) * 0.8,
    phase,
  }
}

/** A bounded gust impulse to ground velocity and body rates, once per fixed
 * step. The next integration sees the new relative airflow. */
export function disturbAirframe(
  sv: StateVec, dt: number, terrain: number, heightAt: (n: number, e: number) => number,
  massRatio: number,
): number {
  if (worldSeconds === null || -sv[2] - terrain <= 2) return 0
  const air = sampleAir(sv[0], sv[1], -sv[2], -sv[2] - terrain, worldSeconds, heightAt)
  const response = dt * clamp(massRatio, 0.65, 1.25)
  sv[4] += air.lateral * response
  sv[5] -= air.lift * response
  const torque = response * air.strength / (1 + Math.hypot(sv[3], sv[4], sv[5]) / 350)
  sv[10] += torque * air.ripple * 0.7
  sv[11] += torque * Math.sin(air.phase * 1.3) * 0.32
  sv[12] += torque * Math.cos(air.phase * 0.8) * 0.25
  return air.strength * air.ripple
}
