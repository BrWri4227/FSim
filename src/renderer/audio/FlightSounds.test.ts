import { expect, it, vi } from 'vitest'
import type { AircraftState } from '../types/aircraft'
import { FlightSounds } from './FlightSounds'

it('ramps gear, hydraulic, cockpit and wheel layers and stops every voice', () => {
  const gains: number[] = []
  const stop = vi.fn()
  const param = () => ({ value: 0, setTargetAtTime: vi.fn() })
  const node = { connect: vi.fn() }
  const clock = {
    currentTime: 1,
    createBufferSource: () => ({ ...node, start: vi.fn(), stop, playbackRate: param() }),
    createBiquadFilter: () => ({ ...node, frequency: param(), Q: param() }),
    createGain: () => {
      const i = gains.push(0) - 1
      return { ...node, gain: { value: 0, setTargetAtTime: (v: number) => { gains[i] = v } } }
    },
  }
  const fx = new FlightSounds(clock as unknown as AudioContext, {} as AudioBuffer,
    node as unknown as AudioNode, node as unknown as AudioNode)
  const s = { positionNED: [0, 0, -52], velocityNED: [60, 0, 0], gearPosition: 0.5,
    flaps: 0, gCurrent: 3, betaDeg: 4, iasKts: 120, onGround: false } as AircraftState
  fx.update(s, [], true, 0.1)
  expect(gains[1]).toBeGreaterThan(0)
  expect(gains[2]).toBeGreaterThan(0)
  expect(gains[3]).toBeGreaterThan(0)
  expect(gains[4]).toBe(0)
  expect(gains[5]).toBeGreaterThan(0)
  s.gearPosition = 1
  s.onGround = true
  clock.currentTime += 0.1
  fx.update(s, [], false, 0)
  expect(gains[1]).toBe(0)
  expect(gains[3]).toBe(0)
  expect(gains[4]).toBeGreaterThan(0)
  const paved = gains[6]!
  expect(paved).toBeGreaterThan(0)
  s.positionNED[1] = 1200
  clock.currentTime += 1
  fx.update(s, [], false, 0)
  expect(gains[6]).toBeGreaterThan(paved)
  expect(gains[4]).toBe(0)
  s.ejected = true
  fx.update(s, [], false, 0)
  expect(gains.every(v => v === 0)).toBe(true)
  fx.dispose()
  expect(stop).toHaveBeenCalledTimes(8)
})
