import { BRIDGE, DAM, RIG } from '../mission/Excursion'
import type { TimeOfDayPreset } from './TimeOfDay'
import { makeGlowSprite } from './Scenery'
import * as THREE from 'three'
import { FIELDS, HOME, type Field } from './Fields'

const pose = new THREE.Object3D()
const tint = new THREE.Color()

/** One instanced batch per airfield, in its local east/up/south frame. */
export class FieldScenery {
  readonly group = new THREE.Group()
  private readonly lamps = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
    size: 4, map: makeGlowSprite(), transparent: true, depthWrite: false, sizeAttenuation: false,
    vertexColors: true, blending: THREE.AdditiveBlending,
  }))
  private readonly lots: THREE.InstancedMesh[] = []
  private readonly traffic = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 60)

  constructor(scene: THREE.Scene, time: TimeOfDayPreset) {
    const night = time === 'DAY' ? 0 : time === 'NIGHT' ? 1 : 0.5
    this.lamps.material.size = 1.8 + 1.4 * night
    this.lamps.material.opacity = 0.24 + 0.46 * night
    for (const field of FIELDS) this.build(field)
    this.landmarks()
    const positions: number[] = [], colors: number[] = []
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

  private landmarks(): void {
    const batch = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 140)
    let i = 0
    function box(x: number, y: number, n: number, w: number, h: number, depth: number, color: number) {
      pose.position.set(x, y, -n)
      pose.scale.set(w, h, depth)
      pose.updateMatrix()
      batch.setMatrixAt(i, pose.matrix)
      batch.setColorAt(i++, tint.setHex(color))
    }
    box(BRIDGE.east, 74, BRIDGE.north, 3200, 9, 35, 0x565c62)
    for (let x = -1500; x <= 1500; x += 125) {
      box(BRIDGE.east + x, 35, BRIDGE.north, 15, 76, 26, 0xb3afa3)
      box(BRIDGE.east + x, 80, BRIDGE.north, 77, 4, 2, 0xfbeaaf)
    }
    for (const side of [-1, 1]) {
      box(BRIDGE.east + side * 500, 145, BRIDGE.north, 22, 140, 14, 0xb74229)
      for (const edge of [-1, 1]) box(RIG.east + side * 50, 33, RIG.north + edge * 42, 12, 65, 12, 0xfcb438)
    }
    box(DAM.east, 42, DAM.north, 2100, 88, 65, 0x949797)
    for (let x = -700; x <= 700; x += 100) box(DAM.east + x, 52, DAM.north, 24, 105, 88, 0x70767a)
    box(RIG.east, 67, RIG.north, 132, 12, 113, 0xcd582d)
    box(RIG.east, 123, RIG.north, 21, 110, 21, 0xffcf69)
    box(RIG.east + 32, 84, RIG.north, 34, 25, 65, 0xe9eeee)
    batch.count = i
    batch.castShadow = batch.receiveShadow = true
    this.lots.push(batch)
    this.group.add(batch)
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
      for (let z = -150; z <= 150; z += 75) {
        box(212, 6, z, 53, 12, 56, 0x929a9a)
        box(212, 12.6, z, 55, 1.4, 58, 0x515961)
        box(185, 5, z, 1.2, 10, 44, 0x394552)
      }
      box(130, 12, -285, 10, 24, 10, 0xe5d8c3)
      box(130, 25, -285, 18, 5, 18, 0x223949)
      box(130, 28, -285, 19, 1, 19, 0xce5a32)
      box(130, 33, -285, 0.5, 10, 0.5, paint)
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
    for (const batch of [...this.lots, this.traffic]) {
      batch.dispose()
      batch.geometry.dispose()
      ;(batch.material as THREE.Material).dispose()
    }
  }
}
