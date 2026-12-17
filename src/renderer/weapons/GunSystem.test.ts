import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { GunSystem, gunHitZoneFromBodyOffset } from './GunSystem'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { MIG29 } from '../data/aircraft/mig29'
import { M61A1 } from '../data/weapons/m61a1'
import { GSH301 } from '../data/weapons/gsh301'
import { isAirframeLost } from '../types/damage'
import { neutralControls } from '../input/neutralControls'

const DT = 1 / 60

function roundsFiredInOneSecond(gun: GunSystem, shooter: PlayerAircraft): number {
  const start = gun.getRoundsRemaining()
  for (let i = 0; i < 60; i++) {
    gun.fire(shooter.state, shooter.spec)
    gun.update(DT, [])
  }
  return start - gun.getRoundsRemaining()
}

describe('GunSystem rate of fire', () => {
  it('fires the M61 at its rated 6000 rpm, not the 3600 rpm tick cap', () => {
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(F16C, [], scene, true, false)
    const n = roundsFiredInOneSecond(new GunSystem(M61A1, scene), shooter)
    expect(n).toBeGreaterThanOrEqual(99)
    expect(n).toBeLessThanOrEqual(101)
  })

  it('fires the GSh-30-1 at its rated 1800 rpm', () => {
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(MIG29, [], scene, true, false)
    const n = roundsFiredInOneSecond(new GunSystem(GSH301, scene), shooter)
    expect(n).toBeGreaterThanOrEqual(29)
    expect(n).toBeLessThanOrEqual(31)
  })

  it('does not bank time while the trigger is released', () => {
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(F16C, [], scene, true, false)
    const gun = new GunSystem(M61A1, scene)
    gun.fire(shooter.state, shooter.spec)
    gun.update(DT, [])
    for (let i = 0; i < 120; i++) gun.update(DT, [])      // two seconds released
    const before = gun.getRoundsRemaining()
    gun.fire(shooter.state, shooter.spec)
    gun.update(DT, [])
    expect(before - gun.getRoundsRemaining()).toBeLessThanOrEqual(2)
  })
})

describe('gunHitZoneFromBodyOffset', () => {
  it('reads zones in the target body frame', () => {
    expect(gunHitZoneFromBodyOffset([4, 0, 0])).toBe('COCKPIT')
    expect(gunHitZoneFromBodyOffset([-2.5, 0, 0])).toBe('ENGINE')
    expect(gunHitZoneFromBodyOffset([-4.8, 0, 0])).toBe('TAIL')
    expect(gunHitZoneFromBodyOffset([0, -3, 0])).toBe('WING_LEFT')
    expect(gunHitZoneFromBodyOffset([0, 3, 0])).toBe('WING_RIGHT')
    expect(gunHitZoneFromBodyOffset([0, 0, 1.5])).toBe('FUSELAGE')
  })

  it('hits the right wing of a target flying east when the round passes south of it', () => {
    // Target heading east (yaw +90°): its right wing points south (−N).
    const scene = new THREE.Scene()
    const target = new PlayerAircraft(MIG29, [], scene, true, false)
    const half = Math.PI / 4
    target.state.attitudeQuat = [Math.cos(half), 0, 0, Math.sin(half)]
    target.state.positionNED = [0, 0, -5000]
    const hits: string[] = []
    const gun = new GunSystem(M61A1, scene)
    gun.setOnTargetHit((_t, zone) => hits.push(zone))
    // A shooter 600 m west-southwest, firing east along N = −3.
    const shooter = new PlayerAircraft(F16C, [], scene, true, false)
    shooter.state.positionNED = [-3, -600, -5000]
    shooter.state.velocityNED = [0, 0, 0]
    shooter.state.attitudeQuat = [Math.cos(half), 0, 0, Math.sin(half)]
    gun.fire(shooter.state, { ...shooter.spec, gunMuzzleBodyM: [0, 0, 0] })
    for (let i = 0; i < 60 && hits.length === 0; i++) gun.update(DT, [target])
    expect(hits[0]).toBe('WING_RIGHT')
  })
})

describe('weapons safe', () => {
  it('holds fire on gun and missiles when master arm is off', () => {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    player.weaponsSafe = true
    const rounds = player.gun.getRoundsRemaining()
    const bandit = new PlayerAircraft(MIG29, [], scene, true, false)
    bandit.state.positionNED = [2000, 0, -5000]
    const trigger = neutralControls({ throttle: 0.8, fireGun: true, fireMissile: true })
    player.update(DT, trigger, [bandit])
    player.update(DT, trigger, [bandit])
    expect(player.gun.getRoundsRemaining()).toBe(rounds)
    expect(player.missiles.getMissiles()).toHaveLength(0)
  })
})

it('damages a fighter with a snapshot and defeats it during a sustained M61 burst', () => {
  const scene = new THREE.Scene()
  const shooter = new PlayerAircraft(F16C, [], scene, true, false)
  const target = new PlayerAircraft(MIG29, [], scene, true, false)
  shooter.state.positionNED = [0, 0, -5000]
  shooter.state.velocityNED = [0, 0, 0]
  shooter.state.attitudeQuat = [1, 0, 0, 0]
  target.state.positionNED = [20, 0, -5000]
  target.state.velocityNED = [0, 0, 0]
  target.state.attitudeQuat = [1, 0, 0, 0]
  const gun = new GunSystem(M61A1, scene)
  const spec = { ...shooter.spec, gunMuzzleBodyM: [0, 0, 0] as [number, number, number] }
  let tick = 0
  while (tick < 90 && !isAirframeLost(target.damage)) {
    gun.fire(shooter.state, spec)
    gun.update(DT, [target])
    tick++
    if (tick === 12) {
      expect(target.damage.zones.FUSELAGE).toBeGreaterThan(0)
      expect(isAirframeLost(target.damage)).toBe(false)
    }
  }
  expect(isAirframeLost(target.damage)).toBe(true)
  expect(tick * DT).toBeGreaterThanOrEqual(1)
  expect(tick * DT).toBeLessThanOrEqual(1.5)
})
