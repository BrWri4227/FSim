import { expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { F16C } from '../../data/aircraft/f16c'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import { neutralControls } from '../../input/neutralControls'
import { aimingGeometry, drawAimingGeometry, refusalText } from './AimingAids'

it('projects the actual gunsight solution for a crossing target', () => {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const target = new PlayerAircraft(F16C, [], scene, true, false)
  Object.defineProperty(target, 'entityId', { value: 'bandit' })
  player.state.positionNED = [0, 0, -5000]
  target.state.positionNED = [600, 0, -5000]
  target.state.velocityNED = [0, 150, 0]
  player.update(0, neutralControls(), [target])

  const lead = player.aimingPicture.solution!
  expect(lead.target).toBe(target)
  expect(lead.aimPointNED[1]).toBeGreaterThan(0)
  expect(player.radar.getSttTargetId()).toBeNull()
  const geometry = aimingGeometry(player.aimingPicture, point => ({
    x: point[1], y: point[2], visible: true,
  }), 100)
  expect(geometry.lead?.x).toBe(lead.aimPointNED[1])
  expect(geometry.railOffsets).toHaveLength(5)
  expect(geometry.railOffsets[0]).toBeCloseTo(100 * Math.atan2(target.spec.mass.wingspanM / 2, 1200))
  expect(player.aimingPicture.cycleMode()).toBe('PIPPER_ONLY')
  const chase = aimingGeometry(player.aimingPicture, point => ({
    x: point[1] * 2, y: point[2], visible: false,
  }), 200)
  expect(chase.lead?.x).toBe(lead.aimPointNED[1] * 2)
  expect(chase.style).toBe(geometry.style)
  expect(chase.railOffsets).toEqual([])
  const fillText = vi.fn()
  const ctx = new Proxy({ fillText }, {
    get: (target, key) => key === 'fillText' ? target.fillText : () => {},
  }) as unknown as CanvasRenderingContext2D
  drawAimingGeometry(ctx, chase, true, 200, 100)
  expect(fillText).toHaveBeenCalledWith('TGT', expect.any(Number), expect.any(Number))
  expect(fillText).toHaveBeenCalledWith('LEAD', expect.any(Number), expect.any(Number))
})

it.each([
  ['NO_LOCK', 'NO LOCK'],
  ['OUT_OF_RANGE', 'OUT OF RANGE'],
  ['NO_STORES', 'NO STORES'],
  ['WRONG_MODE', 'WRONG MODE'],
] as const)('shows %s only while its advisory is active', (reason, text) => {
  const slots = { combat: { lastRefusal: { reason, weaponId: 'test', t: 0 } } }
  expect(refusalText(slots, 1.6)).toBe(text)
  expect(refusalText(slots, 0)).toBeNull()
  expect(refusalText({}, 1.6)).toBeNull()
})
