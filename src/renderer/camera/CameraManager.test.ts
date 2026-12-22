import { afterEach, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { CameraManager } from './CameraManager'
import { CockpitCamera } from './CockpitCamera'
import { ExternalCamera } from './ExternalCamera'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('composes hold and toggle and clears both camera targets on release', () => {
  vi.stubGlobal('window', new EventTarget())
  const cockpit = vi.spyOn(CockpitCamera.prototype, 'setPadlockDirBody')
  const external = vi.spyOn(ExternalCamera.prototype, 'setPadlockTarget')
  const camera = new CameraManager(new THREE.PerspectiveCamera())
  const player = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  camera.togglePadlock()
  camera.setPadlockHeld(true)
  camera.setPadlockTarget([1000, 100, -5000], player.state)
  expect(cockpit).toHaveBeenLastCalledWith(expect.any(Array))
  expect(external).toHaveBeenLastCalledWith(expect.any(THREE.Vector3))
  camera.togglePadlock()
  expect(camera.isPadlockEnabled()).toBe(true)
  camera.setPadlockHeld(false)
  expect(camera.isPadlockEnabled()).toBe(false)
  expect(cockpit).toHaveBeenLastCalledWith(null)
  expect(external).toHaveBeenLastCalledWith(null)
  camera.dispose()
})

it('takes the mouse off both views while the pod has it, and gives it back', () => {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { getElementById: () => null })
  const cockpit = vi.spyOn(CockpitCamera.prototype, 'setActive')
  const external = vi.spyOn(ExternalCamera.prototype, 'setActive')
  const camera = new CameraManager(new THREE.PerspectiveCamera())
  camera.setPodControl(true)
  expect(cockpit).toHaveBeenLastCalledWith(false)
  expect(external).toHaveBeenLastCalledWith(false)
  camera.toggleMode()
  expect(external).toHaveBeenLastCalledWith(false)
  camera.setPodControl(false)
  expect(external).toHaveBeenLastCalledWith(true)
  camera.dispose()
})
