import * as THREE from 'three'
import type { FlareContact } from '../types/ir'
import { FLARE_BURN_SEC, FLARE_PEAK_HEAT_KW } from '../avionics/CMDS'
import { ParticleField } from './ParticleField'

/** World spacing between smoke puffs along a flare's path, metres. */
const SMOKE_SPACING_M = 1.6
/** Most smoke puffs one flare may lay in one frame (caps a long frame). */
const MAX_PUFFS_PER_FLARE_FRAME = 14
/** Sparks shed per second by a fully burning flare. */
const SPARKS_PER_SEC = 40
/** The first moments of the burn flash brighter than the steady flame. */
const IGNITION_FLASH_SEC = 0.35
/** Longest a burning flare goes without a puff, even when nearly still. */
const MAX_PUFF_GAP_SEC = 0.08

/**
 * Decoy flare visuals: a flickering white-hot core, a wide orange glow, falling
 * sparks and a thick white smoke trail that hangs in the air after the flare
 * burns out.
 *
 * The flares themselves are simulated by {@link ../avionics/CMDS}; this only
 * draws them. Smoke and sparks are free particles in the world, so they stay
 * where they were shed while the flare decelerates and drops away.
 */
export class FlareEffect {
  private readonly smoke: ParticleField
  private readonly glow: ParticleField
  /** Where each flare was last frame, to lay continuous smoke between frames. */
  private lastPos = new WeakMap<FlareContact, THREE.Vector3>()
  private lastPuffTime = new WeakMap<FlareContact, number>()
  private sparkDebt = new WeakMap<FlareContact, number>()
  private timeSec = 0

  constructor(scene: THREE.Scene) {
    this.smoke = new ParticleField(scene, 6000, 0, { additive: false, falloff: 1.2 })
    // Transients: a core and a halo per flare.
    this.glow = new ParticleField(scene, 2500, 400, { additive: true, falloff: 3.0, minPixels: 3 })
  }

  update(flares: readonly FlareContact[], dt: number): void {
    this.timeSec += dt
    for (let i = 0; i < flares.length; i++) {
      const f = flares[i]!
      const heat = Math.max(0, Math.min(1, f.heatSignatureKW / FLARE_PEAK_HEAT_KW))
      if (heat <= 0.01) continue
      const p = f.positionNED
      // NED → Three (x = east, y = up, z = south).
      const x = p[1], y = -p[2], z = -p[0]

      // Burning core: magnesium burns white, cooling to yellow-orange.
      const flicker = 0.8 + 0.2 * Math.sin(this.timeSec * 47 + i * 2.3) + 0.15 * Math.random()
      const flash = 1 + 0.6 * Math.max(0, 1 - f.ageSec / IGNITION_FLASH_SEC)
      const coreSize = (1.6 + 1.6 * heat) * flicker * flash
      this.glow.pushTransient(x, y, z, coreSize, 1.0, 0.92 + 0.08 * heat, 0.65 + 0.3 * heat, 1.0)
      this.glow.pushTransient(x, y, z, (4 + 8 * heat) * (0.9 + 0.1 * flicker) * flash, 1.0, 0.45, 0.12, 0.3 * heat)

      if (dt <= 0) continue
      this.laySmoke(f, x, y, z, heat)
      this.shedSparks(f, x, y, z, heat, dt)
    }
    this.smoke.update(dt, this.timeSec)
    this.glow.update(dt, this.timeSec)
  }

  private laySmoke(f: FlareContact, x: number, y: number, z: number, heat: number): void {
    // `lastPos` is where the previous puff went, so a slow flare still lays
    // smoke once it has covered the spacing (or after MAX_PUFF_GAP_SEC).
    const prev = this.lastPos.get(f)
    let fromX = x, fromY = y, fromZ = z
    if (prev) { fromX = prev.x; fromY = prev.y; fromZ = prev.z }
    const dx = x - fromX, dy = y - fromY, dz = z - fromZ
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
    const lastT = this.lastPuffTime.get(f) ?? -Infinity
    let puffs = Math.min(MAX_PUFFS_PER_FLARE_FRAME, Math.floor(len / SMOKE_SPACING_M))
    if (puffs === 0 && (!prev || this.timeSec - lastT >= MAX_PUFF_GAP_SEC)) puffs = 1
    if (puffs === 0) return
    if (prev) prev.set(x, y, z)
    else this.lastPos.set(f, new THREE.Vector3(x, y, z))
    this.lastPuffTime.set(f, this.timeSec)

    // Smoke is densest early in the burn and thins as the pellet runs out.
    const burnT = Math.min(1, f.ageSec / (f.burnSec ?? FLARE_BURN_SEC))
    for (let k = 0; k < puffs; k++) {
      const s = puffs === 1 ? 1 : (k + 1) / puffs
      const shade = 0.82 + 0.12 * Math.random()
      this.smoke.spawn({
        x: fromX + dx * s + (Math.random() - 0.5) * 0.6,
        y: fromY + dy * s + (Math.random() - 0.5) * 0.6,
        z: fromZ + dz * s + (Math.random() - 0.5) * 0.6,
        vx: (Math.random() - 0.5) * 1.2,
        vy: (Math.random() - 0.5) * 1.2,
        vz: (Math.random() - 0.5) * 1.2,
        life: 3.5 + Math.random() * 2.5,
        size0: 1.4 + 0.8 * heat,
        size1: 9 + Math.random() * 5,
        r: shade, g: shade, b: shade * 0.98,
        alpha: 0.5 * (1 - 0.6 * burnT),
        drag: 0.6,
        rise: 0.25,
      })
    }
  }

  private shedSparks(f: FlareContact, x: number, y: number, z: number, heat: number, dt: number): void {
    let debt = (this.sparkDebt.get(f) ?? 0) + SPARKS_PER_SEC * heat * dt
    const v = f.velocityNED
    while (debt >= 1) {
      debt -= 1
      this.glow.spawn({
        x, y, z,
        // Carry a little of the flare's motion, scatter, and fall away.
        vx: v[1] * 0.3 + (Math.random() - 0.5) * 9,
        vy: -v[2] * 0.3 + (Math.random() - 0.3) * 6,
        vz: -v[0] * 0.3 + (Math.random() - 0.5) * 9,
        life: 0.35 + Math.random() * 0.5,
        size0: 0.5,
        size1: 0.15,
        r: 1.0, g: 0.6 + 0.3 * Math.random(), b: 0.2,
        alpha: 0.9 * heat,
        drag: 1.5,
        rise: -9.8,
      })
    }
    this.sparkDebt.set(f, debt)
  }

  dispose(): void {
    this.smoke.dispose()
    this.glow.dispose()
  }
}
