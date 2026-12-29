'use strict'
/**
 * Fighter cannon synthesis: M61A1 (gun_20mm*) and GSh-30-1 (gun_30mm*).
 *
 * Every round is its own report: blast wave, gas crack, body thump and ringing
 * action. The round train goes through one echo and one soft clip, rendered as
 *
 *     [ loop ][ loop again ][ trigger released ]
 *
 * The second pass starts with the first one's echo already ringing, so it wraps
 * without a seam. The third section is the matching release tail: what is still
 * ringing one round-interval after the last shot. AudioManager switches to it on
 * a round boundary, so the change is continuous.
 */

const SR = 44100
const TWO_PI = Math.PI * 2

/** Deterministic PRNG, so a re-run writes identical files. */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Two-pole filter (RBJ cookbook), in place. */
function biquad(x, type, freq, q = 0.707) {
  const w = TWO_PI * freq / SR, cs = Math.cos(w), al = Math.sin(w) / (2 * q)
  const k = type === 'lowpass' ? (1 - cs) / 2 : (1 + cs) / 2
  const b0 = k / (1 + al), b1 = (type === 'lowpass' ? 2 * k : -2 * k) / (1 + al), b2 = b0
  const a1 = -2 * cs / (1 + al), a2 = (1 - al) / (1 + al)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y
    x[i] = y
  }
  return x
}

/** In-place radix-2 FFT. */
function fft(re, im, inverse) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = (inverse ? TWO_PI : -TWO_PI) / len
    for (let k = 0; k < half; k++) {
      const c = Math.cos(step * k), s = Math.sin(step * k)
      for (let i = k; i < n; i += len) {
        const j = i + half
        const r = re[j] * c - im[j] * s, m = re[j] * s + im[j] * c
        re[j] = re[i] - r; im[j] = im[i] - m
        re[i] += r; im[i] += m
      }
    }
  }
}

function convolve(x, ir) {
  let n = 1
  while (n < x.length + ir.length) n <<= 1
  // Two real signals in one transform: x in the real part, ir in the imaginary.
  const re = new Float64Array(n), im = new Float64Array(n)
  re.set(x); im.set(ir)
  fft(re, im, false)
  const pr = new Float64Array(n), pi = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    const j = (n - k) & (n - 1)
    const xr = (re[k] + re[j]) / 2, xi = (im[k] - im[j]) / 2
    const hr = (im[k] + im[j]) / 2, hi = (re[j] - re[k]) / 2
    pr[k] = xr * hr - xi * hi
    pi[k] = xr * hi + xi * hr
  }
  fft(pr, pi, true)
  const out = new Float64Array(x.length)
  for (let i = 0; i < out.length; i++) out[i] = pr[i] / n
  return out
}

/** One round's report. */
function makeShot(c, rng) {
  const n = Math.floor(SR * c.shotSec)
  const pitch = 0.94 + rng() * 0.12
  const crack = new Float64Array(n)
  for (let i = 0; i < n; i++) crack[i] = (rng() * 2 - 1) * Math.exp(-i / SR / c.crackSec)
  biquad(crack, 'highpass', c.crackHpHz)

  const out = new Float64Array(n)
  let phase = 0
  for (let i = 0; i < n; i++) {
    const t = i / SR
    const b = t / c.blastSec
    phase += TWO_PI * c.thumpHz * pitch * (1 + 0.9 * Math.exp(-t / 0.006)) / SR
    let v = (1 - b) * Math.exp(-b) * c.blastLevel          // overpressure, then suction
      + crack[i] * c.crackLevel
      + Math.sin(phase) * Math.exp(-t / c.thumpSec) * c.thumpLevel
    for (const [delay, level] of c.clacks) {
      if (t < delay) continue
      const u = t - delay
      for (const f of c.modesHz) v += Math.sin(TWO_PI * f * pitch * u) * Math.exp(-u / 0.007) * level
    }
    out[i] = v * Math.min(1, (n - i) / (SR * 0.004))       // no step at the cut
  }
  return out
}

/** Airframe slap followed by a diffuse, darkening roll-off. */
function makeEcho(c, rng) {
  const ir = new Float64Array(Math.floor(SR * c.echoSec * 5))
  let y = 0
  for (let i = 0; i < ir.length; i++) {
    const t = i / SR
    const a = 1 - Math.exp(-TWO_PI * (500 + 5000 * Math.exp(-t / (c.echoSec * 0.6))) / SR)
    y += a * ((rng() * 2 - 1) - y)
    ir[i] = y * Math.exp(-t / c.echoSec) * Math.min(1, t / 0.004) * c.echoLevel
  }
  for (const [ms, level] of c.slaps) ir[Math.round(SR * ms / 1000)] += level
  ir[0] += 1
  return ir
}

/** Render one gun: `{ loop, tail }`, sharing one gain so the tail matches. */
function renderCannon(c) {
  const rng = mulberry32(c.seed)
  const rounds = Math.round(c.rateHz * c.loopSec)
  const L = Math.round(SR * c.loopSec)
  const T = Math.round(SR * c.tailSec)
  const total = L * 2 + T
  let x = new Float64Array(total)

  // A rotary gun's barrels each sound slightly different, in a fixed order.
  const barrels = Array.from({ length: c.barrels }, () => 1 + (rng() * 2 - 1) * c.barrelVar)
  const lead = SR * 0.002
  for (let k = 0; k < rounds; k++) {
    const shot = makeShot(c, rng)
    const amp = barrels[k % c.barrels] * (1 + (rng() * 2 - 1) * c.ampVar)
    const at = Math.round((k * L) / rounds + lead + (rng() * 2 - 1) * c.jitterSec * SR)
    for (const pass of [0, L]) {
      for (let i = 0; i < shot.length; i++) x[at + pass + i] += shot[i] * amp
    }
  }

  // Muzzle gas: noise pulsing with the rounds, gone soon after the last one.
  const gas = new Float64Array(L)
  for (let i = 0; i < L; i++) {
    const sinceShot = ((i / L) * rounds) % 1 / c.rateHz
    gas[i] = (rng() * 2 - 1) * c.gasLevel * (0.35 + 0.65 * Math.exp(-sinceShot / 0.006))
  }
  const bed = new Float64Array(total)
  for (let i = 0; i < total; i++) bed[i] = gas[i % L] * (i < L * 2 ? 1 : Math.exp(-(i - L * 2) / SR / 0.02))
  biquad(biquad(bed, 'highpass', c.gasHz[0]), 'lowpass', c.gasHz[1])
  for (let i = 0; i < total; i++) x[i] += bed[i]

  x = convolve(x, makeEcho(c, rng))

  // Barrel drive: a whole number of cycles per loop, winding down on release.
  if (c.whineLevel > 0) {
    let phase = 0
    for (let i = 0; i < total; i++) {
      const t = Math.max(0, i - L * 2) / SR
      phase += TWO_PI * c.whineHz * (0.3 + 0.7 * Math.exp(-t / 0.28)) / SR
      const swell = 1 + 1.6 * (1 - Math.exp(-t / 0.03))    // no longer masked by gunfire
      x[i] += (Math.sin(phase) + 0.45 * Math.sin(phase * 2) + 0.2 * Math.sin(phase * 3)) *
        c.whineLevel * swell * Math.exp(-t / 0.2)
    }
  }

  biquad(biquad(x, 'highpass', c.hpHz), 'lowpass', c.lpHz)

  // Soft clip against the loop's own level: density without a digital ceiling.
  let sum = 0
  for (let i = L; i < L * 2; i++) sum += x[i] * x[i]
  const drive = c.drive / Math.sqrt(sum / L)
  let peak = 0
  for (let i = 0; i < total; i++) {
    x[i] = Math.tanh(x[i] * drive)
    if (i >= L) peak = Math.max(peak, Math.abs(x[i]))
  }
  const section = (from, n) => Float32Array.from({ length: n }, (_, i) => x[from + i] * 0.94 / peak)
  const tail = section(L * 2, T)
  const fade = Math.floor(SR * 0.05)
  for (let i = 0; i < fade; i++) tail[T - 1 - i] *= i / fade
  return { loop: section(L, L), tail }
}

// 6000 rpm: a hundred light reports a second fuse into one tearing buzz.
const M61A1 = {
  seed: 1337, rateHz: 100, loopSec: 4, tailSec: 0.9,
  barrels: 6, barrelVar: 0.12, ampVar: 0.14, jitterSec: 0.0005,
  shotSec: 0.03, blastSec: 0.0006, blastLevel: 1.5,
  crackSec: 0.0022, crackHpHz: 700, crackLevel: 1.0,
  thumpHz: 105, thumpSec: 0.006, thumpLevel: 0.2,
  clacks: [[0.0035, 0.09]], modesHz: [840, 1510, 2670],
  gasLevel: 0.5, gasHz: [500, 5200],
  echoSec: 0.11, echoLevel: 0.045, slaps: [[3.1, 0.3], [7.4, -0.18]],
  whineHz: 640, whineLevel: 0.035,
  hpHz: 70, lpHz: 7500, drive: 0.55,
}

// 1800 rpm from a single barrel: separate, heavy cracks. Nothing spins down.
const GSH301 = {
  seed: 4242, rateHz: 30, loopSec: 4, tailSec: 1.1,
  barrels: 1, barrelVar: 0, ampVar: 0.14, jitterSec: 0.0009,
  shotSec: 0.075, blastSec: 0.0009, blastLevel: 1.9,
  crackSec: 0.0045, crackHpHz: 450, crackLevel: 1.0,
  thumpHz: 82, thumpSec: 0.014, thumpLevel: 0.42,
  clacks: [[0.009, 0.1], [0.019, 0.07]], modesHz: [610, 1130, 1970, 3240],
  gasLevel: 0.1, gasHz: [300, 4200],
  echoSec: 0.17, echoLevel: 0.018, slaps: [[4.3, 0.35], [10.6, -0.2]],
  whineHz: 0, whineLevel: 0,
  hpHz: 45, lpHz: 9000, drive: 0.5,
}

module.exports = { renderCannon, M61A1, GSH301 }
