import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { preferences } from '../input/PilotPreferences'
import { speedFovOffset } from './ChaseFrame'
import type { HeadOffset } from './FlightFeedback'
import * as THREE from 'three'
import { CockpitCamera } from './CockpitCamera'
import { ExternalCamera } from './ExternalCamera'
import { EjectionCamera, type EjectionCameraStyle } from './EjectionCamera'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import { nedToThree, quatConjugate, quatRotateVec } from '../utils/MathUtils'

export type CameraMode = 'COCKPIT' | 'EXTERNAL'

import { COCKPIT_VIEW_LAYER, PLAYER_EXTERNAL_LAYER } from './CameraLayers'

export class CameraManager {
  profile = { height: 0, forward: 0, zoom: 100 }
  private pass: THREE.Vector3 | null = null
  private passSeconds = 0
  private transition = 0
  private fovOffset = 0
  private mode: CameraMode = 'COCKPIT'
  private cockpit: CockpitCamera
  private external: ExternalCamera
  /** The targeting pod has the mouse: neither view looks around with it. */
  private podControl = false
  private padlockToggled = false
  private padlockHeld = false
  private readonly ejection = new EjectionCamera()
  /** Set while the pilot is out of the jet: the view follows this instead. */
  private override: { focus: THREE.Vector3; style: EjectionCameraStyle } | null = null
  readonly camera: THREE.PerspectiveCamera

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera
    this.cockpit = new CockpitCamera()
    this.external = new ExternalCamera()
    this.applyLayerMask()
    this.applyActiveCamera()
    window.addEventListener('keydown', this.onKey)
  }

  private applyActiveCamera(): void {
    this.cockpit.setActive(this.mode === 'COCKPIT' && !this.override && !this.podControl)
    this.external.setActive(this.mode === 'EXTERNAL' && !this.override && !this.podControl)
  }

  /** Mouse look and chase zoom pause while TGP control mode is on. */
  setPodControl(on: boolean): void {
    this.podControl = on
    this.applyActiveCamera()
  }

  /**
   * Hand the view to the ejection camera (the seat, or the wreck) and back.
   * Null returns to the pilot's chosen cockpit or chase view.
   */
  setOverrideFocus(focus: THREE.Vector3 | null, style: EjectionCameraStyle = 'seat'): void {
    if (!focus) {
      if (!this.override) return
      this.override = null
      this.ejection.end()
      this.applyActiveCamera()
      return
    }
    if (!this.override || this.override.style !== style) {
      this.override = { focus, style }
      this.ejection.begin(this.camera, focus, style)
      this.applyActiveCamera()
      return
    }
    this.override.focus = focus
  }

  isOverrideActive(): boolean { return this.override !== null }

  /** Whether the view travels with the jet, rather than watching it fly by or following the pilot out. */
  ridesWithJet(): boolean { return !this.override && this.passSeconds <= 0 }

  /**
   * Both views draw the player's exterior: in the cockpit it is cut around the
   * tub (see FirstPersonAirframe) so the pilot sees their own wings and nose.
   */
  private applyLayerMask(): void {
    this.camera.layers.set(COCKPIT_VIEW_LAYER)
    this.camera.layers.enable(PLAYER_EXTERNAL_LAYER)
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'Tab') {
      e.preventDefault()
      this.toggleMode()
    }
  }

  /** Swap cockpit / external view. Shared by the Tab key and the controller. */
  flyby(): void {
    if (this.override) return
    if (this.mode === 'COCKPIT') this.toggleMode()
    this.pass = null
    this.passSeconds = 7
  }

  toggleMode(): void {
    this.passSeconds = 0
    this.transition = preferences.reducedMotion ? 0 : 0.34
    if (this.transition && typeof document !== 'undefined') {
      for (const id of ['three-canvas', 'hud-canvas']) {
        document.getElementById(id)?.animate?.([{ opacity: 0.15 }, { opacity: 1 }], { duration: 270, easing: 'ease-out' })
      }
    }
    this.mode = this.mode === 'COCKPIT' ? 'EXTERNAL' : 'COCKPIT'
    this.applyLayerMask()
    this.applyActiveCamera()
  }

  update(player: PlayerAircraft, dt = 0.016, head?: HeadOffset): void {
    if (this.override) {
      player.setCockpitViewActive(false)
      this.ejection.update(this.camera, this.override.focus, dt)
      return
    }
    player.setCockpitViewActive(this.mode === 'COCKPIT')
    if (this.mode === 'COCKPIT') {
      this.cockpit.update(this.camera, player, dt, {
        x: head?.x ?? 0, roll: head?.roll ?? 0,
        y: (head?.y ?? 0) + this.profile.height / 100,
        z: (head?.z ?? 0) - this.profile.forward / 100,
      })
    } else {
      this.external.update(this.camera, player, dt)
    }
    if (this.passSeconds > 0) {
      const pos = nedToThree(player.state.positionNED)
      if (!this.pass) {
        const v = nedToThree(player.state.velocityNED)
        const side = v.clone().cross(new THREE.Vector3(0, 1, 0)).normalize()
        this.pass = pos.clone().addScaledVector(v, 3.5).addScaledVector(side, 95)
        if (side.lengthSq() === 0) this.pass.x += 95
        this.pass.y = Math.max(this.pass.y + 12, 8 + getTerrainHeightAtNED([-this.pass.z, this.pass.x, 0]))
      }
      this.camera.position.copy(this.pass)
      this.camera.up.set(0, 1, 0)
      this.camera.lookAt(pos)
      this.camera.fov = THREE.MathUtils.clamp(4600 / this.pass.distanceTo(pos), 6, 58)
      this.camera.updateProjectionMatrix()
      this.passSeconds -= dt
      return
    }
    if (this.transition > 0) {
      this.transition = Math.max(0, this.transition - dt)
      this.camera.fov += 6 * (this.transition / 0.34) ** 2
    }
    this.camera.fov = THREE.MathUtils.clamp(this.camera.fov * 100 / this.profile.zoom, 24, 105)
    this.camera.updateProjectionMatrix()
    if (preferences.speedFov && !preferences.reducedMotion) {
      this.fovOffset = speedFovOffset(player.state.iasKts, this.fovOffset, dt)
      this.camera.fov += this.fovOffset
      this.camera.updateProjectionMatrix()
    }
  }

  /** Hold-to-check-six, applied to whichever view is active. */
  setLookBack(held: boolean): void {
    this.cockpit.setLookBack(held)
    this.external.setLookBack(held)
  }

  /** Flip padlock on/off. The session supplies the target each frame. */
  togglePadlock(): void {
    this.padlockToggled = !this.padlockToggled
    if (!this.isPadlockEnabled()) this.setPadlockTarget(null)
  }

  setPadlockHeld(held: boolean): void {
    if (this.padlockHeld === held) return
    this.padlockHeld = held
    if (!this.isPadlockEnabled()) this.setPadlockTarget(null)
  }

  isPadlockEnabled(): boolean { return this.padlockToggled || this.padlockHeld }

  /**
   * Point the padlock at a bandit. Ignored while padlock is switched off, and
   * `null` releases it — so losing the lock releases the view rather than
   * leaving the head stuck where the bandit used to be.
   */
  setPadlockTarget(targetNED: readonly [number, number, number] | null, ownState?: PlayerAircraft['state']): void {
    if (!this.isPadlockEnabled() || !targetNED || !ownState) {
      this.cockpit.setPadlockDirBody(null)
      this.external.setPadlockTarget(null)
      return
    }
    const toTargetNED: [number, number, number] = [
      targetNED[0] - ownState.positionNED[0],
      targetNED[1] - ownState.positionNED[1],
      targetNED[2] - ownState.positionNED[2],
    ]
    // The cockpit head works in body axes; the chase camera works in world space.
    this.cockpit.setPadlockDirBody(quatRotateVec(quatConjugate(ownState.attitudeQuat), toTargetNED))
    this.external.setPadlockTarget(nedToThree(targetNED as [number, number, number]))
  }

  getMode(): CameraMode { return this.mode }
  getHeadAzDeg(): number { return this.cockpit.getHeadAzDeg() }
  getHeadElDeg(): number { return this.cockpit.getHeadElDeg() }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey)
    this.cockpit.dispose()
    this.external.dispose()
    this.ejection.dispose()
  }
}
