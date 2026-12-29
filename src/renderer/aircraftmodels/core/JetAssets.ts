import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { AirframeMaterials } from './AirframeKit'
import { DETAILED_JETS, type DetailedJetId } from './JetSpecs'

/**
 * Geometry and maps baked by scripts/bake-jets.mjs. They are loaded before a jet
 * is built, because aircraft are built synchronously; without a complete set a
 * jet is built from code alone. The pilot and seat are one set shared by all.
 *
 * Every baked mesh carries the name of the code-built mesh it replaces and stays
 * in that mesh's local space, so hinges, gear and damage never notice the swap.
 */
export interface BakedMesh { geometry: THREE.BufferGeometry; material: string }
export type BakedMeshes = ReadonlyMap<string, BakedMesh>

export interface BakedJet {
  meshes: BakedMeshes
  paint: BakedMap
  normal: BakedMap
  orm: BakedMap
  /** Painted meshes with their atlas UVs laid out, filled in as they are first built. */
  projected: Map<string, THREE.BufferGeometry>
}

export interface BakedPilot { meshes: BakedMeshes; color: BakedMap; normal: BakedMap }

/** Meshes a set must contain to be usable; the painted ones are checked against the model. */
const REQUIRED_JET = ['PilotDeck']
const REQUIRED_PILOT = ['PilotFigure', 'PilotVisor', 'PilotSeat', 'CockpitHud']

const jets = new Map<DetailedJetId, BakedJet>()
let pilot: BakedPilot | null = null

/** The baked set for a type, or null when its files (or the shared pilot's) did not load. */
export function bakedJet(id: DetailedJetId): BakedJet | null { return pilot ? jets.get(id) ?? null : null }

const decoding = new Set<Promise<void>>()

/**
 * A texture whose file is in memory but only decoded once a jet needs it. Eleven
 * jets' maps decoded up front would hold hundreds of megabytes.
 */
export class BakedMap {
  readonly texture = new THREE.Texture()
  private started = false

  constructor(private readonly file: ArrayBuffer | null, blank: readonly [number, number, number], channel = 1, srgb = false) {
    const t = this.texture
    if (typeof ImageData !== 'undefined') { t.image = new ImageData(new Uint8ClampedArray([...blank, 255]), 1, 1); t.needsUpdate = true }
    t.flipY = false
    t.channel = channel
    t.anisotropy = 8
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
  }

  use(): THREE.Texture {
    if (!this.started && this.file) {
      this.started = true
      const decode = createImageBitmap(new Blob([this.file], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then(image => {
        // The size changes, so the 1×1 stand-in on the GPU has to go first.
        this.texture.dispose()
        this.texture.image = image
        this.texture.needsUpdate = true
      }, e => console.warn('A baked aircraft texture could not be decoded.', e))
      decoding.add(decode)
      void decode.finally(() => decoding.delete(decode))
    }
    return this.texture
  }
}

/** Resolves once every texture asked for so far has its picture, for views that draw only on demand. */
export async function bakedTexturesReady(): Promise<void> {
  await Promise.all(decoding)
}

/**
 * Decode the pictures these jets need, so none of them pops in or stalls a frame
 * when it first appears. Types with no baked set need nothing.
 */
export async function prepareJetTextures(ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    const baked = bakedJet(id as DetailedJetId)
    if (!baked || !pilot) continue
    for (const map of [baked.paint, baked.normal, baked.orm, pilot.color, pilot.normal]) map.use()
  }
  await bakedTexturesReady()
}

export async function parseBakedModel(glb: ArrayBuffer): Promise<BakedMeshes> {
  const gltf = await new GLTFLoader().parseAsync(glb, '')
  const meshes = new Map<string, BakedMesh>()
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

/** Use a baked set for a type, or none (`null`). An incomplete set is refused. */
export function installJetAssets(id: DetailedJetId, next: Omit<BakedJet, 'projected'> | null): boolean {
  if (!next || !REQUIRED_JET.every(name => next.meshes.has(name))) { jets.delete(id); return false }
  jets.set(id, { ...next, projected: new Map() })
  return true
}

export function installPilotAssets(next: BakedPilot | null): boolean {
  pilot = next && REQUIRED_PILOT.every(name => next.meshes.has(name)) ? next : null
  return pilot !== null
}

/** fetch() refuses file:// in the packaged game; XHR does not. */
export function bytes(url: string): Promise<ArrayBuffer> {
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

export const FLAT = [128, 128, 255] as const

/** Load the baked sets. Any type whose files are missing keeps its code-built exterior. */
export async function preloadJetAssets(base = './models/', ids: readonly DetailedJetId[] = DETAILED_JETS): Promise<DetailedJetId[]> {
  const loadPilot = async () => {
    const [glb, color, normal] = await Promise.all(['pilot.glb', 'color.webp', 'normal.webp'].map(f => bytes(`${base}pilot/${f}`)))
    installPilotAssets({ meshes: await parseBakedModel(glb!), color: new BakedMap(color!, [74, 78, 64], 1, true), normal: new BakedMap(normal!, FLAT) })
  }
  const loadJet = async (id: DetailedJetId) => {
    const [glb, paint, normal, orm] = await Promise.all([`${id}.glb`, 'paint.webp', 'normal.webp', 'orm.webp'].map(f => bytes(`${base}${id}/${f}`)))
    installJetAssets(id, {
      meshes: await parseBakedModel(glb!), paint: new BakedMap(paint!, [128, 134, 139], 0, true),
      normal: new BakedMap(normal!, FLAT), orm: new BakedMap(orm!, [255, 140, 0]),
    })
  }
  const results = await Promise.allSettled([loadPilot(), ...ids.map(loadJet)])
  for (const r of results) if (r.status === 'rejected') console.warn('A baked aircraft model is unavailable; using the code-built one.', r.reason)
  return ids.filter(id => bakedJet(id) !== null)
}

/** Swap in the baked geometry by name and put the maps on this jet's own materials. */
export function applyBakedParts(root: THREE.Object3D, m: AirframeMaterials, details: Record<string, THREE.Material>, baked: BakedJet): void {
  const cockpit = root.getObjectByName('ExteriorPilot'), occupant = root.getObjectByName('CockpitOccupant')
  if (!pilot || !cockpit || !occupant) return
  occupant.clear()
  for (const c of [...cockpit.children]) if (c !== occupant) c.removeFromParent()
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return
    const swap = baked.meshes.get(o.name)
    if (swap) o.geometry = swap.geometry
  })
  const add = (parent: THREE.Object3D, meshes: BakedMeshes) => {
    for (const [name, { geometry, material }] of meshes) {
      const mat = details[material]
      if (!mat) continue
      const mesh = new THREE.Mesh(geometry, mat)
      mesh.name = name
      mesh.castShadow = true
      parent.add(mesh)
    }
  }
  add(cockpit, baked.meshes)
  add(occupant, pilot.meshes)
  // The bake stores soft shadowing on the pilot, seat and nozzle as vertex colours.
  for (const mat of [m.nozzle, ...Object.values(details)]) (mat as THREE.MeshStandardMaterial).vertexColors = true
  const figure = details.pilot as THREE.MeshStandardMaterial
  figure.vertexColors = false
  figure.map = pilot.color.use()
  figure.normalMap = pilot.normal.use()
  figure.normalScale.set(1, -1)
  m.nozzle.flatShading = false
  m.skin.map = baked.paint.use()
  for (const mat of [m.skin, m.accent]) {
    mat.normalMap = baked.normal.use()
    // glTF textures are unflipped, so the green channel runs the other way.
    mat.normalScale.set(1, -1)
    mat.aoMap = mat.roughnessMap = baked.orm.use()
    mat.roughness = 1
  }
}

/** Fingerprint of the shape the bake was made from (mm precision, order-independent). */
export function jetSourceHash(root: THREE.Object3D): string {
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
  return `${parts.length}-${fnv(parts.sort().join('|'), s => s.charCodeAt(0))}`
}

/** FNV-1a over a string's characters or an array's numbers. */
export function fnv<T>(items: Iterable<T>, code: (item: T) => number): string {
  let h = 0x811c9dc5
  for (const item of items) h = Math.imul(h ^ code(item), 0x01000193)
  return (h >>> 0).toString(16)
}

/** Painted or fairing-grey meshes; the bake covers exactly these. */
export function isBakedSource(o: THREE.Mesh): boolean {
  return o.userData.jetBake === true
}
