import type { TimeOfDayPreset } from './TimeOfDay'
import { makeGlowSprite } from './Scenery'
import * as THREE from 'three'
import type { AircraftState } from '../types/aircraft'
import { isRaining } from '../physics/WeatherState'
import { CARRIER, overDeck } from './Carrier'
import { CarrierVisuals } from './CarrierVisuals'
import { nearestField } from './Fields'
import { FieldScenery } from './FieldScenery'
import { airfieldClearance, getTerrainHeightAtNED, sampleTerrainHeightM, SNOWLINE_M, WATER_LEVEL_M } from './TerrainHeight'

export function wakeKind(n: number, e: number, ground: number, wet: boolean) {
  if (ground === CARRIER.deckM && overDeck(n, e)) return 'pavement'
  if (ground <= WATER_LEVEL_M || wet) return 'spray'
  if (ground > SNOWLINE_M) return 'snow'
  const f = nearestField(n, e)
  if (Math.abs(e - f.east) <= 30 && Math.abs(n - f.north) <= f.half) return 'pavement'
  return 'dust'
}

const colors = { snow: 0xfafcff, spray: 0xc7e8ff, pavement: 0xbabbbd, dust: 0xb89e77 }
const hash = (x: number) => THREE.MathUtils.euclideanModulo(Math.sin(x) * 43758.5453, 1)
const COUNT = 96
const SIDE = 29

/** Fixed pools with world-anchored scatter. No per-frame mesh creation. */
export class LowFlight {
  private readonly fields: FieldScenery
  private readonly carrier: CarrierVisuals
  private readonly scatter = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(),
    new THREE.MeshStandardMaterial({ flatShading: true }), SIDE * SIDE)
  private readonly plants: Array<{ i: number; x: number; z: number; y: number; size: number }> = []
  private readonly pose = new THREE.Object3D()
  private readonly color = new THREE.Color()
  private readonly positions = new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3)
  private readonly particles = new THREE.Points(new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ map: makeGlowSprite(), transparent: true, depthWrite: false, size: 1.7, opacity: 0.27 }))
  private readonly shade = new THREE.Mesh(new THREE.CircleGeometry(1, 24),
    new THREE.MeshBasicMaterial({ color: 0x151922, transparent: true, depthWrite: false }))
  private cell = ''
  private lastGround = true
  private smokeUntil = 0
  private lastTime = -1

  constructor(scene: THREE.Scene, time: TimeOfDayPreset = 'DAY') {
    this.fields = new FieldScenery(scene, time)
    this.carrier = new CarrierVisuals(scene)
    this.scatter.castShadow = this.scatter.receiveShadow = true
    this.scatter.frustumCulled = false
    this.particles.frustumCulled = false
    this.particles.geometry.setAttribute('position', this.positions)
    this.shade.rotation.order = 'YXZ'
    this.shade.rotation.x = -Math.PI / 2
    scene.add(this.scatter, this.particles, this.shade)
  }

  private populate(north: number, east: number): void {
    const cn = Math.round(north / 320), ce = Math.round(east / 320)
    const key = cn + '/' + ce
    if (this.cell === key) return
    this.cell = key
    this.plants.length = 0
    let count = 0
    const pose = this.pose
    for (let i = 0; i < SIDE * SIDE; i++) {
      const x = ce * 4 + i % SIDE - 14, y = cn * 4 + Math.floor(i / SIDE) - 14
      const seed = x * 32.75 + y * 71.29
      const e = 80 * (x + hash(seed)), n = 80 * (y + hash(seed + 1))
      if (airfieldClearance(n, e) < 0.25) continue
      const h = sampleTerrainHeightM(n, e)
      if (h <= WATER_LEVEL_M + 1) continue
      const cliff = Math.abs(sampleTerrainHeightM(n + 28, e) - h) > 11
      const bush = !cliff && h < 1800 && hash(seed + 4) < 0.6
      const size = (0.6 + hash(seed + 3)) * (cliff ? 16 : bush ? 2 : 3)
      pose.position.set(e, h, -n)
      pose.scale.set(size, size * (cliff ? 1.55 : 0.8), size * 0.85)
      pose.rotation.set(0, seed, 0)
      pose.updateMatrix()
      this.scatter.setMatrixAt(count, pose.matrix)
      this.color.setHex(bush ? 0x4e602d : cliff ? 0x72695e : 0x898475)
      this.scatter.setColorAt(count, this.color.multiplyScalar(0.75 + hash(seed + 5) * 0.5))
      if (bush) this.plants.push({ i: count, x: e, z: -n, y: h, size })
      count++
    }
    this.scatter.count = count
    this.scatter.instanceMatrix.needsUpdate = true
    if (this.scatter.instanceColor) this.scatter.instanceColor.needsUpdate = true
  }

  /** `others` are the other pilots' jets, for what they are doing on the carrier. */
  update(s: AircraftState, time: number, others: readonly AircraftState[] = []): void {
    if (time === this.lastTime) return
    this.lastTime = time
    this.fields.update(time)
    this.carrier.update(s, time, others)
    const [n, e] = s.positionNED
    const ground = getTerrainHeightAtNED(s.positionNED)
    const height = s.altitudeM - ground
    this.scatter.visible = height < 850
    if (this.scatter.visible) {
      this.populate(n, e)
      for (const p of this.plants) {
        const distance = Math.hypot(p.x - e, p.z + n, height)
        const bend = Math.max(0, 1 - distance / 65) * Math.min(1, s.iasKts / 120)
        this.pose.position.set(p.x + Math.sign(p.x - e) * bend, p.y, p.z)
        this.pose.scale.set(p.size, p.size * (0.8 - 0.5 * bend), p.size * 0.85)
        this.pose.rotation.set(0, p.x, Math.sin(time * 3 + p.z) * 0.055 + bend * 0.6)
        this.pose.updateMatrix()
        this.scatter.setMatrixAt(p.i, this.pose.matrix)
      }
      this.scatter.instanceMatrix.needsUpdate = true
    }
    const [vn, ve] = s.velocityNED
    const speed = Math.hypot(vn, ve)
    if (!this.lastGround && s.onGround && s.gearPosition === 1 && speed > 24) this.smokeUntil = time + 0.85
    this.lastGround = s.onGround
    this.shade.visible = height < 65
    this.particles.visible = false
    if (height >= 65) return
    this.shade.position.set(e, ground + 0.19, -n)
    this.shade.rotation.y = -s.headingDeg * Math.PI / 180
    this.shade.scale.set(5 + height * 0.1, 8 + height * 0.1, 1)
    this.shade.material.opacity = 0.27 * (1 - height / 65)
    const kind = wakeKind(n, e, ground, isRaining(ground))
    const pavement = kind === 'pavement'
    if (s.ejected || speed < 12 || height > 18 ||
      (pavement && time >= this.smokeUntil && !(s.onGround && s.brakeHeld && speed > 48))) return
    const material = this.particles.material
    material.color.setHex(colors[kind])
    material.opacity = (1 - height / 18) * (pavement ? 0.46 : 0.65)
    material.size = pavement ? 2.6 : 5
    this.particles.visible = true
    for (let i = 0; i < COUNT; i++) {
      const age = (time * (pavement ? 1.8 : 0.95) + i / COUNT) % 1
      const drift = (i % 2 ? 1 : -1) * (1.6 + age * (pavement ? 3 : 14) * hash(i))
      const trail = age * Math.min(speed, 125) * (pavement ? 0.46 : 0.8)
      this.positions.setXYZ(i, e + (vn * drift - ve * trail) / speed,
        ground + 0.4 + age * hash(i + 18) * (pavement ? 3 : 8), -n + (ve * drift + vn * trail) / speed)
    }
    this.positions.needsUpdate = true
  }

  dispose(): void {
    this.fields.dispose()
    this.carrier.dispose()
    this.particles.material.map?.dispose()
    this.scatter.dispose()
    for (const obj of [this.scatter, this.particles, this.shade]) {
      obj.removeFromParent()
      obj.geometry.dispose()
      obj.material.dispose()
    }
  }
}
