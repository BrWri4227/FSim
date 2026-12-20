import { expect, it } from 'vitest'
import * as THREE from 'three'
import { F16C } from '../../data/aircraft/f16c'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import { neutralControls } from '../../input/neutralControls'
import { aimingGeometry } from './AimingAids'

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
})
