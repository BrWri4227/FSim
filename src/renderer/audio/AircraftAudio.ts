import { FlightSounds } from './FlightSounds'
import { separatedFlow } from '../physics/TurbulenceNoise'
import type { AircraftSpec } from '../types/aircraft'

// ─────────────────────────────────────────────────────────────────────────────
// Own-ship propulsion and airframe sound: engine core, turbine whine,
// afterburner roar, airflow rush and high-alpha buffet.
//
// Every aircraft used to share one engine loop pitched off the throttle lever,
// so an F-35 and a Hornet sounded identical and the sound jumped the instant the
// lever moved. Here the engine follows the *spooled* thrust from the flight
// model (each type's own spoolTimeSec), and a per-type profile sets pitch,
// single/twin character, whine and afterburner weight.
// ─────────────────────────────────────────────────────────────────────────────

export interface EngineSoundProfile {
  /** Core-loop pitch multiplier. Bigger engines sit lower. */
  pitch: number
  /** Twin engines add a second, slightly detuned core layer: the slow beat of two spools. */
  twin: boolean
  /** Turbine whine frequency at full RPM (Hz). */
  whineHz: number
  /** Turbine whine level at full RPM. */
  whineGain: number
  /** Afterburner layer weight. */
  abGain: number
  /** Afterburner roar low-pass corner (Hz). Bigger burners read darker. */
  abToneHz: number
}

const DEFAULT_PROFILE: EngineSoundProfile = {
  pitch: 1.0, twin: true, whineHz: 2400, whineGain: 0.05, abGain: 1.0, abToneHz: 2200,
}

/** Keyed by AircraftSpec.id. Unknown ids use DEFAULT_PROFILE. */
export const ENGINE_SOUND_PROFILES: Readonly<Record<string, EngineSoundProfile>> = {
  // Single F110 — the baseline fighter sound.
  f16c:  { pitch: 1.00, twin: false, whineHz: 2600, whineGain: 0.05, abGain: 1.00, abToneHz: 2400 },
  // Single F135 — the biggest fighter engine flying; deep, heavy rumble.
  f35a:  { pitch: 0.84, twin: false, whineHz: 1900, whineGain: 0.04, abGain: 1.25, abToneHz: 1700 },
  // Twin F100.
  f15c:  { pitch: 0.95, twin: true,  whineHz: 2400, whineGain: 0.05, abGain: 1.10, abToneHz: 2200 },
  // Twin F119.
  f22:   { pitch: 0.90, twin: true,  whineHz: 2100, whineGain: 0.045, abGain: 1.15, abToneHz: 2000 },
  // Twin F404 — the Hornet's well-known high howl.
  fa18c: { pitch: 1.08, twin: true,  whineHz: 3100, whineGain: 0.085, abGain: 0.95, abToneHz: 2600 },
  // Twin F414 — Hornet family, a touch bigger.
  fa18e: { pitch: 1.03, twin: true,  whineHz: 2850, whineGain: 0.075, abGain: 1.05, abToneHz: 2450 },
  // Twin RD-33.
  mig29: { pitch: 1.00, twin: true,  whineHz: 2300, whineGain: 0.05, abGain: 1.00, abToneHz: 2300 },
  // Twin AL-31F.
  su27:  { pitch: 0.90, twin: true,  whineHz: 2000, whineGain: 0.045, abGain: 1.15, abToneHz: 1900 },
  // Twin AL-41F1S.
  su35:  { pitch: 0.88, twin: true,  whineHz: 1900, whineGain: 0.045, abGain: 1.20, abToneHz: 1800 },
  // Twin AL-41F1 / izd. 30.
  su57:  { pitch: 0.86, twin: true,  whineHz: 1800, whineGain: 0.04, abGain: 1.25, abToneHz: 1700 },
  // Twin TF34 — a large high-bypass fan: the A-10's well-known high, thin whine
  // over a low rumble. No afterburner layer.
  a10c:  { pitch: 0.92, twin: true,  whineHz: 3300, whineGain: 0.09, abGain: 0, abToneHz: 1600 },
  // Twin CFM56 — big fans: a deep rumble under a steady turbine whine.
  b738:  { pitch: 0.74, twin: true,  whineHz: 2700, whineGain: 0.08, abGain: 0, abToneHz: 1400 },
}

export function engineProfileFor(aircraftId: string): EngineSoundProfile {
  return ENGINE_SOUND_PROFILES[aircraftId] ?? DEFAULT_PROFILE
}

/** Engine core RPM (0 idle → 1 military) and afterburner amount (0 → 1 full wet) from spooled thrust. */
export function engineSpool(spec: AircraftSpec, thrustN: number): { rpm: number; ab: number } {
  const { idleThrustN: idle, maxThrustDryN: dry, maxThrustWetN: wet } = spec.engine
  return {
    rpm: clamp01((thrustN - idle) / Math.max(1, dry - idle)),
    ab:  clamp01((thrustN - dry * 1.02) / Math.max(1, wet - dry * 1.02)),
  }
}

export interface AircraftAudioFrame {
  spec: AircraftSpec
  /** Spooled (pre-lapse) engine thrust from the flight model. */
  thrustN: number
  /** False after flameout, fuel starvation or ejection. */
  engineRunning: boolean
  iasKts: number
  alphaDeg: number
  /** Gear or speed brake out — adds airflow noise. */
  dragDevicesOut: boolean
}

/** Canopy attenuation: inside the cockpit the engines are a muffled rumble behind you. */
const COCKPIT_ENGINE_LP_HZ = 1500
const EXTERNAL_ENGINE_LP_HZ = 12000
const AB_LIGHT_ON = 0.08
const AB_LIGHT_RESET = 0.03

export class AircraftAudio {
  private readonly ctx: AudioContext
  private readonly noise: AudioBuffer

  /** Everything engine-side → view filter → out. */
  private readonly engineBus: GainNode
  private readonly viewLP: BiquadFilterNode

  // Core: synthesized until the recorded loop arrives, then the file layers take over.
  private synthOscs: OscillatorNode[] = []
  private synthLP: BiquadFilterNode | null = null
  private synthGain: GainNode | null = null
  private coreLayers: Array<{ src: AudioBufferSourceNode; gain: GainNode; detune: number }> = []
  private coreFileBuffer: AudioBuffer | null = null

  private readonly whineOsc: OscillatorNode
  private readonly whineGain: GainNode
  /** Recorded turbine whine — replaces the sine once it loads. */
  private whineSrc: AudioBufferSourceNode | null = null

  private abSrc: AudioBufferSourceNode
  private readonly abLP: BiquadFilterNode
  private readonly abGain: GainNode
  private abFromFile = false

  private readonly windSrc: AudioBufferSourceNode
  private readonly windBP: BiquadFilterNode
  private readonly windGain: GainNode

  private readonly buffetSrc: AudioBufferSourceNode
  private readonly buffetGain: GainNode

  private profile: EngineSoundProfile = DEFAULT_PROFILE
  private profileId = ''
  private cockpitView = true
  private abWasLit = false
  readonly effects: FlightSounds
  private lastRpm = 0
  private disposed = false

  constructor(ctx: AudioContext, out: AudioNode) {
    this.ctx = ctx
    this.noise = makeNoiseBuffer(ctx, 2)

    this.viewLP = ctx.createBiquadFilter()
    this.viewLP.type = 'lowpass'
    this.viewLP.frequency.value = COCKPIT_ENGINE_LP_HZ
    this.viewLP.Q.value = 0.5
    this.viewLP.connect(out)
    this.effects = new FlightSounds(ctx, this.noise, out, this.viewLP)

    this.engineBus = ctx.createGain()
    this.engineBus.gain.value = 1
    this.engineBus.connect(this.viewLP)

    this.buildSynthCore()

    this.whineOsc = ctx.createOscillator()
    this.whineOsc.type = 'sine'
    this.whineOsc.frequency.value = 1200
    this.whineGain = ctx.createGain()
    this.whineGain.gain.value = 0
    this.whineOsc.connect(this.whineGain)
    this.whineGain.connect(this.engineBus)
    this.whineOsc.start()

    // Afterburner: low-passed noise until engine_ab.wav loads.
    this.abLP = ctx.createBiquadFilter()
    this.abLP.type = 'lowpass'
    this.abLP.frequency.value = 2000
    this.abGain = ctx.createGain()
    this.abGain.gain.value = 0
    this.abLP.connect(this.abGain)
    this.abGain.connect(this.engineBus)
    this.abSrc = this.loopBuffer(this.noise, this.abLP)

    // Airflow rush — not behind the canopy filter: in the cockpit it is the canopy.
    this.windBP = ctx.createBiquadFilter()
    this.windBP.type = 'bandpass'
    this.windBP.frequency.value = 600
    this.windBP.Q.value = 0.6
    this.windGain = ctx.createGain()
    this.windGain.gain.value = 0
    this.windBP.connect(this.windGain)
    this.windGain.connect(out)
    this.windSrc = this.loopBuffer(this.noise, this.windBP, 0.5)

    // High-alpha buffet: a low rumble felt more than heard.
    const buffetLP = ctx.createBiquadFilter()
    buffetLP.type = 'lowpass'
    buffetLP.frequency.value = 110
    this.buffetGain = ctx.createGain()
    this.buffetGain.gain.value = 0
    buffetLP.connect(this.buffetGain)
    this.buffetGain.connect(out)
    this.buffetSrc = this.loopBuffer(this.noise, buffetLP, 1.1)
  }

  /** Swap in recorded loops once they decode. Either may be missing. */
  setBuffers(core: AudioBuffer | undefined, ab: AudioBuffer | undefined, whine?: AudioBuffer): void {
    if (this.disposed) return
    if (whine && !this.whineSrc) {
      try { this.whineOsc.stop() } catch { /* */ }
      this.whineSrc = this.loopBuffer(whine, this.whineGain)
    }
    if (core && this.coreLayers.length === 0) {
      this.coreFileBuffer = core
      this.buildFileCore()
      // Fade the synth out, then free it.
      const now = this.ctx.currentTime
      this.synthGain?.gain.setTargetAtTime(0, now, 0.15)
      const oscs = this.synthOscs
      this.synthOscs = []
      setTimeout(() => { for (const o of oscs) { try { o.stop() } catch { /* */ } } }, 800)
    }
    if (ab && !this.abFromFile) {
      this.abFromFile = true
      try { this.abSrc.stop() } catch { /* */ }
      // Skip the generated file's ignition ramp so the loop has no dip.
      this.abSrc = this.loopBuffer(ab, this.abLP, Math.min(0.3, ab.duration * 0.1), ab.duration - 0.03)
    }
  }

  setCockpitView(cockpit: boolean): void {
    if (cockpit === this.cockpitView) return
    this.cockpitView = cockpit
    const now = this.ctx.currentTime
    this.viewLP.frequency.setTargetAtTime(cockpit ? COCKPIT_ENGINE_LP_HZ : EXTERNAL_ENGINE_LP_HZ, now, 0.08)
  }

  update(f: AircraftAudioFrame): void {
    if (this.disposed) return
    if (f.spec.id !== this.profileId) {
      this.profileId = f.spec.id
      this.profile = engineProfileFor(f.spec.id)
      // Twin vs single changes the layer count.
      if (this.coreFileBuffer) { this.teardownFileCore(); this.buildFileCore() }
      this.retuneSynthCore()
    }

    const p = this.profile
    const now = this.ctx.currentTime
    const { rpm: rawRpm, ab: rawAb } = engineSpool(f.spec, f.thrustN)
    const rpm = f.engineRunning ? rawRpm : 0
    const spool = rpm > this.lastRpm ? 0.19 : 0.34
    this.lastRpm = rpm
    const ab  = f.engineRunning ? rawAb : 0

    // Engine bus carries run/stop and the view level; flameout winds it down slowly.
    const viewLevel = this.cockpitView ? 0.8 : 1.0
    this.engineBus.gain.setTargetAtTime(f.engineRunning ? viewLevel : 0, now, f.engineRunning ? 0.15 : 1.2)

    // Core
    const rate = p.pitch * (0.8 + rpm * 0.4 + ab * 0.05)
    const coreGain = 0.16 + rpm * 0.34
    const layerGain = this.coreLayers.length > 1 ? coreGain * 0.62 : coreGain
    for (const l of this.coreLayers) {
      l.src.playbackRate.setTargetAtTime(rate * l.detune, now, spool)
      l.gain.gain.setTargetAtTime(layerGain, now, spool)
    }
    if (this.synthGain && this.coreLayers.length === 0) {
      const base = 70 * p.pitch * (1 + rpm * 2.4)
      this.synthOscs.forEach((o, i) => o.frequency.setTargetAtTime(base * (i === 0 ? 1 : 1.013), now, spool))
      this.synthLP?.frequency.setTargetAtTime(500 + rpm * 500 + ab * 900, now, spool)
      this.synthGain.gain.setTargetAtTime(0.02 + rpm * 0.06, now, spool)
    }

    // Turbine whine. The recording is an idle whine; the profile's whineHz
    // (relative to the F-16 baseline) shifts it per type, RPM raises it.
    if (this.whineSrc) {
      this.whineSrc.playbackRate.setTargetAtTime((p.whineHz / 2600) * (0.85 + 0.45 * rpm), now, spool)
      this.whineGain.gain.setTargetAtTime(p.whineGain * 9 * (0.35 + 0.65 * rpm), now, spool)
    } else {
      this.whineOsc.frequency.setTargetAtTime(p.whineHz * (0.45 + 0.55 * rpm), now, spool)
      this.whineGain.gain.setTargetAtTime(p.whineGain * (0.25 + 0.75 * rpm) * 0.5, now, spool)
    }

    // Afterburner roar + light-off whump
    this.abLP.frequency.setTargetAtTime(p.abToneHz * (0.7 + 0.3 * ab), now, 0.1)
    this.abGain.gain.setTargetAtTime(p.abGain * Math.pow(ab, 0.7) * 0.42, now, 0.08)
    if (!this.abWasLit && ab > AB_LIGHT_ON) {
      this.abWasLit = true
      this.lightOffWhump(p.abGain)
    } else if (this.abWasLit && ab < AB_LIGHT_RESET) {
      this.abWasLit = false
    }

    // Airflow: grows with dynamic pressure, more with gear / boards out.
    const v = clamp01(f.iasKts / 700)
    const drag = f.dragDevicesOut ? 1.35 : 1
    const incidence = clamp01(Math.abs(f.alphaDeg) / f.spec.maxAoADeg)
    const windLevel = (this.cockpitView ? 0.135 : 0.23) * (1 + 0.65 * incidence)
    this.windGain.gain.setTargetAtTime(windLevel * v * v * drag, now, 0.15)
    this.windBP.frequency.setTargetAtTime(350 + f.iasKts * 1.6 + incidence * 450, now, 0.15)

    // Buffet past ~55 % of the alpha limit, scaled by airspeed so a slow stall is gentle.
    const maxA = Math.max(1, f.spec.maxAoADeg)
    const buffet = Math.sqrt(separatedFlow(f.alphaDeg, maxA)) * clamp01(f.iasKts / 120)
    this.buffetGain.gain.setTargetAtTime(buffet * 0.55, now, 0.06)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.effects.dispose()
    const stop = (n: { stop: () => void } | null | undefined) => { try { n?.stop() } catch { /* */ } }
    for (const o of this.synthOscs) stop(o)
    for (const l of this.coreLayers) stop(l.src)
    stop(this.whineOsc); stop(this.whineSrc); stop(this.abSrc); stop(this.windSrc); stop(this.buffetSrc)
  }

  // ── internals ────────────────────────────────────────────────────────────

  private buildSynthCore(): void {
    const ctx = this.ctx
    this.synthLP = ctx.createBiquadFilter()
    this.synthLP.type = 'lowpass'
    this.synthLP.frequency.value = 600
    this.synthGain = ctx.createGain()
    this.synthGain.gain.value = 0.04
    this.synthLP.connect(this.synthGain)
    this.synthGain.connect(this.engineBus)
    this.retuneSynthCore()
  }

  /** One sawtooth per engine. */
  private retuneSynthCore(): void {
    if (!this.synthLP || this.coreLayers.length > 0) return
    const want = this.profile.twin ? 2 : 1
    while (this.synthOscs.length > want) { try { this.synthOscs.pop()!.stop() } catch { /* */ } }
    while (this.synthOscs.length < want) {
      const o = this.ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = 80
      o.connect(this.synthLP)
      o.start()
      this.synthOscs.push(o)
    }
  }

  private buildFileCore(): void {
    const buf = this.coreFileBuffer
    if (!buf) return
    const detunes = this.profile.twin ? [1, 1.013] : [1]
    detunes.forEach((detune, i) => {
      const gain = this.ctx.createGain()
      gain.gain.value = 0
      gain.connect(this.engineBus)
      // Offset the second engine so the two loops never line up.
      const src = this.loopBuffer(buf, gain, 0, 0, i * buf.duration * 0.5)
      this.coreLayers.push({ src, gain, detune })
    })
  }

  private teardownFileCore(): void {
    for (const l of this.coreLayers) {
      l.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05)
      const src = l.src
      setTimeout(() => { try { src.stop() } catch { /* */ } }, 200)
    }
    this.coreLayers = []
  }

  private lightOffWhump(weight: number): void {
    const ctx = this.ctx
    const now = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 240
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.7 * weight, now + 0.025)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.45)
    src.connect(lp); lp.connect(g); g.connect(this.engineBus)
    src.start(now, Math.random() * 1.5)
    src.stop(now + 0.5)
  }

  private loopBuffer(
    buf: AudioBuffer, dest: AudioNode, loopStart = 0, loopEnd = 0, offset = 0,
  ): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    if (loopEnd > loopStart) { src.loopStart = loopStart; src.loopEnd = loopEnd }
    src.connect(dest)
    src.start(0, offset || loopStart)
    return src
  }
}

function makeNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds))
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
  return buf
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}
