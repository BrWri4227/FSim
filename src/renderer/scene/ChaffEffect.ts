import type * as THREE from 'three'
import { CHAFF_LIFE_SEC, type ChaffCloud } from '../avionics/CMDS'
import { ParticleField } from './ParticleField'

/** Foil dipoles shown per chaff bundle. */
const GLINTS_PER_BUNDLE = 140
/** Smoke-like puffs of fine dipoles and packing per bundle. */
const PUFFS_PER_BUNDLE = 9
/** A cloud older than this when first seen has been on screen already. */
const MAX_BLOOM_AGE_SEC = 1.0
/**
 * Clouds re-sent by a network snapshot arrive as new objects. One within this
 * distance of a cloud bloomed with the same birth time is the same bundle.
 */
const DUPLICATE_RADIUS_M = 80
const DUPLICATE_BIRTH_SEC = 0.15

/** Matches advanceChaff's velocity loss, so the dipoles travel with the cloud. */
const CLOUD_DRAG = 0.9
/** advanceChaff's settling, as a Three.js (y-up) acceleration. */
const CLOUD_SETTLE = -2.0

/**
 * Chaff bundle visuals: a cut bundle bursts into a cloud of foil dipoles that
 * glint as they tumble in the sun, inside a faint grey bloom that spreads and
 * thins over the cloud's life.
 *
 * Each bundle blooms once, when it first appears; from then on the dipoles are
 * free particles carried with the same drag and settling as the simulated
 * {@link ChaffCloud}, so the picture and the radar return stay together.
 */
export class ChaffEffect {
  private readonly glints: ParticleField
  private readonly haze: ParticleField
  private seen = new WeakSet<ChaffCloud>()
  /** Recently bloomed bundles: birth time and position, Three.js frame. */
  private recent: { birth: number; x: number; y: number; z: number }[] = []
  private timeSec = 0

  constructor(scene: THREE.Scene) {
    this.haze = new ParticleField(scene, 1500, 0, { additive: false, falloff: 1.0 })
    this.glints = new ParticleField(scene, 12000, 0, { additive: true, falloff: 2.5, minPixels: 1.5 })
  }

  update(clouds: readonly ChaffCloud[], dt: number): void {
    this.timeSec += dt
    for (const c of clouds) {
      if (this.seen.has(c)) continue
      this.seen.add(c)
      if (c.ageSec > MAX_BLOOM_AGE_SEC) continue
      this.bloom(c)
    }
    const cutoff = this.timeSec - CHAFF_LIFE_SEC
    while (this.recent.length > 0 && this.recent[0]!.birth < cutoff) this.recent.shift()
    this.haze.update(dt, this.timeSec)
    this.glints.update(dt, this.timeSec)
  }

  private bloom(c: ChaffCloud): void {
    const p = c.positionNED, v = c.velocityNED
    // NED → Three (x = east, y = up, z = south).
    const x = p[1], y = -p[2], z = -p[0]
    const vx = v[1], vy = -v[2], vz = -v[0]
    const birth = this.timeSec - c.ageSec
    for (const r of this.recent) {
      if (Math.abs(r.birth - birth) > DUPLICATE_BIRTH_SEC) continue
      const dx = r.x - x, dy = r.y - y, dz = r.z - z
      if (dx * dx + dy * dy + dz * dz < DUPLICATE_RADIUS_M * DUPLICATE_RADIUS_M) return
    }
    this.recent.push({ birth, x, y, z })

    // Whatever of the life is left, so a late bloom does not outlive the cloud.
    const lifeLeft = Math.max(0.5, CHAFF_LIFE_SEC - c.ageSec)

    for (let i = 0; i < GLINTS_PER_BUNDLE; i++) {
      // Uniform direction, biased to a burst (cube-root keeps it filled in).
      const u = Math.random() * 2 - 1
      const th = Math.random() * Math.PI * 2
      const s = Math.sqrt(1 - u * u)
      const speed = 3 + 11 * Math.cbrt(Math.random())
      const silver = 0.75 + 0.25 * Math.random()
      this.glints.spawn({
        x, y, z,
        vx: vx + s * Math.cos(th) * speed,
        vy: vy + u * speed * 0.7,
        vz: vz + s * Math.sin(th) * speed,
        life: lifeLeft * (0.55 + 0.45 * Math.random()),
        size0: 0.45,
        size1: 0.3,
        r: silver, g: silver, b: Math.min(1, silver + 0.08),
        alpha: 0.95,
        drag: CLOUD_DRAG,
        rise: CLOUD_SETTLE - Math.random() * 0.8,
        twinkle: 1,
      })
    }

    for (let i = 0; i < PUFFS_PER_BUNDLE; i++) {
      const u = Math.random() * 2 - 1
      const th = Math.random() * Math.PI * 2
      const s = Math.sqrt(1 - u * u)
      const speed = 2 + 5 * Math.random()
      const shade = 0.7 + 0.1 * Math.random()
      this.haze.spawn({
        x, y, z,
        vx: vx + s * Math.cos(th) * speed,
        vy: vy + u * speed * 0.6,
        vz: vz + s * Math.sin(th) * speed,
        life: lifeLeft * (0.6 + 0.4 * Math.random()),
        size0: 2,
        size1: 16 + 6 * Math.random(),
        r: shade, g: shade * 1.02, b: shade * 1.06,
        alpha: 0.22,
        drag: CLOUD_DRAG,
        rise: CLOUD_SETTLE,
      })
    }
  }

  dispose(): void {
    this.glints.dispose()
    this.haze.dispose()
  }
}
