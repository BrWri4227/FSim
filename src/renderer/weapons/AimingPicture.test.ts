import { expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { AimingPicture } from './AimingPicture'

it('breaks ties by id, retains an eligible target and clears unavailable contacts', () => {
  const scene = new THREE.Scene()
  const aircraft = (id: string, range: number) => {
    const jet = new PlayerAircraft(F16C, [], scene, true, false)
    Object.defineProperty(jet, 'entityId', { value: id })
    jet.state.positionNED = [range, 0, -5000]
    jet.state.attitudeQuat = [1, 0, 0, 0]
    return jet
  }
  const own = aircraft('own', 0)
  const a = aircraft('a', 600)
  const b = aircraft('b', 600)
  const picture = new AimingPicture()
  const update = (opponents: PlayerAircraft[]) => picture.update(1 / 60, own.state, opponents, own.spec.gunSpec, null, null)
  update([b, a])
  expect(picture.target).toBe(a)
  b.state.positionNED[0] = 500
  update([b, a])
  expect(picture.target).toBe(a)
  picture.requestTargetCycle()
  update([b, a])
  expect(picture.target).toBe(b)
  picture.requestTargetCycle()
  update([b, a])
  expect(picture.target).toBe(a)
  a.state.ejected = true
  update([b, a])
  expect(picture.target).toBeNull()
  expect(picture.noTrack).toBe(true)
  update([b, a])
  expect(picture.target).toBe(b)
  expect(picture.noTrack).toBe(false)
  update([a, own])
  expect(picture.target).toBeNull()
  expect(picture.solution).toBeNull()
  expect(picture.noTrack).toBe(true)
  picture.update(0, own.state, [], own.spec.gunSpec, null, null)
  expect(picture.noTrack).toBe(true)
  picture.update(1.19, own.state, [], own.spec.gunSpec, null, null)
  expect(picture.noTrack).toBe(true)
  picture.update(0.01, own.state, [], own.spec.gunSpec, null, null)
  expect(picture.noTrack).toBe(false)
})
