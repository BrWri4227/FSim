import * as THREE from 'three'
import { getTerrainHeightAtNED } from './Terrain'
import { drawnPosition, type PoseVisitor } from './DrawPoses'
import { getTrailFields, layDamageSmoke, PathEmitter, type TrailFields } from './TrailSmoke'
import { playExplosionAudio } from './ExplosionEffect'

/**
 * An aircraft blowing up: far bigger than a warhead detonation. A white-hot
 * flash, a fuel fireball that rolls upward and darkens into a black cloud,
 * a couple of secondary blasts, sparks, and burning pieces flung out on smoke
 * trails. On the ground it also leaves a shockwave, a dust ring, a scorch
 * mark and a burning wreck under a tall smoke column; in the air the fireball
 * carries on with the jet's momentum.
 *
 * Particles go into the shared trail fields, so the smoke outlives the effect.
 * One manager per scene, stepped once per fixed tick with
 * {@link stepAircraftExplosions}.
 *
 * Positions are in Three.js world space (x = east, y = up, z = south).
 */

const G = 9.81
const rnd = (a: number, b: number): number => a + Math.random() * (b - a)

/** How long a ground wreck burns, and how long its smoke keeps rising. */
const WRECK_FIRE_SEC = 28
/** Burning pieces flung out of the blast. */
const DEBRIS_COUNT = 12
/** Burning pieces trail fire and smoke for this long, then just fall. */
const DEBRIS_BURN_SEC = 2.5
const DEBRIS_DRAG_K = 0.004
const DEBRIS_MAX_LIFE_SEC = 30
/** Pieces lying on the ground smoulder for this long, then go. */
const DEBRIS_SMOULDER_SEC = 10
const SHOCK_SEC = 0.45
/** A scorch mark is left for the rest of the sortie. */
const SCORCH_RADIUS_M = 16

export interface AircraftExplosionOptions {
  /** World velocity of the aircraft as it blew up (m/s). */
  velocity?: THREE.Vector3
  /** Hit the ground (crash) rather than blew up in the air. */
  onGround?: boolean
  /** Overall size, 1 = a fighter with fuel on board. */
  scale?: number
}

interface Secondary { at: number; offset: THREE.Vector3; scale: number }

interface Debris {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  spin: THREE.Vector3
  burning: boolean
  trail: PathEmitter
  age: number
  /** Seconds since it came to rest; null while flying. */
  restSec: number | null
}

interface Blast {
  pos: THREE.Vector3
  vel: THREE.Vector3
  onGround: boolean
  scale: number
  age: number
  secondaries: Secondary[]
  debris: Debris[]
  shock: THREE.Mesh | null
  scorch: THREE.Mesh | null
  /** Fraction of a smoke-column puff owed, carried between ticks. */
  smokeOwed: number
  fireOwed: number
}

const _v = new THREE.Vector3()

function groundYAt(x: number, z: number): number {
  return getTerrainHeightAtNED([-z, x, 0])
}

export class AircraftExplosions {
  private readonly blasts: Blast[] = []
  /** Scorch marks of finished blasts, kept until the scene goes. */
  private readonly scorches: THREE.Mesh[] = []
  private readonly trails: TrailFields
  private readonly debrisGeos: THREE.BufferGeometry[]
  private readonly debrisMats: THREE.MeshStandardMaterial[]
  private readonly shockGeo = new THREE.SphereGeometry(1, 20, 12)
  private readonly scorchGeo = new THREE.CircleGeometry(1, 28)
  private readonly scorchMat = new THREE.MeshBasicMaterial({
    color: 0x0d0b09, transparent: true, opacity: 0.72, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  })

  constructor(private readonly scene: THREE.Scene) {
    this.trails = getTrailFields(scene)
    // Torn skin, spars and engine parts: irregular, dark and scorched.
    this.debrisGeos = [
      new THREE.BoxGeometry(1.6, 0.12, 0.9),
      new THREE.BoxGeometry(0.5, 0.5, 1.4),
      new THREE.BoxGeometry(2.2, 0.08, 0.5),
      new THREE.TetrahedronGeometry(0.7),
      new THREE.CylinderGeometry(0.35, 0.45, 1.2, 8),
    ]
    this.debrisMats = [
      new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.8, metalness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: 0x4a4c4e, roughness: 0.7, metalness: 0.5 }),
      new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: 0.95, metalness: 0.1, emissive: 0x3a1000 }),
    ]
  }

  /** One mesh per material a blast can put in the scene, for shader warm-up. */
  warmupMeshes(): THREE.Object3D[] {
    return [
      ...this.debrisMats.map(m => new THREE.Mesh(this.debrisGeos[0], m)),
      new THREE.Mesh(this.scorchGeo, this.scorchMat),
    ]
  }

  get activeCount(): number { return this.blasts.length }

  spawn(at: THREE.Vector3, opts: AircraftExplosionOptions = {}): void {
    const scale = opts.scale ?? 1
    const onGround = opts.onGround ?? false
    // Ground impact: the airframe stops dead; in the air it keeps going.
    const vel = onGround ? new THREE.Vector3() : (opts.velocity?.clone() ?? new THREE.Vector3())
    const pos = at.clone()
    if (onGround) pos.y = Math.max(pos.y, groundYAt(pos.x, pos.z) + 1)

    const secondaries: Secondary[] = []
    const n = 2 + Math.floor(Math.random() * 3)
    for (let i = 0; i < n; i++) {
      secondaries.push({
        at: rnd(0.12, 0.9),
        offset: new THREE.Vector3(rnd(-1, 1), rnd(0.1, 0.8), rnd(-1, 1)).normalize().multiplyScalar(rnd(5, 12) * scale),
        scale: rnd(0.4, 0.65) * scale,
      })
    }
    secondaries.sort((a, b) => a.at - b.at)

    const blast: Blast = {
      pos, vel, onGround, scale, age: 0, secondaries, debris: [],
      shock: null, scorch: null, smokeOwed: 0, fireOwed: 0,
    }
    this.blasts.push(blast)

    playExplosionAudio(pos)
    this.fireball(pos, vel, scale, true)
    this.flingDebris(blast)
    if (onGround) {
      this.dustRing(pos, scale)
      this.fuelSplash(pos, scale)
      blast.scorch = this.makeScorch(pos, scale)
    } else {
      blast.shock = this.makeShock(pos)
    }
  }

  /** The fuel fireball, its flash, and the black cloud it turns into. */
  private fireball(p: THREE.Vector3, vel: THREE.Vector3, scale: number, primary: boolean): void {
    const f = this.trails
    if (f.frozen) return
    const carry = 0.45
    if (primary) {
      // Flash: a brief white-hot bloom far bigger than the fireball.
      f.fire.spawn({
        x: p.x, y: p.y, z: p.z, vx: vel.x * carry, vy: vel.y * carry, vz: vel.z * carry,
        life: 0.2, fadeIn: 0.01, size0: 70 * scale, size1: 110 * scale,
        r: 1, g: 0.85, b: 0.55, alpha: 0.85, drag: 3,
      })
    }
    const fireN = Math.round((primary ? 110 : 35) * scale)
    for (let k = 0; k < fireN; k++) {
      const dir = _v.set(rnd(-1, 1), rnd(-0.6, 1), rnd(-1, 1)).normalize()
      const sp = rnd(8, primary ? 42 : 24) * scale
      // Hotter at the core: white-yellow inside, deep orange at the edge.
      const heat = Math.random()
      f.fire.spawn({
        x: p.x + dir.x * rnd(0, 6) * scale, y: p.y + dir.y * rnd(0, 6) * scale, z: p.z + dir.z * rnd(0, 6) * scale,
        vx: dir.x * sp + vel.x * carry, vy: dir.y * sp + vel.y * carry, vz: dir.z * sp + vel.z * carry,
        life: rnd(0.9, primary ? 2.6 : 1.6),
        fadeIn: 0.03,
        size0: rnd(10, 18) * scale,
        size1: rnd(40, primary ? 70 : 40) * scale,
        r: 1, g: 0.22 + heat * 0.38, b: 0.02 + heat * 0.12,
        alpha: 0.5 + heat * 0.15,
        drag: 2,
        // Hot gas climbs: the fireball rolls up into a mushroom.
        rise: 8,
        hold: 0.25,
      })
    }
    // Sparks and burning fragments arcing out under gravity.
    const sparkN = Math.round((primary ? 70 : 20) * scale)
    for (let k = 0; k < sparkN; k++) {
      const dir = _v.set(rnd(-1, 1), rnd(-0.3, 1), rnd(-1, 1)).normalize()
      const sp = rnd(25, 85) * scale
      f.fire.spawn({
        x: p.x, y: p.y, z: p.z,
        vx: dir.x * sp + vel.x * carry, vy: dir.y * sp + vel.y * carry, vz: dir.z * sp + vel.z * carry,
        life: rnd(0.6, 1.8), fadeIn: 0.01,
        size0: rnd(1.2, 2.4), size1: 0.5,
        r: 1, g: rnd(0.6, 0.85), b: 0.3, alpha: 1,
        drag: 0.8, rise: -G,
      })
    }
    // Black, oily smoke: swells as the flames die, then hangs and drifts.
    const smokeN = Math.round((primary ? 70 : 20) * scale)
    for (let k = 0; k < smokeN; k++) {
      const dir = _v.set(rnd(-1, 1), rnd(-0.4, 1), rnd(-1, 1)).normalize()
      const sp = rnd(5, primary ? 28 : 14) * scale
      const shade = rnd(0.05, 0.16)
      f.smoke.spawn({
        x: p.x + dir.x * rnd(0, 8) * scale, y: p.y + dir.y * rnd(0, 8) * scale, z: p.z + dir.z * rnd(0, 8) * scale,
        vx: dir.x * sp + vel.x * carry * 0.7, vy: dir.y * sp + vel.y * carry * 0.7, vz: dir.z * sp + vel.z * carry * 0.7,
        life: rnd(25, 40),
        // Comes through as the flames burn out.
        fadeIn: rnd(0.6, 1.4),
        size0: rnd(12, 20) * scale,
        size1: rnd(80, 120) * scale,
        r: shade, g: shade * 0.93, b: shade * 0.86,
        alpha: 0.85,
        drag: 1.2,
        rise: 5,
        hold: 0.15,
      })
    }
  }

  /** Dirt and debris thrown out flat along the ground. */
  private dustRing(p: THREE.Vector3, scale: number): void {
    const f = this.trails
    if (f.frozen) return
    const n = Math.round(40 * scale)
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd(-0.1, 0.1)
      const sp = rnd(18, 45) * scale
      const shade = rnd(0.35, 0.5)
      f.smoke.spawn({
        x: p.x, y: p.y, z: p.z,
        vx: Math.cos(a) * sp, vy: rnd(1, 6), vz: Math.sin(a) * sp,
        life: rnd(5, 9), fadeIn: 0.05,
        size0: rnd(3, 5) * scale, size1: rnd(18, 28) * scale,
        r: shade, g: shade * 0.88, b: shade * 0.7, alpha: 0.6,
        drag: 2.2, rise: 0.3,
      })
    }
  }

  /** Burning fuel thrown out low across the ground. */
  private fuelSplash(p: THREE.Vector3, scale: number): void {
    const f = this.trails
    if (f.frozen) return
    const n = Math.round(45 * scale)
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2
      const sp = rnd(10, 38) * scale
      f.fire.spawn({
        x: p.x, y: p.y + rnd(0, 2), z: p.z,
        vx: Math.cos(a) * sp, vy: rnd(1, 6), vz: Math.sin(a) * sp,
        life: rnd(1, 2.2), fadeIn: 0.03,
        size0: rnd(8, 14) * scale, size1: rnd(18, 30) * scale,
        r: 1, g: rnd(0.25, 0.5), b: 0.04, alpha: 0.6,
        drag: 2.5, rise: 3, hold: 0.2,
      })
    }
  }

  private makeShock(p: THREE.Vector3): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfff1d6, transparent: true, opacity: 0.07,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(this.shockGeo, mat)
    mesh.name = 'ExplosionShock'
    mesh.position.copy(p)
    mesh.scale.setScalar(2)
    mesh.frustumCulled = false
    this.scene.add(mesh)
    return mesh
  }

  private makeScorch(p: THREE.Vector3, scale: number): THREE.Mesh {
    const mesh = new THREE.Mesh(this.scorchGeo, this.scorchMat)
    mesh.name = 'ExplosionScorch'
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(p.x, groundYAt(p.x, p.z) + 0.25, p.z)
    mesh.scale.setScalar(SCORCH_RADIUS_M * scale)
    mesh.renderOrder = 1
    this.scene.add(mesh)
    return mesh
  }

  private flingDebris(b: Blast): void {
    const n = Math.round(DEBRIS_COUNT * b.scale)
    for (let i = 0; i < n; i++) {
      const geo = this.debrisGeos[i % this.debrisGeos.length]!
      const mat = this.debrisMats[i % this.debrisMats.length]!
      const mesh = new THREE.Mesh(geo, mat)
      mesh.name = 'ExplosionDebris'
      const s = rnd(0.5, 1.4) * b.scale
      mesh.scale.set(s, s, s)
      mesh.position.copy(b.pos)
      mesh.rotation.set(rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28))
      mesh.castShadow = true
      this.scene.add(mesh)
      const dir = new THREE.Vector3(rnd(-1, 1), b.onGround ? rnd(0.3, 1.2) : rnd(-0.6, 1), rnd(-1, 1)).normalize()
      const vel = dir.multiplyScalar(rnd(15, 55) * b.scale).addScaledVector(b.vel, rnd(0.5, 0.85))
      b.debris.push({
        mesh, vel,
        spin: new THREE.Vector3(rnd(-6, 6), rnd(-6, 6), rnd(-6, 6)),
        burning: i % 2 === 0,
        trail: new PathEmitter(),
        age: 0,
        restSec: null,
      })
    }
  }

  update(dt: number): void {
    if (dt <= 0) return
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i]!
      const prevAge = b.age
      b.age += dt
      // The centre of an airborne blast keeps some of the jet's momentum, then falls.
      if (!b.onGround) {
        b.vel.multiplyScalar(Math.max(0, 1 - 1.2 * dt))
        b.pos.addScaledVector(b.vel, dt)
      }

      for (const s of b.secondaries) {
        if (prevAge < s.at && b.age >= s.at) {
          this.fireball(_v.copy(b.pos).add(s.offset).clone(), b.vel, s.scale, false)
        }
      }

      this.updateShock(b)
      if (b.onGround) this.burnWreck(b, dt)
      this.updateDebris(b, dt)

      const fireDone = !b.onGround || b.age > WRECK_FIRE_SEC
      if (fireDone && b.debris.length === 0 && b.shock === null && b.age > 2) {
        // The scorch stays; everything else is gone.
        this.blasts.splice(i, 1)
        if (b.scorch) this.scorches.push(b.scorch)
      }
    }
  }

  visitMovers(v: PoseVisitor): void {
    for (const b of this.blasts) {
      if (b.shock) v.object(b.shock)
      for (const d of b.debris) v.object(d.mesh, d.vel)
    }
  }

  /** Flame and smoke behind the falling pieces, from where each is drawn. Call once per rendered frame. */
  layTrails(): void {
    for (const b of this.blasts) {
      for (const d of b.debris) {
        if (!d.burning || d.restSec !== null || d.age >= DEBRIS_BURN_SEC) continue
        const p = drawnPosition(d.mesh, _v)
        layDamageSmoke(this.trails, d.trail, p.x, p.y, p.z, d.vel.x, d.vel.y, d.vel.z, 1, true)
      }
    }
  }

  private updateShock(b: Blast): void {
    const shock = b.shock
    if (!shock) return
    const t = b.age / SHOCK_SEC
    if (t >= 1) {
      this.scene.remove(shock)
      ;(shock.material as THREE.Material).dispose()
      b.shock = null
      return
    }
    shock.position.copy(b.pos)
    // Fast at first, slowing as it expands.
    shock.scale.setScalar(2 + 90 * b.scale * (1 - (1 - t) * (1 - t)))
    ;(shock.material as THREE.MeshBasicMaterial).opacity = 0.07 * (1 - t) * (1 - t)
  }

  /** Flames licking off the wreck, and the black column above it. */
  private burnWreck(b: Blast, dt: number): void {
    const f = this.trails
    if (f.frozen || b.age > WRECK_FIRE_SEC) return
    // Fierce at first, dying down over the burn.
    const k = 1 - b.age / WRECK_FIRE_SEC
    const intensity = Math.max(0.15, k * k) * b.scale
    b.fireOwed += dt * 45 * intensity
    while (b.fireOwed >= 1) {
      b.fireOwed -= 1
      f.fire.spawn({
        x: b.pos.x + rnd(-8, 8) * b.scale, y: b.pos.y + rnd(-0.5, 1), z: b.pos.z + rnd(-8, 8) * b.scale,
        vx: rnd(-1, 1), vy: rnd(4, 10), vz: rnd(-1, 1),
        life: rnd(0.6, 1.3), fadeIn: 0.05,
        size0: rnd(5, 10) * b.scale, size1: rnd(2, 4),
        r: 1, g: rnd(0.3, 0.55), b: 0.06, alpha: 0.7,
        drag: 1, rise: 4,
      })
    }
    b.smokeOwed += dt * 12 * Math.max(0.3, k)
    while (b.smokeOwed >= 1) {
      b.smokeOwed -= 1
      const shade = rnd(0.06, 0.14)
      f.smoke.spawn({
        x: b.pos.x + rnd(-3, 3) * b.scale, y: b.pos.y + rnd(1, 4), z: b.pos.z + rnd(-3, 3) * b.scale,
        vx: rnd(-1, 1), vy: rnd(8, 14), vz: rnd(-1, 1),
        life: rnd(20, 32), fadeIn: 0.4,
        size0: rnd(7, 11) * b.scale, size1: rnd(55, 85) * b.scale,
        r: shade, g: shade * 0.95, b: shade * 0.9, alpha: 0.75,
        drag: 0.15, rise: 2.5,
      })
    }
  }

  private updateDebris(b: Blast, dt: number): void {
    for (let i = b.debris.length - 1; i >= 0; i--) {
      const d = b.debris[i]!
      d.age += dt
      const p = d.mesh.position
      if (d.restSec === null) {
        const speed = d.vel.length()
        d.vel.multiplyScalar(Math.max(0, 1 - DEBRIS_DRAG_K * speed * dt))
        d.vel.y -= G * dt
        p.addScaledVector(d.vel, dt)
        d.mesh.rotation.x += d.spin.x * dt
        d.mesh.rotation.y += d.spin.y * dt
        d.mesh.rotation.z += d.spin.z * dt
        const ground = groundYAt(p.x, p.z) + 0.2
        if (p.y <= ground) {
          p.y = ground
          d.restSec = 0
          d.vel.set(0, 0, 0)
        }
      } else {
        d.restSec += dt
        // A thin wisp off the pieces lying in the field.
        if (d.burning && !this.trails.frozen && Math.random() < dt * 2.5) {
          const shade = rnd(0.12, 0.2)
          this.trails.smoke.spawn({
            x: p.x, y: p.y + 0.5, z: p.z, vx: rnd(-0.5, 0.5), vy: rnd(1.5, 3), vz: rnd(-0.5, 0.5),
            life: rnd(5, 8), size0: 0.8, size1: rnd(6, 9),
            r: shade, g: shade, b: shade, alpha: 0.5, drag: 0.4, rise: 0.6,
          })
        }
      }
      if ((d.restSec !== null && d.restSec > DEBRIS_SMOULDER_SEC) || d.age > DEBRIS_MAX_LIFE_SEC) {
        this.scene.remove(d.mesh)
        b.debris.splice(i, 1)
      }
    }
  }

  dispose(): void {
    for (const b of this.blasts) {
      for (const d of b.debris) this.scene.remove(d.mesh)
      if (b.shock) {
        this.scene.remove(b.shock)
        ;(b.shock.material as THREE.Material).dispose()
      }
      if (b.scorch) this.scene.remove(b.scorch)
    }
    for (const s of this.scorches) this.scene.remove(s)
    this.blasts.length = 0
    this.scorches.length = 0
    for (const g of this.debrisGeos) g.dispose()
    for (const m of this.debrisMats) m.dispose()
    this.shockGeo.dispose()
    this.scorchGeo.dispose()
    this.scorchMat.dispose()
  }
}

const byScene = new WeakMap<THREE.Scene, AircraftExplosions>()

/** The scene's aircraft-explosion manager, created on first use. */
export function getAircraftExplosions(scene: THREE.Scene): AircraftExplosions {
  let m = byScene.get(scene)
  if (!m) {
    m = new AircraftExplosions(scene)
    byScene.set(scene, m)
  }
  return m
}

/** Advance the scene's aircraft explosions. Call exactly once per fixed tick. */
export function stepAircraftExplosions(scene: THREE.Scene, dt: number): void {
  byScene.get(scene)?.update(dt)
}

/** The scene's explosions, if there have been any. */
export function peekAircraftExplosions(scene: THREE.Scene): AircraftExplosions | undefined {
  return byScene.get(scene)
}

export function disposeAircraftExplosions(scene: THREE.Scene): void {
  byScene.get(scene)?.dispose()
  byScene.delete(scene)
}
