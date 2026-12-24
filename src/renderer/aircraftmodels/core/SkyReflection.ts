import * as THREE from 'three'
import type { SkyGradient } from '../../scene/TimeOfDay'

/**
 * A small sky image for painted metal to reflect. It is set on individual
 * materials rather than on the scene, so nothing else in the world changes.
 * One texture is shared by every jet and repainted when the time of day changes.
 */
const W = 64
const H = 32
const DAY: Pick<SkyGradient, 'top' | 'high' | 'mid' | 'horizon' | 'ground'> = {
  top: 0x2a5fa8, high: 0x4f8fd0, mid: 0x8fc0e4, horizon: 0xd5e6ee, ground: 0x4d5a44,
}

const data = new Float32Array(W * H * 4)
let texture: THREE.DataTexture | null = null

function paint(sky: typeof DAY): void {
  const c = (hex: number) => new THREE.Color(hex)
  const stops: [number, THREE.Color][] = [
    [-1, c(sky.ground).multiplyScalar(0.7)], [-0.06, c(sky.ground)], [0.02, c(sky.horizon)],
    [0.22, c(sky.mid)], [0.55, c(sky.high)], [1, c(sky.top)],
  ]
  const out = new THREE.Color()
  for (let y = 0; y < H; y++) {
    const up = Math.sin(((y + 0.5) / H - 0.5) * Math.PI)
    let k = 0
    while (k < stops.length - 2 && up > stops[k + 1]![0]) k++
    const [a, ca] = stops[k]!, [b, cb] = stops[k + 1]!
    out.copy(ca).lerp(cb, Math.min(1, Math.max(0, (up - a) / (b - a))))
    for (let x = 0; x < W; x++) data.set([out.r, out.g, out.b, 1], (y * W + x) * 4)
  }
}

export function skyReflection(): THREE.DataTexture {
  if (texture) return texture
  paint(DAY)
  texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType)
  texture.mapping = THREE.EquirectangularReflectionMapping
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** Repaint the reflected sky for a time-of-day preset. */
export function setSkyReflection(sky: typeof DAY): void {
  const t = skyReflection()
  paint(sky)
  // Three caches its blurred copy per texture; disposing is what drops that copy.
  t.dispose()
  t.needsUpdate = true
}
