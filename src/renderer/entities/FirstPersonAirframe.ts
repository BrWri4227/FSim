import * as THREE from 'three'

/**
 * The cockpit tub as a box around the pilot's eye, in the cockpit body frame
 * (right = +X, up = +Y, forward = −Z, origin at the eye). Matches the
 * DetailedCockpit defaults (1.3 m wide tub, eye 1.55 m above the floor) with a
 * little margin so no fuselage skin shows through the side walls.
 */
const TUB = {
  halfWidth: 0.79,
  below: 1.75,
  above: 2.5,
  ahead: 1.8,
  behind: 1.08,
}

/**
 * Lets the player's own exterior model be drawn in first person: wings,
 * nose, spine, stores and the afterburner when looking back.
 *
 * The exterior hull is a closed skin, so from the eye its top surface would
 * cover the cockpit interior. Every exterior material gets the same six
 * clipping planes with `clipIntersection`, which cuts away exactly the box the
 * cockpit tub occupies; the interior model fills that hole. The exterior
 * canopy is hidden, since the interior draws its own frame, and so are the
 * pilot, seat and head-up display: we are the pilot, and not every type's eye
 * point sits where its seat is drawn.
 *
 * The planes stay assigned in the external view and are just parked so that
 * nothing is clipped: changing the plane count recompiles shaders, which
 * would hitch the camera toggle.
 */
export class FirstPersonAirframe {
  private readonly planes = Array.from({ length: 6 }, () => new THREE.Plane())
  private readonly localPlanes: THREE.Plane[]
  private readonly hidden: THREE.Object3D[] = []
  private readonly matrix = new THREE.Matrix4()
  private readonly one = new THREE.Vector3(1, 1, 1)
  private active = false

  /**
   * @param mesh the aircraft's exterior group
   * @param eyeBodyNED pilot eye point in NED body axes [fwd, right, down]
   * @param skip objects whose subtree should not be clipped (store meshes)
   */
  constructor(mesh: THREE.Object3D, eyeBodyNED: readonly [number, number, number], skip: (o: THREE.Object3D) => boolean) {
    const [ex, ey, ez] = eyeBodyNED
    const eye = new THREE.Vector3(ey, -ez, -ex)
    // Normals point out of the box: inside, every plane reports a negative
    // distance, and with clipIntersection only that region is cut.
    const face = (n: [number, number, number], d: number): THREE.Plane => {
      const normal = new THREE.Vector3(...n)
      return new THREE.Plane(normal, -(normal.dot(eye) + d))
    }
    this.localPlanes = [
      face([1, 0, 0], TUB.halfWidth),
      face([-1, 0, 0], TUB.halfWidth),
      face([0, 1, 0], TUB.above),
      face([0, -1, 0], TUB.below),
      face([0, 0, -1], TUB.ahead),
      face([0, 0, 1], TUB.behind),
    ]
    this.park()

    const visit = (obj: THREE.Object3D): void => {
      if (skip(obj)) return
      if (obj.name === 'Canopy' || obj.name === 'CockpitOccupant' || obj.name === 'FlightDeckShell') this.hidden.push(obj)
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const m of mats) {
          if (!(m instanceof THREE.MeshStandardMaterial)) continue
          m.clippingPlanes = this.planes
          m.clipIntersection = true
        }
      }
      for (const child of obj.children) visit(child)
    }
    visit(mesh)
  }

  setActive(active: boolean): void {
    if (active === this.active) return
    this.active = active
    for (const c of this.hidden) c.visible = !active
    if (!active) this.park()
  }

  isActive(): boolean { return this.active }

  /** Move the cut box with the aircraft. `quat` is the body attitude (no mesh bias). */
  update(position: THREE.Vector3, quat: THREE.Quaternion): void {
    if (!this.active) return
    this.matrix.compose(position, quat, this.one)
    for (let i = 0; i < 6; i++) this.planes[i]!.copy(this.localPlanes[i]!).applyMatrix4(this.matrix)
  }

  /** Planes no point is behind, so the clipped region is empty. */
  private park(): void {
    for (const p of this.planes) p.set(new THREE.Vector3(1, 0, 0), 1e12)
  }
}
