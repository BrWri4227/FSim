import { plan } from '../mission/Excursion'
import type { AircraftState } from '../types/aircraft'
import type { Preferences } from '../input/PilotPreferences'
import { clamp } from '../utils/MathUtils'
import { separatedFlow } from '../physics/TurbulenceNoise'

export interface HeadOffset { x: number; y: number; z: number; roll: number }
type Sample = Pick<AircraftState, 'velocityNED' | 'positionNED' | 'iasKts' | 'onGround' |
  'lastTouchdownSinkMS' | 'alphaDeg' | 'throttle' | 'gearPosition' | 'angularRateBody' | 'gCurrent'>
type Options = Pick<Preferences, 'motion' | 'vibration' | 'reducedMotion' | 'stabilize'>

class Spring {
  position = 0
  velocity = 0
  advance(target: number, frequency: number, dt: number): number {
    this.velocity += dt * (frequency ** 2 * (target - this.position) - 1.35 * frequency * this.velocity)
    this.position += dt * this.velocity
    return this.position
  }
}

const signed = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(1)

/** Fixed-step telemetry. All camera displacements are local metres or radians. */
export class FlightFeedback {
  readonly head: HeadOffset = { x: 0, y: 0, z: 0, roll: 0 }
  private readonly vertical = new Spring()
  private readonly fore = new Spring()
  private readonly bank = new Spring()
  private previous?: { speed: number; energy: number; ias: number; ground: boolean }
  private wheelPhase = 0
  private enginePhase = 0
  private clock = 0
  private recovering = 0
  private buffet = false
  trend = 0
  energyRate = 0

  lines(energy: boolean): string[] {
    const lines: string[] = []
    if (energy && this.previous) {
      const factor = plan.units === 'Metric' ? 1.852 : 1
      const unit = plan.units === 'Metric' ? ' KM/H' : ' KT'
      const forecast = Math.max(0, Math.round((this.previous.ias + 5 * this.trend) * factor))
      lines.push('IAS ' + signed(this.trend * factor) + unit + '/S   5S ' + forecast + unit,
        'ENERGY ' + signed(this.energyRate) + ' M/S')
    }
    if (this.buffet) lines.push('HIGH AOA  /  BUFFET')
    else if (this.recovering > 0) lines.push('AIRFLOW RESTORED')
    return lines
  }

  step(s: Sample, limit: number, gust: number, dt: number, p: Options): void {
    if (dt <= 0) return
    const speed = Math.hypot(...s.velocityNED)
    // Specific mechanical energy expressed as equivalent height.
    const energy = speed ** 2 / (2 * 9.80665) - s.positionNED[2]
    const last = this.previous
    this.previous = { speed, energy, ias: s.iasKts, ground: s.onGround }
    const blend = 1 - Math.exp(-dt / 0.85)
    if (last) {
      this.trend += blend * ((s.iasKts - last.ias) / dt - this.trend)
      this.energyRate += blend * ((energy - last.energy) / dt - this.energyRate)
    }
    const flow = s.onGround ? 0 : separatedFlow(s.alphaDeg, limit)
    this.recovering = Math.max(0, this.recovering - dt)
    if (this.buffet && flow < 0.04) this.recovering = 1.6
    if (s.onGround) this.recovering = 0
    this.buffet = flow > (this.buffet ? 0.04 : 0.18)

    const h = this.head
    if (p.reducedMotion) {
      h.x = h.y = h.z = h.roll = 0
      return
    }
    this.clock += dt
    const t = this.clock
    const motion = p.motion / 100
    const vibration = p.vibration / 100
    const rate = clamp(s.angularRateBody[0], -2, 2)
    const accel = last ? clamp((speed - last.speed) / dt, -15, 15) : 0
    if (s.onGround && last && !last.ground) {
      this.vertical.velocity -= Math.min(0.85, (s.lastTouchdownSinkMS ?? 0) * 0.17)
    }
    const g = clamp(s.gCurrent - 1, -3, 6)
    const y = this.vertical.advance(-0.006 * g + gust * 0.024, 19, dt)
    h.z = motion * clamp(this.fore.advance(accel * 0.002, 12, dt), -0.032, 0.032)
    // A transient counter-roll decays as the pilot settles into the bank.
    const lag = this.bank.advance(rate, 8, dt)
    h.roll = p.stabilize ? motion * clamp(0.052 * lag, -0.08, 0.08) : 0
    h.x = motion * clamp(-lag * 0.009, -0.018, 0.018)

    this.enginePhase += (49 + 68 * s.throttle) * dt
    if (s.onGround) this.wheelPhase += speed * dt * 0.95
    const wheels = s.onGround ? Math.min(1, speed / 60) * Math.sin(this.wheelPhase) : 0
    const gear = Math.sin(Math.PI * s.gearPosition) * Math.sin(t * 46)
    const rush = clamp((s.iasKts - 380) / 300, 0, 1) * Math.sin(t * 95)
    const rumble = flow * (Math.sin(t * 54) + 0.6 * Math.sin(t * 79))
    const engine = s.throttle * Math.sin(this.enginePhase)
    const shake = 0.0006 * engine + 0.004 * wheels + 0.002 * gear + 0.001 * rush + 0.006 * rumble
    h.y = motion * clamp(y, -0.045, 0.028) + vibration * shake
  }
}
