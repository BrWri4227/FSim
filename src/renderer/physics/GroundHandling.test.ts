/**
 * Taxi, gear handling and touchdown grading on the runway spawn.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { TRAFFIC_PATTERN } from '../mission/scenarios'
import { applyPlayerSpawn } from '../mission/ScenarioSpawner'
import { neutralControls } from '../input/neutralControls'
import { quatFromEulerZYX } from '../utils/MathUtils'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { getGroundClearance } from '../scene/PlaceholderMeshes'

const dt = 1 / 60

function onRunway(): PlayerAircraft {
  const p = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  applyPlayerSpawn(p, TRAFFIC_PATTERN)
  p.update(dt, neutralControls({}), [])
  return p
}

/** Put the jet just above the runway, nose 7° up, rolling at 70 m/s and sinking. */
function touchdown(sinkMS: number, gearPosition = 1): PlayerAircraft {
  const p = onRunway()
  p.state.gearPosition = gearPosition
  const hdg = p.state.headingDeg * Math.PI / 180
  p.state.flaps = 2
  const q = quatFromEulerZYX(hdg, 7 * Math.PI / 180, 0)
  p.state.sv[6] = q[0]; p.state.sv[7] = q[1]; p.state.sv[8] = q[2]; p.state.sv[9] = q[3]
  p.state.attitudeQuat = q
  p.state.onGround = false
  p.state.sv[2] -= 0.5
  p.state.sv[3] = 70 * Math.cos(hdg); p.state.sv[4] = 70 * Math.sin(hdg); p.state.sv[5] = sinkMS
  p.state.velocityNED = [p.state.sv[3]!, p.state.sv[4]!, sinkMS]
  for (let i = 0; i < 5 * 60 && !p.damage.structuralFailure; i++) {
    p.update(dt, neutralControls({ throttle: 0, brakeHeld: true }), [])
  }
  return p
}

describe('ground handling', () => {
  it('shows pedal travel while parked and centres the wheel on release', () => {
    const p = onRunway()
    const pivot = p.mesh.getObjectByName('NoseSteering')!
    const steer = (yaw: number, frames: number) => {
      for (let i = 0; i < frames; i++) p.update(dt, neutralControls({ yaw, brakeHeld: true, throttle: 0 }), [])
      p.updateMesh(dt)
      return pivot.rotation.y
    }
    const first = steer(1, 1)
    expect(first).toBeLessThan(0)
    expect(steer(1, 40)).toBeCloseTo(-40 * Math.PI / 180)
    expect(steer(0, 25)).toBeCloseTo(0)
  })

  it('builds yaw gradually and rolls out after releasing the pedals', () => {
    const p = onRunway()
    const hdg = p.state.headingDeg * Math.PI / 180
    p.state.sv[3] = p.state.velocityNED[0] = 5 * Math.cos(hdg)
    p.state.sv[4] = p.state.velocityNED[1] = 5 * Math.sin(hdg)
    const steer = (yaw: number) => p.update(dt, neutralControls({ yaw, throttle: 0 }), [])
    steer(1)
    const first = p.state.angularRateBody[2]
    for (let i = 0; i < 45; i++) steer(1)
    const sustained = p.state.angularRateBody[2]
    expect(sustained).toBeGreaterThan(0.15)
    expect(Math.abs(first)).toBeLessThan(sustained / 10)
    steer(0)
    expect(p.state.angularRateBody[2]).toBeGreaterThan(sustained / 2)
    for (let i = 0; i < 45; i++) steer(0)
    expect(Math.abs(p.state.angularRateBody[2])).toBeLessThan(0.01)
  })

  it('steers on the nosewheel at taxi speed', () => {
    const p = onRunway()
    for (let i = 0; i < 20 * 60 && p.state.iasKts < 12; i++) p.update(dt, neutralControls({ throttle: 0.5 }), [])
    const h0 = p.state.headingDeg
    for (let i = 0; i < 5 * 60; i++) p.update(dt, neutralControls({ throttle: 0.3, yaw: 1 }), [])
    const turned = ((p.state.headingDeg - h0) % 360 + 360) % 360
    expect(turned).toBeGreaterThan(45)
    expect(turned).toBeLessThan(180)
  })

  it('will not raise the gear with weight on wheels', () => {
    const p = onRunway()
    p.update(dt, neutralControls({ toggleGear: true }), [])
    expect(p.state.gearDown).toBe(true)
    const agl = p.state.altitudeM - getTerrainHeightAtNED(p.state.positionNED)
    expect(agl).toBeCloseTo(getGroundClearance('f16c', true), 1)
  })

  it('holds against taxi power with the parking brake set, and rolls once released', () => {
    const p = onRunway()
    const speed = () => Math.hypot(p.state.velocityNED[0], p.state.velocityNED[1])
    const start = [...p.state.positionNED]
    p.update(dt, neutralControls({ parkingBrakeToggle: true }), [])
    expect(p.state.parkingBrake).toBe(true)
    for (let i = 0; i < 60; i++) p.update(dt, neutralControls({}), [])
    for (let i = 0; i < 10 * 60; i++) p.update(dt, neutralControls({ throttle: 0.3 }), [])
    expect(speed()).toBeLessThan(0.05)
    expect(Math.hypot(p.state.positionNED[0] - start[0]!, p.state.positionNED[1] - start[1]!)).toBeLessThan(0.5)
    p.update(dt, neutralControls({ throttle: 0.3, parkingBrakeToggle: true }), [])
    expect(p.state.parkingBrake).toBe(false)
    for (let i = 0; i < 10 * 60; i++) p.update(dt, neutralControls({ throttle: 0.3 }), [])
    expect(speed()).toBeGreaterThan(1)
  })

  it('cannot set the parking brake in the air, and releases it on leaving the ground', () => {
    const p = onRunway()
    p.update(dt, neutralControls({ parkingBrakeToggle: true }), [])
    p.state.sv[2] -= 500  // airborne
    p.state.onGround = false
    p.state.sv[3] = 120; p.state.velocityNED = [120, 0, 0]
    p.update(dt, neutralControls({ throttle: 0.8 }), [])
    expect(p.state.parkingBrake).toBe(false)
    p.update(dt, neutralControls({ throttle: 0.8, parkingBrakeToggle: true }), [])
    expect(p.state.parkingBrake).toBe(false)
  })

  it('gear takes three seconds to travel, and only moves in the air', () => {
    const p = onRunway()
    p.state.sv[2] -= 500  // airborne
    p.state.onGround = false
    p.state.sv[3] = 120; p.state.velocityNED = [120, 0, 0]
    p.update(dt, neutralControls({ throttle: 0.8, toggleGear: true }), [])
    expect(p.state.gearDown).toBe(false)
    for (let i = 0; i < 90; i++) p.update(dt, neutralControls({ throttle: 0.8 }), [])
    expect(p.state.gearPosition).toBeGreaterThan(0.4)
    expect(p.state.gearPosition).toBeLessThan(0.6)
    for (let i = 0; i < 120; i++) p.update(dt, neutralControls({ throttle: 0.8 }), [])
    expect(p.state.gearPosition).toBe(0)
  })

  it('a firm arrival is just graded', () => {
    const p = touchdown(3)
    expect(p.state.gearCollapsed).toBe(false)
    expect(p.damage.zones.FUSELAGE).toBe(0)
  })

  it('a hard one collapses the gear without killing the jet', () => {
    // Used to die at ~6 m/s: the collapsed gear was re-graded as a belly-in.
    const p = touchdown(7)
    expect(p.state.gearCollapsed).toBe(true)
    expect(p.damage.structuralFailure).toBe(false)
  })

  it('past the gear structural limit the airframe fails', () => {
    expect(touchdown(9.5).damage.structuralFailure).toBe(true)
  })

  it('half-extended gear is not landing gear', () => {
    const p = touchdown(4.5, 0.5)
    expect(p.state.gearCollapsed).toBe(false)
    expect(p.damage.zones.FUSELAGE).toBeGreaterThan(0)
  })
})
