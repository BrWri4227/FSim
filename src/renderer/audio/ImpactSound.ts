/**
 * How a weapon impact sounds from where the listener is: how loud, how late,
 * how dull. Kept free of Web Audio so the scaling can be tested on its own.
 */

export type ImpactFamily = 'cannon' | 'heavyCannon' | 'missile' | 'bomb'
export type ImpactSurfaceKind = 'air' | 'skin' | 'water' | 'pavement' | 'soil'

/** Speed of sound near the ground, m/s. */
export const SOUND_SPEED_MPS = 343
/**
 * Cap on the flash-to-boom gap. The true gap is kept out to about 3 km, which
 * is what gives a distant strike its scale; past that the boom would arrive so
 * long after the flash that it no longer reads as the same event.
 */
export const MAX_IMPACT_DELAY_SEC = 9

interface FamilyProfile {
  /** Beyond this the impact is inaudible, metres. */
  rangeM: number
  /** Loudness at the source. */
  level: number
  /** Distance over which loudness halves near the source, metres. */
  halfM: number
  /** Distance over which the high end rolls off, metres. */
  dullM: number
  /** Playback-rate scale: big charges sound deeper. */
  rate: number
  /** Within this the blast is felt through the airframe as well as heard, metres. */
  thumpM: number
}

const PROFILES: Record<ImpactFamily, FamilyProfile> = {
  cannon: { rangeM: 1800, level: 0.32, halfM: 120, dullM: 450, rate: 1.3, thumpM: 0 },
  heavyCannon: { rangeM: 4000, level: 0.7, halfM: 350, dullM: 800, rate: 1, thumpM: 500 },
  missile: { rangeM: 8000, level: 0.95, halfM: 350, dullM: 900, rate: 1, thumpM: 600 },
  bomb: { rangeM: 12000, level: 1.15, halfM: 600, dullM: 1500, rate: 0.82, thumpM: 1100 },
}

/** The canopy and helmet strip the top end from everything outside. */
const COCKPIT_LOWPASS_HZ = 2400
const COCKPIT_GAIN = 0.72

export interface ImpactSoundParams {
  gain: number
  delaySec: number
  lowpassHz: number
  rate: number
  /** Share of the close, sharp recording (the rest is the distant rolling boom), 0..1. */
  near: number
  /** Strength of the felt low thump, 0 when there is none. */
  thump: number
}

/** Null when the impact is too far, or too faint, to hear. */
export function impactSoundParams(
  distanceM: number,
  family: ImpactFamily = 'missile',
  surface: ImpactSurfaceKind = 'air',
  inside = false,
): ImpactSoundParams | null {
  const p = PROFILES[family]
  const d = Math.max(0, distanceM)
  if (d > p.rangeM) return null
  let gain = p.level * (p.halfM / (d + p.halfM)) * (1 - d / p.rangeM)
  if (gain < 0.02) return null

  const delaySec = Math.min(MAX_IMPACT_DELAY_SEC, d / SOUND_SPEED_MPS)
  // Water throws up a hiss of spray; soil and pavement deaden a small round.
  const surfaceBrightness = surface === 'water' ? 1.3 : surface === 'soil' && family === 'cannon' ? 0.8 : 1
  let lowpassHz = (300 + 14000 * Math.exp(-d / p.dullM)) * surfaceBrightness
  const rate = p.rate * (1 - Math.min(0.15, d / 40000))
  const near = Math.max(0, Math.min(1, 1 - (d - 500) / 2000))
  let thump = p.thumpM > 0 && d < p.thumpM ? gain * (1 - d / p.thumpM) : 0

  if (inside) {
    // Heard through the canopy: dull and quieter. A close blast still arrives
    // through the airframe, so the felt thump is kept and slightly firmer.
    lowpassHz = Math.min(lowpassHz, COCKPIT_LOWPASS_HZ)
    gain *= COCKPIT_GAIN
    thump *= 1.15
  }
  return { gain, delaySec, lowpassHz, rate, near, thump }
}

/** Stereo pan for a sound at `x` metres to the listener's right, `distanceM` away. */
export function panFor(x: number, distanceM: number): number {
  if (distanceM < 1) return 0
  return Math.max(-0.85, Math.min(0.85, x / distanceM))
}
