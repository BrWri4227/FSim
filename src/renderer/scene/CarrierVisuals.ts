import { deckCrew } from './GroundCrew'
import * as THREE from 'three'
import { carrierFinal } from '../mission/CarrierApproach'
import { HOOK, HOOK_ON_DECK_RAD } from '../physics/CarrierOps'
import type { AircraftState } from '../types/aircraft'
import { quatRotateVec } from '../utils/MathUtils'
import { BLAST_SHIELD, CARRIER, CATAPULTS, LANDING_AREA, LANDING_HALF_WIDTH_M, nearCarrier, onLine, WIRES_M } from './Carrier'
import { makeGlowSprite } from './Scenery'
import { LIGHT_AT } from './structures/carrier'

const DEG = Math.PI / 180
/** Glide path error that moves the ball off the end of the light. */
const BALL_RANGE_DEG = 0.9
/** The light is drawn no smaller than it looks from here, so it can be read on final. */
const FULL_SIZE_M = 110
const STEAM = 40
/** Time for a blast shield to rise or lower. */
const SHIELD_SEC = 2.5
const STEAM_SEC = 5
/** Time for a wire that has let go to be wound back across the deck. */
const REWIND_SEC = 4

type Jet = Pick<AircraftState, 'positionNED' | 'attitudeQuat' | 'deck' | 'ejected'>

const lit = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false })

/** The parts of the ship that move: landing light, wire in use, blast shields, catapult shuttle and steam. */
export class CarrierVisuals {
  readonly group = new THREE.Group()
  private readonly crew = deckCrew()
  private readonly light = new THREE.Group()
  private readonly ball = new THREE.Mesh(new THREE.SphereGeometry(0.6, 14, 10), lit(0xffb020))
  /** Both halves of each wire, drawn while a jet has it pulled out. */
  private readonly wires = WIRES_M.map(() => [0, 1].map(() => new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 6), new THREE.MeshStandardMaterial({ color: 0x9aa0a2 }))))
  private readonly catapults = CATAPULTS.map(() => {
    const steamAt = new THREE.BufferAttribute(new Float32Array(STEAM * 3), 3)
    const steam = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', steamAt),
      new THREE.PointsMaterial({ map: makeGlowSprite(), color: 0xdfe6ea, transparent: true, depthWrite: false, size: 5, opacity: 0.4 }))
    steam.frustumCulled = false
    const shuttle = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 1.4), new THREE.MeshStandardMaterial({ color: 0x35383a, metalness: 0.5, roughness: 0.5 }))
    return { shuttle, steam, steamAt, steamUntil: 0, steamLength: 0 }
  })
  /** Where each wire was last pulled out to, and when. */
  private readonly pulled = WIRES_M.map(() => ({ to: new THREE.Vector3(), at: -Infinity }))
  /** One per catapult, `up` 0 flush with the deck to 1 raised. */
  private readonly shields = CATAPULTS.map(() => ({ plate: new THREE.Group(), rams: new THREE.Group(), up: 0 }))
  private lastTime: number | null = null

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
    this.buildShields()
    this.group.add(this.crew.mesh, this.light, ...this.catapults.flatMap(c => [c.shuttle, c.steam]), ...this.wires.flat())
    parent.add(this.group)
  }

  private buildShields(): void {
    const { behindM, lengthM, widthM } = BLAST_SHIELD
    const steel = new THREE.MeshStandardMaterial({ color: 0x656e74, roughness: 0.75, metalness: 0.2 })
    const back = new THREE.MeshStandardMaterial({ color: 0x3a3f43, roughness: 0.8 })
    const panel = new THREE.BoxGeometry(widthM / 3 - 0.12, 0.1, lengthM)
    const rib = new THREE.BoxGeometry(0.2, 0.06, lengthM - 0.4)
    const ram = new THREE.CylinderGeometry(0.11, 0.11, 1, 8)
    this.shields.forEach(({ plate, rams }, i) => {
      const cat = CATAPULTS[i]!, hinge = onLine(cat, -behindM), mount = new THREE.Group()
      mount.position.set(CARRIER.east + hinge.right, CARRIER.deckM + 0.06, -CARRIER.north - hinge.fwd)
      mount.rotation.y = -cat.headingDeg * DEG
      for (const x of [-widthM / 3, 0, widthM / 3]) {
        const face = new THREE.Mesh(panel, steel)
        face.position.set(x, 0, lengthM / 2)
        const stiffener = new THREE.Mesh(rib, back)
        stiffener.position.set(x, -0.07, lengthM / 2)
        face.castShadow = true
        plate.add(face, stiffener)
        const strut = new THREE.Mesh(ram, back)
        strut.position.x = x
        rams.add(strut)
      }
      mount.add(plate, rams)
      this.group.add(mount)
    })
  }

  /** The shield behind a catapult rises once a jet is hooked up, and drops when it has gone. */
  private updateShields(jets: readonly Jet[], time: number): void {
    const dt = Math.max(0, time - (this.lastTime ?? time))
    this.lastTime = time
    const inUse = new Set(jets.flatMap(s => s.deck?.cat && s.deck.cat.phase !== 'spotting' ? [s.deck.cat.index] : []))
    this.shields.forEach((shield, i) => {
      const step = dt / SHIELD_SEC
      shield.up = THREE.MathUtils.clamp(shield.up + (inUse.has(i) ? step : -step), 0, 1)
      const angle = THREE.MathUtils.smoothstep(shield.up, 0, 1) * BLAST_SHIELD.raisedDeg * DEG
      shield.plate.rotation.x = -angle
      shield.rams.visible = shield.up > 0.02
      // Rams run from the back of the pit to two thirds of the way up the plate.
      const reach = BLAST_SHIELD.lengthM * 0.66, foot = BLAST_SHIELD.lengthM - 0.3
      const y = reach * Math.sin(angle), z = reach * Math.cos(angle) - foot
      for (const strut of shield.rams.children) {
        strut.position.set(strut.position.x, y / 2, foot + z / 2)
        strut.scale.y = Math.hypot(y, z)
        strut.rotation.x = Math.atan2(z, y)
      }
    })
  }

  /** `s` is the player's jet, which the landing light guides; `others` also work the wires and catapults. */
  update(s: AircraftState, time: number, others: readonly Jet[] = []): void {
    const [n, e] = s.positionNED
    this.group.visible = nearCarrier(n, e, 14000)
    if (!this.group.visible) return
    this.updateLight(s, n, e)
    const jets = [s, ...others].filter(jet => jet.deck && !jet.ejected)
    this.updateWires(jets, time)
    this.crew.mesh.visible = nearCarrier(n, e, 1000)
    if (this.crew.mesh.visible) {
      this.crew.stations.forEach((station, index) => {
        station.update(jets.find(j => j.deck?.cat?.index === index)?.deck?.cat?.phase, time)
      })
      this.crew.update(time)
    }
    this.updateCatapults(jets, time)
    this.updateShields(jets, time)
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

  private updateWires(jets: readonly Jet[], time: number): void {
    const reach = HOOK.aftM + HOOK.lengthM * Math.cos(HOOK_ON_DECK_RAD)
    this.wires.forEach((halves, index) => {
      const jet = jets.find(s => s.deck?.wire?.index === index)
      const pulled = this.pulled[index]!
      if (jet) {
        const [n, e, down] = jet.positionNED
        const nose = quatRotateVec(jet.attitudeQuat, [reach, 0, 0])
        pulled.to.set(e - nose[1], Math.max(CARRIER.deckM + 0.1, -down - 2.2), -(n - nose[0]))
        pulled.at = time
      }
      const wound = (time - pulled.at) / REWIND_SEC
      for (const mesh of halves) mesh.visible = wound >= 0 && wound < 1
      if (!halves[0]!.visible) return
      const hook = pulled.to.clone()
      if (!jet) {
        // Off the hook: it drops to the deck and winds back to where it lies ready.
        const rest = onLine(LANDING_AREA, WIRES_M[index]!)
        hook.setY(CARRIER.deckM + 0.1).lerp(new THREE.Vector3(CARRIER.east + rest.right, CARRIER.deckM + 0.1, -CARRIER.north - rest.fwd), wound)
      }
      halves.forEach((mesh, i) => {
        const end = onLine(LANDING_AREA, WIRES_M[index]!, (i ? 1 : -1) * (LANDING_HALF_WIDTH_M + 3))
        const at = new THREE.Vector3(CARRIER.east + end.right, CARRIER.deckM + 0.1, -CARRIER.north - end.fwd)
        const run = hook.clone().sub(at)
        mesh.scale.set(1, run.length(), 1)
        mesh.position.copy(at).addScaledVector(run, 0.5)
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), run.normalize())
      })
    })
  }

  private updateCatapults(jets: readonly Jet[], time: number): void {
    this.catapults.forEach((c, index) => {
      const line = CATAPULTS[index]!
      const cat = jets.find(s => s.deck?.cat?.index === index && s.deck.cat.phase !== 'spotting')?.deck?.cat
      c.shuttle.visible = !!cat
      if (cat) {
        const p = onLine(line, cat.along + 0.9)
        c.shuttle.position.set(CARRIER.east + p.right, CARRIER.deckM + 0.15, -CARRIER.north - p.fwd)
        c.shuttle.rotation.y = -line.headingDeg * DEG
        if (cat.phase === 'stroke') { c.steamUntil = time + STEAM_SEC; c.steamLength = cat.along }
      }
      const left = c.steamUntil - time
      c.steam.visible = left > 0 && left <= STEAM_SEC
      if (!c.steam.visible) return
      const age = 1 - left / STEAM_SEC
      c.steam.material.opacity = 0.4 * (1 - age)
      c.steam.material.size = 3 + 8 * age
      for (let i = 0; i < STEAM; i++) {
        const p = onLine(line, c.steamLength * i / STEAM, Math.sin(i * 7.3) * (0.4 + 2 * age))
        c.steamAt.setXYZ(i, CARRIER.east + p.right, CARRIER.deckM + 0.6 + (1 + Math.sin(i * 3.1)) * 2.5 * age, -CARRIER.north - p.fwd)
      }
      c.steamAt.needsUpdate = true
    })
  }

  dispose(): void {
    this.crew.mesh.dispose()
    this.group.removeFromParent()
    this.group.traverse(o => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Points)) return
      const mesh = o as THREE.Mesh
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    })
    for (const { steam } of this.catapults) steam.material.map?.dispose()
  }
}
