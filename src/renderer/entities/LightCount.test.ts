/**
 * The number of lights in the scene is compiled into every lit shader, so a jet
 * arriving, dying or swapping to its distant model must not change it: doing so
 * froze the game for seconds while every material recompiled.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from './PlayerAircraft'
import { AIAircraft } from '../ai/AIAircraft'
import { getAircraftById } from '../data/aircraft/catalog'

function visibleLights(scene: THREE.Scene): number {
  let n = 0
  scene.traverseVisible(o => { if (o instanceof THREE.Light) n++ })
  return n
}

describe('scene light count', () => {
  it('is the same whatever happens to any jet', () => {
    const scene = new THREE.Scene()
    const spec = getAircraftById('f15c')!
    const player = new PlayerAircraft(spec, [], scene, true, false)
    player.updateMesh(1 / 60)
    expect(visibleLights(scene)).toBe(1)

    const bandit = new AIAircraft(spec, [], scene, 'FLY_STRAIGHT', [0, 0, -3000], [250, 0, 0])
    bandit.updateMesh(1 / 60)
    expect(visibleLights(scene)).toBe(1)
    bandit.dispose()
    expect(visibleLights(scene)).toBe(1)

    player.setMeshesVisible(false)
    expect(visibleLights(scene)).toBe(1)
  })
})
