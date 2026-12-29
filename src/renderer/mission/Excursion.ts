import { readJSON, writeJSON } from '../persistence/Storage'
import { CARRIER } from '../scene/Carrier'
import { FIELDS } from '../scene/Fields'
import { sampleTerrainHeightM, WATER_LEVEL_M } from '../scene/TerrainHeight'
import type { AircraftState } from '../types/aircraft'
import type { Vec3 } from '../types/common'

export const choices = {
  weather: ['Loadout', 'CLEAR', 'SCATTERED', 'BROKEN', 'OVERCAST'],
  light: ['Loadout', 'DAWN', 'DAY', 'DUSK', 'NIGHT'],
  instructor: ['Standard', 'Quiet', 'Coach'],
  route: ['None', 'Coastal crossing', 'Mountain circuit'],
  units: ['Imperial', 'Metric'],
  tint: ['Green', 'Amber', 'Cyan'],
} as const

export const ranges = {
  north: [-60, 60, 0], east: [-60, 60, 0], altitude: [500, 11000, 5000],
  speed: [180, 600, 400], fuel: [30, 100, 100], wind: [0, 25, 0], direction: [0, 359, 270],
  traffic: [0, 3, 1], brightness: [40, 150, 100], lighting: [0, 150, 100],
} as const
export const flags = { custom: false, coordination: true, events: false, formation: false, fuelInfo: false }
type Settings = { [K in keyof typeof choices]: typeof choices[K][number] } &
  Record<keyof typeof ranges, number> & typeof flags
export function restorePlan(raw: unknown): Settings {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const [key, values] of Object.entries(choices)) {
    result[key] = values.some(v => v === data[key]) ? data[key] : values[0]
  }
  for (const [key, [min, max, fallback]] of Object.entries(ranges)) {
    const v = data[key]
    result[key] = typeof v === 'number' && v >= min && v <= max ? Math.round(v) : fallback
  }
  for (const [key, fallback] of Object.entries(flags)) result[key] = typeof data[key] === 'boolean' ? data[key] : fallback
  return result as Settings
}
export const plan = restorePlan(readJSON('excursion', {}))
export function savePlan(): void { writeJSON('excursion', plan) }

export function eventWind(seconds: number, base: number, direction: number) {
  // Ramp in a gust front and rotate the crosswind, then return to the baseline.
  const pulse = Math.max(0, Math.sin((seconds - 20) * Math.PI / 45))
  const heading = (direction + 25 * pulse) % 360
  return { surfaceWindMS: base + 6 * pulse, upperWindMS: base + 6 * pulse,
    surfaceWindFromDeg: heading, upperWindFromDeg: heading }
}

export function cruiseStart(p: Settings) {
  const n = p.north * 1000, e = p.east * 1000
  const h = Math.max(p.altitude, Math.max(WATER_LEVEL_M, sampleTerrainHeightM(n, e)) + 450)
  return { positionNED: [n, e, -h] as Vec3, velocityNED: [p.speed / 1.94384, 0, 0] as Vec3 }
}

export interface Point {
  name: string; north: number; east: number
  /** Stays the steerpoint after the jet passes over it. */
  hold?: boolean
}
export const LAKE: Point = { name: 'Blue Lake', north: 14000, east: 17500 }
export const BRIDGE = { ...LAKE, north: 14400, name: 'Lake Bridge' }
export const DAM = { ...LAKE, north: 12500, name: 'South Dam' }
export const RIG = { name: 'Ocean Platform', north: 39000, east: 43000 }
const PASS = { name: 'High Pass', north: -31000, east: -8500 }
const SHIP: Point = { name: CARRIER.name, north: CARRIER.north, east: CARRIER.east }
export const places: Point[] = [...FIELDS, BRIDGE, DAM, RIG, SHIP, PASS, LAKE]
export const routes: Record<Settings['route'], Point[]> = {
  None: [],
  'Coastal crossing': [BRIDGE, FIELDS[1]!, RIG, FIELDS[4]!],
  'Mountain circuit': [FIELDS[3]!, PASS, FIELDS[2]!, DAM, LAKE],
}

type Motion = Pick<AircraftState, 'positionNED' | 'velocityNED' | 'headingDeg'>
export function formationData(own: Motion, leader: Motion) {
  const [n, e, d] = own.positionNED
  const [x, y, z] = leader.positionNED
  const distance = Math.hypot(x - n, y - e, z - d)
  const angle = own.headingDeg * Math.PI / 180
  const relative = own.velocityNED.map((v, i) => v - leader.velocityNED[i]!)
  const closure = ((x - n) * relative[0]! + (y - e) * relative[1]! + (z - d) * relative[2]!) / Math.max(1, distance)
  const right = (y - e) * Math.cos(angle) - (x - n) * Math.sin(angle)
  const ahead = (x - n) * Math.cos(angle) + (y - e) * Math.sin(angle)
  return { distance, closure, right, ahead, above: d - z,
    steady: distance > 60 && distance < 700 && Math.abs(closure) < 10 && Math.abs(d - z) < 100 }
}

export class Navigator {
  route: Point[] = []
  seconds = 0
  private previousFuel?: number
  burn = 0
  private lastPosition?: Vec3
  distance = 0
  step(s: Motion, fuel: number, dt: number, partner?: Motion): void {
    const [n, e, d] = s.positionNED
    const prev = this.lastPosition
    const delta = prev ? Math.hypot(n - prev[0], e - prev[1], d - prev[2]) : 0
    if (delta < dt * 1500) this.distance += delta
    this.lastPosition = [n, e, d]
    if (this.previousFuel !== undefined) {
      const rate = (this.previousFuel - fuel) / dt
      if (rate >= 0 && rate < 40) this.burn += (rate - this.burn) * (1 - Math.exp(-dt / 3))
    }
    this.previousFuel = fuel
    const target = this.route[0]
    if (target && !target.hold && Math.hypot(target.north - n, target.east - e) < 850) this.route.shift()
    if (partner && formationData(s, partner).steady) this.seconds += dt
  }

  lines(s: Motion, fuel: number, partner?: Motion): string[] {
    const lines: string[] = []
    const metric = plan.units === 'Metric'
    const [n, e] = s.positionNED
    const point = this.route[0]
    if (point) {
      const bearing = (Math.atan2(point.east - e, point.north - n) * 180 / Math.PI + 360) % 360
      const range = Math.hypot(point.north - n, point.east - e)
      lines.push(point.name + '  ' + String(Math.round(bearing) % 360).padStart(3, '0') + '°  ' +
        (range / (metric ? 1000 : 1852)).toFixed(1) + (metric ? ' KM' : ' NM'))
    }
    if (partner && plan.formation) {
      const f = formationData(s, partner)
      lines.push('FORMATION  ' + Math.round(f.distance) + ' M   CLOSE ' + f.closure.toFixed(1) + ' M/S',
        (f.right > 0 ? 'R ' : 'L ') + Math.round(Math.abs(f.right)) + (f.ahead > 0 ? ' AHEAD ' : ' BEHIND ') +
        Math.round(Math.abs(f.ahead)) + '  ALT ' + Math.round(f.above) + ' M   ' + Math.floor(this.seconds) + ' S')
    }
    if (plan.fuelInfo) lines.push('FUEL ' + (60 * this.burn).toFixed(1) + ' KG/MIN   ' +
      (this.burn > 0.01 ? Math.floor(fuel / this.burn / 60) + ' MIN' : '--'))
    return lines
  }
}
