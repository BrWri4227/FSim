import * as THREE from 'three'
import type { AirframeBuilder } from '../core/AirframeKit'

/** Material names shared with scripts/blender/bake_f16.py. */
export function createDetailMaterials(): Record<string, THREE.MeshStandardMaterial> {
  const std = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide })
  return {
    tub: std(0x1c1f21, 0.9),
    seat: std(0x2a2d2c, 0.85),
    suit: std(0x4c5340, 0.95),
    harness: std(0x2b2f28, 0.9),
    helmet: std(0x8b9092, 0.5),
    visor: std(0x0a0c10, 0.08, 0.3),
    strap: std(0xb08b2a, 0.8),
    /** The baked pilot: colour and shading come from its own maps. */
    pilot: std(0xffffff, 0.8),
  }
}

/**
 * Pilot, seat and cockpit deck seen through the canopy from outside. The hull is
 * a closed skin up to y ≈ 0.6 here, so everything sits on top of it. In first
 * person the cockpit cut-out (FirstPersonAirframe) removes the whole group.
 */
export function addSimplePilot(b: AirframeBuilder, m: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group()
  g.name = 'ExteriorPilot'
  b.root.add(g)
  const deck = b.hull('PilotDeck', [
    { z: -5.05, y: 0.42, w: 0.3, top: 0.13, bot: 0.02 },
    { z: -4.3, y: 0.42, w: 0.41, top: 0.165, bot: 0.02 },
    { z: -3.5, y: 0.43, w: 0.42, top: 0.18, bot: 0.02 },
    { z: -2.65, y: 0.45, w: 0.36, top: 0.19, bot: 0.02 },
  ], { mat: m.tub!, radial: 20, sub: 2 })
  g.add(deck)
  b.box('PilotCoaming', [0.56, 0.14, 0.34], [0, 0.66, -4.35], m.tub, [0.12, 0, 0], g)
  b.box('PilotSeat', [0.42, 0.5, 0.12], [0, 0.78, -3.0], m.seat, [0.25, 0, 0], g)
  b.box('PilotHeadrest', [0.24, 0.18, 0.1], [0, 1.0, -2.98], m.seat, [0.25, 0, 0], g)
  b.sphere('PilotTorso', 0.2, [0, 0.68, -3.22], m.suit!, [1.05, 0.9, 0.7], g)
  for (const s of [-1, 1]) b.rod(`PilotArm${s}`, [s * 0.2, 0.74, -3.22], [s * 0.26, 0.6, -3.62], 0.055, m.suit!, g)
  b.sphere('PilotHelmet', 0.14, [0, 0.94, -3.24], m.helmet!, [0.95, 1, 1.05], g)
  b.sphere('PilotVisor', 0.115, [0, 0.95, -3.285], m.visor!, [0.98, 0.75, 1.02], g)
  return g
}
