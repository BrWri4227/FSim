import { CARRIER } from './Carrier'
import { buildCarrier } from './structures/carrier'
import { BRIDGE, DAM, RIG } from '../mission/Excursion'
import type { TimeOfDayPreset } from './TimeOfDay'
import { makeGlowSprite } from './Scenery'
import * as THREE from 'three'
import { FIELDS, HOME, type Field } from './Fields'
import { windNEDAt } from '../physics/WeatherState'
import { StructureKit, Surface } from './structures/StructureKit'
import { StructureMaterial } from './structures/StructureMaterial'
import { buildBridge, buildDam, buildRig, RIG_SHAPE } from './structures/landmarks'
import { aimWindsock, buildFuelTank, buildHangar, buildTower, buildWindsock } from './structures/airbaseBuildings'

const pose = new THREE.Object3D()
const tint = new THREE.Color()

/** Satellite airfields, perimeter roads and the landmarks. */
export class FieldScenery {
  readonly group = new THREE.Group()
  private readonly lamps = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
    size: 4, map: makeGlowSprite(), transparent: true, depthWrite: false, sizeAttenuation: false,
    vertexColors: true, blending: THREE.AdditiveBlending,
  }))
  private readonly structureMat = new StructureMaterial()
  private readonly lampAt: number[] = []
  private readonly lampColor: number[] = []
  /** Gas flare on the ocean platform. */
  private readonly flame = new THREE.Group()
  private readonly socks: THREE.Object3D[] = []
  private readonly lots: THREE.InstancedMesh[] = []
  private readonly traffic = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 60)

  constructor(scene: THREE.Scene, time: TimeOfDayPreset) {
    const night = time === 'DAY' ? 0 : time === 'NIGHT' ? 1 : 0.5
    this.lamps.material.size = 1.8 + 1.4 * night
    this.lamps.material.opacity = 0.24 + 0.46 * night
    this.structureMat.setNight(night)
    for (const field of FIELDS) this.build(field)
    this.landmarks()
    const positions = this.lampAt, colors = this.lampColor
    for (const field of FIELDS) {
      if (field === HOME) continue
      for (const side of [-1, 1]) {
        for (let z = -field.half; z <= field.half; z += 50) {
          positions.push(field.east + side * 31, field.elevation + 0.38, -field.north + z)
          colors.push(1, 0.92, 0.75)
        }
        for (let x = -26; x <= 26; x += 4) {
          positions.push(field.east + x, field.elevation + 0.35, -field.north + side * field.half)
          colors.push(0.08, 1, 0.32)
        }
      }
    }
    this.lamps.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    this.lamps.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    this.group.add(this.lamps)
    this.traffic.castShadow = true
    this.traffic.frustumCulled = false
    this.group.add(this.traffic)
    scene.add(this.group)
  }

  /** Mount a kit and add its lamps to the shared night glow. */
  private mount(kit: StructureKit, name: string, x: number, y: number, z: number, detailM: number): void {
    kit.mount(this.group, name, x, y, z, this.structureMat, detailM)
    for (const g of kit.glows) {
      this.lampAt.push(x + g.x, y + g.y, z + g.z)
      tint.setHex(g.color)
      this.lampColor.push(tint.r, tint.g, tint.b)
    }
  }

  private landmarks(): void {
    const all = [
      ['Lake Bridge', BRIDGE, buildBridge, 4500],
      ['South Dam', DAM, buildDam, 4000],
      ['Ocean Platform', RIG, buildRig, 3500],
      ['Carrier', CARRIER, buildCarrier, 3500],
    ] as const
    for (const [name, at, model, detailM] of all) {
      const kit = new StructureKit()
      model(kit)
      this.mount(kit, name, at.east, 0, -at.north, detailM)
    }
    const [x, y, z] = RIG_SHAPE.flare.tip
    this.flame.position.set(RIG.east + x, y + 2, z - RIG.north)
    for (const [radius, height, color, opacity] of [[2.6, 15, 0xff5a10, 0.6], [1.5, 9, 0xffc850, 0.9]] as const) {
      const profile = [[0.25, 0], [0.8, 0.12], [1, 0.28], [0.8, 0.5], [0.4, 0.78], [0, 1]] as const
      const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r * radius, h * height)), 14)
      this.flame.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        color, transparent: true, opacity, depthWrite: false, toneMapped: false,
      })))
    }
    this.lampAt.push(this.flame.position.x, y + 7, this.flame.position.z)
    this.lampColor.push(1, 0.5, 0.15)
    this.group.add(this.flame)
  }

  /** Buildings of a satellite field, east of its runway. */
  private buildings(field: Field): void {
    const kit = new StructureKit()
    const tints = [0xa3adb0, 0xb3ab96, 0x93a49a]
    for (let i = 0; i < 5; i++) {
      kit.at(212, 0, (i - 2) * 75, () => buildHangar(kit, 56, 53, 14, tints[i % 3]))
    }
    kit.at(130, 0, -285, () => buildTower(kit, 30))
    for (const x of [200, 226]) kit.at(x, 0, -290, () => buildFuelTank(kit, 7, 9))
    kit.cylinder(-48, 0, field.half - 150, 0.1, 0.08, 6, 8, [0xe4e4de, Surface.PLAIN])
    this.mount(kit, field.name + ' buildings', field.east, field.elevation, -field.north, 2500)
    this.lampAt.push(field.east + 130, field.elevation + 31, -field.north - 285)
    this.lampColor.push(1, 0.1, 0.05)
    const sock = buildWindsock(this.structureMat)
    sock.position.set(field.east - 48, field.elevation + 5.8, -field.north + field.half - 150)
    this.group.add(sock)
    this.socks.push(sock)
  }

  private build(field: Field): void {
    const lot = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 800)
    lot.position.set(field.east, field.elevation, -field.north)
    let index = 0
    function box(x: number, y: number, z: number, width: number, height: number, depth: number, color: number) {
      pose.position.set(x, y, z)
      pose.scale.set(width, height, depth)
      pose.updateMatrix()
      lot.setMatrixAt(index, pose.matrix)
      lot.setColorAt(index++, tint.setHex(color))
    }
    const length = field.half
    if (field !== HOME) {
      const paint = 0xf5f0d8
      box(0, 0, 0, 60, 0.16, length * 2, 0x343942)
      box(155, 0, 0, 175, 0.13, 510, 0x717375)
      for (let z = -length + 130; z < length - 100; z += 60) box(0, 0.115, z, 1.3, 0.04, 30, paint)
      for (const side of [-1, 1]) {
        box(side * 28, 0.11, 0, 0.8, 0.04, length * 2, paint)
        for (let i = -5; i <= 5; i++) {
          if (i) box(i * 4.6, 0.12, side * (length - 35), 2.9, 0.05, 35, paint)
        }
        for (const x of [-13, 13]) box(x, 0.13, side * (length - 300), 6, 0.04, 44, paint)
        box(80, 0, side * 205, 105, 0.14, 26, 0x545759)
        box(97, 0, side * (length / 2 + 95), 24, 0.14, length - 180, 0x545759)
        box(60, 0, side * (length - 45), 80, 0.14, 25, 0x545759)
      }
      this.buildings(field)
    }
    // The west perimeter road lies entirely on the flat pad.
    const x = field === HOME ? -1150 : -470
    box(x, 0, 0, 12, 0.15, length * 2, 0x4c4b46)
    for (let z = -length; z < length; z += 30) {
      box(x, 0.1, z, 0.28, 0.05, 12, 0xd6c082)
      box(x + 18, 1.3, z, 0.22, 2.6, 0.22, 0x706b5a)
    }
    for (const y of [0.75, 2.1]) box(x + 18, y, 0, 0.11, 0.13, 2 * length, 0x918e83)
    for (let z = -length; z <= length; z += 100) {
      box(x - 16, 6.5, z, 0.42, 13, 0.42, 0x675445)
      box(x - 16, 12, z, 6, 0.35, 0.3, 0x675445)
    }
    for (const dx of [-2.4, 0, 2.4]) box(x - 16 + dx, 12.2, 0, 0.085, 0.085, length * 2, 0x24292e)
    lot.count = index
    lot.receiveShadow = lot.castShadow = true
    this.group.add(lot)
    this.lots.push(lot)
  }

  update(time: number): void {
    const flicker = 1 + 0.16 * Math.sin(time * 11) + 0.1 * Math.sin(time * 23.7)
    const [windN, windE] = windNEDAt(0)
    this.flame.scale.set(2 - flicker, flicker, 2 - flicker)
    this.flame.rotation.set(Math.min(0.9, Math.hypot(windN, windE) / 14), windN || windE ? Math.atan2(windE, -windN) : 0, 0, 'YXZ')
    for (const sock of this.socks) aimWindsock(sock, windN, windE)
    let index = 0
    for (const f of FIELDS) {
      for (let i = 0; i < 6; i++) {
        const dir = i % 2 ? 1 : -1
        const z = dir * ((time * (dir === 1 ? 21 : 17) + 537 * i) % (2 * f.half) - f.half)
        const x = f.east + (f === HOME ? -1150 : -470) + 3 * dir
        for (const roof of [false, true]) {
          pose.position.set(x, f.elevation + (roof ? 1.85 : 0.8), z - f.north)
          pose.scale.set(2.3, roof ? 0.8 : 1.4, roof ? 3 : 5.5)
          pose.updateMatrix()
          this.traffic.setMatrixAt(index, pose.matrix)
          this.traffic.setColorAt(index++, tint.setHex(roof ? 0x263744 : [0xb93e27, 0xede7cd, 0x386188][i % 3]!))
        }
      }
    }
    this.traffic.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    this.group.removeFromParent()
    this.lamps.geometry.dispose()
    this.lamps.material.map?.dispose()
    this.lamps.material.dispose()
    this.group.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
    for (const m of this.flame.children) ((m as THREE.Mesh).material as THREE.Material).dispose()
    this.structureMat.dispose()
    for (const batch of [...this.lots, this.traffic]) {
      batch.dispose()
      batch.geometry.dispose()
      ;(batch.material as THREE.Material).dispose()
    }
  }
}
