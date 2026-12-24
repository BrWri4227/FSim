import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { ControlSurfaceTag, ProceduralAirframe } from './AirframeKit'
import { applyDamageTint, createExterior, createNozzlePoints, createPlaceholderAircraftMesh, getGroundClearance } from '../../scene/PlaceholderMeshes'
import { TIME_OF_DAY } from '../../scene/TimeOfDay'
import { BakedMap, installJetAssets, installPilotAssets, jetSourceHash, parseBakedModel, type BakedMeshes } from './JetAssets'
import { jetLayout, jetPaintHash } from './JetDetails'
import { atlasLayout } from './JetPaint'
import { DETAILED_JETS, type DetailedJetId } from './JetSpecs'
import { getJetVariant, JET_VARIANTS, setJetVariant, type JetVariant } from './jetVariant'
import { setSkyReflection, skyReflection } from './SkyReflection'

const MODELS = join(process.cwd(), 'src/renderer/public/models')

const blank = () => new BakedMap(null, [128, 128, 128])
let pilot: BakedMeshes
const jets = new Map<DetailedJetId, BakedMeshes>()

/** Read the shipped models. */
beforeAll(async () => {
  const read = (file: string) => {
    const f = readFileSync(join(MODELS, file))
    return parseBakedModel(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer)
  }
  pilot = await read('pilot/pilot.glb')
  await Promise.all(DETAILED_JETS.map(async id => { jets.set(id, await read(`${id}/${id}.glb`)) }))
})

afterEach(() => {
  setJetVariant('blender')
  installPilotAssets(null)
  for (const id of DETAILED_JETS) installJetAssets(id, null)
})

const install = (id: DetailedJetId, meshes = jets.get(id)!) => installJetAssets(id, { meshes, paint: blank(), normal: blank(), orm: blank() })
const installPilot = () => installPilotAssets({ meshes: pilot, color: blank(), normal: blank() })

function build(id: DetailedJetId, variant: JetVariant): THREE.Group {
  if (variant === 'blender') {
    expect(installPilot(), 'pilot set is complete').toBe(true)
    expect(install(id), 'baked set is complete').toBe(true)
  }
  setJetVariant(variant)
  const jet = createPlaceholderAircraftMesh(id, 'USA')
  jet.updateMatrixWorld(true)
  // Never let a silent fallback pass for the baked jet.
  if (variant !== 'current') expect(jet.getObjectByName('PilotFigure') !== undefined).toBe(variant === 'blender')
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

/** The jet as it builds now is the one made in code. */
function expectCodeBuilt(id: DetailedJetId): void {
  setJetVariant('blender')
  const jet = createPlaceholderAircraftMesh(id, 'USA'), code = build(id, 'code')
  expect(names(jet)).toEqual(names(code))
  expect(triangles(jet)).toBe(triangles(code))
}

interface Painted { mesh: string; centre: THREE.Vector3; normal: THREE.Vector3; area: number; region: string | undefined }

/** Every skin triangle in airframe space, with the one atlas region holding all its UVs. */
function paintedTriangles(jet: ProceduralAirframe, id: DetailedJetId): Painted[] {
  jet.updateMatrixWorld(true)
  const l = jetLayout(jet, id)
  return meshes(jet).filter(m => m.material === jet.mats.skin).flatMap(m => {
    const pos = m.geometry.getAttribute('position'), uv = m.geometry.getAttribute('uv'), index = m.geometry.index
    return Array.from({ length: (index ?? pos).count / 3 }, (_, t) => {
      const ids = [0, 1, 2].map(k => index ? index.getX(t * 3 + k) : t * 3 + k)
      const [a, b, c] = ids.map(i => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]
      const tri = new THREE.Triangle(a, b, c)
      const region = Object.entries(l.views).find(([, r]) => ids.every(i => {
        const u = uv.getX(i) * l.w, v = uv.getY(i) * l.h
        return u >= r.u - 1e-3 && u <= r.u + r.w + 1e-3 && v >= r.v - 1e-3 && v <= r.v + r.h + 1e-3
      }))
      return { mesh: m.name, centre: tri.getMidpoint(new THREE.Vector3()), normal: tri.getNormal(new THREE.Vector3()), area: tri.getArea(), region: region?.[0] }
    })
  })
}

it("the game flies 'blender'", () => expect(getJetVariant()).toBe('blender'))

it('keeps every painted texture within 2048 × 2560', () => {
  const l = atlasLayout({ halfW: 9, z0: -12, z1: 12, yTop: 4, yBot: -2 })
  expect(Math.max(l.w * l.pxPerM / 2048, l.h * l.pxPerM / 2560)).toBeLessThanOrEqual(1.0001)
})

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

describe.each(DETAILED_JETS)('%s', id => {
  it("'current' has none of the upgrades", () => {
    const jet = build(id, 'current')
    expect(jet.getObjectByName('ExteriorPilot')).toBeUndefined()
    for (const { material } of meshes(jet)) {
      if (!(material instanceof THREE.MeshStandardMaterial)) continue
      expect(material.normalMap).toBeNull()
      expect(material.envMap).toBeNull()
    }
  })

  it.each(JET_VARIANTS)("'%s' keeps the size, clearance, nozzles and controls", variant => {
    const plain = build(id, 'current'), jet = build(id, variant)
    const size = (g: THREE.Object3D) => new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3())
    const a = size(plain), b = size(jet)
    for (const k of ['x', 'y', 'z'] as const) expect(Math.abs(a[k] - b[k]) / a[k], k).toBeLessThan(0.02)

    expect(controlTags(jet)).toEqual(controlTags(plain))
    expect(controlTags(jet).length).toBeGreaterThan(0)

    const anchors = createNozzlePoints(jet), nozzles = meshes(jet).filter(m => /Nozzle$/.test(m.name))
    expect(anchors).toHaveLength(nozzles.length)
    for (const p of anchors) {
      const at = p.getWorldPosition(new THREE.Vector3())
      expect(Math.min(...nozzles.map(n => n.getWorldPosition(new THREE.Vector3()).distanceTo(at)))).toBeLessThan(0.05)
    }

    expect(Math.abs(-new THREE.Box3().setFromObject(jet).min.y - getGroundClearance(id, true))).toBeLessThan(0.03)
    jet.getObjectByName('gear-group')!.visible = false
    const airframe = new THREE.Box3()
    jet.traverseVisible(o => { if (o instanceof THREE.Mesh) airframe.expandByObject(o) })
    expect(Math.abs(-airframe.min.y - getGroundClearance(id, false))).toBeLessThan(0.03)
  })

  it.each(['code', 'blender'] as const)("'%s' paints every skin triangle from one view, tops from above", variant => {
    if (variant === 'blender') { installPilot(); install(id) }
    const tris = paintedTriangles(createExterior(id, variant), id)
    expect(tris.length).toBeGreaterThan(1000)
    expect(tris.filter(t => !t.region).map(t => t.mesh)).toEqual([])
    // An inside-out shell swaps top and bottom. The cockpit cut leaves zero-area slivers facing anywhere.
    const flat = tris.filter(t => /^(Forward)?Fuselage$/.test(t.mesh) && Math.abs(t.normal.y) > 0.8 && t.area > 1e-5)
    const upper = flat.filter(t => t.centre.y > 0.45), lower = flat.filter(t => t.centre.y < -0.3)
    expect(upper.length).toBeGreaterThan(10)
    expect(new Set(upper.map(t => t.region))).toEqual(new Set(['top']))
    expect(new Set(lower.map(t => t.region)).has('top')).toBe(false)
  })

  it('sizes the fallback paint to its pixels, which are made only when read', () => {
    const image = createExterior(id, 'code').mats.skin.map!.image as { width: number; height: number; data: Uint8Array }
    expect(image.data.length).toBe(image.width * image.height * 4)
  })

  it('falls back to the code-built jet without its files, a painted part or the pilot', () => {
    expectCodeBuilt(id)
    installPilot()
    const partial = new Map(jets.get(id))
    expect(partial.delete('RightWing')).toBe(true)
    install(id, partial)
    expectCodeBuilt(id)
    install(id)
    installPilotAssets(null)
    expectCodeBuilt(id)
  })

  it('ships files baked from the current shape and paint', () => {
    const manifest = JSON.parse(readFileSync(join(MODELS, id, 'manifest.json'), 'utf8')) as { sourceHash: string; paintHash: string }
    const jet = createExterior(id, 'code')
    const now = { sourceHash: jetSourceHash(jet), paintHash: jetPaintHash(jet, id) }
    expect({ sourceHash: manifest.sourceHash, paintHash: manifest.paintHash }, `stale bake: run node scripts/bake-jets.mjs ${id}`).toEqual(now)
  })

  it('stays inside the triangle and file size limits', () => {
    const count = triangles(build(id, 'blender'))
    expect(count).toBeGreaterThan(triangles(build(id, 'code')))
    expect(count).toBeLessThan(34_000)
    const bytes = readdirSync(join(MODELS, id)).reduce((n, f) => n + statSync(join(MODELS, id, f)).size, 0)
    expect(bytes).toBeLessThan(1.5 * 1024 * 1024)
  })

  it("fire on one jet leaves another's materials alone", () => {
    const burning = build(id, 'blender'), healthy = build(id, 'blender')
    const glow = (jet: THREE.Group) => meshes(jet).map(m => m.material instanceof THREE.MeshStandardMaterial ? m.material.emissive.getHex() : null)
    const before = glow(healthy)
    applyDamageTint(burning, 1, true)
    expect(glow(burning)).not.toEqual(before)
    expect(glow(healthy)).toEqual(before)
  })
})
