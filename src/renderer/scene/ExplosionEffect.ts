import * as THREE from 'three'

import { getTerrainHeightAtNED, WATER_LEVEL_M } from './TerrainHeight'
import { overDeck } from './Carrier'
import { FIELDS } from './Fields'
import { buildAirbaseLayout } from './airbase/AirbaseLayout'
import { layImpactResidue, stepScorchMarks } from './ImpactResidue'

/** `heavyCannon` is the A-10's GAU-8: far bigger strikes than any other gun's. */
export type Family = 'cannon' | 'heavyCannon' | 'missile' | 'bomb'
export type Surface = 'air' | 'skin' | 'water' | 'pavement' | 'soil'
const pavement = buildAirbaseLayout().pavements
export function impactSurface(n: number, e: number): Surface {
  if (overDeck(n, e)) return 'pavement'
  if (getTerrainHeightAtNED([n, e, 0]) <= WATER_LEVEL_M) return 'water'
  if (pavement.some(r => n >= r.n0 && n <= r.n1 && e >= r.e0 && e <= r.e1) ||
      FIELDS.some(f => Math.abs(n - f.north) <= f.half && Math.abs(e - f.east) <= 30)) return 'pavement'
  return 'soil'
}
const profiles = {
  cannon: { count: 10, size: 0.7, speed: 11, life: 0.32 },
  missile: { count: 68, size: 2.5, speed: 57, life: 1.15 },
  bomb: { count: 100, size: 5, speed: 34, life: 2.25 },
}
const colors = { air: 0xff8b30, skin: 0xffd782, water: 0xc1eaf9, pavement: 0xa29c91, soil: 0xb39670 }
const EXPLOSION_PARTICLE_COUNT = 100
const EXPLOSION_POOL_SIZE = 20

interface ExplosionSlot {
  particles: THREE.Points
  geo: THREE.BufferGeometry
  /** Where the particles are as of the latest step; the geometry holds what is drawn. */
  positions: Float32Array
  velocities: Float32Array
  mat: THREE.PointsMaterial
  surface: Surface
  age: number
  lifetime: number
  active: boolean
}

const explosionPools = new WeakMap<THREE.Scene, ExplosionSlot[]>()

type ExplosionAudioHook = (worldPos: THREE.Vector3, family: Family, surface: Surface) => void
let explosionAudioHook: ExplosionAudioHook | null = null

/**
 * Route detonation audio through a single hook. `ExplosionManager` has no
 * `AudioManager` reference and there is one manager per weapon system, so the
 * session sets this once and every detonation — player, AI, SAM or bomb — is
 * heard through it. Pass `null` on teardown.
 */
export function setExplosionAudioHook(hook: ExplosionAudioHook | null): void {
  explosionAudioHook = hook
}

/** Play a detonation's sound through the session's hook, without the particle burst. */
export function playExplosionAudio(worldPos: THREE.Vector3, family: Family = 'missile', surface: Surface = 'air'): void {
  explosionAudioHook?.(worldPos, family, surface)
}

function ensureExplosionPool(scene: THREE.Scene): ExplosionSlot[] {
  let pool = explosionPools.get(scene)
  if (pool) return pool

  pool = []
  for (let s = 0; s < EXPLOSION_POOL_SIZE; s++) {
    const positions = new Float32Array(EXPLOSION_PARTICLE_COUNT * 3)
    const velocities = new Float32Array(EXPLOSION_PARTICLE_COUNT * 3)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions.length), 3))
    const mat = new THREE.PointsMaterial({
      color: 0xff7700,
      size: 4,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const pts = new THREE.Points(geo, mat)
    pts.name = 'impact-burst'
    pts.visible = false
    pts.frustumCulled = false
    scene.add(pts)
    pool.push({
      particles: pts,
      geo,
      positions,
      velocities,
      mat,
      surface: 'air', age: 0,
      lifetime: 2.2,
      active: false,
    })
  }
  explosionPools.set(scene, pool)
  return pool
}

/**
 * Advance one scene's explosion pool by `dt`.
 *
 * The pool is keyed per-`THREE.Scene` (see `explosionPools` above) and shared by every
 * `MissileSystem`/`BombSystem` instance in that scene — the player's, each AI aircraft's,
 * SAMs, and debug spawns. Call this exactly once per tick (e.g. from `FlightSession.tick`).
 * If every weapon system steps its own copy of `ExplosionManager.update`, the shared pool
 * gets advanced N times per tick (N = live weapon systems), which is what previously made
 * a 2.2 s explosion last well under half a second in a multi-bandit scenario.
 */
export function stepExplosionPool(scene: THREE.Scene, dt: number): void {
  stepScorchMarks(scene, dt)
  const pool = explosionPools.get(scene)
  if (!pool) return

  for (const exp of pool) {
    if (!exp.active) continue
    exp.age += dt
    const t = exp.age / exp.lifetime
    const pos = exp.positions
    for (let i = 0; i < exp.geo.drawRange.count; i++) {
      const vi = i * 3
      pos[vi]!     += (exp.velocities[vi]     ?? 0) * dt
      pos[vi + 1]! += (exp.velocities[vi + 1] ?? 0) * dt - 9.8 * dt * exp.age
      pos[vi + 2]! += (exp.velocities[vi + 2] ?? 0) * dt
    }
    exp.mat.opacity = Math.max(0, 1 - t)
    if (exp.surface !== 'water' && t > 0.12) exp.mat.color.setHex(colors[exp.surface])

    if (exp.age >= exp.lifetime) {
      exp.active = false
      exp.particles.visible = false
      exp.mat.opacity = 0
    }
  }
}

/** Upload the bursts as they were `behindSec` before the latest step. Call once per rendered frame. */
export function drawExplosionPool(scene: THREE.Scene, behindSec = 0): void {
  for (const exp of explosionPools.get(scene) ?? []) {
    if (!exp.active) continue
    const drawn = exp.geo.attributes['position'] as THREE.BufferAttribute
    // Nothing is drawn from before the burst.
    const back = Math.min(behindSec, exp.age)
    for (let i = 0; i < exp.geo.drawRange.count; i++) {
      const vi = i * 3
      drawn.setXYZ(i,
        exp.positions[vi]! - exp.velocities[vi]! * back,
        exp.positions[vi + 1]! - (exp.velocities[vi + 1]! - 9.8 * exp.age) * back,
        exp.positions[vi + 2]! - exp.velocities[vi + 2]! * back)
    }
    drawn.needsUpdate = true
  }
}

export class ExplosionManager {
  private scene: THREE.Scene

  constructor(scene: THREE.Scene) {
    this.scene = scene
    ensureExplosionPool(scene)
  }

  spawn(worldPos: THREE.Vector3, family: Family = 'missile', surface: Surface = 'air'): void {
    // Spray, dust, smoke and scorch outlast the flash, each on its own clock.
    layImpactResidue(this.scene, worldPos, family, surface)
    if (family === 'heavyCannon') {
      // 65 rounds a second would drain the burst pool: these flash and spark
      // in the shared particle fields instead, so every round shows.
      explosionAudioHook?.(worldPos, family, surface)
      return
    }
    const pool = ensureExplosionPool(this.scene)
    let slot = pool.find(s => !s.active)
    if (!slot) {
      if (family === 'cannon') return
      slot = pool[0]!
      for (const s of pool) {
        if (s.age / s.lifetime > slot.age / slot.lifetime) slot = s
      }
    }

    const profile = profiles[family]
    slot.surface = surface
    slot.lifetime = profile.life
    slot.mat.size = profile.size
    slot.mat.blending = surface === 'air' || surface === 'skin' ? THREE.AdditiveBlending : THREE.NormalBlending
    slot.geo.setDrawRange(0, profile.count)
    for (let i = 0; i < profile.count; i++) {
      const vi = i * 3
      slot.positions[vi]     = worldPos.x
      slot.positions[vi + 1] = worldPos.y
      slot.positions[vi + 2] = worldPos.z
      const speed = profile.speed * (0.3 + Math.random())
      const theta = Math.random() * Math.PI * 2
      const phi   = Math.random() * Math.PI
      slot.velocities[vi]     = speed * Math.sin(phi) * Math.cos(theta)
      slot.velocities[vi + 1] = surface === 'air' || surface === 'skin'
        ? speed * Math.cos(phi)
        : speed * (surface === 'water' ? 1.4 : 0.65) * Math.abs(Math.cos(phi))
      slot.velocities[vi + 2] = speed * Math.sin(phi) * Math.sin(theta)
    }

    slot.mat.opacity = 1
    slot.mat.color.setHex(surface === 'water' ? colors.water : 0xffe0aa)
    slot.age = 0
    slot.active = true
    slot.particles.position.set(0, 0, 0)
    slot.particles.visible = true

    // Cannon strikes on an aircraft give visual confirmation only. On the
    // ground they get their own small, distance-delayed crack.
    if (family !== 'cannon' || surface !== 'skin') explosionAudioHook?.(worldPos, family, surface)

    // No PointLight — adding one per detonation recompiles every lit MeshStandardMaterial.
  }

  /** @deprecated Call `stepExplosionPool(scene, dt)` exactly once per tick instead —
   *  see the free function below. Kept only so any stray caller still compiles;
   *  do not wire this back into a per-system `update()` loop. */
  update(dt: number): void {
    stepExplosionPool(this.scene, dt)
  }

  dispose(): void {
    const pool = explosionPools.get(this.scene)
    if (!pool) return
    for (const slot of pool) {
      slot.active = false
      slot.particles.visible = false
    }
  }
}
