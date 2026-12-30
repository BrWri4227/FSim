import * as THREE from 'three'
import type { ProceduralAirframe } from './AirframeKit'
import { applyBakedParts, bakedJet, fnv, type BakedJet } from './JetAssets'
import { atlasLayout, measureBounds, orientOutward, paintPixels, projectAtlasUVs, type AtlasLayout, type PaintScheme } from './JetPaint'
import { JET_SPECS, type DetailedJetId } from './JetSpecs'
import { skyReflection } from './SkyReflection'

/** Material names shared with scripts/blender/bake_jet.py. */
export function createDetailMaterials(): Record<string, THREE.MeshStandardMaterial> {
  const std = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide })
  return {
    tub: std(0x1c1f21, 0.9),
    seat: std(0x2a2d2c, 0.85),
    suit: std(0x4c5340, 0.95),
    helmet: std(0x8b9092, 0.5),
    visor: std(0x0a0c10, 0.08, 0.3),
    strap: std(0xb08b2a, 0.8),
    /** The baked pilot: colour and shading come from its own maps. */
    pilot: std(0xffffff, 0.8),
  }
}

/**
 * Pilot, seat and cockpit deck seen through the canopy from outside, laid out
 * round the F-16's seat and moved to this jet's. Without the baked opening the
 * hull is a closed skin, so everything sits on top of it.
 */
function addSimplePilot(jet: ProceduralAirframe, m: Record<string, THREE.Material>, at: readonly [number, number]): void {
  const b = jet.b
  const cockpit = new THREE.Group()
  cockpit.name = 'ExteriorPilot'
  cockpit.position.set(0, at[0], at[1])
  jet.add(cockpit)
  /** What leaves with the ejection seat, and what first person hides. */
  const g = new THREE.Group()
  g.name = 'CockpitOccupant'
  cockpit.add(g)
  const deck = b.hull('PilotDeck', [
    { z: -5.05, y: 0.42, w: 0.3, top: 0.13, bot: 0.02 },
    { z: -4.3, y: 0.42, w: 0.41, top: 0.165, bot: 0.02 },
    { z: -3.5, y: 0.43, w: 0.42, top: 0.18, bot: 0.02 },
    { z: -2.65, y: 0.45, w: 0.36, top: 0.19, bot: 0.02 },
  ], { mat: m.tub!, radial: 20, sub: 2 })
  cockpit.add(deck)
  b.box('PilotCoaming', [0.56, 0.14, 0.34], [0, 0.66, -4.35], m.tub, [0.12, 0, 0], g)
  b.box('PilotSeat', [0.42, 0.5, 0.12], [0, 0.78, -3.0], m.seat, [0.25, 0, 0], g)
  b.box('PilotHeadrest', [0.24, 0.18, 0.1], [0, 1.0, -2.98], m.seat, [0.25, 0, 0], g)
  b.sphere('PilotTorso', 0.2, [0, 0.68, -3.22], m.suit!, [1.05, 0.9, 0.7], g)
  for (const s of [-1, 1]) b.rod(`PilotArm${s}`, [s * 0.2, 0.74, -3.22], [s * 0.26, 0.6, -3.62], 0.055, m.suit!, g)
  b.sphere('PilotHelmet', 0.14, [0, 0.94, -3.24], m.helmet!, [0.95, 1, 1.05], g)
  b.sphere('PilotVisor', 0.115, [0, 0.95, -3.285], m.visor!, [0.98, 0.75, 1.02], g)
}

/** Atlas layout per type, measured from the code-built shape so the bake and the game agree. */
const layouts = new Map<string, AtlasLayout>()
const painted = new Map<string, THREE.DataTexture>()

export function jetLayout(jet: ProceduralAirframe, id: DetailedJetId): AtlasLayout {
  return layoutFor(jet, id, JET_SPECS[id].paint)
}

function layoutFor(jet: ProceduralAirframe, id: string, paint: PaintScheme): AtlasLayout {
  let l = layouts.get(id)
  if (!l) {
    const box = new THREE.Box3()
    jet.updateMatrixWorld(true)
    jet.traverse(o => { if (o instanceof THREE.Mesh && o.material === jet.mats.skin) box.expandByObject(o) })
    l = atlasLayout(paint.bounds ?? measureBounds(box))
    layouts.set(id, l)
  }
  return l
}

/** Fingerprint of a type's paint, from a small rendering of it. */
export function jetPaintHash(jet: ProceduralAirframe, id: DetailedJetId): string {
  return fnv(paintPixels(JET_SPECS[id].paint, jet.b.shapes, jetLayout(jet, id), 10).data, v => v)
}

/** The painted texture made in code, shared by every jet of the type. */
function paintedAtlas(jet: ProceduralAirframe, id: string, paint: PaintScheme): THREE.DataTexture {
  let t = painted.get(id)
  if (!t) {
    const layout = layoutFor(jet, id, paint), shapes = jet.b.shapes
    let data: Uint8Array | undefined
    t = new THREE.DataTexture(null, 1, 1, THREE.RGBAFormat)
    // Painting takes up to a second, so it waits until the renderer asks for the pixels.
    t.image = {
      width: Math.round(layout.w * layout.pxPerM),
      height: Math.round(layout.h * layout.pxPerM),
      get data() { return data ??= paintPixels(paint, shapes, layout).data },
    }
    t.colorSpace = THREE.SRGBColorSpace
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = 8
    t.needsUpdate = true
    painted.set(id, t)
  }
  return t
}

/** Paint, reflections and pilot; then the baked parts when they are loaded. */
export function detailJet(jet: ProceduralAirframe, id: DetailedJetId, wantBaked: boolean): void {
  const m = jet.mats, spec = JET_SPECS[id]
  const details = createDetailMaterials()
  m.nozzle.color.set(0x8c857c)
  m.nozzle.metalness = 0.7
  m.nozzle.roughness = 0.46
  m.skin.color.set(0xffffff)
  m.skin.roughness = 0.55
  m.skin.metalness = 0.12
  m.accent.metalness = 0.12
  // Clearer glass, now there is someone to see through it.
  m.glass.color.set(spec.goldGlass ? 0xb89a5c : 0x9fb0b4)
  m.glass.metalness = spec.goldGlass ? 0.35 : 0.1
  m.glass.opacity = spec.goldGlass ? 0.3 : 0.2

  const sources: THREE.Mesh[] = []
  jet.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return
    // The atlas paints the whole airframe; only fittings keep a plain colour.
    if (o.material === m.radome || (o.material === m.accent && !spec.plainAccents && !/Rail|Antenna/.test(o.name))) o.material = m.skin
    if (o.material !== m.skin && o.material !== m.accent) return
    o.userData.jetBake = true
    // Own copy: mirrored parts share geometry, and turning it twice would undo it.
    o.geometry = o.geometry.clone()
    orientOutward(o.geometry)
    sources.push(o)
  })
  const layout = jetLayout(jet, id)
  addSimplePilot(jet, details, spec.seat)

  const baked = wantBaked ? bakedJet(id) : null
  const usable = baked && sources.every(o => baked.meshes.has(o.name)) ? baked : null
  if (usable) {
    applyBakedParts(jet, m, details, usable)
    if (JET_SPECS[id].hud === false) jet.getObjectByName('CockpitHud')?.removeFromParent()
  }
  else m.skin.map = paintedAtlas(jet, id, spec.paint)
  projectPaint(jet, id, layout, usable)

  reflectSky(jet, [m.glass, details.visor!])
}

/** Paint an airframe that has no Blender bake and no cockpit seen from outside. */
export function paintAirframe(jet: ProceduralAirframe, id: string, paint: PaintScheme, shiny: THREE.Material[]): void {
  jet.mats.skin.color.set(0xffffff)
  jet.traverse(o => { if (o instanceof THREE.Mesh && o.material === jet.mats.skin) orientOutward(o.geometry) })
  jet.mats.skin.map = paintedAtlas(jet, id, paint)
  projectPaint(jet, id, layoutFor(jet, id, paint), null)
  reflectSky(jet, shiny)
}

/** Sky reflections on every material; full strength on `shiny` ones. */
function reflectSky(jet: ProceduralAirframe, shiny: THREE.Material[]): void {
  const m = jet.mats
  const lit = new Set<THREE.MeshStandardMaterial>()
  jet.traverse(o => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) lit.add(o.material) })
  const env = skyReflection()
  for (const mat of lit) {
    mat.envMap = env
    mat.envMapIntensity = shiny.includes(mat) ? 1 : mat.metalness > 0.5 ? 0.9 : 0.45
  }
  for (const dark of [m.intake, m.bay, m.tire, m.nozzleInner]) dark.envMapIntensity = 0
}

interface Projected { source: THREE.BufferGeometry; toAirframe: THREE.Matrix4; result: THREE.BufferGeometry }

/** Atlas projections of code-built meshes, by type and mesh name. */
const projectedInCode = new Map<string, Projected>()

function sameArray(a: ArrayLike<number> | undefined, b: ArrayLike<number> | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function sameGeometry(a: THREE.BufferGeometry, b: THREE.BufferGeometry): boolean {
  const names = Object.keys(a.attributes)
  return names.length === Object.keys(b.attributes).length && sameArray(a.index?.array, b.index?.array) &&
    names.every(n => sameArray(a.attributes[n]?.array, b.attributes[n]?.array))
}

/**
 * Laying out the atlas is most of the cost of building a jet from code, and every
 * jet of a type comes out the same. A stored result is used only after comparing
 * its source, so a mesh built differently (gear or canopy options) gets its own.
 */
function projectInCode(key: string, source: THREE.BufferGeometry, toAirframe: THREE.Matrix4, layout: AtlasLayout): THREE.BufferGeometry {
  const known = projectedInCode.get(key)
  if (known && known.toAirframe.equals(toAirframe) && sameGeometry(known.source, source)) return known.result
  const result = projectAtlasUVs(source, toAirframe, layout)
  projectedInCode.set(key, { source, toAirframe, result })
  return result
}

/** Give every painted mesh its atlas UVs. Baked geometry never changes, so its result is kept. */
function projectPaint(jet: ProceduralAirframe, id: string, layout: AtlasLayout, baked: BakedJet | null): void {
  jet.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(jet.matrixWorld).invert()
  jet.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o.material !== jet.mats.skin) return
    const toAirframe = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)
    const known = baked?.projected.get(o.name)
    const geo = known ?? (baked
      ? projectAtlasUVs(o.geometry, toAirframe, layout)
      : projectInCode(`${id}/${o.name}`, o.geometry, toAirframe, layout))
    if (baked && !known) baked.projected.set(o.name, geo)
    o.geometry = geo
  })
}
