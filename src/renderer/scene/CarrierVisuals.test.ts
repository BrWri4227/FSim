import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { newDeckGear } from '../physics/CarrierOps'
import type { AircraftState } from '../types/aircraft'
import { BLAST_SHIELD, CARRIER, CATAPULTS, onLine } from './Carrier'
import { CarrierVisuals } from './CarrierVisuals'

describe('blast shields', () => {
  it.each([0, 1, 2, 3])('catapult %i: rises behind the jet when hooked up, alone, and drops after launch', index => {
    const visuals = new CarrierVisuals(new THREE.Scene())
    const deck = newDeckGear()
    const state = { positionNED: [CARRIER.north, CARRIER.east, -24], velocityNED: [0, 0, 0], headingDeg: 0, onGround: true, gearDown: true, deck } as unknown as AircraftState
    let t = 0
    const run = (sec: number) => { for (const end = t + sec; t < end;) visuals.update(state, t += 0.1) }
    const box = (i: number) => {
      visuals.group.updateMatrixWorld(true)
      return new THREE.Box3().setFromObject(visuals['shields'][i]!.plate, true)
    }
    const height = (i: number) => box(i).max.y - CARRIER.deckM
    const cat = { index, along: 0, speedMS: 0, accel: 0 }

    deck.cat = { ...cat, phase: 'spotting' }
    run(4)
    expect(height(index)).toBeLessThan(0.2)

    deck.cat = { ...cat, phase: 'ready' }
    run(4)
    const top = BLAST_SHIELD.lengthM * Math.sin(BLAST_SHIELD.raisedDeg * Math.PI / 180)
    for (const i of [0, 1, 2, 3]) expect(height(i)).toBeCloseTo(i === index ? top : 0, 0)
    const behind = onLine(CATAPULTS[index]!, -BLAST_SHIELD.behindM - 1.5)
    const centre = box(index).getCenter(new THREE.Vector3())
    expect(Math.hypot(centre.x - CARRIER.east - behind.right, -centre.z - CARRIER.north - behind.fwd)).toBeLessThan(0.6)

    deck.cat = null
    run(4)
    expect(height(index)).toBeLessThan(0.2)
    visuals.dispose()
  })

  it('works the ship for every jet on it at once', () => {
    const visuals = new CarrierVisuals(new THREE.Scene())
    const jet = (set: (d: ReturnType<typeof newDeckGear>) => void) => {
      const deck = newDeckGear()
      set(deck)
      return { positionNED: [CARRIER.north, CARRIER.east, -24], velocityNED: [0, 0, 0], attitudeQuat: [1, 0, 0, 0], onGround: true, gearDown: true, ejected: false, deck } as unknown as AircraftState
    }
    const on = (index: number) => jet(d => { d.cat = { index, phase: 'ready', along: 0, speedMS: 0, accel: 0 } })
    const wired = jet(d => { d.wire = { index: 2, speedMS: 0, decel: 0, backM: 0, dirN: 1, dirE: 0 } })
    for (let t = 0; t < 4; t += 0.1) visuals.update(on(1), t, [on(3), wired])
    expect(visuals['shields'].map(s => s.up)).toEqual([0, 1, 0, 1])
    expect(visuals['catapults'].map(c => c.shuttle.visible)).toEqual([false, true, false, true])
    expect(visuals['wires'].map(w => w[0]!.visible)).toEqual([false, false, true, false])
    // A pilot who has left the jet no longer holds anything: the wire winds back across the deck.
    const length = () => visuals['wires'][2]![0]!.scale.y
    const pulled = length()
    visuals.update(on(1), 6, [{ ...wired, ejected: true }])
    expect(visuals['wires'][2]![0]!.visible).toBe(true)
    expect(length()).toBeLessThan(pulled)
    visuals.update(on(1), 9, [{ ...wired, ejected: true }])
    expect(visuals['wires'][2]![0]!.visible).toBe(false)
    visuals.dispose()
  })
})
