import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { B738 } from '../data/aircraft/b738'
import { F16C } from '../data/aircraft/f16c'
import { neutralControls } from '../input/neutralControls'
import { applyPlayerSpawn } from '../mission/ScenarioSpawner'
import { RAMP_START, scenarioForAircraft, TRAFFIC_PATTERN } from '../mission/scenarios'
import { PlayerAircraft } from './PlayerAircraft'

const airliner = () => new PlayerAircraft(B738, [], new THREE.Scene(), true, false)

describe('the 737', () => {
  it('stays clean when launched with nothing', () => {
    expect(airliner().state.loadedStores).toEqual([])
  })

  it('lifts off with full tanks in an airliner-like roll and climbs away', () => {
    const a = airliner()
    applyPlayerSpawn(a, TRAFFIC_PATTERN)
    const [start, , down] = a.state.positionNED
    let rollM = 0
    for (let t = 0; t < 60; t += 1 / 60) {
      a.update(1 / 60, neutralControls({ throttle: 1, pitch: t > 1 && a.state.iasKts > 135 ? 0.6 : 0 }), [])
      if (a.state.onGround) rollM = a.state.positionNED[0] - start
    }
    expect(rollM).toBeGreaterThan(800)
    expect(rollM).toBeLessThan(2500)
    expect(down - a.state.positionNED[2]).toBeGreaterThan(60)
    expect(a.damage.structuralFailure).toBe(false)
  })

  it('is told it starts on the apron, while a fighter keeps the shelter briefing', () => {
    expect(scenarioForAircraft(RAMP_START, B738).briefing).toContain('main apron')
    expect(scenarioForAircraft(RAMP_START, F16C)).toBe(RAMP_START)
  })

  it('ejects without a canopy to blow', () => {
    expect(airliner().takeCanopy()).toBeNull()
  })
})
