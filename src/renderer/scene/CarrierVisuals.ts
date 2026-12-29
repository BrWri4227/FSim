import * as THREE from 'three'
import { carrierFinal } from '../mission/CarrierApproach'
import { HOOK, HOOK_ON_DECK_RAD } from '../physics/CarrierOps'
import type { AircraftState } from '../types/aircraft'
import { CARRIER, CATAPULTS, LANDING_AREA, LANDING_HALF_WIDTH_M, nearCarrier, onLine, WIRES_M } from './Carrier'
import { makeGlowSprite } from './Scenery'
import { LIGHT_AT } from './structures/carrier'

const DEG = Math.PI / 180
/** Glide path error that moves the ball off the end of the light. */
const BALL_RANGE_DEG = 0.9
/** The light is drawn no smaller than it looks from here, so it can be read on final. */
const FULL_SIZE_M = 110
const STEAM = 40
const STEAM_SEC = 5

const lit = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false })

/** The parts of the ship that move: landing light, wire in use, catapult shuttle and steam. */
export class CarrierVisuals {
  readonly group = new THREE.Group()
  private readonly light = new THREE.Group()
  private readonly ball = new THREE.Mesh(new THREE.SphereGeometry(0.6, 14, 10), lit(0xffb020))
  private readonly wire = [0, 1].map(() => new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 6), new THREE.MeshStandardMaterial({ color: 0x9aa0a2 })))
  private readonly shuttle = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 1.4), new THREE.MeshStandardMaterial({ color: 0x35383a, metalness: 0.5, roughness: 0.5 }))
  private readonly steamAt = new THREE.BufferAttribute(new Float32Array(STEAM * 3), 3)
  private readonly steam = new THREE.Points(new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ map: makeGlowSprite(), color: 0xdfe6ea, transparent: true, depthWrite: false, size: 5, opacity: 0.4 }))
  private steamUntil = 0
  private steamCat = 0
  private steamLength = 0

  constructor(parent: THREE.Object3D) {
    this.group.name = 'CarrierVisuals'
    // Fresnel light: a row of green lamps to line the ball up with, on a dark stand.
    const dark = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.8 })
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z = 0) => {
      const mesh = new THREE.Mesh(g, m)
      mesh.position.set(x, y, z)
      this.light.add(mesh)
    }
    add(new THREE.BoxGeometry(1.5, 5, 0.5), dark, 0, 2.6)
    add(new THREE.BoxGeometry(8.8, 1, 0.3), dark, 0, 2.6, -0.1)
    const green = lit(0x35ff6a)
    for (const x of [-3.8, -2.9, -2, -1.1, 1.1, 2, 2.9, 3.8]) add(new THREE.SphereGeometry(0.38, 10, 8), green, x, 2.6, 0.25)
    this.ball.position.z = 0.4
    this.light.add(this.ball)
    this.light.position.set(CARRIER.east + LIGHT_AT.right, CARRIER.deckM, -CARRIER.north - LIGHT_AT.fwd)
    this.light.rotation.y = -LANDING_AREA.headingDeg * DEG
    this.steam.geometry.setAttribute('position', this.steamAt)
    this.steam.frustumCulled = false
    this.group.add(this.light, this.shuttle, this.steam, ...this.wire)
    parent.add(this.group)
  }

  update(s: AircraftState, time: number): void {
    const [n, e, down] = s.positionNED
    this.group.visible = nearCarrier(n, e, 14000)
    if (!this.group.visible) return
    this.updateLight(s, n, e)
    this.updateWire(s, n, e, down)
    this.updateCatapult(s, time)
  }

  private updateLight(s: AircraftState, n: number, e: number): void {
    const away = Math.hypot(n - CARRIER.north, e - CARRIER.east)
    this.light.scale.setScalar(Math.min(10, Math.max(1, away / FULL_SIZE_M)))
    const final = carrierFinal(s)
    this.ball.visible = !!final
    if (!final) return
    const off = THREE.MathUtils.clamp(final.errorDeg / BALL_RANGE_DEG, -1, 1)
    this.ball.position.y = 2.6 + off * 1.9
    // The bottom cell is red: climb.
    this.ball.material.color.setHex(off < -0.6 ? 0xff2a18 : 0xffb020)
  }

  private updateWire(s: AircraftState, n: number, e: number, down: number): void {
    const w = s.deck?.wire
    for (const m of this.wire) m.visible = !!w
    if (!w) return
    const h = s.headingDeg * DEG
    const reach = HOOK.aftM + HOOK.lengthM * Math.cos(HOOK_ON_DECK_RAD)
    const hook = new THREE.Vector3(e - reach * Math.sin(h), Math.max(CARRIER.deckM + 0.1, -down - 2.2), -(n - reach * Math.cos(h)))
    this.wire.forEach((mesh, i) => {
      const end = onLine(LANDING_AREA, WIRES_M[w.index]!, (i ? 1 : -1) * (LANDING_HALF_WIDTH_M + 3))
      const at = new THREE.Vector3(CARRIER.east + end.right, CARRIER.deckM + 0.1, -CARRIER.north - end.fwd)
      const run = hook.clone().sub(at)
      mesh.scale.set(1, run.length(), 1)
      mesh.position.copy(at).addScaledVector(run, 0.5)
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), run.normalize())
    })
  }

  private updateCatapult(s: AircraftState, time: number): void {
    const c = s.deck?.cat
    this.shuttle.visible = !!c && c.phase !== 'spotting'
    if (c && c.phase !== 'spotting') {
      const cat = CATAPULTS[c.index]!, p = onLine(cat, c.along + 0.9)
      this.shuttle.position.set(CARRIER.east + p.right, CARRIER.deckM + 0.15, -CARRIER.north - p.fwd)
      this.shuttle.rotation.y = -cat.headingDeg * DEG
      if (c.phase === 'stroke') { this.steamUntil = time + STEAM_SEC; this.steamCat = c.index; this.steamLength = c.along }
    }
    const left = this.steamUntil - time
    this.steam.visible = left > 0 && left <= STEAM_SEC
    if (!this.steam.visible) return
    const age = 1 - left / STEAM_SEC
    this.steam.material.opacity = 0.4 * (1 - age)
    this.steam.material.size = 3 + 8 * age
    const cat = CATAPULTS[this.steamCat]!
    for (let i = 0; i < STEAM; i++) {
      const p = onLine(cat, this.steamLength * i / STEAM, Math.sin(i * 7.3) * (0.4 + 2 * age))
      this.steamAt.setXYZ(i, CARRIER.east + p.right, CARRIER.deckM + 0.6 + (1 + Math.sin(i * 3.1)) * 2.5 * age, -CARRIER.north - p.fwd)
    }
    this.steamAt.needsUpdate = true
  }

  dispose(): void {
    this.group.removeFromParent()
    this.group.traverse(o => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Points)) return
      const mesh = o as THREE.Mesh
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    })
    this.steam.material.map?.dispose()
  }
}
