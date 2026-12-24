import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { AirframeMaterials } from '../core/AirframeKit'

/**
 * Geometry and maps baked by scripts/bake-f16.mjs. They are loaded before a jet
 * is built, because aircraft are built synchronously; without a complete set the
 * F-16 is built from code alone.
 *
 * Every baked mesh carries the name of the code-built mesh it replaces and stays
 * in that mesh's local space, so hinges, gear and damage never notice the swap.
 */
export interface BakedF16 {
  meshes: ReadonlyMap<string, { geometry: THREE.BufferGeometry; material: string }>
  normal: THREE.Texture
  orm: THREE.Texture
  pilotColor?: THREE.Texture
  pilotNormal?: THREE.Texture
}

/** Meshes the bake must contain to be usable. */
const REQUIRED = ['Fuselage', 'Radome', 'RightWing', 'LeftWing', 'VerticalTail', 'EngineNozzle', 'RightWingtipRail', 'LeftWingtipRail', 'PilotFigure', 'PilotDeck']

let assets: BakedF16 | null = null

export function bakedAssets(): BakedF16 | null { return assets }

export async function parseBakedModel(glb: ArrayBuffer): Promise<BakedF16['meshes']> {
  const gltf = await new GLTFLoader().parseAsync(glb, '')
  const meshes = new Map<string, { geometry: THREE.BufferGeometry; material: string }>()
  gltf.scene.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return
    const geometry = o.geometry as THREE.BufferGeometry
    // The bake's layout moves to the second UV set; the first is the paint atlas.
    const uv = geometry.getAttribute('uv')
    if (uv) { geometry.setAttribute('uv1', uv); geometry.deleteAttribute('uv') }
    meshes.set(o.name, { geometry, material: (o.material as THREE.Material).name })
  })
  return meshes
}

/** Use a baked set, or none (`null`). An incomplete set is refused. */
export function installF16Assets(next: BakedF16 | null): boolean {
  assets = next && REQUIRED.every(name => next.meshes.has(name)) ? next : null
  return assets !== null
}

/** fetch() refuses file:// in the packaged game; XHR does not. */
function bytes(url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', url)
    xhr.responseType = 'arraybuffer'
    xhr.timeout = 10_000 // the menu waits for this
    xhr.onload = () => {
      const ok = xhr.status === 200 || xhr.status === 0
      const body = xhr.response as ArrayBuffer | null
      if (ok && body && body.byteLength > 0) resolve(body)
      else reject(new Error(`${url}: status ${xhr.status}`))
    }
    xhr.ontimeout = () => reject(new Error(`${url}: timed out`))
    xhr.onerror = () => reject(new Error(`${url}: not found`))
    xhr.send()
  })
}

async function texture(url: string): Promise<THREE.Texture> {
  const image = await createImageBitmap(new Blob([await bytes(url)], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const t = new THREE.Texture(image)
  t.flipY = false
  t.channel = 1
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** Load the baked set. Resolves false, leaving the code-built F-16, if anything is missing. */
export async function preloadF16Assets(base = './models/f16c/'): Promise<boolean> {
  try {
    const [meshes, normal, orm, pilotColor, pilotNormal] = await Promise.all([
      bytes(`${base}f16c.glb`).then(parseBakedModel), texture(`${base}normal.webp`), texture(`${base}orm.webp`),
      texture(`${base}pilot_color.webp`), texture(`${base}pilot_normal.webp`),
    ])
    pilotColor.colorSpace = THREE.SRGBColorSpace
    return installF16Assets({ meshes, normal, orm, pilotColor, pilotNormal })
  } catch (e) {
    console.warn('F-16 baked model unavailable; using the code-built one.', e)
    return installF16Assets(null)
  }
}

/** Swap in the baked geometry by name and put the maps on this jet's own materials. */
export function applyBakedParts(root: THREE.Object3D, m: AirframeMaterials, details: Record<string, THREE.Material>, baked: BakedF16): void {
  const pilot = root.getObjectByName('ExteriorPilot')
  pilot?.clear()
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return
    const swap = baked.meshes.get(o.name)
    if (swap) o.geometry = swap.geometry.clone()
  })
  for (const [name, { geometry, material }] of baked.meshes) {
    const mat = details[material]
    if (!pilot || !mat) continue
    const mesh = new THREE.Mesh(geometry.clone(), mat)
    mesh.name = name
    mesh.castShadow = true
    pilot.add(mesh)
  }
  // The bake stores soft shadowing on the pilot, seat and nozzle as vertex colours.
  for (const mat of [m.nozzle, ...Object.values(details)]) (mat as THREE.MeshStandardMaterial).vertexColors = true
  const figure = details.pilot as THREE.MeshStandardMaterial
  figure.vertexColors = false
  figure.map = baked.pilotColor ?? null
  figure.normalMap = baked.pilotNormal ?? null
  figure.normalScale.set(1, -1)
  m.nozzle.flatShading = false
  for (const mat of [m.skin, m.accent]) {
    mat.normalMap = baked.normal
    // glTF textures are unflipped, so the green channel runs the other way.
    mat.normalScale.set(1, -1)
    mat.aoMap = baked.orm
    mat.roughnessMap = baked.orm
    mat.roughness = 1
  }
}

/** Fingerprint of the shape the bake was made from (mm precision, order-independent). */
export function f16SourceHash(root: THREE.Object3D): string {
  root.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const parts: string[] = []
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh) || !isBakedSource(o)) return
    const box = new THREE.Box3(), v = new THREE.Vector3(), sum = new THREE.Vector3()
    const pos = (o.geometry as THREE.BufferGeometry).getAttribute('position')
    const toRoot = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(toRoot); box.expandByPoint(v); sum.add(v) }
    sum.divideScalar(pos.count)
    parts.push(`${o.name}:${[...box.min.toArray(), ...box.max.toArray(), ...sum.toArray()].map(n => (Math.round(n * 1000) || 0)).join(',')}`)
  })
  let h = 0x811c9dc5
  for (const ch of parts.sort().join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193)
  return `${parts.length}-${(h >>> 0).toString(16)}`
}

/** Painted or fairing-grey meshes; the bake covers exactly these. */
export function isBakedSource(o: THREE.Mesh): boolean {
  return o.userData.f16Bake === true
}
