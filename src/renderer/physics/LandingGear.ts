import { clamp } from '../utils/MathUtils'

/** Strut travel in metres. A firm arrival can return a fraction of the
 * impact energy. Small hops settle instead of repeatedly triggering rebound. */
export class LandingGear {
  travel = 0
  private rate = 0
  pressure = 0

  step(dt: number, loaded: boolean, braking: boolean): void {
    const target = loaded ? 0.045 : 0
    this.rate += dt * (480 * (target - this.travel) - 24 * this.rate)
    this.travel = clamp(this.travel + this.rate * dt, 0, 0.19)
    this.pressure += ((loaded && braking ? 1 : 0) - this.pressure) * (1 - Math.exp(-12 * dt))
  }

  impact(sink: number): number {
    if (sink > 5) return 0
    this.rate = Math.max(0, sink * 0.8)
    return sink > 2.7 ? (sink - 2.7) * 0.95 : 0
  }

  // Limit simultaneous sideways and longitudinal impulses to a friction ellipse.
  friction(long: number, lateral: number, dt: number, wet: boolean, onWheels: boolean) {
    const grip = wet ? 0.7 : 1
    const forward = (onWheels ? 0.025 + 0.39 * this.pressure * grip : 0.45) * 9.80665 * dt
    const side = (onWheels ? 0.85 * grip : 0.65) * 9.80665 * dt
    const x = clamp(long / forward, -1, 1)
    const y = clamp(lateral / side, -1, 1)
    const scale = Math.max(1, Math.hypot(x, y))
    return [long - forward * x / scale, lateral - side * y / scale] as const
  }
}
