import { afterEach, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { CockpitCamera } from './CockpitCamera'
import { ExternalCamera } from './ExternalCamera'
import type { ViewedJet } from './ViewedJet'

afterEach(() => { vi.unstubAllGlobals() })

const mouse = (type: string, init: object): Event => Object.assign(new Event(type), init)
const jet: ViewedJet = {
  spec: { pilotEyePointM: [4, 0, -1], cockpitFovDeg: 70 },
  state: { positionNED: [0, 0, -5000], attitudeQuat: [1, 0, 0, 0] },
}

it('look around a recorded jet when dragged from their own surface only', () => {
  const page = new EventTarget(), screen = new EventTarget() as HTMLElement
  vi.stubGlobal('window', page)
  const chase = new ExternalCamera(screen), cockpit = new CockpitCamera(screen)
  const camera = new THREE.PerspectiveCamera()
  const chaseAt = (): THREE.Vector3 => { chase.update(camera, jet, 1); return camera.position.clone() }
  const drag = (on: EventTarget): void => {
    on.dispatchEvent(mouse('mousedown', { button: 2, clientX: 0, clientY: 0 }))
    page.dispatchEvent(mouse('mousemove', { clientX: 100, clientY: 0 }))
  }
  const behind = chaseAt()
  drag(page)
  expect(chaseAt().distanceTo(behind)).toBeLessThan(0.01)
  drag(screen)
  expect(chaseAt().distanceTo(behind)).toBeGreaterThan(5)

  cockpit.update(camera, jet, 1 / 60)
  expect(cockpit.getHeadAzDeg()).toBeLessThan(-20)

  const near = chaseAt().distanceTo(new THREE.Vector3(0, 5000, 0))
  screen.dispatchEvent(mouse('wheel', { deltaY: 400 }))
  for (let i = 0; i < 5; i++) chaseAt()
  expect(camera.position.distanceTo(new THREE.Vector3(0, 5000, 0))).toBeGreaterThan(near + 15)
  chase.dispose()
  cockpit.dispose()
})
