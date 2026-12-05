/**
 * The stricter ground-contact rules must not break the ordinary case: a
 * runway takeoff roll, rotation and climb-out on the TRAFFIC_PATTERN spawn.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { TRAFFIC_PATTERN } from '../mission/scenarios'
import { applyPlayerSpawn } from '../mission/ScenarioSpawner'
import { neutralControls } from '../input/neutralControls'

describe('runway takeoff under the ground-contact rules', () => {
  it('rolls, rotates and climbs out without damage', () => {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    applyPlayerSpawn(player, TRAFFIC_PATTERN)
    expect(player.state.onGround).toBe(true)

    const dt = 1 / 60
    let maxAltM = 0
    for (let step = 0; step < 40 * 60; step++) {
      const rotate = player.state.iasKts > 150
      player.update(dt, neutralControls({ throttle: 1, pitch: rotate ? 0.5 : 0 }), [])
      maxAltM = Math.max(maxAltM, player.state.altitudeM)
      expect(player.damage.structuralFailure).toBe(false)
    }
    expect(player.state.ejected).toBe(false)
    expect(maxAltM).toBeGreaterThan(300)
  })
})
