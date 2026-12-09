import * as THREE from 'three'
import { getWeather, type CloudCover } from '../physics/WeatherState'

const CLOUD_LAYERS: Record<CloudCover, number> = {
  CLEAR: 0,
  SCATTERED: 14,
  BROKEN: 30,
  OVERCAST: 52,
}

/**
 * Cloud deck base / top, m. Kept below the 4-6 km band every mission spawns
 * in, so the fight happens above the weather with the deck underneath rather
 * than inside a field of opaque slabs.
 */
const CLOUD_BASE_M = 1600
const CLOUD_TOP_M = 3400

/** Billboards fade out inside this range so flying through one is a soft wisp, not a wall. */
const CLOUD_FADE_NEAR_M = 300
const CLOUD_FADE_FAR_M = 1400

/** Rain is drawn only below the deck: it fell around the camera at any altitude. */
const PRECIP_MAX_ALT_M = CLOUD_BASE_M + 300

/**
 * Cloud billboards and precipitation particles driven by WeatherState.
 */
export class WeatherVisuals {
  private group: THREE.Group
  private scene: THREE.Scene
  private clouds: THREE.Sprite[] = []
  private cloudBaseOpacity: number[] = []
  private precip: THREE.Points | null = null
  private precipVel: Float32Array | null = null
  private cloudTex: THREE.CanvasTexture
  private cloudMat: THREE.SpriteMaterial

  constructor(scene: THREE.Scene) {
    this.scene = scene
    this.group = new THREE.Group()
    this.group.name = 'weather_visuals'
    this.cloudTex = new THREE.CanvasTexture(buildCloudCanvas())
    this.cloudTex.colorSpace = THREE.SRGBColorSpace
    this.cloudMat = new THREE.SpriteMaterial({
      map: this.cloudTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
    this.rebuildClouds()
    this.rebuildPrecip()
    scene.add(this.group)
  }

  private rebuildClouds(): void {
    for (const c of this.clouds) {
      this.group.remove(c)
      c.material.dispose()
    }
    this.clouds = []
    this.cloudBaseOpacity = []

    const cover = getWeather().cloudCover
    const count = CLOUD_LAYERS[cover]
    const rng = mulberry32(42)

    for (let i = 0; i < count; i++) {
      // clone() carries the current tint, so a rebuild keeps the time of day.
      const sprite = new THREE.Sprite(this.cloudMat.clone())
      sprite.material.rotation = rng() * Math.PI * 2
      const opacity = cover === 'OVERCAST' ? 0.8 : 0.6 + rng() * 0.25
      sprite.position.set(
        (rng() - 0.5) * 16000,
        CLOUD_BASE_M + rng() * (CLOUD_TOP_M - CLOUD_BASE_M),
        (rng() - 0.5) * 16000,
      )
      const width = 1400 + rng() * 2200
      sprite.scale.set(width, width * (0.45 + rng() * 0.2), 1)
      this.group.add(sprite)
      this.clouds.push(sprite)
      this.cloudBaseOpacity.push(opacity)
    }
  }

  private rebuildPrecip(): void {
    if (this.precip) {
      this.group.remove(this.precip)
      this.precip.geometry.dispose()
      ;(this.precip.material as THREE.Material).dispose()
      this.precip = null
      this.precipVel = null
    }

    const turb = getWeather().turbulence
    const isPrecip = turb === 'MODERATE' || turb === 'SEVERE'
    if (!isPrecip) return

    const count = turb === 'SEVERE' ? 4000 : 1800
    const positions = new Float32Array(count * 3)
    const rng = mulberry32(99)
    for (let i = 0; i < count; i++) {
      positions[i * 3]     = (rng() - 0.5) * 400
      positions[i * 3 + 1] = rng() * 120 + 20
      positions[i * 3 + 2] = (rng() - 0.5) * 400
    }
    this.precipVel = new Float32Array(count)
    for (let i = 0; i < count; i++) this.precipVel[i] = 25 + rng() * 35

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.PointsMaterial({
      color: 0xccccff,
      size: turb === 'SEVERE' ? 1.2 : 0.8,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    })
    this.precip = new THREE.Points(geo, mat)
    this.group.add(this.precip)
  }

  update(cameraPos: THREE.Vector3, dt: number): void {
    // Parallax-scroll clouds with the camera
    for (let i = 0; i < this.clouds.length; i++) {
      const cloud = this.clouds[i]!
      cloud.position.x += (cameraPos.x - cloud.position.x) * 0.002
      cloud.position.z += (cameraPos.z - cloud.position.z) * 0.002
      const near = smoothstep(CLOUD_FADE_NEAR_M, CLOUD_FADE_FAR_M, cloud.position.distanceTo(cameraPos))
      cloud.material.opacity = (this.cloudBaseOpacity[i] ?? 0.6) * near
      cloud.visible = cloud.material.opacity > 0.01
    }

    if (!this.precip || !this.precipVel) return
    this.precip.visible = cameraPos.y < PRECIP_MAX_ALT_M
    if (!this.precip.visible) return
    const pos = this.precip.geometry.attributes.position as THREE.BufferAttribute
    const arr = pos.array as Float32Array
    this.precip.position.copy(cameraPos)

    const vel = this.precipVel
    for (let i = 0; i < vel.length; i++) {
      const dropSpeed = vel[i]!
      const yIdx = i * 3 + 1
      arr[yIdx] = (arr[yIdx] ?? 0) - dropSpeed * dt
      if ((arr[yIdx] ?? 0) < -20) arr[yIdx] = 120 + Math.random() * 40
    }
    pos.needsUpdate = true
  }

  /** Light the cloud billboards for the time of day (they are unlit materials). */
  setCloudTint(color: THREE.Color): void {
    this.cloudMat.color.copy(color)
    for (const c of this.clouds) c.material.color.copy(color)
  }

  /** Rebuild when weather config changes mid-session. */
  refresh(): void {
    this.rebuildClouds()
    this.rebuildPrecip()
  }

  dispose(): void {
    this.scene.remove(this.group)
    this.cloudTex.dispose()
    this.cloudMat.dispose()
    for (const c of this.clouds) c.material.dispose()
    if (this.precip) {
      this.precip.geometry.dispose()
      ;(this.precip.material as THREE.Material).dispose()
    }
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Soft, lumpy cloud puff: several overlapping radial blobs with a feathered edge. */
function buildCloudCanvas(): HTMLCanvasElement {
  const SIZE = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const rng = mulberry32(7)
  const blobs = 9
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + rng() * 0.6
    const r = i === 0 ? 0 : SIZE * (0.12 + rng() * 0.14)
    const x = SIZE / 2 + Math.cos(a) * r
    const y = SIZE / 2 + Math.sin(a) * r * 0.6
    const radius = SIZE * (i === 0 ? 0.36 : 0.18 + rng() * 0.12)
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, 'rgba(255,255,255,0.85)')
    g.addColorStop(0.55, 'rgba(255,255,255,0.45)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, SIZE, SIZE)
  }
  return canvas
}

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
