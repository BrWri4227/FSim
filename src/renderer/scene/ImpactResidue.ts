import * as THREE from 'three'
import { getTrailFields } from './TrailSmoke'
import type { Family, Surface } from './ExplosionEffect'

/**
 * What an impact leaves behind after the flash, each settling at its own pace:
 *
 * - spray: water thrown up falls back within a couple of seconds
 * - dust: soil and concrete dust hangs, spreads and sinks over several seconds
 * - smoke: a warhead's smoke rises and drifts for tens of seconds
 * - scorch: the blackened ground stays for a minute or more, then fades
 *
 * Spray, dust and smoke go into the scene's shared smoke field, so they cost
 * no extra draw calls. Scorch marks are a small pool of flat decals.
 */

export type ResidueKind = 'spray' | 'dust' | 'smoke' | 'scorch'

/** Typical settling time (s) of each residue for an impact, 0 where none is left. */
export function settleTimes(family: Family, surface: Surface): Record<ResidueKind, number> {
  if (family === 'heavyCannon') {
    const soil = surface === 'soil', pavement = surface === 'pavement'
    return {
      spray: surface === 'water' ? 2 : 0,
      dust: soil ? 5.5 : pavement ? 3.5 : 0,
      smoke: 0,
      scorch: soil || pavement ? 30 : 0,
    }
  }
  const k = family === 'cannon' ? 0 : family === 'missile' ? 1 : 2
  const ground = surface === 'soil' || surface === 'pavement'
  return {
    spray: surface === 'water' ? [1.4, 2.4, 3.6][k]! : 0,
    dust: surface === 'soil' ? [3.5, 9, 16][k]! : surface === 'pavement' ? [2.2, 6, 11][k]! : 0,
    // A missile's smoke is its detonation cloud (`layDetonationCloud`, ~20 s),
    // laid by the missile itself wherever it bursts.
    smoke: family !== 'cannon' && ground ? [0, 20, 36][k]! : 0,
    scorch: ground ? [18, 75, 140][k]! : 0,
  }
}

const rnd = (a: number, b: number): number => a + Math.random() * (b - a)

/**
 * One 30 mm GAU-8 round striking: a hard flash, sparks off anything solid, and
 * a tall narrow plume. Kept to about a dozen particles, as 65 land a second.
 */
function layHeavyCannonStrike(scene: THREE.Scene, pos: THREE.Vector3, surface: Surface): void {
  const f = getTrailFields(scene)
  const t = settleTimes('heavyCannon', surface)
  const { x, y, z } = pos
  const size = rnd(0.8, 1.3)

  if (surface !== 'water') {
    f.fire.spawn({
      x, y: y + 0.8, z, vx: 0, vy: 2, vz: 0,
      life: 0.17, fadeIn: 0.001, hold: 0.3,
      size0: 6 * size, size1: 11 * size,
      r: 1, g: 0.78, b: 0.42, alpha: 1,
    })
    const sparks = surface === 'soil' ? 3 : 7
    for (let i = 0; i < sparks; i++) {
      const th = Math.random() * Math.PI * 2, out = rnd(8, 26)
      f.fire.spawn({
        x, y: y + 0.4, z,
        vx: Math.cos(th) * out, vy: rnd(8, 28), vz: Math.sin(th) * out,
        life: rnd(0.25, 0.7), fadeIn: 0.001, hold: 0.4,
        size0: 0.9, size1: 0.3,
        r: 1, g: 0.68, b: 0.28, alpha: 1,
        drag: 1.2, rise: -9.8,
      })
    }
  }

  if (surface === 'skin') {
    // Struck metal: a dark puff, so a burst on target builds into smoke.
    for (let i = 0; i < 2; i++) {
      const shade = rnd(0.12, 0.25)
      f.smoke.spawn({
        x, y: y + 0.5, z,
        vx: rnd(-3, 3), vy: rnd(2, 6), vz: rnd(-3, 3),
        life: rnd(1.4, 2.4), fadeIn: 0.05, hold: 0.2,
        size0: 1.8 * size, size1: 7 * size,
        r: shade, g: shade, b: shade, alpha: 0.55,
        drag: 1.5, rise: 0.8,
      })
    }
    return
  }

  // The plume, fast up the middle so a strafe reads as a row of spikes.
  const water = surface === 'water', concrete = surface === 'pavement'
  const [r, g, b] = water ? [0.9, 0.95, 1] : concrete ? [0.62, 0.6, 0.57] : [0.5, 0.47, 0.4]
  for (let i = 0; i < 4; i++) {
    const shade = rnd(0.85, 1.05)
    f.smoke.spawn({
      x, y: y + 0.4, z,
      vx: rnd(-1.5, 1.5), vy: (water ? 5 : 10) * (i + 1) * size, vz: rnd(-1.5, 1.5),
      life: (water ? t.spray : t.dust * 0.55) * rnd(0.8, 1.15), fadeIn: 0.03, hold: 0.25,
      size0: 2 * size, size1: (7.5 - i) * size,
      r: r! * shade, g: g! * shade, b: b! * shade, alpha: 0.75,
      drag: water ? 0.5 : 2, rise: water ? -9.8 : -2,
    })
  }
  if (water) return
  // Dust rolling out from the foot of it, which hangs along the strafed line.
  const th = Math.random() * Math.PI * 2, out = rnd(4, 9)
  f.smoke.spawn({
    x, y: y + 0.6, z,
    vx: Math.cos(th) * out, vy: rnd(1, 3), vz: Math.sin(th) * out,
    life: t.dust * rnd(0.85, 1.2), fadeIn: 0.08, hold: 0.25,
    size0: 3 * size, size1: 14 * size,
    r: r! * 1.1, g: g! * 1.1, b: b! * 1.1, alpha: 0.42,
    drag: 1.8, rise: -0.2,
  })
  placeScorch(scene, pos, 1.7 * size, t.scorch)
}

/** Lay the residue of one impact at `pos` (Three.js world, metres). */
export function layImpactResidue(scene: THREE.Scene, pos: THREE.Vector3, family: Family, surface: Surface): void {
  if (surface === 'air') return
  const f = getTrailFields(scene)
  if (f.frozen) return
  if (family === 'heavyCannon') {
    layHeavyCannonStrike(scene, pos, surface)
    return
  }
  const t = settleTimes(family, surface)
  const scale = family === 'cannon' ? 1 : family === 'missile' ? 3.2 : 6
  const { x, y, z } = pos

  if (t.spray > 0) {
    // A column of droplets thrown up and falling straight back.
    const n = family === 'cannon' ? 3 : family === 'missile' ? 40 : 70
    for (let i = 0; i < n; i++) {
      // Cannon: a metre or two; missile: a 25 m column; bomb: far higher.
      const up = rnd(0.5, 1) * scale * 8
      f.smoke.spawn({
        x: x + rnd(-0.6, 0.6) * scale, y, z: z + rnd(-0.6, 0.6) * scale,
        vx: rnd(-1.5, 1.5) * scale, vy: up, vz: rnd(-1.5, 1.5) * scale,
        life: t.spray * rnd(0.75, 1.15), fadeIn: 0.04, hold: 0.35,
        size0: 0.8 * scale, size1: 2.4 * scale,
        r: 0.9, g: 0.95, b: 1, alpha: 0.8,
        drag: 0.4, rise: -9.8,
      })
    }
    // Fine mist that lingers a little longer, low over the water.
    if (family !== 'cannon') {
      for (let i = 0; i < 10; i++) {
        f.smoke.spawn({
          x: x + rnd(-1, 1) * scale, y: y + rnd(0, 2) * scale, z: z + rnd(-1, 1) * scale,
          vx: rnd(-2, 2) * scale, vy: rnd(0, 1), vz: rnd(-2, 2) * scale,
          life: t.spray * rnd(1.6, 2.2), fadeIn: 0.2,
          size0: 2 * scale, size1: 7 * scale,
          r: 0.92, g: 0.95, b: 0.98, alpha: 0.25,
          drag: 1.5, rise: -0.3,
        })
      }
    }
  }

  if (t.dust > 0) {
    // Dust billows out along the ground, stalls on drag and slowly sinks.
    const concrete = surface === 'pavement'
    const n = family === 'cannon' ? 2 : family === 'missile' ? 18 : 30
    for (let i = 0; i < n; i++) {
      const shade = rnd(0.85, 1.05)
      const th = Math.random() * Math.PI * 2
      const out = rnd(2, 6) * scale
      f.smoke.spawn({
        x, y: y + 0.4, z,
        vx: Math.cos(th) * out, vy: rnd(1, 3.5) * scale * 0.6, vz: Math.sin(th) * out,
        life: t.dust * rnd(0.8, 1.2), fadeIn: 0.08, hold: 0.25,
        size0: 0.8 * scale, size1: rnd(3.5, 5) * scale,
        r: (concrete ? 0.62 : 0.58) * shade, g: (concrete ? 0.6 : 0.5) * shade, b: (concrete ? 0.57 : 0.38) * shade,
        alpha: family === 'cannon' ? 0.45 : 0.6,
        drag: 1.8, rise: -0.25,
      })
    }
  }

  if (t.smoke > 0 && family === 'bomb') {
    // Dark smoke from the burning charge: rises, spreads, then drifts away.
    const n = 22
    for (let i = 0; i < n; i++) {
      const shade = rnd(0.1, 0.22)
      f.smoke.spawn({
        x: x + rnd(-1, 1) * scale, y: y + rnd(0, 1.5) * scale, z: z + rnd(-1, 1) * scale,
        vx: rnd(-1.2, 1.2), vy: rnd(2, 5), vz: rnd(-1.2, 1.2),
        life: t.smoke * rnd(0.75, 1.15), fadeIn: 0.4, hold: 0.3,
        size0: 2 * scale, size1: rnd(8, 12) * scale,
        r: shade, g: shade * 0.97, b: shade * 0.93, alpha: 0.6,
        drag: 0.35, rise: 0.6,
      })
    }
  }

  if (t.scorch > 0) placeScorch(scene, pos, (family === 'cannon' ? 0.9 : family === 'missile' ? 5.5 : 11) * rnd(0.85, 1.15), t.scorch)
}

// ── Scorch decals ────────────────────────────────────────────────────────────

const SCORCH_POOL_SIZE = 48
/** Share of a scorch mark's life spent fading out at the end. */
const SCORCH_FADE_SHARE = 0.3

interface Scorch {
  mesh: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>
  age: number
  life: number
  peak: number
}

const scorchPools = new WeakMap<THREE.Scene, Scorch[]>()
let scorchTexture: THREE.Texture | null = null

function makeScorchTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32)
  g.addColorStop(0, 'rgba(10,8,6,1)')
  g.addColorStop(0.45, 'rgba(22,18,14,0.85)')
  g.addColorStop(1, 'rgba(30,26,20,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  // Ragged edge: a few darker blotches so no two marks read as the same disc.
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * Math.PI * 2, r = 14 + Math.random() * 10, size = 3 + Math.random() * 5
    const bx = 32 + Math.cos(a) * r, by = 32 + Math.sin(a) * r
    const blot = ctx.createRadialGradient(bx, by, 0, bx, by, size)
    blot.addColorStop(0, 'rgba(14,11,8,0.5)')
    blot.addColorStop(1, 'rgba(14,11,8,0)')
    ctx.fillStyle = blot
    ctx.fillRect(bx - size, by - size, size * 2, size * 2)
  }
  return new THREE.CanvasTexture(c)
}

function scorchPool(scene: THREE.Scene): Scorch[] {
  let pool = scorchPools.get(scene)
  if (pool) return pool
  scorchTexture ??= typeof document !== 'undefined' ? makeScorchTexture() : null
  const geo = new THREE.CircleGeometry(1, 20)
  geo.rotateX(-Math.PI / 2)
  pool = []
  for (let i = 0; i < SCORCH_POOL_SIZE; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, map: scorchTexture, transparent: true, opacity: 0, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.visible = false
    mesh.frustumCulled = true
    mesh.renderOrder = 1
    scene.add(mesh)
    pool.push({ mesh, age: 0, life: 0, peak: 0 })
  }
  scorchPools.set(scene, pool)
  return pool
}

function placeScorch(scene: THREE.Scene, pos: THREE.Vector3, radiusM: number, lifeSec: number): void {
  const pool = scorchPool(scene)
  // A free slot, or else the mark nearest the end of its life.
  let slot = pool.find(s => !s.mesh.visible)
  if (!slot) {
    slot = pool[0]!
    for (const s of pool) if (s.age / s.life > slot.age / slot.life) slot = s
  }
  slot.mesh.position.set(pos.x, pos.y + 0.25, pos.z)
  slot.mesh.rotation.y = Math.random() * Math.PI * 2
  slot.mesh.scale.setScalar(radiusM)
  slot.age = 0
  slot.life = lifeSec * rnd(0.85, 1.15)
  slot.peak = radiusM < 2 ? 0.55 : 0.85
  slot.mesh.material.opacity = slot.peak
  slot.mesh.visible = true
}

/** Opacity of a scorch mark `age` seconds into a `life`-second life, as a share of its peak. */
export function scorchFade(age: number, life: number): number {
  if (age >= life) return 0
  const fadeFrom = life * (1 - SCORCH_FADE_SHARE)
  return age <= fadeFrom ? 1 : 1 - (age - fadeFrom) / (life - fadeFrom)
}

/** Age the scene's scorch marks. Called from `stepExplosionPool`, once per tick. */
export function stepScorchMarks(scene: THREE.Scene, dt: number): void {
  const pool = scorchPools.get(scene)
  if (!pool) return
  for (const s of pool) {
    if (!s.mesh.visible) continue
    s.age += dt
    const k = scorchFade(s.age, s.life)
    if (k <= 0) { s.mesh.visible = false; continue }
    s.mesh.material.opacity = s.peak * k
  }
}

export function clearScorchMarks(scene: THREE.Scene): void {
  const pool = scorchPools.get(scene)
  if (!pool) return
  for (const s of pool) s.mesh.visible = false
}

/** The scene's live scorch marks (for tests and debugging). */
export function activeScorchCount(scene: THREE.Scene): number {
  return scorchPools.get(scene)?.filter(s => s.mesh.visible).length ?? 0
}
