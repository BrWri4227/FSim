import { plan } from './Excursion'
import { DEFAULT_APPROACH_AOA_DEG, type AircraftSpec, type AircraftState } from '../types/aircraft'
import { computeAeroCoeffs } from '../physics/AeroCoefficients'
import { computeFlapAero } from '../physics/FlapModel'
import type { WeatherConfig } from '../physics/WeatherState'
import { nearestField } from '../scene/Fields'

export function referenceKts(spec: AircraftSpec, kg: number): number {
  const m = spec.mass
  const wing = computeAeroCoeffs(spec.aero, spec.approachAoADeg ?? DEFAULT_APPROACH_AOA_DEG,
    0, 0.22, 0, 0, 0, m.wingspanM, m.macM, 75)
  const lift = Math.max(0.35, wing.CL + computeFlapAero(2, 145).flapCL)
  return Math.round(1.94384 * Math.sqrt(2 * kg * 9.80665 / (1.225 * m.wingAreaM2 * lift)))
}

type Flight = Pick<AircraftState, 'positionNED' | 'velocityNED' | 'onGround' | 'gearDown'>
export function approachData(s: Flight) {
  const [n, e, d] = s.positionNED
  const [vn, ve, sink] = s.velocityNED
  const field = nearestField(n, e)
  const sign = vn < 0 ? -1 : 1
  const distance = (field.north - n) * sign - field.half
  const offset = (e - field.east) * sign
  const height = -d - field.elevation
  const range = Math.hypot(n - field.north, e - field.east)
  const onFinal = !s.onGround && Math.abs(vn) > 15 && Math.abs(ve) < Math.abs(vn) &&
    Math.abs(offset) < 180 + Math.max(0, distance) * 0.16 && distance > -field.half * 2 &&
    distance < 12000 && height < 1050
  const runway = sign > 0 ? '36' : '18'
  return { field, distance, offset, height, range, sink, onFinal, runway, sign }
}

export function approachLines(s: Flight, reference: number, clearance: number, flare: boolean): string[] {
  const a = approachData(s)
  if (!s.gearDown || !a.onFinal) return []
  const [vn, ve] = s.velocityNED
  const height = Math.max(0, a.height - clearance)
  const error = height - Math.max(0, a.distance + 300) * Math.tan(Math.PI / 60)
  const path = Math.abs(error) < 4 ? 'ON PATH' : Math.round(Math.abs(error)) + (error > 0 ? ' M HIGH' : ' M LOW')
  const center = Math.abs(a.offset) < 3 ? 'CENTER' : Math.round(Math.abs(a.offset)) + (a.offset > 0 ? ' M RIGHT' : ' M LEFT')
  const speed = plan.units === 'Metric' ? Math.round(reference * 1.852) + ' KM/H' : reference + ' KT'
  const lines = [path + '   ' + center, 'REF ' + speed + '   VS ' + (-a.sink).toFixed(1) + ' M/S']
  if (a.sink > 0.4) {
    const seconds = height / a.sink
    const td = Math.round(Math.abs(vn) * seconds - a.distance)
    const miss = Math.abs(a.offset + ve * seconds * a.sign)
    if (seconds < 45) lines.push('TD ' + (td < 0 ? -td + ' M SHORT' : td > a.field.half * 2
      ? 'BEYOND RUNWAY' : miss > 30 ? 'OFF CENTERLINE' : td + ' M IN'))
    if (flare && height < 10 && a.distance < 100 && miss <= 30 && td >= 0 && td <= a.field.half * 2) lines.push('FLARE')
  }
  return lines
}

export const REQUESTS = ['Weather', 'Taxi', 'Departure', 'Landing', 'Go around'] as const
export type Request = typeof REQUESTS[number]

export function towerReply(request: Request, s: Flight, busy: boolean, w: WeatherConfig): string {
  const a = approachData(s)
  const prefix = a.field.name + ' tower. '
  if (a.range > 20000) return 'No tower in range'
  if (request === 'Weather') return prefix + 'Wind ' + Math.round(w.surfaceWindFromDeg) + ' degrees at ' +
    Math.round(w.surfaceWindMS * 1.94384) + ' knots. Visibility ' + (w.visibilityM / 1000).toFixed(1) + ' km.'
  if (request === 'Taxi' || request === 'Departure') {
    if (!s.onGround || a.range > a.field.half + 1000) return prefix + 'Call from the field.'
    if (request === 'Taxi') return prefix + 'Taxi to the runway and hold short.'
    return prefix + (busy ? 'Runway occupied. Hold position.' : 'Cleared for departure.')
  }
  if (s.onGround) return prefix + 'Contact ground for taxi.'
  if (request === 'Go around') return prefix + 'Go around acknowledged. Rejoin final.'
  if (busy) return prefix + 'Runway occupied. Go around.'
  if (!a.onFinal) return prefix + 'Report on final.'
  if (!s.gearDown) return prefix + 'Check gear and call again.'
  return prefix + 'Runway ' + a.runway.split('').join(' ') + ', cleared to land.'
}
