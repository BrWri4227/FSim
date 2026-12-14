import * as THREE from 'three'
import { getTerrainHeightAtNED } from './Terrain'

/**
 * Stores thrown off an aircraft by emergency jettison: inert bodies that leave
 * the rack with the jet's velocity plus the ejector kick, then fall under
 * gravity and quadratic drag until they hit the ground. Purely visual — a
 * jettisoned store is unarmed and never counts as a weapon release.
 *
 * Positions are in Three.js world space (x = east, y = up, z = south).
 */

const GRAVITY = 9.81
/** Ejector-cartridge separation speed away from the rack (m/s, body-down). */
export const EJECTOR_KICK_MS = 4
/**
 * Drag factor k in a = -k·|v|·v (1/m). A dense store (tank, bomb) has a high
 * ballistic coefficient, so it carries the jet's speed for a while and drops
 * away rather than stopping dead in the air. 0.0002 gives a ~220 m/s terminal
 * speed: ~6 m behind the jet after 1 s from 250 m/s, vs ~50 m (and ~300 m after
 * 3 s) at the old 0.002, which made stores streak backward out of frame.
 */
const DRAG_K = 0.0002
/** Nose-down tumble picked up leaving the rack (rad/s). */
const TUMBLE_RATE = 0.6
/** Bodies that never find the ground (out over the map edge) are dropped after this. */
const MAX_LIFE_SEC = 60

interface FallingStore {
  mesh: THREE.Object3D
  vel: THREE.Vector3
  /** Tumble axis (world), fixed at release. */
  axis: THREE.Vector3
  age: number
}

const _q = new THREE.Quaternion()

export class JettisonedStores {
  private readonly bodies: FallingStore[] = []

  constructor(private readonly scene: THREE.Scene) {}

  /**
   * Release one store. `source` is the mesh as it hung on the rack; a copy is
   * placed at `posWorld` / `quatWorld` so the original can simply be hidden.
   * (The transform is passed in rather than read from the scene graph because
   * the player's own external mesh is not moved while it is hidden in cockpit
   * view.) `velWorld` is the aircraft's velocity; `downWorld` and `rightWorld`
   * its body-down and body-right axes.
   */
  release(
    source: THREE.Object3D,
    posWorld: THREE.Vector3, quatWorld: THREE.Quaternion,
    velWorld: THREE.Vector3, downWorld: THREE.Vector3, rightWorld: THREE.Vector3,
  ): void {
    const mesh = source.clone(true)
    mesh.position.copy(posWorld)
    mesh.quaternion.copy(quatWorld)
    mesh.visible = true
    mesh.traverse(o => { o.layers.set(0) })
    this.scene.add(mesh)
    const vel = velWorld.clone().addScaledVector(downWorld, EJECTOR_KICK_MS)
    this.bodies.push({ mesh, vel, axis: rightWorld.clone().normalize(), age: 0 })
  }

  get count(): number { return this.bodies.length }

  update(dt: number): void {
    if (dt <= 0) return
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i]!
      b.age += dt
      const speed = b.vel.length()
      b.vel.multiplyScalar(Math.max(0, 1 - DRAG_K * speed * dt))
      b.vel.y -= GRAVITY * dt
      b.mesh.position.addScaledVector(b.vel, dt)
      // Pitch nose-down about the jet's lateral axis as the store falls away.
      _q.setFromAxisAngle(b.axis, -TUMBLE_RATE * dt)
      b.mesh.quaternion.premultiply(_q)

      const ground = getTerrainHeightAtNED([-b.mesh.position.z, b.mesh.position.x, 0])
      if (b.mesh.position.y <= ground || b.age > MAX_LIFE_SEC) {
        this.scene.remove(b.mesh)
        this.bodies.splice(i, 1)
      }
    }
  }

  dispose(): void {
    for (const b of this.bodies) this.scene.remove(b.mesh)
    this.bodies.length = 0
  }
}
