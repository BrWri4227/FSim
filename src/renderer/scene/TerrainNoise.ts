/**
 * Deterministic 2-D value noise with analytic derivatives, and the fractal sums
 * built on it. Pure math (no three.js, no Math.random) so physics, the render
 * mesh, tree placement and tests all see the same surface on every machine.
 *
 * Noise range is [-1, 1]. Derivatives are returned through module scratch
 * fields (`dnx`, `dny`) rather than an allocated tuple — this runs a few
 * hundred thousand times per terrain build.
 */

/** Integer lattice hash → [0, 1]. */
function hash2(ix: number, iy: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h & 0xffffff) / 0xffffff
}

/** d(noise)/dx, d(noise)/dy of the last `noised` call. */
export let dnx = 0
export let dny = 0

/** Value noise with quintic fade; sets `dnx`/`dny`. */
export function noised(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  const dux = 30 * fx * fx * (fx * (fx - 2) + 1)
  const duy = 30 * fy * fy * (fy * (fy - 2) + 1)

  const a = hash2(ix, iy)
  const b = hash2(ix + 1, iy)
  const c = hash2(ix, iy + 1)
  const d = hash2(ix + 1, iy + 1)
  const k1 = b - a
  const k2 = c - a
  const k4 = a - b - c + d

  dnx = 2 * dux * (k1 + k4 * uy)
  dny = 2 * duy * (k2 + k4 * ux)
  return -1 + 2 * (a + k1 * ux + k2 * uy + k4 * ux * uy)
}

/**
 * Plain value noise, [-1, 1]: the same value as `noised` without the derivatives,
 * which most callers throw away. Keep the arithmetic identical to `noised`.
 */
export function noise(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)

  const a = hash2(ix, iy)
  const b = hash2(ix + 1, iy)
  const c = hash2(ix, iy + 1)
  const d = hash2(ix + 1, iy + 1)
  return -1 + 2 * (a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy)
}

// Rotating each octave hides the lattice's axis alignment.
const ROT_C = 0.8
const ROT_S = 0.6

/** Fractal Brownian motion, roughly [-1, 1]. */
export function fbm(x: number, y: number, octaves: number, lacunarity = 2.0, gain = 0.5): number {
  let sum = 0
  let amp = 0.5
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x, y)
    norm += amp
    const nx = (ROT_C * x - ROT_S * y) * lacunarity + 17.3
    y = (ROT_S * x + ROT_C * y) * lacunarity - 4.1
    x = nx
    amp *= gain
  }
  return sum / norm
}

/**
 * Derivative-damped fBm ("erosion" fBm): octaves are suppressed where the
 * accumulated slope is already steep, so detail collects on flats and ridges
 * while slopes stay smooth — reads like water-carved valleys. ~[-1, 1].
 */
export function erodedFbm(x: number, y: number, octaves: number): number {
  let sum = 0
  let amp = 0.5
  let norm = 0
  let gx = 0
  let gy = 0
  // Accumulated derivatives are in the rotated/scaled octave frame; that's
  // fine — only their magnitude feeds the damping.
  for (let i = 0; i < octaves; i++) {
    const n = noised(x, y)
    gx += dnx
    gy += dny
    sum += amp * n / (1 + gx * gx + gy * gy)
    norm += amp
    const nx = (ROT_C * x - ROT_S * y) * 2.0 + 17.3
    y = (ROT_S * x + ROT_C * y) * 2.0 - 4.1
    x = nx
    amp *= 0.5
  }
  return sum / norm
}

/**
 * Ridged multifractal (Musgrave): sharp crests, with each octave weighted by
 * the one before so fine ridges grow off the big ones rather than everywhere.
 * Returns ~[0, 1].
 */
export function ridgedMultifractal(x: number, y: number, octaves: number): number {
  const gain = 2.0
  const offset = 1.0
  let sum = 0
  let freqAmp = 1
  let weight = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    let s = offset - Math.abs(noise(x, y))
    s *= s
    s *= weight
    weight = Math.min(1, Math.max(0, s * gain))
    sum += s * freqAmp
    norm += freqAmp
    const nx = (ROT_C * x - ROT_S * y) * 2.0 + 17.3
    y = (ROT_S * x + ROT_C * y) * 2.0 - 4.1
    x = nx
    freqAmp *= 0.52
  }
  return sum / norm
}
