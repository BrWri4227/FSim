import * as THREE from 'three'
import { getTrailFields, type TrailFields } from './TrailSmoke'
import type { Vec3 } from '../types/common'

/**
 * Burning wrecks of destroyed ground units (GRND-03).
 *
 * When a ground unit dies it stops being an entity (no targeting, no hit
 * checks, no mission count) but its model stays where it died: charred,
 * slumped a little, burning hard for a while and then smouldering under a
 * thin column of smoke for the rest of the sortie. The column is what a pilot
 * (and later the JTAC's BDA) uses to see what has already been hit.
 *
 * Particles go into the shared trail fields. Positions are three.js world
 * space (x = east, y = up, z = south).
 */

const rnd = (a: number, b: number): number => a + Math.random() * (b - a)

/** Hard burn after the kill (s). */
export const WRECK_BURN_SEC = 45
/** Smoke puffs per second while it smoulders, per metre of vehicle length. */
const SMOULDER_RATE_PER_M = 0.25
const CHAR = new THREE.Color(0x1c1a17)

export interface GroundWreck {
  readonly entityId: string
  readonly displayName: string
  readonly positionNED: Vec3
  readonly mesh: THREE.Group
  readonly sizeM: number
  ageSec: number
  fireOwed: number
  smokeOwed: number
}

export class GroundWrecks {
  private readonly wrecks: GroundWreck[] = []
  private readonly trails: TrailFields

  constructor(private readonly scene: THREE.Scene) {
    this.trails = getTrailFields(scene)
  }

  /**
   * Take over a destroyed unit's model. The model's materials are its own
   * (GroundTargetModels builds them per unit), so charring them touches no
   * other unit.
   */
  add(entityId: string, displayName: string, positionNED: Vec3, mesh: THREE.Group, sizeM: number): GroundWreck {
    mesh.traverse(o => {
      const m = (o as THREE.Mesh).material
      const mats = Array.isArray(m) ? m : m ? [m] : []
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial
        if (std.color) std.color.lerp(CHAR, 0.8)
        if ('roughness' in std) std.roughness = 1
        if ('metalness' in std) std.metalness = 0
      }
    })
    // Slumped on a broken suspension, a little off its heading.
    mesh.rotation.x += rnd(-0.05, 0.05)
    mesh.rotation.z += rnd(-0.07, 0.07)
    mesh.rotation.y += rnd(-0.15, 0.15)
    mesh.position.y -= 0.2
    if (mesh.parent !== this.scene) this.scene.add(mesh)
    const w: GroundWreck = {
      entityId, displayName,
      positionNED: [positionNED[0], positionNED[1], positionNED[2]],
      mesh, sizeM: Math.max(2, sizeM),
      ageSec: 0, fireOwed: 0, smokeOwed: 0,
    }
    this.wrecks.push(w)
    return w
  }

  getWrecks(): readonly GroundWreck[] {
    return this.wrecks
  }

  update(dt: number): void {
    if (dt <= 0) return
    const f = this.trails
    for (const w of this.wrecks) {
      w.ageSec += dt
      if (f.frozen) continue
      const x = w.positionNED[1]
      const y = -w.positionNED[2]
      const z = -w.positionNED[0]
      const s = Math.min(3, w.sizeM / 6)
      const burning = w.ageSec < WRECK_BURN_SEC
      if (burning) {
        const k = 1 - w.ageSec / WRECK_BURN_SEC
        w.fireOwed += dt * 18 * s * Math.max(0.25, k)
        while (w.fireOwed >= 1) {
          w.fireOwed -= 1
          f.fire.spawn({
            x: x + rnd(-1.5, 1.5) * s, y: y + rnd(0.5, 2) * s, z: z + rnd(-1.5, 1.5) * s,
            vx: rnd(-0.5, 0.5), vy: rnd(2, 5), vz: rnd(-0.5, 0.5),
            life: rnd(0.5, 1.1), fadeIn: 0.05,
            size0: rnd(2, 4) * s, size1: rnd(0.8, 1.6) * s,
            r: 1, g: rnd(0.35, 0.55), b: 0.08, alpha: 0.75,
            drag: 1, rise: 3,
          })
        }
      }
      // Heavy black smoke while it burns, then a thin grey column that never stops.
      const rate = burning ? 5 * s : SMOULDER_RATE_PER_M * w.sizeM
      w.smokeOwed += dt * rate
      while (w.smokeOwed >= 1) {
        w.smokeOwed -= 1
        const shade = burning ? rnd(0.05, 0.12) : rnd(0.22, 0.32)
        f.smoke.spawn({
          x: x + rnd(-1, 1) * s, y: y + rnd(1, 3) * s, z: z + rnd(-1, 1) * s,
          vx: rnd(-0.6, 0.6), vy: rnd(5, 9), vz: rnd(-0.6, 0.6),
          life: rnd(16, 24), fadeIn: 0.5,
          size0: rnd(3, 5) * s, size1: rnd(30, 50) * s,
          r: shade, g: shade * 0.97, b: shade * 0.93, alpha: burning ? 0.7 : 0.45,
          drag: 0.15, rise: 2,
        })
      }
    }
  }

  dispose(): void {
    for (const w of this.wrecks) {
      this.scene.remove(w.mesh)
      w.mesh.traverse(o => {
        if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose()
        const m = (o as THREE.Mesh).material
        if (Array.isArray(m)) m.forEach(mat => mat.dispose())
        else if (m) m.dispose()
      })
    }
    this.wrecks.length = 0
  }
}
