import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { disposeTrailFields, getTrailFields } from './TrailSmoke'
import { airHumidity, VaporConeEffect, vaporStages } from './VaporConeEffect'

describe('transonic vapour', () => {
  it('starts as wisps, becomes a cone at Mach 1 and is gone soon after', () => {
    expect(vaporStages(0.88)).toEqual({ wisps: 0, cone: 0, tail: 0 })
    expect(vaporStages(0.95).wisps).toBeGreaterThan(0.5)
    expect(vaporStages(0.95).cone).toBe(0)
    expect(vaporStages(1.01).cone).toBe(1)
    expect(vaporStages(1.1)).toEqual({ wisps: 0, cone: 0, tail: 0 })
  })

  it('needs damp air: cloudier and lower is thicker, high up there is none', () => {
    expect(airHumidity('OVERCAST', 1000)).toBeGreaterThan(airHumidity('CLEAR', 1000))
    expect(airHumidity('CLEAR', 50)).toBeGreaterThan(airHumidity('CLEAR', 1500))
    expect(airHumidity('OVERCAST', 6000)).toBe(0)
  })

  it('shows near Mach 1 only, and takes everything with it when disposed', () => {
    const scene = new THREE.Scene()
    const fields = getTrailFields(scene)
    const before = scene.children.length
    const fx = new VaporConeEffect(scene, { noseX: 9, tailX: -8, spanM: 11 })
    const meshes = scene.children.slice(before)
    const fly = (mach: number): boolean => {
      for (let i = 0; i < 60; i++) {
        fx.update(fields, new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(1, 0, 0),
          new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(340, 0, 0), mach, 1, 0, 1 / 60)
      }
      return meshes.some(m => m.visible)
    }
    expect(fly(0.8)).toBe(false)
    expect(fly(1)).toBe(true)
    expect(fly(1.3)).toBe(false)
    fx.dispose()
    expect(scene.children).toHaveLength(before)
    disposeTrailFields(scene)
  })
})
