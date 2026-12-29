import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { AIRCRAFT_ROSTER } from '../../data/aircraft/catalog'
import { BOMB_SPECS } from '../../data/weapons/bombs'
import { MISSILE_SPECS } from '../../data/weapons/catalog'
import { FUEL_TANK_SPECS } from '../../data/weapons/fuelTanks'
import { A10_POD_ID } from '../../data/weapons/groundStores'
import { ROCKET_SPECS } from '../../data/weapons/rockets'
import { maxStationCount, stationStore } from '../../data/weapons/stationLoadout'
import { applyDamageTint, buildStoreMesh, disposeStoreMesh, setStoreMeshRounds } from '../../scene/PlaceholderMeshes'
import { hasMissileModel } from '../MissileModels'
import { ATLAS } from './MunitionKit'
import { MUNITIONS, rackPlaces, type MunitionId } from './MunitionShapes'
import { buildMunition, createMunitionMaterials, isSharedMunitionGeometry, munitionHashes, munitionLibrary, munitionShape } from './Munitions'

const FILES = join(__dirname, '../../public/models/munitions')
const ids = Object.keys(MUNITIONS) as MunitionId[]
const meshes = (o: THREE.Object3D) => { const out: THREE.Mesh[] = []; o.traverse(c => { if (c instanceof THREE.Mesh) out.push(c) }); return out }
const triangles = (g: THREE.BufferGeometry) => (g.index?.count ?? g.getAttribute('position').count) / 3

describe('munition files', () => {
  it('ships textures baked from the current shapes and paint', () => {
    const { shapeHash: shape, paintHash: paint } = JSON.parse(readFileSync(join(FILES, 'manifest.json'), 'utf8')) as Record<string, string>
    expect({ shape, paint }, 'stale bake: run node scripts/bake-jets.mjs munitions').toEqual(munitionHashes())
  })

  it('stays inside the file size limit', () => {
    expect(readdirSync(FILES).reduce((n, f) => n + statSync(join(FILES, f)).size, 0)).toBeLessThan(1024 * 1024)
  })
})

describe('the paint atlas', () => {
  it('gives every patch its own space', () => {
    const placed = [...munitionLibrary().placed.values()]
    placed.forEach((a, i) => {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= ATLAS && a.y + a.h <= ATLAS).toBe(true)
      for (const b of placed.slice(i + 1)) {
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true)
      }
    })
  })
})

describe.each(ids)('%s', id => {
  const def = MUNITIONS[id], shape = munitionShape(id)

  it('is a sound mesh inside the triangle limit', () => {
    for (const g of shape.glass ? [shape.paint, shape.glass] : [shape.paint]) {
      for (const [name, a] of Object.entries(g.attributes)) expect([...a.array].every(Number.isFinite), name).toBe(true)
      expect(g.hasAttribute('normal')).toBe(true)
    }
    expect([...shape.paint.getAttribute('uv').array].every(v => v >= 0 && v <= 1)).toBe(true)
    expect(triangles(shape.paint)).toBeLessThan(2500)
  })

  it('is centred and as long as its spec', () => {
    const box = new THREE.Box3().setFromObject(buildMunition(id, createMunitionMaterials()))
    expect(box.max.z - box.min.z).toBeGreaterThan(def.length * 0.97)
    expect(box.max.z - box.min.z).toBeLessThan(def.length * 1.03)
    expect(Math.abs(box.max.z + box.min.z)).toBeLessThan(def.length * 0.05)
  })
})

describe('stores on jets', () => {
  it('has a model for everything the hangar offers', () => {
    const offered = [...Object.keys({ ...MISSILE_SPECS, ...BOMB_SPECS, ...ROCKET_SPECS, ...FUEL_TANK_SPECS }), A10_POD_ID]
    const hung = new Set<string>()
    for (const jet of AIRCRAFT_ROSTER) for (const hp of jet.hardpoints) for (const id of offered) {
      const count = maxStationCount(jet, hp.id, id)
      if (!count) continue
      const store = stationStore(jet, hp.id, { weaponId: id, count }).store!
      const mesh = buildStoreMesh(store.category, hp.pylonM, store.weaponId, store.mount?.capacity)!
      expect(meshes(mesh).length).toBeGreaterThan(0)
      if (store.category !== 'ROCKET_POD' && count > 1) expect(mesh.children.filter(c => typeof c.userData.stationRound === 'number')).toHaveLength(count)
      hung.add(id)
    }
    const standIns = [...hung].filter(id => !Object.hasOwn(MUNITIONS, id) && !hasMissileModel(id) && id !== A10_POD_ID)
    expect(standIns).toEqual([])
    expect(hung.size).toBeGreaterThan(12)
  })

  it('empties a rocket pod one tube at a time', () => {
    const pod = buildStoreMesh('ROCKET_POD', 0.4, 'hydra70_he', 7)!
    const showing = () => pod.children.filter(c => typeof c.userData.stationRound === 'number' && c.visible).length
    expect(showing()).toBe(7)
    setStoreMeshRounds(pod, 3)
    expect(showing()).toBe(3)
    setStoreMeshRounds(pod, 0)
    expect(showing()).toBe(0)
  })

  it.each([['bomb', 'mk82', 3], ['bomb', 'mk82', 2], ['maverick', 'agm65d', 3], ['missile', 'aim9x', 2]] as const)(
    'keeps the bodies on a %s rack of %s x%i apart', (kind, id, n) => {
      const places = rackPlaces(kind, n), r = MUNITIONS[id].radius
      expect(places).toHaveLength(n)
      places.forEach((a, i) => { for (const b of places.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2 * r) })
    })

  it('keeps damage glow to the one jet, and shared shapes alive after a store goes', () => {
    const a = buildStoreMesh('BOMB', 0.4, 'mk82', 3)!, b = buildStoreMesh('BOMB', 0.4, 'mk82', 3)!
    const glow = () => meshes(b).map(m => (m.material as THREE.MeshStandardMaterial).emissive.getHex())
    const before = glow()
    applyDamageTint(a, 1, true)
    expect(glow()).toEqual(before)

    let shapes = 0, materials = 0
    for (const m of meshes(a)) {
      expect(isSharedMunitionGeometry(m.geometry)).toBe(true)
      m.geometry.addEventListener('dispose', () => { shapes++ })
    }
    for (const m of new Set(meshes(a).map(x => x.material as THREE.Material))) m.addEventListener('dispose', () => { materials++ })
    disposeStoreMesh(a)
    expect(shapes).toBe(0)
    expect(materials).toBeGreaterThan(0)
  })
})
