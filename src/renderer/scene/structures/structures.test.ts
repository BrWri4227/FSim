import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { FieldScenery } from '../FieldScenery'
import { StructureKit } from './StructureKit'
import { buildCarrier } from './carrier'
import { StructureMaterial } from './StructureMaterial'
import { BRIDGE_SHAPE, bridgeCableY, buildBridge, buildDam, buildRig } from './landmarks'
import { buildFireStation, buildFuelTank, buildHangar, buildOps, buildRadarMast, buildShelter, buildTower } from './airbaseBuildings'

function build(model: (kit: StructureKit) => void): THREE.Group {
  const kit = new StructureKit()
  model(kit)
  const group = kit.mount(new THREE.Group(), 'test', 0, 0, 0, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 1000)
  group.updateMatrixWorld(true)
  return group
}
const hits = (g: THREE.Object3D, from: [number, number, number], dir: [number, number, number], far: number) =>
  new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...dir).normalize(), 0, far).intersectObject(g, true)

describe('scenery structures', () => {
  it.each([
    ['bridge', buildBridge], ['dam', buildDam], ['platform', buildRig], ['carrier', buildCarrier],
    ['hangar', (k: StructureKit) => buildHangar(k, 100, 60, 20)],
    ['shelter', (k: StructureKit) => buildShelter(k, 26, 35, 11)],
    ['tower', (k: StructureKit) => buildTower(k, 38)],
    ['ops', (k: StructureKit) => buildOps(k, 130, 50, 10)],
    ['fire station', (k: StructureKit) => buildFireStation(k, 60, 50, 9)],
    ['fuel tank', (k: StructureKit) => buildFuelTank(k, 9, 12)],
    ['radar', (k: StructureKit) => buildRadarMast(k, 22)],
  ] as const)('%s is a sound mesh in at most two draws', (_name, model) => {
    const meshes: THREE.Mesh[] = []
    build(model).traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o) })
    expect(meshes.length).toBeGreaterThan(0)
    expect(meshes.length).toBeLessThanOrEqual(2)
    for (const { geometry: g } of meshes) {
      const p = g.getAttribute('position').array, n = g.getAttribute('normal').array
      expect(p.length % 9).toBe(0)
      expect(p.every(Number.isFinite)).toBe(true)
      let bad = 0
      for (let i = 0; i < n.length; i += 3) if (Math.abs(Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) - 1) > 0.01) bad++
      expect(bad).toBe(0)
      expect(p.length / 9).toBeLessThan(60000)
    }
  })

  it('leaves the main span open to fly under, and the road open through the towers', () => {
    const bridge = build(buildBridge)
    for (const x of [-450, -200, 0, 200, 450]) {
      for (const y of [8, 35, 65]) expect(hits(bridge, [x, y, -200], [0, 0, 1], 400)).toEqual([])
    }
    expect(hits(bridge, [400, 82, 6], [1, 0, 0], 200)).toEqual([])
  })

  it('hangs the cables from the tower tops down to the deck', () => {
    const { towerX, towerTopY, anchorX, roadY } = BRIDGE_SHAPE
    expect(bridgeCableY(towerX)).toBeCloseTo(towerTopY)
    expect(bridgeCableY(anchorX)).toBeCloseTo(roadY + 1)
    for (let x = 0; x <= anchorX; x += 10) expect(bridgeCableY(x)).toBeGreaterThan(roadY)
  })

  it('keeps shelters open at the door and clear around a parked jet', () => {
    const shelter = build(k => buildShelter(k, 26, 35, 11))
    // F-15-sized: 6.5 m half span, 5.6 m tall fin, nose at the door.
    for (const [y, z] of [[1.5, -6.5], [1.5, 6.5], [5.6, 0], [2, 0]] as const) {
      expect(hits(shelter, [-40, y, z], [1, 0, 0], 52)).toEqual([])
    }
  })

  it('disposes everything a session put in the scene', () => {
    const scene = new THREE.Scene()
    const fields = new FieldScenery(scene, 'NIGHT')
    fields.update(3)
    let live = 0
    fields.group.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      live++
      o.geometry.addEventListener('dispose', () => { live-- })
    })
    fields.dispose()
    // The traffic and road batches dispose twice, so only "none left" is checked.
    expect(live).toBeLessThanOrEqual(0)
    expect(scene.children).toHaveLength(0)
  })

  it('finds every hook of its shader patch against the installed three.js', () => {
    const mat = new StructureMaterial()
    const shader = {
      uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    } as THREE.WebGLProgramParametersWithUniforms
    mat.onBeforeCompile(shader)
    for (const mark of ['vPartPos = position']) expect(shader.vertexShader).toContain(mark)
    for (const mark of ['int part =', 'roughnessFactor = partRough', '+ partGlow']) expect(shader.fragmentShader).toContain(mark)
  })
})
