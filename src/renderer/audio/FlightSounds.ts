import { overDeck } from '../scene/Carrier'
import type { AircraftState } from '../types/aircraft'
import type { Aircraft } from '../entities/Aircraft'
import { getAGLM } from '../scene/TerrainHeight'
import { nearestField } from '../scene/Fields'
import { clamp } from '../utils/MathUtils'

type Motion = Pick<AircraftState, 'positionNED' | 'velocityNED'>

export function relativeSound(listener: Motion, source: Motion) {
  const [n, e, d] = source.positionNED.map((v, i) => v - listener.positionNED[i]!) as [number, number, number]
  const distance = Math.hypot(n, e, d)
  const [x, y, z] = listener.velocityNED
  const [u, v, w] = source.velocityNED
  const closing = ((x - u) * n + (y - v) * e + (z - w) * d) / Math.max(1, distance)
  return { distance, rate: 343 / (343 - clamp(closing, -260, 145)) }
}

/** Continuous, filtered mechanical noise on the aircraft volume bus. */
export class FlightSounds {
  private readonly layers = new Map<string, { source: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode }>()
  private previous?: { gear: number; flap: number; brake: boolean; g: number }
  private hydraulicUntil = 0
  private lockUntil = 0
  private breath = 0
  private last = 0
  private readonly reflections: GainNode

  constructor(private ctx: AudioContext, noise: AudioBuffer, out: AudioNode, engine: AudioNode) {
    for (const [name, hz, q] of [
      ['flex', 240, 5], ['breath', 820, 0.75], ['glass', 125, 1.3],
      ['gear', 330, 1.1], ['lock', 145, 0.9], ['pump', 1150, 3],
      ['tires', 85, 0.8], ['pass', 460, 1.9],
    ] as const) {
      const source = ctx.createBufferSource(), gain = ctx.createGain(), filter = ctx.createBiquadFilter()
      source.buffer = noise
      source.loop = true
      filter.type = 'bandpass'
      filter.frequency.value = hz
      filter.Q.value = q
      gain.gain.value = 0
      source.connect(filter)
      filter.connect(gain)
      gain.connect(out)
      source.start(0, this.layers.size * 0.191)
      this.layers.set(name, { source, gain, filter })
    }
    this.reflections = ctx.createGain()
    this.reflections.gain.value = 0
    this.reflections.connect(out)
    // Short diffuse reflection tail. No feedback loop or additional recordings.
    if (ctx.createConvolver) {
      const convolver = ctx.createConvolver()
      const ir = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.65), ctx.sampleRate)
      const samples = ir.getChannelData(0)
      for (let i = Math.floor(ctx.sampleRate * 0.035); i < samples.length; i++) {
        samples[i] = noise.getChannelData(0)[i]! * Math.exp(-6 * i / samples.length)
      }
      convolver.buffer = ir
      engine.connect(convolver)
      convolver.connect(this.reflections)
    }
  }

  update(s: AircraftState, others: Aircraft[], cockpit: boolean, gust: number): void {
    const t = this.ctx.currentTime
    const dt = clamp(t - this.last, 0, 0.1)
    this.last = t
    const prev = this.previous
    const moving = s.gearPosition > 0 && s.gearPosition < 1
    if (prev && (s.flaps !== prev.flap || s.speedBrake !== prev.brake)) this.hydraulicUntil = t + 0.65
    if (prev && !moving && s.gearPosition !== prev.gear && !s.gearCollapsed) this.lockUntil = t + 0.075
    this.previous = { gear: s.gearPosition, flap: s.flaps, brake: s.speedBrake, g: s.gCurrent }
    const set = (name: string, level: number, hz?: number) => {
      const layer = this.layers.get(name)!
      layer.gain.gain.setTargetAtTime(s.ejected ? 0 : level, t, name === 'lock' ? 0.009 : 0.065)
      if (hz) layer.filter.frequency.setTargetAtTime(hz, t, 0.06)
    }
    const load = clamp(Math.abs(s.gCurrent - 1) / 6, 0, 1)
    const stress = Math.min(1, Math.abs(s.gCurrent - (prev?.g ?? 1)) * 6 + load * 0.25)
    this.breath += dt * (1.45 + load * 3.4)
    set('breath', cockpit ? (0.021 + 0.14 * load) * Math.sin(this.breath) ** 2 : 0, 660 + load * 470)
    set('flex', cockpit ? stress * 0.23 : 0, 195 + load * 185)
    set('glass', cockpit ? 0.23 * Math.min(1, Math.abs(gust) + Math.abs(s.betaDeg) / 25) * Math.min(1, s.iasKts / 170) : 0)
    set('gear', moving ? 0.21 : 0, 260 + s.gearPosition * 125)
    set('lock', t < this.lockUntil ? 0.65 : 0)
    set('pump', moving || t < this.hydraulicUntil ? 0.085 : 0)
    const [n, e] = s.positionNED
    const field = nearestField(n, e)
    const paved = overDeck(n, e) || Math.abs(e - field.east) <= 30 && Math.abs(n - field.north) <= field.half
    const speed = Math.min(1, Math.hypot(...s.velocityNED) / 85)
    set('tires', s.onGround && !s.gearCollapsed ? speed * (paved ? 0.23 : 0.54) : 0, 58 + speed * (paved ? 72 : 130))
    const near = Math.hypot(n - field.north, e - field.east) < field.half + 400
    this.reflections.gain.setTargetAtTime(s.ejected ? 0 :
      clamp(1 - getAGLM(s.positionNED) / 450, 0, 1) * (near ? 0.24 : 0.12), t, 0.3)
    let closest = 1800, rate = 1
    for (const other of others) {
      if (other.state.ejected) continue
      const sound = relativeSound(s, other.state)
      if (sound.distance < closest) { closest = sound.distance; rate = sound.rate }
    }
    this.layers.get('pass')!.source.playbackRate.setTargetAtTime(rate, t, 0.08)
    set('pass', (1 - closest / 1800) ** 3 * (cockpit ? 0.16 : 0.45), 460 * rate)
  }

  dispose(): void {
    for (const layer of this.layers.values()) layer.source.stop()
    this.layers.clear()
  }
}
