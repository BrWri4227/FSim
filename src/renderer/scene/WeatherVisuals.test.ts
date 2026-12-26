import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { WeatherVisuals } from './WeatherVisuals'
import { SceneManager } from './SceneManager'
import { resetWeather, setWeather } from '../physics/WeatherState'

const CAMERA = new THREE.Vector3(5000, 500, -5000)

afterEach(resetWeather)

function storm() {
  setWeather({ turbulence: 'SEVERE', cloudCover: 'BROKEN' })
  const visuals = new WeatherVisuals(new THREE.Scene())
  const cloud = visuals['clouds'][0]!
  const drops = visuals['precip']!.geometry.attributes.position as THREE.BufferAttribute
  // A drop high enough not to wrap to the top within the test.
  let drop = 0
  while (drops.getY(drop) < 100) drop++
  return { visuals, cloud, dropY: () => drops.getY(drop) }
}

/** Run the weather for `seconds` at a frame rate; returns how far things moved. */
function run(fps: number, seconds: number) {
  const { visuals, cloud, dropY } = storm()
  const x0 = cloud.position.x, y0 = dropY()
  for (let i = 0; i < fps * seconds; i++) visuals.update(CAMERA, 1 / fps)
  return { cloud: cloud.position.x - x0, fall: y0 - dropY() }
}

describe('WeatherVisuals', () => {
  it('moves clouds and rain equally far in a second at any frame rate', () => {
    const at60 = run(60, 1)
    expect(at60.fall).toBeGreaterThan(20)
    for (const fps of [30, 144]) {
      const other = run(fps, 1)
      expect(other.cloud / at60.cloud).toBeCloseTo(1, 3)
      expect(other.fall / at60.fall).toBeCloseTo(1, 3)
    }
  })

  it('holds still while no time passes', () => {
    const { visuals, cloud, dropY } = storm()
    const before = [cloud.position.x, dropY()]
    for (let i = 0; i < 100; i++) visuals.update(CAMERA, 0)
    expect([cloud.position.x, dropY()]).toEqual(before)
  })
})

it('SceneManager.updateSky hands the weather the frame time it was given', () => {
  const part = { update: vi.fn() }
  const weatherVisuals = { update: vi.fn() }
  const sm: SceneManager = Object.assign(Object.create(SceneManager.prototype), {
    sky: part, scenery: part, terrain: part, forest: part, weatherVisuals,
  })
  const camera = new THREE.PerspectiveCamera()
  sm.updateSky(camera, 0)
  expect(weatherVisuals.update).toHaveBeenCalledWith(camera.position, 0)
})
