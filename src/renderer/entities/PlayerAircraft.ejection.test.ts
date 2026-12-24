import { expect, it } from 'vitest'
import * as THREE from 'three'
import { F15C } from '../data/aircraft/f15c'
import { PlayerAircraft } from './PlayerAircraft'

it('the drawn pilot and seat leave with the canopy, and come back on a reset', () => {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F15C, [], scene, true, false)
  const canopy = scene.getObjectByName('Canopy')!, pilot = scene.getObjectByName('CockpitOccupant')!
  expect([canopy.visible, pilot.visible]).toEqual([true, true])

  expect(player.takeCanopy()?.source).toBe(canopy)
  expect([canopy.visible, pilot.visible]).toEqual([false, false])

  player.resetPosition()
  expect([canopy.visible, pilot.visible]).toEqual([true, true])
})
