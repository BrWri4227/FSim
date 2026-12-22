import * as THREE from 'three'
import type { GroundTarget } from '../entities/GroundTarget'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import { bodyVecFromGimbal, podEyeNED, POD_ZOOM_FOV_DEG, type TargetingPod } from '../avionics/TargetingPod'
import type { PodMount } from '../battlefield/podMask'
import type { Vec3 } from '../types/common'
import { quatRotateVec, v3norm } from '../utils/MathUtils'
import type { MaverickSeeker } from '../weapons/MaverickSeeker'

/** Pixel size of the pod image; FLIR pages scale it to fit. */
const SIZE = 256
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
/** Where the pod looks from and along, and how wide. */
export interface PodView {
  eyeNED: Vec3
  dirNED: Vec3
  fovDeg: number
}

/**
 * The pod's view of the world. A tracked vehicle is centred on the middle of
 * its model so the track box frames it; a hidden one is never followed: the
 * view stays on where it was last seen. Blocked by the airframe or the gimbal
 * stops, the view is just the gimbal direction.
 */
export function podView(
  ownNED: Vec3,
  attitude: [number, number, number, number],
  pod: TargetingPod,
  groundTargets: readonly GroundTarget[],
  mount: PodMount = { eyeBody: [0, 0, 0], boxes: [] },
  heightOf: (gt: GroundTarget) => number = () => 0,
): PodView {
  const { track, maskReason, gimbalAzDeg, gimbalElDeg } = pod.state
  const eyeNED = podEyeNED(ownNED, attitude, mount)
  let dirNED = quatRotateVec(attitude, bodyVecFromGimbal(gimbalAzDeg, gimbalElDeg))
  if (track && (maskReason === null || maskReason === 'TERRAIN')) {
    const seen = maskReason === null && track.kind === 'VEHICLE'
      ? groundTargets.find(g => g.entityId === track.entityId) : undefined
    const p = track.pointNED
    const aim: Vec3 = [p[0], p[1], p[2] - (seen ? heightOf(seen) / 2 : 0)]
    dirNED = v3norm([aim[0] - eyeNED[0], aim[1] - eyeNED[1], aim[2] - eyeNED[2]])
  }
  return { eyeNED, dirNED, fovDeg: pod.fovDeg }
}

export class PodCamera {
  private readonly camera = new THREE.PerspectiveCamera(POD_ZOOM_FOV_DEG[0], 1, 8, 80000)
  private readonly target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: true })
  private readonly pixels = new Uint8Array(SIZE * SIZE * 4)
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly imageData: ImageData
  private readonly heatMaterials = new WeakMap<GroundTarget, THREE.MeshStandardMaterial[]>()
  private readonly heights = new WeakMap<GroundTarget, number>()
  private readPending = false
  private hasFrame = false
  private fovDeg: number = POD_ZOOM_FOV_DEG[0]
  private viewKey: string | null = null
  private viewGeneration = 0
  private disposed = false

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
    maverick: MaverickSeeker | null = null,
  ): PodImage | null {
    if (this.disposed) return null
    const key = maverick ? `${maverick.weaponId}:${maverick.source}` : player.targetingPod.state.active ? 'FLIR' : null
    if (key !== this.viewKey) {
      this.viewKey = key
      this.viewGeneration++
      this.hasFrame = false
    }
    if (!key) return null
    if (!this.readPending) {
      const generation = this.viewGeneration
      this.aim(player, groundTargets, maverick)
      this.drawScene(renderer, scene, maverick && maverick.mode !== 'IR' ? [] : groundTargets)
      this.readPending = true
      renderer.readRenderTargetPixelsAsync(this.target, 0, 0, SIZE, SIZE, this.pixels)
        .then(() => {
          if (this.disposed || generation !== this.viewGeneration) return
          if (maverick && maverick.mode !== 'IR') this.toCameraColor()
          else this.toWhiteHot()
          this.hasFrame = true
        })
        .catch(() => { /* context lost mid-read: just try again next frame */ })
        .finally(() => { this.readPending = false })
    }
    return this.hasFrame ? { canvas: this.canvas, fovDeg: this.fovDeg } : null
  }

  private aim(player: PlayerAircraft, groundTargets: readonly GroundTarget[], maverick: MaverickSeeker | null): void {
    const q = player.state.attitudeQuat
    const position = player.state.positionNED
    const view = maverick?.source === 'BORESIGHT'
      ? { eyeNED: position, dirNED: quatRotateVec(q, [1, 0, 0]), fovDeg: POD_ZOOM_FOV_DEG[0] }
      : podView(position, q, player.targetingPod, groundTargets, player.podMount, gt => this.heightOf(gt))
    if (maverick) view.fovDeg = POD_ZOOM_FOV_DEG[0]

    // Three: x = east, y = up, z = -north.
    this.camera.position.set(view.eyeNED[1], -view.eyeNED[2], -view.eyeNED[0])
    const dir = new THREE.Vector3(view.dirNED[1], -view.dirNED[2], -view.dirNED[0]).normalize()
    // Roll-stabilised: keep world-up as up, unless looking almost straight down,
    // where up is the aircraft's nose instead.
    if (Math.abs(dir.y) > 0.98) {
      const fwd = quatRotateVec(q, [1, 0, 0])
      this.camera.up.set(fwd[1], 0, -fwd[0]).normalize()
    } else {
      this.camera.up.set(0, 1, 0)
    }
    this.camera.lookAt(this.camera.position.clone().add(dir))

    // The pilot's zoom level: a lock does not reframe the picture.
    this.fovDeg = view.fovDeg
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

  /** Height of a target's model, metres. */
  private heightOf(gt: GroundTarget): number {
    let height = this.heights.get(gt)
    if (height === undefined) {
      const box = new THREE.Box3().setFromObject(gt.mesh)
      height = Math.max(0, box.max.y - gt.mesh.position.y)
      this.heights.set(gt, height)
    }
    return height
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

  private toCameraColor(): void {
    for (let y = 0; y < SIZE; y++) {
      const row = (SIZE - 1 - y) * SIZE * 4
      this.imageData.data.set(this.pixels.subarray(row, row + SIZE * 4), y * SIZE * 4)
    }
    this.ctx.putImageData(this.imageData, 0, 0)
  }

  dispose(): void {
    this.disposed = true
    this.target.dispose()
  }
}
