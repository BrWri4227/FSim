/**
 * When a jet's sonic boom reaches the listener, and how it sounds from there.
 * Kept free of Web Audio and three.js so it can be tested on its own.
 *
 * A supersonic jet drags a cone of shock behind it. There is no boom "at" the
 * moment it passes Mach 1: a listener hears it when the cone sweeps over them,
 * well after a high or distant jet has gone by.
 */

type V3 = readonly [number, number, number]

/** What the listener hears of one boom. */
export interface SonicBoomParams {
  gain: number
  /** Time between the bow and tail shocks: the two cracks of the double bang. */
  gapSec: number
  lowpassHz: number
  /** Strength of the felt low thump. */
  thump: number
}

/** Beyond this a boom is lost in the background, metres. */
const RANGE_M = 16000
const COCKPIT_GAIN = 0.5
const COCKPIT_LOWPASS_HZ = 700

/** Null when the jet is too far away to hear. */
export function sonicBoomParams(distanceM: number, inside: boolean): SonicBoomParams | null {
  const d = Math.max(0, distanceM)
  if (d >= RANGE_M) return null
  // A shock weakens with about the 3/4 power of distance, slower than other sounds.
  let gain = Math.pow(500 / (d + 500), 0.75) * (1 - d / RANGE_M)
  let lowpassHz = 500 + 11000 * Math.exp(-d / 2500)
  const thump = gain * 0.8
  if (inside) {
    gain *= COCKPIT_GAIN
    lowpassHz = Math.min(lowpassHz, COCKPIT_LOWPASS_HZ)
  }
  // The two shocks draw apart as they travel.
  return { gain, gapSec: 0.07 + 0.09 * Math.min(1, d / 8000), lowpassHz, thump }
}

interface Track {
  supersonic: boolean
  /** How far it has flown since going supersonic, metres. */
  runM: number
  inCone: boolean
  rel: V3
  quietSec: number
}

/** Mach at which a jet that has slowed down is ready to boom again. */
const REARM_MACH = 0.97
/** Shortest time between two booms from one jet, seconds. */
const MIN_INTERVAL_SEC = 4
/** The listener or the jet moved further than flight could take it: a camera cut or respawn. */
const JUMP_MPS = 2500

/** Watches every jet and says when its boom reaches the listener. */
export class SonicBoomTracker<K extends object> {
  private readonly tracks = new WeakMap<K, Track>()

  /**
   * Call once per frame per jet. True on the frame its boom is heard.
   * @param jetPos,vel,listener metres and m/s in one fixed frame
   * @param riding the listener travels with this jet, so its cone never sweeps
   *   over them; they hear it once on going through Mach 1 instead
   */
  step(key: K, jetPos: V3, vel: V3, mach: number, listener: V3, riding: boolean, dt: number): boolean {
    if (dt <= 0) return false
    const rel: V3 = [listener[0] - jetPos[0], listener[1] - jetPos[1], listener[2] - jetPos[2]]
    const speed = Math.hypot(vel[0], vel[1], vel[2])
    const seen = this.tracks.get(key)
    // One met while already supersonic has been so for a long time.
    const t = seen ?? { supersonic: mach > 1, runM: mach > 1 ? Infinity : 0, inCone: false, rel, quietSec: 0 }

    const wasSupersonic = t.supersonic
    t.supersonic = mach > 1 || (wasSupersonic && mach > REARM_MACH)
    t.runM = t.supersonic ? t.runM + speed * dt : 0
    t.quietSec = Math.max(0, t.quietSec - dt)

    const wasInCone = t.inCone
    t.inCone = mach > 1 && speed > 1 && insideCone(rel, vel, speed, mach, t.runM)
    const jumped = Math.hypot(rel[0] - t.rel[0], rel[1] - t.rel[1], rel[2] - t.rel[2]) > JUMP_MPS * dt + 20
    t.rel = rel
    this.tracks.set(key, t)

    const heard = riding ? !wasSupersonic && t.supersonic : !jumped && !wasInCone && t.inCone
    if (!seen || !heard || t.quietSec > 0) return false
    t.quietSec = MIN_INTERVAL_SEC
    return true
  }
}

/** Whether the shock laid along the jet's path has already passed `rel` (relative to the jet). */
function insideCone(rel: V3, vel: V3, speed: number, mach: number, runM: number): boolean {
  const behind = -(rel[0] * vel[0] + rel[1] * vel[1] + rel[2] * vel[2]) / speed
  if (behind <= 0) return false
  const side = Math.sqrt(Math.max(0, rel[0] ** 2 + rel[1] ** 2 + rel[2] ** 2 - behind * behind))
  const beta = Math.sqrt(mach * mach - 1)
  if (behind < side * beta) return false
  // The shock heard here left the jet this far back along its path. Before it
  // went supersonic there was none, so listeners behind that point hear nothing.
  return behind + side / Math.max(beta, 1e-3) <= runM
}

/** Spacing of the two cracks in {@link renderSonicBoom}'s sound; play it faster or slower for others. */
export const RENDERED_GAP_SEC = 0.09

/** Synthesise the double bang and its rolling tail, peaking at 1. */
export function renderSonicBoom(sampleRate: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.floor(sampleRate * 1.9))
  let low = 0, lower = 0, peak = 0
  const k1 = 1 - Math.exp(-2 * Math.PI * 160 / sampleRate)
  const k2 = 1 - Math.exp(-2 * Math.PI * 90 / sampleRate)
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate
    const noise = random() * 2 - 1
    // The pressure itself: a jump up, a steady fall through zero, a jump back.
    let v = t < RENDERED_GAP_SEC ? 0.75 * (1 - 2 * t / RENDERED_GAP_SEC) : 0
    // Each jump is a crack.
    for (const [at, level] of [[0, 1], [RENDERED_GAP_SEC, 0.85]] as const) {
      const u = t - at
      if (u >= 0) v += level * noise * (0.8 * Math.exp(-u / 0.007) + 0.22 * Math.exp(-u / 0.05))
    }
    // Then it rolls off the ground and sky.
    low += k1 * (noise - low)
    lower += k2 * (low - lower)
    v += 5 * lower * Math.min(1, t / 0.06) * Math.exp(-t / 0.42)
    // Ease in over a millisecond and out at the end, so neither edge clicks.
    v *= Math.min(1, t / 0.001) * Math.min(1, (out.length - i) / (sampleRate * 0.1))
    out[i] = v
    peak = Math.max(peak, Math.abs(v))
  }
  for (let i = 0; i < out.length; i++) out[i]! /= peak || 1
  return out
}
