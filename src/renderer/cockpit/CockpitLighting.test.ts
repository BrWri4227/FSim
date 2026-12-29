import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { CockpitController, detailedCockpitIds } from './CockpitController'
import { CockpitLighting, cockpitLightLevel, lampsFor } from './CockpitLighting'
import { AIRCRAFT_ROSTER, getAircraftById } from '../data/aircraft/catalog'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { EntityManager } from '../entities/EntityManager'
import { plan } from '../mission/Excursion'
import { TIME_OF_DAY_PRESETS, type TimeOfDayPreset } from '../scene/TimeOfDay'

/** A canvas that accepts every drawing call, so the panel artwork is built as it is in the game. */
function makeCanvas(): unknown {
  const ctx: unknown = new Proxy(() => undefined, {
    get: (_t, prop) => prop === 'measureText' ? () => ({ width: 10 })
      : prop === 'canvas' ? { width: 1, height: 1 } : () => ctx,
    set: () => true,
  })
  return { width: 0, height: 0, getContext: () => ctx }
}

const realDocument = (globalThis as { document?: unknown }).document
beforeAll(() => { vi.stubGlobal('document', { createElement: makeCanvas }) })
afterAll(() => { vi.stubGlobal('document', realDocument) })

/** A stand-in cockpit with one of each kind of part. */
function parts() {
  const cockpit = new THREE.Group()
  const add = (name: string, material: THREE.Material, parent: THREE.Object3D = cockpit) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    mesh.name = name
    parent.add(mesh)
    return mesh
  }
  const artwork = new THREE.Texture()
  const panel = add('Panel legend', new THREE.MeshStandardMaterial({ map: artwork }))
  const wear = add('PanelWear', new THREE.MeshStandardMaterial({ map: new THREE.Texture(), transparent: true }))
  const paint = add('Floor', new THREE.MeshStandardMaterial({ color: 0x444444 }))
  const dial = new THREE.Group()
  dial.name = 'Dial_airspeed'
  cockpit.add(dial)
  const needleMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.4 })
  const needle = add('', needleMaterial, dial)
  const screen = add('mfd_left', new THREE.MeshBasicMaterial({ color: 0xffffff, map: new THREE.Texture() }))
  return { cockpit, artwork, panel, wear, paint, needle, needleMaterial, screen }
}
const std = (mesh: THREE.Mesh) => mesh.material as THREE.MeshStandardMaterial
const glow = (mesh: THREE.Mesh) => {
  const m = std(mesh)
  return m.emissiveIntensity * (m.emissive.r + m.emissive.g + m.emissive.b)
}

describe('cockpitLightLevel', () => {
  it('is off by day, full at night and part way at dawn and dusk', () => {
    expect(cockpitLightLevel('DAY')).toBe(0)
    expect(cockpitLightLevel('NIGHT')).toBe(1)
    for (const t of ['DAWN', 'DUSK'] as const) {
      expect(cockpitLightLevel(t)).toBeGreaterThan(0)
      expect(cockpitLightLevel(t)).toBeLessThan(1)
    }
  })
})

describe('CockpitLighting', () => {
  it('leaves every daytime material exactly as built', () => {
    const p = parts()
    const before = [p.panel, p.wear, p.paint, p.needle, p.screen].map(m => [m.material, JSON.stringify(m.material)])
    new CockpitLighting(p.cockpit, 'f16c', 'DAY').setBrightness(100)
    const after = [p.panel, p.wear, p.paint, p.needle, p.screen].map(m => [m.material, JSON.stringify(m.material)])
    after.forEach(([material, json], i) => {
      expect(material).toBe(before[i]![0])
      expect(json).toBe(before[i]![1])
    })
  })

  it('lights legends and dials at night but not bare paint or scuffs', () => {
    const p = parts()
    new CockpitLighting(p.cockpit, 'f16c', 'NIGHT').setBrightness(100)
    expect(std(p.panel).emissiveMap).toBe(p.artwork)
    expect(glow(p.panel)).toBeGreaterThan(0)
    expect(glow(p.needle)).toBeGreaterThan(0)
    expect(glow(p.wear)).toBe(0)
    expect(glow(p.paint)).toBe(0)
  })

  it('stays under the bloom threshold, so legends never smear light over the view', () => {
    const p = parts()
    new CockpitLighting(p.cockpit, 'f16c', 'NIGHT').setBrightness(150)
    for (const mesh of [p.panel, p.needle]) {
      const m = std(mesh)
      expect(m.emissiveIntensity * Math.max(m.emissive.r, m.emissive.g, m.emissive.b)).toBeLessThan(0.88)
    }
  })

  it('dims the displays at night', () => {
    const p = parts()
    new CockpitLighting(p.cockpit, 'f16c', 'NIGHT').setBrightness(100)
    expect((p.screen.material as THREE.MeshBasicMaterial).color.r).toBeLessThan(1)
  })

  it('does not change materials other cockpits share', () => {
    const p = parts()
    const before = JSON.stringify(p.needleMaterial)
    new CockpitLighting(p.cockpit, 'f16c', 'NIGHT').setBrightness(100)
    expect(JSON.stringify(p.needleMaterial)).toBe(before)
  })

  it('follows the brightness setting, down to dark', () => {
    const p = parts()
    const lighting = new CockpitLighting(p.cockpit, 'f16c', 'NIGHT')
    lighting.setBrightness(100)
    const full = glow(p.panel)
    lighting.setBrightness(50)
    expect(glow(p.panel)).toBeCloseTo(full / 2)
    lighting.setBrightness(0)
    expect(glow(p.panel)).toBe(0)
    expect(glow(p.needle)).toBe(0)
  })
})

describe('lamp colours', () => {
  it('are green in goggle-compatible jets and white in the older ones', () => {
    for (const id of ['f16c', 'fa18c', 'fa18e', 'a10c', 'f22', 'f35a']) {
      const c = new THREE.Color(lampsFor(id).legend)
      expect(c.g, id).toBeGreaterThan(c.r * 2)
    }
    for (const id of ['mig29', 'su27']) {
      const c = new THREE.Color(lampsFor(id).legend)
      expect(c.r, id).toBeGreaterThan(c.b)
      expect(c.g / c.r, id).toBeGreaterThan(0.5)
    }
  })
})

describe('in every flyable jet', () => {
  const lampsOf = (scene: THREE.Scene) => {
    const lamps: THREE.PointLight[] = []
    scene.getObjectByName('cockpit_flood_lights')!.traverse(o => { if (o instanceof THREE.PointLight) lamps.push(o) })
    return lamps
  }
  const rig = (id: string, timeOfDay?: TimeOfDayPreset) => {
    const spec = getAircraftById(id)!
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(spec, [], scene, true, false)
    const entities = new EntityManager(scene, player)
    const cockpit = new CockpitController(scene, spec, timeOfDay)
    const frame = (inside = true) => cockpit.update(player, entities, [], inside)
    frame()
    let lit = 0
    scene.getObjectByName('cockpit_controller')!.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m instanceof THREE.MeshStandardMaterial && m.map && m.emissiveMap === m.map && m.emissiveIntensity > 0) lit++
      }
    })
    return { scene, frame, lit, lamps: lampsOf(scene) }
  }

  it('covers the whole roster', () => {
    expect([...detailedCockpitIds()].sort()).toEqual(AIRCRAFT_ROSTER.map(a => a.id).sort())
  })

  it.each(AIRCRAFT_ROSTER.map(a => a.id))('%s: backlit legends and coloured floods at night, neither by day', id => {
    const day = rig(id, 'DAY'), night = rig(id, 'NIGHT')
    expect(night.lit).toBeGreaterThan(day.lit)
    expect(night.lamps[0]!.color.getHex()).toBe(new THREE.Color(lampsFor(id).flood).getHex())
    expect(day.lamps.map(l => [l.color.getHex(), l.intensity])).toEqual(rig(id).lamps.map(l => [l.color.getHex(), l.intensity]))
  })

  it('uses the same number of lamps at every time of day, all out in the outside view and short of the ground', () => {
    const counts = TIME_OF_DAY_PRESETS.map(t => {
      const r = rig('f16c', t)
      expect(r.lamps.every(l => l.intensity > 0 && l.distance > 0 && l.distance < 3)).toBe(true)
      r.frame(false)
      expect(r.lamps.every(l => l.intensity === 0)).toBe(true)
      return r.lamps.length
    })
    expect(new Set(counts).size).toBe(1)
  })

  it('puts everything out when the instrument lights setting is zero', () => {
    const saved = plan.lighting
    try {
      plan.lighting = 0
      const r = rig('f16c', 'NIGHT')
      expect(r.lit).toBe(0)
      expect(r.lamps.every(l => l.intensity === 0)).toBe(true)
    } finally { plan.lighting = saved }
  })
})
