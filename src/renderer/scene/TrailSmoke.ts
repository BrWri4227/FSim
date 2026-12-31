import * as THREE from 'three'
import { ParticleField } from './ParticleField'

/**
 * Smoke, vapour and fire trails left in the air by aircraft and missiles.
 *
 * Every trail in a scene goes into three shared particle fields (one draw call
 * each), so a trail outlives whatever laid it: a missile's smoke hangs where it
 * flew after the missile detonates, and a downed jet's smoke stays in the sky.
 * Emitters lay puffs at a fixed spacing along the path travelled since the last
 * frame, so trails stay continuous at any speed and frame rate.
 *
 * Step the fields exactly once per rendered frame with {@link stepTrailFields}.
 */
export interface TrailFields {
  /** Engine contrails: long-lived, many particles, readable from far away. */
  readonly contrail: ParticleField
  /** Rocket-motor smoke, damage smoke and condensation vapour. */
  readonly smoke: ParticleField
  /** Additive glow: flames, motor exhaust tails. */
  readonly fire: ParticleField
  timeSec: number
  /** True while the session is paused, so emitters stop piling up puffs. */
  frozen: boolean
}

const fieldsByScene = new WeakMap<THREE.Scene, TrailFields>()
const tintByScene = new WeakMap<THREE.Scene, [number, number, number]>()
const sunByScene = new WeakMap<THREE.Scene, THREE.Vector3>()
const OVERHEAD = new THREE.Vector3(0, 1, 0)

export function getTrailFields(scene: THREE.Scene): TrailFields {
  let f = fieldsByScene.get(scene)
  if (f) return f
  f = {
    contrail: new ParticleField(scene, 20000, 0, { additive: false, falloff: 1.1, minPixels: 1.5 }),
    smoke: new ParticleField(scene, 16000, 0, { additive: false, falloff: 1.2 }),
    fire: new ParticleField(scene, 3000, 256, { additive: true, falloff: 2.6, minPixels: 2 }),
    timeSec: 0,
    frozen: false,
  }
  const tint = tintByScene.get(scene)
  if (tint) applyTint(f, tint)
  fieldsByScene.set(scene, f)
  return f
}

/** Advance and upload every trail in the scene. Call once per rendered frame. */
export function stepTrailFields(scene: THREE.Scene, dt: number): void {
  const f = fieldsByScene.get(scene)
  if (!f) return
  f.frozen = dt <= 0
  f.timeSec += dt
  f.contrail.update(dt, f.timeSec)
  f.smoke.update(dt, f.timeSec)
  f.fire.update(dt, f.timeSec)
}

export function disposeTrailFields(scene: THREE.Scene): void {
  const f = fieldsByScene.get(scene)
  if (!f) return
  f.contrail.dispose()
  f.smoke.dispose()
  f.fire.dispose()
  fieldsByScene.delete(scene)
}

/**
 * Light smoke for the time of day: white smoke under a night sky must not glow.
 * `light` is roughly 1 at noon and 0.2 at night; `color` is the sun's colour.
 * `sunDir` points at the sun.
 */
export function setTrailLighting(scene: THREE.Scene, light: number, color: THREE.Color, sunDir: THREE.Vector3): void {
  sunByScene.set(scene, sunDir)
  const k = Math.max(0.12, Math.min(1, light))
  // Mostly neutral, with a hint of the sun's colour (warm at dawn and dusk).
  const tint: [number, number, number] = [
    k * (0.7 + 0.3 * color.r),
    k * (0.7 + 0.3 * color.g),
    k * (0.7 + 0.3 * color.b),
  ]
  tintByScene.set(scene, tint)
  const f = fieldsByScene.get(scene)
  if (f) applyTint(f, tint)
}

/** The current smoke tint for the time of day (white if never set). */
export function trailTint(scene: THREE.Scene): [number, number, number] {
  return tintByScene.get(scene) ?? [1, 1, 1]
}

/** World direction towards the sun (overhead if never set). */
export function trailSunDir(scene: THREE.Scene): THREE.Vector3 {
  return sunByScene.get(scene) ?? OVERHEAD
}

function applyTint(f: TrailFields, t: [number, number, number]): void {
  f.contrail.setTint(t[0], t[1], t[2])
  f.smoke.setTint(t[0], t[1], t[2])
}

const MAX_PUFFS = 48
/** A jump longer than this is a teleport (respawn, net correction): start afresh. */
const TELEPORT_M = 1500

/**
 * Lays evenly spaced points along the path an emitter travels. Call
 * {@link step} every frame with the emitter's position; it fills {@link out}
 * with the points to puff at and returns how many there are.
 */
export class PathEmitter {
  /** Puff positions from the last `step`, xyz-packed. */
  readonly out = new Float32Array(MAX_PUFFS * 3)
  private has = false
  private lx = 0
  private ly = 0
  private lz = 0
  /** Distance travelled since the last puff. */
  private carry = 0

  step(x: number, y: number, z: number, spacing: number, maxPuffs = MAX_PUFFS): number {
    const cap = Math.min(maxPuffs, MAX_PUFFS)
    if (!this.has) {
      this.has = true
      this.lx = x; this.ly = y; this.lz = z
      this.carry = 0
      this.out[0] = x; this.out[1] = y; this.out[2] = z
      return 1
    }
    const dx = x - this.lx, dy = y - this.ly, dz = z - this.lz
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
    this.lx = x; this.ly = y; this.lz = z
    if (len > TELEPORT_M) {
      this.carry = 0
      return 0
    }
    if (len <= 1e-6) return 0
    const total = this.carry + len
    let n = Math.floor(total / spacing)
    if (n === 0) {
      this.carry = total
      return 0
    }
    // Distance from the segment start to the first puff.
    let first = spacing - this.carry
    let step = spacing
    if (n > cap) {
      // A long frame: spread the puffs we can afford over the whole segment.
      n = cap
      step = len / n
      first = step
      this.carry = 0
    } else {
      this.carry = total - n * spacing
    }
    const ox = x - dx, oy = y - dy, oz = z - dz
    for (let k = 0; k < n; k++) {
      const s = (first + k * step) / len
      this.out[k * 3] = ox + dx * s
      this.out[k * 3 + 1] = oy + dy * s
      this.out[k * 3 + 2] = oz + dz * s
    }
    return n
  }

  /** Forget the path, so the next `step` does not join across a gap. */
  reset(): void {
    this.has = false
    this.carry = 0
  }
}

const rnd = (a: number, b: number): number => a + Math.random() * (b - a)

/**
 * Rocket-motor smoke: a dense white trail with a short flaming tail at the
 * nozzle. `nx..nz` is the nozzle's world position; `vx..vz` the missile's
 * world velocity (m/s). Call every frame the motor burns; `reset` the emitter
 * at burnout.
 */
export function layMissileSmoke(
  f: TrailFields, em: PathEmitter,
  nx: number, ny: number, nz: number,
  vx: number, vy: number, vz: number,
  intensity = 1,
): void {
  if (f.frozen || intensity <= 0) return
  // Burning tail: rides with the missile for a moment, so it streaks.
  f.fire.pushTransient(nx, ny, nz, 1.6, 1.0, 0.85, 0.55, 0.9 * intensity)
  const n = em.step(nx, ny, nz, 2.8)
  for (let k = 0; k < n; k++) {
    const x = em.out[k * 3]!, y = em.out[k * 3 + 1]!, z = em.out[k * 3 + 2]!
    const shade = rnd(0.84, 0.95)
    f.smoke.spawn({
      x, y, z,
      vx: rnd(-1.5, 1.5), vy: rnd(-1.5, 1.5), vz: rnd(-1.5, 1.5),
      life: rnd(7, 10),
      fadeIn: 0.06,
      // Wide enough from the start that the puffs merge into one trail.
      size0: 3.0,
      size1: rnd(9, 13),
      r: shade, g: shade, b: shade * 0.99,
      alpha: 0.5 * intensity,
      drag: 0.8,
      rise: 0.3,
    })
    f.fire.spawn({
      x, y, z,
      // A little of the missile's own speed, so the flame draws out behind it.
      vx: vx * 0.6, vy: vy * 0.6, vz: vz * 0.6,
      life: rnd(0.06, 0.12),
      size0: 1.3,
      size1: 0.5,
      r: 1.0, g: rnd(0.55, 0.75), b: 0.25,
      alpha: 0.75 * intensity,
      drag: 6,
    })
  }
}

/**
 * The motor lighting: a flash, and a ball of smoke blown back out of the nozzle
 * that the air stops almost at once. `d*` is the missile's nose direction.
 */
export function layIgnitionBurst(
  f: TrailFields, x: number, y: number, z: number,
  vx: number, vy: number, vz: number, dx: number, dy: number, dz: number,
): void {
  if (f.frozen) return
  for (let k = 0; k < 18; k++) {
    const back = rnd(5, 45), shade = rnd(0.8, 0.95)
    f.smoke.spawn({
      x, y, z,
      vx: vx * 0.7 - dx * back + rnd(-7, 7), vy: vy * 0.7 - dy * back + rnd(-7, 7), vz: vz * 0.7 - dz * back + rnd(-7, 7),
      life: rnd(1.2, 2.6), fadeIn: 0.03, size0: 0.6, size1: rnd(4, 7),
      r: shade, g: shade, b: shade, alpha: 0.5, drag: 5, rise: 0.3,
    })
  }
  for (let k = 0; k < 10; k++) {
    const back = rnd(4, 22)
    f.fire.spawn({
      x, y, z,
      vx: vx - dx * back + rnd(-3, 3), vy: vy - dy * back + rnd(-3, 3), vz: vz - dz * back + rnd(-3, 3),
      life: rnd(0.08, 0.2), size0: rnd(1.4, 2.4), size1: 0.5,
      r: 1, g: rnd(0.6, 0.85), b: 0.4, alpha: 0.9, drag: 1,
    })
  }
}

/** Engine contrail puffs from one nozzle. `strength` 0..1 fades the trail in with altitude. */
export function layContrail(f: TrailFields, em: PathEmitter, x: number, y: number, z: number, strength: number): void {
  if (f.frozen) return
  const n = em.step(x, y, z, 5)
  for (let k = 0; k < n; k++) {
    f.contrail.spawn({
      x: em.out[k * 3]!, y: em.out[k * 3 + 1]!, z: em.out[k * 3 + 2]!,
      vx: rnd(-0.6, 0.6), vy: rnd(-0.6, 0.6), vz: rnd(-0.6, 0.6),
      life: rnd(14, 17),
      // Condensation forms a few tens of metres behind the nozzle.
      fadeIn: 0.3,
      size0: 3,
      size1: rnd(14, 20),
      r: 0.95, g: 0.97, b: 1.0,
      alpha: 0.4 * strength,
      drag: 0.5,
      rise: -0.1,
    })
  }
}

/**
 * Dumped fuel: a fine, pale mist streaming from a dump outlet that spreads and
 * evaporates over a few seconds behind the jet.
 */
export function layFuelDump(f: TrailFields, em: PathEmitter, x: number, y: number, z: number): void {
  if (f.frozen) return
  const n = em.step(x, y, z, 1.2)
  for (let k = 0; k < n; k++) {
    const shade = rnd(0.86, 0.94)
    f.smoke.spawn({
      x: em.out[k * 3]!, y: em.out[k * 3 + 1]!, z: em.out[k * 3 + 2]!,
      vx: rnd(-0.8, 0.8), vy: rnd(-1.2, 0.2), vz: rnd(-0.8, 0.8),
      life: rnd(3.5, 5),
      fadeIn: 0.05,
      size0: 0.6,
      size1: rnd(6, 9),
      r: shade, g: shade, b: shade * 0.97,
      alpha: 0.28,
      drag: 1.2,
      rise: -0.4,
    })
  }
}

/** Gun gas: thin grey wisps left where the gun fired. */
export function layGunSmoke(f: TrailFields, em: PathEmitter, x: number, y: number, z: number): void {
  if (f.frozen) return
  const n = em.step(x, y, z, 0.9)
  for (let k = 0; k < n; k++) {
    const shade = rnd(0.72, 0.85)
    f.smoke.spawn({
      x: em.out[k * 3]!, y: em.out[k * 3 + 1]!, z: em.out[k * 3 + 2]!,
      vx: rnd(-0.4, 0.4), vy: rnd(0, 0.6), vz: rnd(-0.4, 0.4),
      life: rnd(0.4, 0.8),
      fadeIn: 0.05,
      size0: 0.7,
      size1: rnd(1.8, 2.6),
      r: shade, g: shade, b: shade,
      alpha: 0.07,
      drag: 1.5,
    })
  }
}

/** Wingtip vortex streamer: thin white threads that vanish within a second. */
export function layWingtipVapor(f: TrailFields, em: PathEmitter, x: number, y: number, z: number, strength: number): void {
  if (f.frozen) return
  // Puffs overlap (spacing under their size) so the vortex reads as one thread.
  const n = em.step(x, y, z, 0.6)
  for (let k = 0; k < n; k++) {
    f.smoke.spawn({
      x: em.out[k * 3]!, y: em.out[k * 3 + 1]!, z: em.out[k * 3 + 2]!,
      vx: 0, vy: 0, vz: 0,
      life: rnd(0.3, 0.45) * (0.6 + 0.6 * strength),
      fadeIn: 0.02,
      size0: 0.7,
      size1: 1.5,
      r: 0.97, g: 0.98, b: 1.0,
      alpha: 0.35 * strength,
      drag: 2,
    })
  }
}

/**
 * Smoke from a damaged or burning engine. `level` 0..1 sets density;
 * `burning` makes it black with flames at the nozzle.
 */
export function layDamageSmoke(
  f: TrailFields, em: PathEmitter,
  x: number, y: number, z: number,
  vx: number, vy: number, vz: number,
  level: number, burning: boolean,
): void {
  if (f.frozen || level <= 0) return
  if (burning) {
    f.fire.pushTransient(x, y, z, 3.2, 1.0, 0.6, 0.2, 0.9)
  }
  const n = em.step(x, y, z, burning ? 2.5 : 4)
  for (let k = 0; k < n; k++) {
    const px = em.out[k * 3]!, py = em.out[k * 3 + 1]!, pz = em.out[k * 3 + 2]!
    const shade = burning ? rnd(0.08, 0.16) : rnd(0.32, 0.45)
    f.smoke.spawn({
      x: px, y: py, z: pz,
      vx: rnd(-1, 1), vy: rnd(-1, 1), vz: rnd(-1, 1),
      life: burning ? rnd(8, 12) : rnd(5, 8),
      fadeIn: 0.1,
      size0: burning ? 2.2 : 1.4,
      size1: burning ? rnd(16, 24) : rnd(9, 14),
      r: shade, g: shade, b: shade,
      alpha: (burning ? 0.7 : 0.25 + 0.3 * level),
      drag: 0.7,
      rise: burning ? 1.2 : 0.6,
    })
    if (burning) {
      f.fire.spawn({
        x: px, y: py, z: pz,
        // Mostly carried along with the jet, so the flames trail close behind it.
        vx: vx * 0.75 + rnd(-2, 2), vy: vy * 0.75 + rnd(-2, 2), vz: vz * 0.75 + rnd(-2, 2),
        life: rnd(0.2, 0.45),
        size0: rnd(2.5, 3.5),
        size1: 0.8,
        r: 1.0, g: rnd(0.4, 0.6), b: 0.12,
        alpha: 0.85,
        drag: 4,
      })
    }
  }
}

/**
 * A puff that rides along with the aircraft for a fraction of a second, for
 * condensation that clings to the airframe (wing-surface fog, vapour cone).
 */
export function spawnRidingVapor(
  f: TrailFields,
  x: number, y: number, z: number,
  vx: number, vy: number, vz: number,
  life: number, size0: number, size1: number, alpha: number,
): void {
  if (f.frozen) return
  f.smoke.spawn({
    x, y, z, vx, vy, vz,
    life,
    fadeIn: life * 0.25,
    size0, size1,
    r: 0.97, g: 0.98, b: 1.0,
    alpha,
  })
}

/**
 * The smoke cloud a warhead leaves where it detonates: a dark, ragged burst
 * that billows out fast, stalls on drag, then hangs and drifts for ~20 s.
 * Laid into the shared smoke field, so it outlives the missile.
 */
export function layDetonationCloud(f: TrailFields, x: number, y: number, z: number): void {
  if (f.frozen) return
  // Dense, dark core.
  for (let k = 0; k < 26; k++) {
    const shade = rnd(0.12, 0.26)
    const sp = rnd(8, 26)
    const th = Math.random() * Math.PI * 2
    const ph = Math.acos(rnd(-1, 1))
    f.smoke.spawn({
      x: x + rnd(-2, 2), y: y + rnd(-2, 2), z: z + rnd(-2, 2),
      vx: sp * Math.sin(ph) * Math.cos(th),
      vy: sp * Math.cos(ph),
      vz: sp * Math.sin(ph) * Math.sin(th),
      life: rnd(16, 24),
      fadeIn: 0.08,
      size0: rnd(8, 12),
      size1: rnd(38, 52),
      r: shade, g: shade * 0.97, b: shade * 0.94,
      alpha: 0.75,
      drag: 1.6,
      rise: 0.25,
    })
  }
  // Lighter grey outer wisps, thrown further, so the edge is ragged.
  for (let k = 0; k < 14; k++) {
    const shade = rnd(0.4, 0.55)
    const sp = rnd(22, 45)
    const th = Math.random() * Math.PI * 2
    const ph = Math.acos(rnd(-1, 1))
    f.smoke.spawn({
      x, y, z,
      vx: sp * Math.sin(ph) * Math.cos(th),
      vy: sp * Math.cos(ph),
      vz: sp * Math.sin(ph) * Math.sin(th),
      life: rnd(10, 16),
      fadeIn: 0.15,
      size0: 4,
      size1: rnd(24, 34),
      r: shade, g: shade, b: shade,
      alpha: 0.4,
      drag: 2.2,
      rise: 0.15,
    })
  }
}
