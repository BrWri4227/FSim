import * as THREE from 'three'
import { clamp } from '../utils/MathUtils'
import { getTerrainHeightAtNED } from '../scene/Terrain'

/**
 * What the camera watches once the pilot is out of the jet:
 * - `'seat'`: follow the ejection seat down, starting from wherever the view
 *   was (in the cockpit that is the pilot's own eye, so it pulls out of the jet);
 * - `'wreck'`: a fixed spot (where the jet came apart), slowly pulling back.
 */
export type EjectionCameraStyle = 'seat' | 'wreck'

/** How fast the view eases toward its orbit position (1/s). */
const EASE_RATE = 1.4
/** Never put the camera below the terrain. */
const MIN_GROUND_CLEARANCE_M = 1.5

export class EjectionCamera {
  private active = false
  private style: EjectionCameraStyle = 'seat'
  private azimuth = 0
  private elevation = 0.25
  private distance = 14
  private ageSec = 0
  private readonly lastFocus = new THREE.Vector3()
  private readonly pos = new THREE.Vector3()
  private isDragging = false
  private lastMouse = { x: 0, y: 0 }

  constructor() {
    window.addEventListener('mousedown', this.onMouseDown)
    window.addEventListener('mousemove', this.onMouseMove)
    window.addEventListener('mouseup', this.onMouseUp)
    window.addEventListener('wheel', this.onWheel, { passive: true })
  }

  /** Start from the camera's current pose, looking the way it was looking. */
  begin(camera: THREE.PerspectiveCamera, focus: THREE.Vector3, style: EjectionCameraStyle): void {
    this.active = true
    this.style = style
    this.ageSec = 0
    this.pos.copy(camera.position)
    this.lastFocus.copy(focus)
    // Sit behind where the view was facing, so the jet flies on out of frame.
    const fwd = new THREE.Vector3()
    camera.getWorldDirection(fwd)
    this.azimuth = Math.atan2(-fwd.x, -fwd.z)
    this.elevation = style === 'seat' ? 0.25 : 0.4
    this.distance = style === 'seat' ? 14 : 30
  }

  end(): void {
    this.active = false
    this.isDragging = false
  }

  update(camera: THREE.PerspectiveCamera, focus: THREE.Vector3, dt: number): void {
    this.ageSec += dt
    // Carry the camera with the focus, so a fast seat (or a cut) never leaves it behind.
    this.pos.add(new THREE.Vector3().subVectors(focus, this.lastFocus))
    this.lastFocus.copy(focus)

    const dist = this.style === 'wreck' ? this.distance + Math.min(30, this.ageSec * 6) : this.distance
    const ce = Math.cos(this.elevation)
    const desired = new THREE.Vector3(
      Math.sin(this.azimuth) * ce,
      Math.sin(this.elevation),
      Math.cos(this.azimuth) * ce,
    ).multiplyScalar(dist).add(focus)
    this.pos.lerp(desired, 1 - Math.exp(-dt * EASE_RATE))

    const ground = getTerrainHeightAtNED([-this.pos.z, this.pos.x, -this.pos.y]) + MIN_GROUND_CLEARANCE_M
    if (this.pos.y < ground) this.pos.y = ground

    camera.position.copy(this.pos)
    camera.up.set(0, 1, 0)
    camera.lookAt(focus)
    camera.near = 0.3
    camera.fov = 60
    camera.updateProjectionMatrix()
  }

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button === 2 && this.active) { this.isDragging = true; this.lastMouse = { x: e.clientX, y: e.clientY } }
  }
  private onMouseMove = (e: MouseEvent): void => {
    if (!this.isDragging) return
    this.azimuth -= (e.clientX - this.lastMouse.x) * 0.006
    this.elevation = clamp(this.elevation + (e.clientY - this.lastMouse.y) * 0.006, -0.3, 1.3)
    this.lastMouse = { x: e.clientX, y: e.clientY }
  }
  private onMouseUp = (e: MouseEvent): void => { if (e.button === 2) this.isDragging = false }
  private onWheel = (e: WheelEvent): void => {
    if (this.active) this.distance = clamp(this.distance + e.deltaY * 0.03, 5, 120)
  }

  dispose(): void {
    window.removeEventListener('mousedown', this.onMouseDown)
    window.removeEventListener('mousemove', this.onMouseMove)
    window.removeEventListener('mouseup', this.onMouseUp)
    window.removeEventListener('wheel', this.onWheel)
  }
}
