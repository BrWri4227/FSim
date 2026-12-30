import { preferences } from '../input/PilotPreferences'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import * as THREE from 'three'
import type { ViewedState } from './ViewedJet'
import type { AircraftSpec } from '../types/aircraft'
import { nedToThree, quatRotateVec } from '../utils/MathUtils'
import { ChaseFrame } from './ChaseFrame'
import { clamp } from '../utils/MathUtils'

/** Wider than any fighter in the roster: from here up the camera stands back in proportion. */
const BIG_SPAN_M = 18

/** How much further back than for a fighter to stand to see all of an aircraft. */
export function viewScale(spec?: Partial<Pick<AircraftSpec, 'mass'>>): number {
  return Math.max(1, (spec?.mass?.wingspanM ?? 0) / BIG_SPAN_M)
}

export class ExternalCamera {
  private readonly wide = preferences.chase === 'Wide'
  private readonly close = preferences.chase === 'Close'
  private distance = this.close ? 20 : this.wide ? 52 : 30
  private radius = this.distance
  // Orbit angles are relative to the aircraft: azimuth=0 is dead astern, π head-on.
  private azimuth = 0
  private elevation = this.close ? 0.16 : this.wide ? 0.39 : 0.3
  private isDragging = false
  private lastMouse = { x: 0, y: 0 }
  private active = true
  /** World position of the padlocked bandit, or null when nothing is designated. */
  private padlockTarget: THREE.Vector3 | null = null
  private lookBack = false
  private frame = new ChaseFrame()

  /** Keep this world point in frame with our own aircraft. Null releases it. */
  setPadlockTarget(worldPos: THREE.Vector3 | null): void {
    this.padlockTarget = worldPos
  }

  setLookBack(held: boolean): void { this.lookBack = held }

  /** `surface` is where a drag or a scroll has to start; the replay passes its own screen. */
  constructor(private readonly surface: Pick<HTMLElement, 'addEventListener' | 'removeEventListener'> = window) {
    surface.addEventListener('mousedown', this.onMouseDown)
    window.addEventListener('mousemove', this.onMouseMove)
    window.addEventListener('mouseup',   this.onMouseUp)
    surface.addEventListener('wheel',     this.onWheel, { passive: true })
  }

  /** Called by CameraManager so the inactive camera ignores mouse input. */
  setActive(active: boolean): void {
    this.active = active
    if (!active) this.isDragging = false
  }

  private onMouseDown = (e: MouseEvent) => {
    if (e.button === 2 && this.active) { this.isDragging = true; this.lastMouse = { x: e.clientX, y: e.clientY } }
  }
  private onMouseMove = (e: MouseEvent) => {
    if (!this.isDragging) return
    const dx = e.clientX - this.lastMouse.x
    const dy = e.clientY - this.lastMouse.y
    this.azimuth   += dx * 0.006
    this.elevation = clamp(this.elevation - dy * 0.006, -0.5, 1.2)
    this.lastMouse = { x: e.clientX, y: e.clientY }
  }
  private onMouseUp = (e: MouseEvent) => { if (e.button === 2) this.isDragging = false }
  private onWheel = (e: WheelEvent) => {
    if (!this.active) return
    this.distance = clamp(this.distance + e.deltaY * 0.05, 8, 200)
  }

  update(camera: THREE.PerspectiveCamera, player: { readonly state: ViewedState; readonly spec?: Partial<Pick<AircraftSpec, 'mass'>> }, dt = 0.016): void {
    const scale = viewScale(player.spec)
    const target = nedToThree(player.state.positionNED)
    const smooth = !preferences.reducedMotion
    this.radius = smooth ? THREE.MathUtils.lerp(this.radius, this.distance, 1 - Math.exp(-9 * dt)) : this.distance
    this.frame.update(nedToThree(quatRotateVec(player.state.attitudeQuat, [1, 0, 0])), dt, smooth ? (this.close ? 11 : this.wide ? 4 : 7) : 1000)

    // Padlock: sit on the far side of our own aircraft from the bandit, so both
    // are in frame with the bandit beyond the nose. This is the answer to "I
    // lost him" — the chase view has no idea where the fight went otherwise.
    if (this.padlockTarget) {
      const toBandit = this.padlockTarget.clone().sub(target)
      if (toBandit.lengthSq() > 1) {
        toBandit.normalize()
        camera.position
          .copy(target)
          .addScaledVector(toBandit, -this.radius * scale)
          .addScaledVector(new THREE.Vector3(0, 1, 0), this.radius * scale * 0.22)
        camera.up.set(0, 1, 0)
        this.aim(camera, target)
        camera.near = 0.5
        camera.fov = 60
        camera.updateProjectionMatrix()
        return
      }
    }

    // Look-back swings the orbit round the nose without disturbing the pilot's
    // chosen azimuth, so releasing the key puts the view back where it was.
    const azimuth = this.lookBack ? this.azimuth + Math.PI : this.azimuth
    camera.position.copy(target).add(this.frame.offset(azimuth, this.elevation, this.radius * scale))
    camera.up.copy(this.frame.up)
    this.aim(camera, target)
    camera.near = 0.5
    camera.fov = 60
    camera.updateProjectionMatrix()
  }

  private aim(camera: THREE.PerspectiveCamera, target: THREE.Vector3): void {
    const p = camera.position
    // The jet's own height, so a camera swung low stays above the carrier deck the jet is on.
    p.y = Math.max(p.y, getTerrainHeightAtNED([-p.z, p.x, -Math.max(p.y, target.y)]) + 1.8)
    camera.lookAt(target)
  }

  dispose(): void {
    this.surface.removeEventListener('mousedown', this.onMouseDown)
    window.removeEventListener('mousemove', this.onMouseMove)
    window.removeEventListener('mouseup',   this.onMouseUp)
    this.surface.removeEventListener('wheel',     this.onWheel)
  }
}
