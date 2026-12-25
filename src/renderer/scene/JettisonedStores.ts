import * as THREE from 'three'
import { cloneUnclipped } from './ClonedMaterial'
import { getTerrainHeightAtNED } from './Terrain'
import type { PoseVisitor } from './DrawPoses'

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
  /** Tumble rate about `axis` (rad/s). */
  rate: number
  /** Drag factor k in a = -k·|v|·v (1/m). */
  dragK: number
  age: number
  /** Materials were copied for this body and are disposed with it. */
  owned?: boolean
  /** Called where the body hits the ground (not when it simply times out). */
  onImpact?: (posWorld: THREE.Vector3, velWorld: THREE.Vector3) => void
}

/**
 * A light, broad piece of structure (a wing, a fin) sheds speed far faster
 * than a store: ~70 m/s terminal speed, so it falls away behind the jet.
 */
const DEBRIS_DRAG_K = 0.002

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
    this.bodies.push({ mesh, vel, axis: rightWorld.clone().normalize(), rate: TUMBLE_RATE, dragK: DRAG_K, age: 0 })
  }

  /**
   * Break a piece of structure off the airframe (a wing or a fin): a copy of
   * `source` is placed at its current world transform and sent tumbling on
   * the jet's velocity plus `kickWorld`, while the original is hidden by the
   * caller. Materials are copied, so the debris neither inherits later damage
   * tint nor the cockpit-view clipping planes of the jet it came off.
   */
  releaseDebris(
    source: THREE.Object3D,
    posWorld: THREE.Vector3, quatWorld: THREE.Quaternion, scaleWorld: THREE.Vector3,
    velWorld: THREE.Vector3, kickWorld: THREE.Vector3,
    tumbleAxisWorld: THREE.Vector3, tumbleRate: number,
    dragK = DEBRIS_DRAG_K,
    onImpact?: (posWorld: THREE.Vector3, velWorld: THREE.Vector3) => void,
  ): void {
    const mesh = source.clone(true)
    mesh.position.copy(posWorld)
    mesh.quaternion.copy(quatWorld)
    mesh.scale.copy(scaleWorld)
    mesh.visible = true
    // Children keep their visibility: stores already fired and parts already
    // lost stay gone on the copy.
    mesh.traverse(o => {
      o.layers.set(0)
      // Structure only: no engine flame, glow sprites or lights come along.
      if (o instanceof THREE.Light || o instanceof THREE.Sprite || o instanceof THREE.Points || o instanceof THREE.Line) {
        o.visible = false
        return
      }
      if (o instanceof THREE.Mesh) {
        const first = Array.isArray(o.material) ? o.material[0] : o.material
        if (!(first instanceof THREE.MeshStandardMaterial)) { o.visible = false; return }
        const copy = (m: THREE.Material): THREE.Material => {
          const c = cloneUnclipped(m)
          if (c instanceof THREE.MeshStandardMaterial) c.emissive.setRGB(0.05, 0.02, 0)
          return c
        }
        o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material)
      }
    })
    this.scene.add(mesh)
    const vel = velWorld.clone().add(kickWorld)
    this.bodies.push({ mesh, vel, axis: tumbleAxisWorld.clone().normalize(), rate: tumbleRate, dragK, age: 0, owned: true, onImpact })
  }

  get count(): number { return this.bodies.length }

  visitMovers(v: PoseVisitor): void {
    for (const b of this.bodies) v.object(b.mesh, b.vel)
  }

  /** Hand every falling body to `other` (same scene), e.g. when the jet that dropped them is removed. */
  transferTo(other: JettisonedStores): void {
    if (other === this) return
    other.bodies.push(...this.bodies)
    this.bodies.length = 0
  }

  update(dt: number): void {
    if (dt <= 0) return
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i]!
      b.age += dt
      const speed = b.vel.length()
      b.vel.multiplyScalar(Math.max(0, 1 - b.dragK * speed * dt))
      b.vel.y -= GRAVITY * dt
      b.mesh.position.addScaledVector(b.vel, dt)
      // Pitch nose-down about the jet's lateral axis as the store falls away.
      _q.setFromAxisAngle(b.axis, -b.rate * dt)
      b.mesh.quaternion.premultiply(_q)

      const ground = getTerrainHeightAtNED([-b.mesh.position.z, b.mesh.position.x, 0])
      if (b.mesh.position.y <= ground || b.age > MAX_LIFE_SEC) {
        if (b.mesh.position.y <= ground) b.onImpact?.(b.mesh.position.clone(), b.vel.clone())
        this.removeBody(i)
      }
    }
  }

  private removeBody(i: number): void {
    const b = this.bodies[i]!
    this.scene.remove(b.mesh)
    if (b.owned) disposeMaterials(b.mesh)
    this.bodies.splice(i, 1)
  }

  dispose(): void {
    for (let i = this.bodies.length - 1; i >= 0; i--) this.removeBody(i)
  }
}

/** Debris owns its copied materials (geometry stays shared with the airframe). */
function disposeMaterials(root: THREE.Object3D): void {
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    for (const m of mats) m.dispose()
  })
}
