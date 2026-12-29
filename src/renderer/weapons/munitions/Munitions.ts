import * as THREE from 'three'
import { BakedMap, bakedTexturesReady, bytes, FLAT, fnv } from '../../aircraftmodels/core/JetAssets'
import { skyReflection } from '../../aircraftmodels/core/SkyReflection'
import { atlasMap, MunitionBuilder, packAtlas, paintAtlas, type Island, type MunitionShape, type Placed } from './MunitionKit'
import { buildPylon, buildRack, buildRail, MUNITIONS, rackPlaces, type MunitionId } from './MunitionShapes'

/**
 * The finished munitions. Shapes are built in code; all of them share one paint
 * atlas, so every store on every jet uses the same three textures. Those are made
 * ahead of time by `node scripts/bake-jets.mjs munitions`, where Blender adds the
 * rounded edges and soft shadowing. Without the files the paint is drawn by code.
 */
interface Library { shapes: ReadonlyMap<string, MunitionShape>; islands: Map<string, Island>; placed: ReadonlyMap<string, Placed> }

let library: Library | null = null

/** Mounts as the atlas and the bake see them; the ones on jets are cut to fit. */
const SAMPLES: Record<string, (b: MunitionBuilder) => void> = {
  rail: b => { buildRail(b, 0.09, 2) },
  // Tallest and longest of any station, so every other pylon's paint fits inside it.
  pylon: b => { buildPylon(b, 0.03, 0.62, 1.7, true) },
  rack: b => { buildRack(b, rackPlaces('bomb', 3), 0.1365, 0, 1.6) },
}

export function munitionLibrary(): Library {
  if (library) return library
  const islands = new Map<string, Island>(), builders = new Map<string, MunitionBuilder>()
  for (const [id, build] of Object.entries(SAMPLES)) {
    const b = new MunitionBuilder(0, 0.1, islands)
    build(b)
    builders.set(id, b)
  }
  for (const [id, def] of Object.entries(MUNITIONS)) {
    const b = new MunitionBuilder(def.length, def.radius, islands)
    def.build(b)
    builders.set(id, b)
  }
  const placed = packAtlas(islands.values())
  const at = (key: string) => atlasMap(placed.get(key)!)
  library = { islands, placed, shapes: new Map([...builders].map(([id, b]) => [id, share(b.finish(at))])) }
  return library
}

const shared = new WeakSet<THREE.BufferGeometry>()
/** Geometry used by more than one object: never dispose it with a store. */
export function isSharedMunitionGeometry(g: THREE.BufferGeometry): boolean { return shared.has(g) }

function share(s: MunitionShape): MunitionShape {
  shared.add(s.paint)
  if (s.glass) shared.add(s.glass)
  return s
}

export function munitionShape(id: MunitionId): MunitionShape { return munitionLibrary().shapes.get(id)! }

const mounts = new Map<string, MunitionShape>()
/** A rail, pylon or rack cut to a station's measurements, built once per size. */
function mount(key: string, build: (b: MunitionBuilder) => void): MunitionShape {
  let m = mounts.get(key)
  if (!m) {
    const { islands, placed } = munitionLibrary(), known = islands.size
    const b = new MunitionBuilder(0, 0, islands)
    build(b)
    if (islands.size !== known) throw new Error(`${key} uses paint the atlas does not have`)
    m = share(b.finish(k => atlasMap(placed.get(k)!)))
    mounts.set(key, m)
  }
  return m
}

const cm = (v: number) => Math.round(v * 200) / 200

// ── Materials ────────────────────────────────────────────────────────────────

interface MunitionMaps { paint: BakedMap; normal: BakedMap; orm: BakedMap }
let maps: MunitionMaps | null = null

export interface MunitionMaterials { paint: THREE.MeshStandardMaterial; glass: THREE.MeshStandardMaterial }

let drawn: THREE.DataTexture | null = null
/** The atlas painted by code, for when the files did not load. */
function drawnPaint(): THREE.DataTexture {
  if (drawn) return drawn
  drawn = new THREE.DataTexture(null, 1, 1, THREE.RGBAFormat)
  let data: Uint8Array | undefined
  // Half size, and only once the renderer asks for the pixels: it takes a while.
  drawn.image = { width: 1024, height: 1024, get data() { return data ??= paintAtlas(munitionLibrary().placed, 2).color } }
  drawn.colorSpace = THREE.SRGBColorSpace
  drawn.magFilter = THREE.LinearFilter
  drawn.minFilter = THREE.LinearMipmapLinearFilter
  drawn.generateMipmaps = true
  drawn.needsUpdate = true
  return drawn
}

/** A fresh pair: damage tint glows through a jet's own stores, so jets do not share them. */
export function createMunitionMaterials(): MunitionMaterials {
  const env = skyReflection()
  const paint = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, envMap: env, envMapIntensity: 0.5 })
  if (maps) {
    paint.map = maps.paint.use()
    paint.normalMap = maps.normal.use()
    // The bake's rows run the other way, so the green channel does too.
    paint.normalScale.set(1, -1)
    paint.aoMap = paint.roughnessMap = paint.metalnessMap = maps.orm.use()
    paint.roughness = paint.metalness = 1
  } else {
    paint.map = drawnPaint()
  }
  return {
    paint,
    glass: new THREE.MeshStandardMaterial({ color: 0x10161c, metalness: 0.25, roughness: 0.05, transparent: true, opacity: 0.5, envMap: env, envMapIntensity: 1.3 }),
  }
}

let flying: MunitionMaterials | null = null
/** The pair shared by everything in the air, which never takes a jet's damage tint. */
export function getFlyingMunitionMaterials(): MunitionMaterials { return flying ??= createMunitionMaterials() }

/** Use a set of baked maps, or none. */
export function installMunitionMaps(next: MunitionMaps | null): void { maps = next; flying = null }

/** Load the baked maps. Without them munitions keep their shapes and code-drawn paint. */
export async function preloadMunitionAssets(base = './models/'): Promise<boolean> {
  try {
    const [paint, normal, orm] = await Promise.all(['paint', 'normal', 'orm'].map(f => bytes(`${base}munitions/${f}.webp`)))
    installMunitionMaps({
      paint: new BakedMap(paint!, [130, 134, 134], 0, true), normal: new BakedMap(normal!, FLAT, 0), orm: new BakedMap(orm!, [255, 150, 0], 0),
    })
    return true
  } catch (e) {
    console.warn('The baked munition textures are unavailable; painting them in code.', e)
    return false
  }
}

/** Decode the pictures before a flight, so they do not pop in or stall a frame. */
export async function prepareMunitionTextures(): Promise<void> {
  if (maps) for (const m of [maps.paint, maps.normal, maps.orm]) m.use()
  await bakedTexturesReady()
}

// ── Models ───────────────────────────────────────────────────────────────────

function assemble(s: MunitionShape, m: MunitionMaterials | { paint: THREE.Material; glass: THREE.Material }, name: string): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(s.paint, m.paint)
  body.name = name
  body.castShadow = body.receiveShadow = true
  g.add(body)
  if (s.glass) { const glass = new THREE.Mesh(s.glass, m.glass); glass.name = 'Glass'; g.add(glass) }
  g.userData.tailZ = s.tailZ - 0.02
  g.userData.radius = s.radius
  g.userData.length = s.length
  return g
}

/** A munition, nose at +Z and centred. `userData` carries its nozzle plane, radius and length. */
export function buildMunition(id: MunitionId, m: { paint: THREE.Material; glass: THREE.Material }): THREE.Group {
  return assemble(munitionShape(id), m, id)
}

export function railMesh(m: MunitionMaterials, r: number, len: number): THREE.Group {
  const a = cm(r), l = cm(len)
  return assemble(mount(`rail/${a}/${l}`, b => { buildRail(b, a, l) }), m, 'Rail')
}

export function pylonMesh(m: MunitionMaterials, r: number, top: number, chord: number, braced: boolean): THREE.Group {
  const a = cm(r), t = cm(top)
  return assemble(mount(`pylon/${a}/${t}/${chord}/${braced}`, b => { buildPylon(b, a, t, chord, braced) }), m, 'Pylon')
}

export function rackMesh(m: MunitionMaterials, kind: 'missile' | 'maverick' | 'bomb', capacity: number, r: number, top: number, len: number): THREE.Group {
  const a = cm(r), t = cm(top)
  return assemble(mount(`rack/${kind}/${capacity}/${a}/${t}/${len}`, b => { buildRack(b, rackPlaces(kind, capacity), a, t, len) }), m, 'Rack')
}

/** Fingerprints of what the shipped textures were baked from. */
export function munitionHashes(): { shape: string; paint: string } {
  const { shapes, placed } = munitionLibrary()
  const round = function* () {
    for (const id of [...shapes.keys()].sort()) {
      const g = shapes.get(id)!.paint
      for (const v of g.getAttribute('position').array) yield Math.round(v * 1000) + 100_000
      for (const v of g.getAttribute('uv').array) yield Math.round(v * 2048)
    }
  }
  const { color, height } = paintAtlas(placed, 4)
  return { shape: fnv(round(), v => v), paint: `${fnv(color, v => v >> 2)}-${fnv(height, v => v >> 2)}` }
}
