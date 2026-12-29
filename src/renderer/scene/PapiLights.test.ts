import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { FIELDS, type Field } from './Fields'
import { sampleTerrainHeightM } from './TerrainHeight'
import { PapiLights, papiUnits } from './PapiLights'

const papi = new PapiLights()
const camera = new THREE.PerspectiveCamera(75, 1600 / 900, 1, 200000)

/** Look down final from `distance` before the threshold, `deg` above the boxes. */
function view(field: Field, runway: '36' | '18', distance: number, deg: number) {
  const side = runway === '36' ? 1 : -1  // 36 is approached from the south (+z)
  camera.position.set(field.east, field.elevation + 0.8 + Math.tan(deg * Math.PI / 180) * (distance + 330),
    -field.north + side * (field.half + distance))
  camera.lookAt(field.east, field.elevation, -field.north + side * (field.half - 330))
  camera.updateMatrixWorld()
  papi.update(camera.position)
  const at = papi.points.geometry.getAttribute('position'), color = papi.points.geometry.getAttribute('color')
  return papiUnits().flatMap((unit, i) => {
    if (color.getW(i) === 0) return []
    if (unit.field !== field) return []
    const p = new THREE.Vector3().fromBufferAttribute(at, i).project(camera)
    return [{ runway: unit.runway, white: color.getZ(i) > 0.5, xPx: p.x * 800 }]
  }).sort((a, b) => a.xPx - b.xPx)
}

describe.each(FIELDS)('PAPI at $name', field => {
  it.each(['36', '18'] as const)('RWY %s counts from four red to four white, on the pilot\'s left', runway => {
    for (const [deg, expected] of [[2.3, 'RRRR'], [2.7, 'WRRR'], [3, 'WWRR'], [3.3, 'WWWR'], [3.7, 'WWWW']] as const) {
      for (const distance of [500, 3000, 5000]) {
        const seen = view(field, runway, distance, deg)
        expect(seen.map(u => u.white ? 'W' : 'R').join(''), `${deg} deg at ${distance} m`).toBe(expected)
        expect(seen.every(u => u.runway === runway && u.xPx < 0)).toBe(true)
      }
    }
  })

  it('keeps its lamps apart out to 5 km without a row that dwarfs the runway', () => {
    for (const distance of [1000, 3000, 5000]) {
      const seen = view(field, '36', distance, 3)
      for (let i = 1; i < 4; i++) expect(seen[i]!.xPx - seen[i - 1]!.xPx).toBeGreaterThan(3.5)
      if (distance >= 3000) expect(seen[3]!.xPx - seen[0]!.xPx).toBeLessThan(15)
    }
  })

  it('draws whole lamps, clear of the ground and the runway edge', () => {
    for (const distance of [500, 1000, 3000, 5000]) for (const deg of [2.3, 3, 3.7]) {
      const seen = view(field, '36', distance, deg)
      const at = papi.points.geometry.getAttribute('position')
      const edge = new THREE.Vector3(field.east - 30, field.elevation, -field.north + field.half - 330).project(camera)
      expect(edge.x * 800 - seen[3]!.xPx, `${distance} m`).toBeGreaterThan(4)
      papiUnits().forEach((unit, i) => {
        if (unit.field !== field || unit.runway !== '36') return
        const range = Math.hypot(at.getX(i) - camera.position.x, at.getZ(i) - camera.position.z)
        const down = Math.atan2(camera.position.y - at.getY(i), range)
        // Where the sight line past the lamp's lower rim (4 px at 586 px/rad) meets the ground.
        const ground = (camera.position.y - field.elevation) / Math.tan(down + 4 / 586)
        expect(range, `${deg} deg at ${distance} m`).toBeLessThan(ground)
      })
    }
  })

  it('stands on level ground', () => {
    for (const unit of papiUnits().filter(u => u.field === field)) {
      expect(sampleTerrainHeightM(-unit.position.z, unit.position.x)).toBeCloseTo(field.elevation, 0)
    }
  })
})

describe('PAPI lamps', () => {
  it('are solid but small, by day and night', () => {
    expect(papi.points.material.blending).toBe(THREE.NormalBlending)
    expect(papi.points.material.opacity).toBe(1)
    for (const night of [0, 1]) {
      papi.setNight(night)
      expect(papi.points.material.size).toBeGreaterThanOrEqual(3)
      expect(papi.points.material.size).toBeLessThan(4)
    }
  })
})
