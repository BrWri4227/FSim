import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { ControlSurfaceTag } from '../core/AirframeKit'
import { applyDamageTint, createNozzlePoints, createPlaceholderAircraftMesh, getGroundClearance } from '../../scene/PlaceholderMeshes'
import { TIME_OF_DAY } from '../../scene/TimeOfDay'
import { setSkyReflection, skyReflection } from '../core/SkyReflection'
import { f16SourceHash, installF16Assets, parseBakedModel, type BakedF16 } from './F16Assets'
import { F16CExterior } from './F16CExterior'
import { ATLAS_H_M, ATLAS_W_M } from './F16Paint'
import { F16_VARIANTS, getF16Variant, setF16Variant, type F16Variant } from './f16Variant'

const ASSET_DIR = join(process.cwd(), 'src/renderer/public/models/f16c')

let baked: BakedF16 | null = null

/** Read the shipped model; tests that need it call this in beforeAll. */
async function loadBaked(): Promise<void> {
  const file = readFileSync(join(ASSET_DIR, 'f16c.glb'))
  const glb = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
  baked = { meshes: await parseBakedModel(glb), normal: new THREE.Texture(), orm: new THREE.Texture() }
}

afterEach(() => {
  setF16Variant('blender')
  installF16Assets(null)
})

function build(variant: F16Variant): THREE.Group {
  if (variant === 'blender') expect(installF16Assets(baked), 'baked set is complete').toBe(true)
  setF16Variant(variant)
  const jet = createPlaceholderAircraftMesh('f16c', 'USA')
  jet.updateMatrixWorld(true)
  return jet
}

function meshes(root: THREE.Object3D): THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] {
  const out: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = []
  root.traverse(o => { if (o instanceof THREE.Mesh) out.push(o) })
  return out
}

const triangles = (root: THREE.Object3D) => meshes(root).reduce((n, { geometry: g }) => n + (g.index ?? g.getAttribute('position')).count / 3, 0)
const names = (root: THREE.Object3D) => meshes(root).map(m => m.name).sort()

function controlTags(root: THREE.Object3D): string[] {
  const out: string[] = []
  root.traverse(o => {
    const tag = o.userData.controlSurface as ControlSurfaceTag | undefined
    if (tag) out.push(`${tag.role}:${tag.side}`)
  })
  return out.sort()
}

function expectCodeBuilt(assets: BakedF16 | null): void {
  const code = build('code')
  expect(installF16Assets(assets)).toBe(false)
  setF16Variant('blender')
  const jet = createPlaceholderAircraftMesh('f16c', 'USA')
  expect(names(jet)).toEqual(names(code))
  expect(triangles(jet)).toBe(triangles(code))
}

/** Atlas regions in metres: [u0, v0, u1, v1]. */
const REGIONS = { top: [0, 0, 10, 16], bottom: [10, 0, 20, 16], right: [0, 16, 16, 20.8], left: [0, 20.8, 16, 25.6] } as const

interface Painted { mesh: string; centre: THREE.Vector3; normal: THREE.Vector3; region: string | undefined }

/** Every skin triangle in airframe space, with the one atlas region holding all its UVs. */
function paintedTriangles(jet: F16CExterior): Painted[] {
  jet.updateMatrixWorld(true)
  return meshes(jet).filter(m => m.material === jet.skinMaterial).flatMap(m => {
    const pos = m.geometry.getAttribute('position'), uv = m.geometry.getAttribute('uv'), index = m.geometry.index
    return Array.from({ length: (index ?? pos).count / 3 }, (_, t) => {
      const ids = [0, 1, 2].map(k => index ? index.getX(t * 3 + k) : t * 3 + k)
      const [a, b, c] = ids.map(i => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]
      const tri = new THREE.Triangle(a, b, c)
      const region = Object.entries(REGIONS).find(([, [u0, v0, u1, v1]]) => ids.every(i => {
        const u = uv.getX(i) * ATLAS_W_M, v = uv.getY(i) * ATLAS_H_M
        return u >= u0 - 1e-3 && u <= u1 + 1e-3 && v >= v0 - 1e-3 && v <= v1 + 1e-3
      }))
      return { mesh: m.name, centre: tri.getMidpoint(new THREE.Vector3()), normal: tri.getNormal(new THREE.Vector3()), region: region?.[0] }
    })
  })
}

describe('F-16 variants', () => {
  it("defaults to 'blender'", () => expect(getF16Variant()).toBe('blender'))

  it("'current' has none of the upgrades", () => {
    const jet = build('current')
    expect(jet.getObjectByName('ExteriorPilot')).toBeUndefined()
    for (const { material } of meshes(jet)) {
      if (!(material instanceof THREE.MeshStandardMaterial)) continue
      expect(material.normalMap).toBeNull()
      expect(material.envMap).toBeNull()
    }
  })

  for (const variant of F16_VARIANTS) {
    describe(variant, () => {
      if (variant === 'blender') beforeAll(loadBaked)

      it('length, span and height within 6% of the real aircraft', () => {
        const size = new THREE.Box3().setFromObject(build(variant)).getSize(new THREE.Vector3())
        expect(Math.abs(size.z - 15.06) / 15.06).toBeLessThan(0.06)
        expect(Math.abs(size.x - 9.45) / 9.45).toBeLessThan(0.06)
        expect(Math.abs(size.y - 4.88) / 4.88).toBeLessThan(0.06)
      })

      it('ground clearance table matches, gear down and up', () => {
        const jet = build(variant)
        expect(Math.abs(-new THREE.Box3().setFromObject(jet).min.y - getGroundClearance('f16c', true))).toBeLessThan(0.03)
        jet.getObjectByName('gear-group')!.visible = false
        const airframe = new THREE.Box3()
        jet.traverseVisible(o => { if (o instanceof THREE.Mesh) airframe.expandByObject(o) })
        expect(Math.abs(-airframe.min.y - getGroundClearance('f16c', false))).toBeLessThan(0.03)
      })

      it('one nozzle anchor, on the visible nozzle', () => {
        const jet = build(variant)
        const anchors = createNozzlePoints(jet)
        expect(anchors).toHaveLength(1)
        const anchor = anchors[0]!.getWorldPosition(new THREE.Vector3())
        expect(anchor.distanceTo(jet.getObjectByName('EngineNozzle')!.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.05)
      })

      it("same control surfaces as 'current'", () => {
        const tags = controlTags(build('current'))
        expect(tags.length).toBeGreaterThan(0)
        expect(controlTags(build(variant))).toEqual(tags)
      })
    })
  }

  it('paints every skin triangle from a single atlas region', () => {
    const tris = paintedTriangles(new F16CExterior({ variant: 'code' }))
    expect(tris.length).toBeGreaterThan(1000)
    expect(tris.filter(t => !t.region).map(t => t.mesh)).toEqual([])
  })

  it('paints the fuselage top from the top view and its belly from the bottom view', () => {
    // An inside-out shell swaps the two.
    const flat = paintedTriangles(new F16CExterior({ variant: 'code' })).filter(t => t.mesh === 'Fuselage' && Math.abs(t.normal.y) > 0.8)
    const upper = flat.filter(t => t.centre.y > 0.3), lower = flat.filter(t => t.centre.y < -0.3)
    expect(upper.length).toBeGreaterThan(20)
    expect(lower.length).toBeGreaterThan(20)
    expect(new Set(upper.map(t => t.region))).toEqual(new Set(['top']))
    expect(new Set(lower.map(t => t.region))).toEqual(new Set(['bottom']))
  })

  it("'blender' without assets builds the 'code' jet", () => expectCodeBuilt(null))

  it('reflects a darker sky at night', () => {
    const brightness = () => (skyReflection().image.data as unknown as Float32Array).reduce((sum, v, i) => i % 4 === 3 ? sum : sum + v, 0)
    try {
      setSkyReflection(TIME_OF_DAY.DAY.sky)
      const day = brightness()
      setSkyReflection(TIME_OF_DAY.NIGHT.sky)
      expect(brightness()).toBeLessThan(day * 0.5)
    } finally {
      setSkyReflection(TIME_OF_DAY.DAY.sky)
    }
  })
})

describe('F-16 baked assets', () => {
  beforeAll(loadBaked)

  it("a set missing a required part builds the 'code' jet", () => {
    const partial = new Map(baked!.meshes)
    expect(partial.delete('Fuselage')).toBe(true)
    expectCodeBuilt({ ...baked!, meshes: partial })
  })

  it('were made from the current shape', () => {
    const manifest = JSON.parse(readFileSync(join(ASSET_DIR, 'manifest.json'), 'utf8')) as { sourceHash: string }
    expect(manifest.sourceHash, 'stale bake: run node scripts/bake-f16.mjs')
      .toBe(f16SourceHash(new F16CExterior({ landingGearDown: true, variant: 'code' })))
  })

  it('stay inside the triangle and file size limits', () => {
    const count = triangles(build('blender'))
    expect(count).toBeGreaterThan(triangles(build('code')))
    expect(count).toBeLessThan(30_000)
    const bytes = readdirSync(ASSET_DIR).reduce((n, f) => n + statSync(join(ASSET_DIR, f)).size, 0)
    expect(bytes).toBeLessThan(5 * 1024 * 1024)
  })

  it("fire on one jet leaves another's materials alone", () => {
    const burning = build('blender'), healthy = build('blender')
    const glow = (jet: THREE.Group) => meshes(jet).map(m => m.material instanceof THREE.MeshStandardMaterial ? m.material.emissive.getHex() : null)
    const before = glow(healthy)
    applyDamageTint(burning, 1, true)
    expect(glow(burning)).not.toEqual(before)
    expect(glow(healthy)).toEqual(before)
  })
})
