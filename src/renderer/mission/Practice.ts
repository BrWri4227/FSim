import type { AircraftState } from '../types/aircraft'
import { HOME, nearestField } from '../scene/Fields'
import { RWY_HALF_W } from '../scene/airbase/AirbaseLayout'
import { WEATHER_PRESET_CONFIG } from '../physics/WeatherPresets'
import type { WeatherConfig } from '../physics/WeatherState'

export function routeWeather(north: number, seconds: number): Partial<WeatherConfig> {
  // A moving band of broken cloud crosses the route from north to south.
  const x = Math.min(1, Math.max(0, (north + seconds * 24 - 2500) / 11000))
  const t = x * x * (3 - 2 * x)
  const cover = t < 0.2 ? 'CLEAR' : t < 0.7 ? 'SCATTERED' : 'BROKEN'
  return {
    ...WEATHER_PRESET_CONFIG[cover], surfaceWindFromDeg: 230, upperWindFromDeg: 245,
    surfaceWindMS: 8 * t, upperWindMS: 30 * t, visibilityM: 90000 - 65000 * t,
  }
}

export function crosswind(seconds: number, peak: number): Partial<WeatherConfig> {
  const pulse = 0.5 + 0.3 * Math.sin(seconds * 0.72) + 0.2 * Math.cos(seconds * 1.43)
  const speed = peak * pulse
  return { surfaceWindFromDeg: 270, upperWindFromDeg: 270, surfaceWindMS: speed, upperWindMS: speed }
}

export interface Touchdown {
  runwayLengthM?: number
  offsetM: number
  thresholdM: number
  bounces: number
  goArounds: number
  sinkMS: number
  gearIntact: boolean
}

export class LandingRecord {
  last?: Touchdown
  goArounds = 0
  private final = false
  private grounded = false
  private clearTime = 0
  sample(s: Pick<AircraftState, 'positionNED' | 'velocityNED' | 'onGround' | 'gearCollapsed' | 'lastTouchdownSinkMS'>, dt: number): void {
    const [north, east, down] = s.positionNED
    const field = nearestField(north, east)
    const height = -down - field.elevation
    const threshold = (north - field.north) * (s.velocityNED[0] < 0 ? -1 : 1) + field.half
    const lateral = east - field.east
    if (!s.onGround) {
      this.clearTime += dt
      if (threshold > -1800 && threshold < 500 && Math.abs(lateral) < 150 && height < 90 && s.velocityNED[2] > 0) this.final = true
      if (this.final && height > 160 && s.velocityNED[2] < 0) {
        this.goArounds++
        this.final = false
      }
    } else {
      if (!this.grounded && s.lastTouchdownSinkMS !== null) {
        const bounce = this.last && this.clearTime < 5
        if (bounce && this.last) this.last.bounces++
        else this.last = { ...(field === HOME ? {} : { runwayLengthM: field.half * 2 }), offsetM: lateral, thresholdM: threshold, bounces: 0, goArounds: this.goArounds,
          sinkMS: s.lastTouchdownSinkMS, gearIntact: !s.gearCollapsed }
      }
      if (this.last && s.gearCollapsed) this.last.gearIntact = false
      this.clearTime = 0
      this.final = false
    }
    this.grounded = s.onGround
  }
}

/** Measured from either threshold, including the painted edges. */
function onRunway(thresholdM: number, eastM: number, length = HOME.half * 2): boolean {
  return Math.abs(eastM) <= RWY_HALF_W && thresholdM >= 0 && thresholdM <= length
}

export function safeLanding(
  s: Pick<AircraftState, 'onGround' | 'positionNED' | 'gearCollapsed' | 'iasKts' | 'lastTouchdownSinkMS'>,
  touchdown: Touchdown | undefined,
): boolean {
  // Rolling back onto the pavement cannot turn an off-runway touchdown into a success.
  const field = nearestField(s.positionNED[0], s.positionNED[1])
  return !!touchdown && touchdown.gearIntact && touchdown.sinkMS < 5 &&
    onRunway(touchdown.thresholdM, touchdown.offsetM, touchdown.runwayLengthM) &&
    s.onGround && !s.gearCollapsed && s.iasKts < 60 &&
    s.lastTouchdownSinkMS !== null && s.lastTouchdownSinkMS < 5 &&
    onRunway(s.positionNED[0] - field.north + field.half, s.positionNED[1] - field.east, field.half * 2)
}

export function landingReview(t: Touchdown): string {
  const off = !onRunway(t.thresholdM, t.offsetM, t.runwayLengthM)
  const zone = off ? 'Outside runway' : t.thresholdM <= 900 ? 'Touchdown zone' : 'Long'
  const advice = off ? 'Go around if the runway is outside your path.'
    : !t.gearIntact || t.sinkMS >= 3 ? 'Begin the flare a little earlier to reduce sink.'
    : Math.abs(t.offsetM) > 6 ? 'Aim closer to the painted centerline.'
    : t.bounces ? 'Hold a steady pitch through the first contact.'
    : t.thresholdM > 900 ? 'Try a shorter flare to reach the touchdown zone.'
    : 'Good landing. Repeat with a stronger crosswind.'
  return [
    'Centerline     ' + Math.round(Math.abs(t.offsetM)) + ' m ' + (t.offsetM < 0 ? 'west' : 'east'),
    'Threshold      ' + Math.round(t.thresholdM) + ' m · ' + zone,
    'Bounces        ' + t.bounces + '   Safe go-arounds  ' + t.goArounds,
    advice,
  ].join('\n')
}

