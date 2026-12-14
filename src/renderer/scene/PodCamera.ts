import * as THREE from 'three'
import type { GroundTarget } from '../entities/GroundTarget'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import { bodyVecFromGimbal } from '../avionics/TargetingPod'
import { quatRotateVec } from '../utils/MathUtils'

/** Pixel size of the pod image; FLIR pages scale it to fit. */
const SIZE = 256
/** Field of view with nothing locked. */
const WIDE_FOV_DEG = 12
/** With a lock, the target's bounding size times this spans the picture. */
const LOCK_FRAME_SCALE = 2.2
/** Never zoom in tighter than this much ground across the picture. */
const MIN_FRAME_M = 18
const MIN_FOV_DEG = 0.1
const MAX_FOV_DEG = 24
/** Infrared cuts through haze better than the eye: thin the fog for the pod pass. */
const FOG_SCALE = 0.25
/** Mean grey the auto-gain aims for, 0..1. */
const TARGET_MEAN = 0.32

export interface PodImage {
  canvas: HTMLCanvasElement
  fovDeg: number
}

/**
 * Renders the scene from the targeting pod into a small white-hot image for
 * the FLIR pages. The pod pass draws the real 3D world, so targets show as
 * their own models rather than symbolic blobs.
 *
 * The readback is asynchronous: a new frame is only rendered once the previous
 * one has come back from the GPU, so the pod never stalls the main frame.
 */
export class PodCamera {
  private readonly camera = new THREE.PerspectiveCamera(WIDE_FOV_DEG, 1, 8, 80000)
  private readonly target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: true })
  private readonly pixels = new Uint8Array(SIZE * SIZE * 4)
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly imageData: ImageData
  private readonly heatMaterials = new WeakMap<GroundTarget, THREE.MeshStandardMaterial[]>()
  private readonly sizes = new WeakMap<GroundTarget, { span: number; height: number }>()
  private readPending = false
  private hasFrame = false
  private fovDeg = WIDE_FOV_DEG

  constructor() {
    this.target.texture.colorSpace = THREE.SRGBColorSpace
    this.canvas = document.createElement('canvas')
    this.canvas.width = this.canvas.height = SIZE
    this.ctx = this.canvas.getContext('2d')!
    this.imageData = this.ctx.createImageData(SIZE, SIZE)
  }

  /**
   * Render a new pod frame if the last readback has finished. Returns the
   * latest finished image, or null while the pod is off.
   */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    player: PlayerAircraft,
    groundTargets: readonly GroundTarget[],
  ): PodImage | null {
    const pod = player.targetingPod.state
    if (!pod.active) {
      this.hasFrame = false
      return null
    }
    if (!this.readPending) {
      this.aim(player, groundTargets)
      this.drawScene(renderer, scene, groundTargets)
      this.readPending = true
      renderer.readRenderTargetPixelsAsync(this.target, 0, 0, SIZE, SIZE, this.pixels)
        .then(() => {
          this.toWhiteHot()
          this.hasFrame = true
        })
        .catch(() => { /* context lost mid-read: just try again next frame */ })
        .finally(() => { this.readPending = false })
    }
    return this.hasFrame ? { canvas: this.canvas, fovDeg: this.fovDeg } : null
  }

  private aim(player: PlayerAircraft, groundTargets: readonly GroundTarget[]): void {
    const s = player.state
    const pod = player.targetingPod.state
    const q = s.attitudeQuat
    // The pod hangs under the fuselage.
    const podNED = quatRotateVec(q, [0, 0, 2.5])
    const p = s.positionNED
    const posNED: [number, number, number] = [p[0] + podNED[0], p[1] + podNED[1], p[2] + podNED[2]]
    const dirNED = quatRotateVec(q, bodyVecFromGimbal(pod.gimbalAzDeg, pod.gimbalElDeg))

    // Three: x = east, y = up, z = -north.
    this.camera.position.set(posNED[1], -posNED[2], -posNED[0])
    const locked = pod.lockedEntityId ? groundTargets.find(g => g.entityId === pod.lockedEntityId) : undefined
    const dir = new THREE.Vector3(dirNED[1], -dirNED[2], -dirNED[0]).normalize()
    if (locked) {
      // The pod tracks the target's ground point; centre the picture on the
      // middle of its model instead so the track box frames it.
      const t = locked.state.positionNED
      const aimNED: [number, number, number] = [t[0], t[1], t[2] - this.sizeOf(locked).height / 2]
      dir.set(aimNED[1] - posNED[1], -(aimNED[2] - posNED[2]), -(aimNED[0] - posNED[0])).normalize()
    }
    // Roll-stabilised: keep world-up as up, unless looking almost straight down,
    // where up is the aircraft's nose instead.
    if (Math.abs(dir.y) > 0.98) {
      const fwd = quatRotateVec(q, [1, 0, 0])
      this.camera.up.set(fwd[1], 0, -fwd[0]).normalize()
    } else {
      this.camera.up.set(0, 1, 0)
    }
    this.camera.lookAt(this.camera.position.clone().add(dir))

    let fov = WIDE_FOV_DEG
    if (locked) {
      const t = locked.state.positionNED
      const range = Math.hypot(t[0] - posNED[0], t[1] - posNED[1], t[2] - posNED[2])
      const frameM = Math.max(MIN_FRAME_M, this.sizeOf(locked).span * LOCK_FRAME_SCALE)
      fov = 2 * Math.atan(frameM / 2 / Math.max(range, 1)) * (180 / Math.PI)
    }
    this.fovDeg = Math.max(MIN_FOV_DEG, Math.min(MAX_FOV_DEG, fov))
    this.camera.fov = this.fovDeg
    this.camera.updateProjectionMatrix()
  }

  private drawScene(renderer: THREE.WebGLRenderer, scene: THREE.Scene, groundTargets: readonly GroundTarget[]): void {
    // Vehicles and ships glow with their IR signature on top of normal lighting,
    // so their shape still shows; everything is turned to grey afterwards.
    const heated: THREE.MeshStandardMaterial[] = []
    for (const gt of groundTargets) {
      if (gt.state.destroyed) continue
      const heat = 0.3 + 0.4 * Math.min(1, gt.spec.irSignatureKW / 15)
      for (const m of this.materialsOf(gt)) {
        m.emissive.setScalar(heat)
        heated.push(m)
      }
    }
    const fog = scene.fog
    const fogNear = fog instanceof THREE.Fog ? fog.near : 0
    if (fog instanceof THREE.Fog) fog.near = fogNear * FOG_SCALE
    // The sun's shadow map does not depend on this camera; reuse the last one.
    const shadowAuto = renderer.shadowMap.autoUpdate
    renderer.shadowMap.autoUpdate = false

    const prevTarget = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.clear()
    renderer.render(scene, this.camera)
    renderer.setRenderTarget(prevTarget)

    renderer.shadowMap.autoUpdate = shadowAuto
    if (fog instanceof THREE.Fog) fog.near = fogNear
    for (const m of heated) m.emissive.setScalar(0)
  }

  /** Largest horizontal extent and height of a target's model, metres. */
  private sizeOf(gt: GroundTarget): { span: number; height: number } {
    let size = this.sizes.get(gt)
    if (size === undefined) {
      const box = new THREE.Box3().setFromObject(gt.mesh)
      size = {
        span: Math.max(box.max.x - box.min.x, box.max.z - box.min.z),
        height: Math.max(0, box.max.y - gt.mesh.position.y),
      }
      this.sizes.set(gt, size)
    }
    return size
  }

  private materialsOf(gt: GroundTarget): THREE.MeshStandardMaterial[] {
    let list = this.heatMaterials.get(gt)
    if (!list) {
      const found = new Set<THREE.MeshStandardMaterial>()
      gt.mesh.traverse(o => {
        const mat = (o as THREE.Mesh).material
        const mats = Array.isArray(mat) ? mat : mat ? [mat] : []
        for (const m of mats) if (m instanceof THREE.MeshStandardMaterial) found.add(m)
      })
      list = [...found]
      this.heatMaterials.set(gt, list)
    }
    return list
  }

  /** Luminance → white-hot grey with auto-gain, flipping GL's bottom-up rows. */
  private toWhiteHot(): void {
    const src = this.pixels
    const dst = this.imageData.data
    let sum = 0
    const n = SIZE * SIZE
    for (let i = 0; i < n * 4; i += 4) sum += 0.299 * src[i]! + 0.587 * src[i + 1]! + 0.114 * src[i + 2]!
    const mean = sum / n / 255
    const gain = TARGET_MEAN / Math.max(mean, 0.02)
    for (let y = 0; y < SIZE; y++) {
      const srcRow = (SIZE - 1 - y) * SIZE * 4
      const dstRow = y * SIZE * 4
      for (let x = 0; x < SIZE * 4; x += 4) {
        const i = srcRow + x
        const l = (0.299 * src[i]! + 0.587 * src[i + 1]! + 0.114 * src[i + 2]!) / 255
        // A gentle S-curve keeps hot targets punchy without crushing terrain.
        const v = Math.min(1, l * gain)
        const g = Math.round(255 * v * v * (3 - 2 * v))
        const o = dstRow + x
        dst[o] = g; dst[o + 1] = g; dst[o + 2] = g; dst[o + 3] = 255
      }
    }
    this.ctx.putImageData(this.imageData, 0, 0)
  }

  dispose(): void {
    this.target.dispose()
  }
}
