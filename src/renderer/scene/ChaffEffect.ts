import type * as THREE from 'three'
import { CHAFF_DRAG_PER_M, CHAFF_DRAG_PER_SEC, CHAFF_LIFE_SEC, CHAFF_SINK_MPS, type ChaffCloud } from '../avionics/CMDS'
import { ParticleField, type ParticleSpawn } from './ParticleField'

/** Solid foil flakes per bundle: the body of the cloud, visible against sky. */
const FLECKS_PER_BUNDLE = 380
/** Sun-glints per bundle: the sparkle on top of the flakes. */
const GLINTS_PER_BUNDLE = 100
/** Faint wisps of fine dipoles and packing per bundle: the flakes are the show. */
const PUFFS_PER_BUNDLE = 6
/**
 * How long the cloud stays on screen. Longer than the radar return
 * ({@link CHAFF_LIFE_SEC}): real dipoles hang in the air well after the
 * bundle has stopped decoying a seeker, and a lingering cloud reads better.
 */
const VISUAL_LIFE_SEC = 16
/** Fraction of each particle's life shown at full opacity before fading. */
const FLECK_HOLD = 0.5
const GLINT_HOLD = 0.4
const HAZE_HOLD = 0.4
/** A cloud older than this when first seen has been on screen already. */
const MAX_BLOOM_AGE_SEC = 1.0
/**
 * Clouds re-sent by a network snapshot arrive as new objects. One within this
 * distance of a cloud bloomed with the same birth time is the same bundle.
 */
const DUPLICATE_RADIUS_M = 80
const DUPLICATE_BIRTH_SEC = 0.15

/**
 * Flake-to-flake difference in drag, as a fraction of the cloud's own. Draggier
 * flakes stop sooner, which draws the puff out along the flight path a little.
 */
const DRAG_SPREAD = 0.3
/** How fast the stopped flakes wander apart, m/s: the puff slowly opens into a cloud. */
const SPREAD_MPS = 1.8
/** Flake-to-flake difference in sink rate, m/s. */
const SINK_SPREAD_MPS = 0.7

/** Motion shared by every layer: advanceChaff's drag and sink, plus this flake's own drift. */
function flutter(spreadMps: number): Pick<ParticleSpawn, 'drag' | 'dragPerM' | 'driftX' | 'driftY' | 'driftZ'> {
  const [dx, dy, dz] = burstDir(0.6)
  const s = spreadMps * Math.cbrt(Math.random())
  return {
    drag: CHAFF_DRAG_PER_SEC,
    dragPerM: CHAFF_DRAG_PER_M * (1 + (Math.random() * 2 - 1) * DRAG_SPREAD),
    driftX: dx * s,
    driftY: dy * s - CHAFF_SINK_MPS + (Math.random() - 0.5) * SINK_SPREAD_MPS,
    driftZ: dz * s,
  }
}

/** A direction uniformly on the unit sphere, flattened a little vertically. */
function burstDir(flatten: number): [number, number, number] {
  const u = Math.random() * 2 - 1
  const th = Math.random() * Math.PI * 2
  const s = Math.sqrt(1 - u * u)
  return [s * Math.cos(th), u * flatten, s * Math.sin(th)]
}

/** How strongly flakes are thrown aft of the jet and down out of the dispenser. */
const AFT_BIAS = 0.9
const DOWN_BIAS = 0.55

/**
 * A spray direction: a random scatter pushed aft (against `back`, the unit
 * direction of travel) and down, so the flakes fan out behind and below the
 * jet in a cone instead of a ball.
 */
function sprayDir(fx: number, fy: number, fz: number): [number, number, number] {
  const [rx, ry, rz] = burstDir(1)
  const dx = rx - fx * AFT_BIAS
  const dy = ry - fy * AFT_BIAS - DOWN_BIAS
  const dz = rz - fz * AFT_BIAS
  const n = Math.hypot(dx, dy, dz) || 1
  return [dx / n, dy / n, dz / n]
}

/**
 * Chaff bundle visuals: a cut bundle bursts into a tight puff of bright white
 * foil that stops behind the jet, then slowly opens into a glittering cloud and
 * hangs in the air long after the jet has gone.
 *
 * Three layers, all on the shared {@link ParticleField}:
 * - flecks: small solid grey-white flakes (normal blending), so the cloud
 *   still reads against a bright sky where additive light would wash out;
 * - glints: additive sparkles that twinkle as the dipoles tumble;
 * - haze: a few faint wisps of fine dipoles; the flakes carry the look.
 *
 * Each bundle blooms once, when it first appears; from then on the particles
 * are free, carried with the same drag and sink as the simulated
 * {@link ChaffCloud}, so the picture and the radar return stay together.
 */
export class ChaffEffect {
  private readonly flecks: ParticleField
  private readonly glints: ParticleField
  private readonly haze: ParticleField
  private seen = new WeakSet<ChaffCloud>()
  /** Recently bloomed bundles: birth time and position, Three.js frame. */
  private recent: { birth: number; x: number; y: number; z: number }[] = []
  private timeSec = 0

  constructor(scene: THREE.Scene) {
    this.haze = new ParticleField(scene, 5000, 0, { additive: false, falloff: 1.0 })
    this.flecks = new ParticleField(scene, 40000, 0, { additive: false, falloff: 3.0, minPixels: 1.5 })
    this.glints = new ParticleField(scene, 20000, 0, { additive: true, falloff: 2.5, minPixels: 2.0 })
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
    this.flecks.update(dt, this.timeSec)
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

    // Whatever of the visual life is left, so a late bloom ends on time.
    const lifeLeft = Math.max(0.5, VISUAL_LIFE_SEC - c.ageSec)
    // Direction of travel; a cloud with no motion just bursts downward.
    const vmag = Math.hypot(vx, vy, vz)
    const fx = vmag > 1 ? vx / vmag : 0, fy = vmag > 1 ? vy / vmag : 0, fz = vmag > 1 ? vz / vmag : 0

    for (let i = 0; i < FLECKS_PER_BUNDLE; i++) {
      const [dx, dy, dz] = sprayDir(fx, fy, fz)
      // Cube-root keeps the spray filled in rather than a hollow shell.
      const speed = 5 + 20 * Math.cbrt(Math.random())
      // Bright white foil, a few flakes edge-on to the sun and a little greyer.
      const shade = Math.random() < 0.15 ? 0.62 + 0.15 * Math.random() : 0.88 + 0.12 * Math.random()
      this.flecks.spawn({
        x, y, z,
        vx: vx + dx * speed,
        vy: vy + dy * speed,
        vz: vz + dz * speed,
        life: lifeLeft * (0.65 + 0.35 * Math.random()),
        size0: 0.6,
        size1: 0.45,
        r: shade, g: shade, b: Math.min(1, shade * 1.03),
        alpha: 0.95,
        ...flutter(SPREAD_MPS),
        fadeIn: 0.05,
        hold: FLECK_HOLD,
      })
    }

    for (let i = 0; i < GLINTS_PER_BUNDLE; i++) {
      const [dx, dy, dz] = sprayDir(fx, fy, fz)
      const speed = 5 + 18 * Math.cbrt(Math.random())
      const silver = 0.8 + 0.2 * Math.random()
      this.glints.spawn({
        x, y, z,
        vx: vx + dx * speed,
        vy: vy + dy * speed,
        vz: vz + dz * speed,
        life: lifeLeft * (0.55 + 0.45 * Math.random()),
        size0: 0.6,
        size1: 0.45,
        r: silver, g: silver, b: Math.min(1, silver + 0.08),
        alpha: 1.0,
        ...flutter(SPREAD_MPS),
        twinkle: 1,
        fadeIn: 0.05,
        hold: GLINT_HOLD,
      })
    }

    for (let i = 0; i < PUFFS_PER_BUNDLE; i++) {
      const [dx, dy, dz] = sprayDir(fx, fy, fz)
      const speed = 2 + 8 * Math.random()
      // Same near-white as flare smoke, so the two countermeasures match.
      const shade = 0.86 + 0.1 * Math.random()
      this.haze.spawn({
        x, y, z,
        vx: vx + dx * speed,
        vy: vy + dy * speed,
        vz: vz + dz * speed,
        life: lifeLeft * (0.7 + 0.3 * Math.random()),
        size0: 2,
        size1: 18 + 8 * Math.random(),
        r: shade, g: shade, b: shade * 1.02,
        alpha: 0.16,
        ...flutter(SPREAD_MPS * 0.5),
        fadeIn: 0.15,
        hold: HAZE_HOLD,
      })
    }
  }

  dispose(): void {
    this.flecks.dispose()
    this.glints.dispose()
    this.haze.dispose()
  }
}
