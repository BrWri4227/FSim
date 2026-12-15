import { expect, it } from 'vitest'
import { FlightFeedback } from './FlightFeedback'
import { restore } from '../input/PilotPreferences'
import { F16C } from '../data/aircraft/f16c'
import { computeMassProperties } from '../physics/MassProperties'
import { disturbAirframe, sampleAir, separatedFlow, setAirTime } from '../physics/TurbulenceNoise'
import { getWeather } from '../physics/WeatherState'
import { makeStateVec } from '../utils/MathUtils'

const sample = (): Parameters<FlightFeedback['step']>[0] => ({
  positionNED: [0, 0, -500], velocityNED: [100, 0, 0], angularRateBody: [0, 0, 0],
  alphaDeg: 0, throttle: 0, iasKts: 195, gearPosition: 0, gCurrent: 1,
  lastTouchdownSinkMS: null, onGround: false,
})
const options = restore({ motion: 100, vibration: 0 })

it('filters IAS independently of kinetic plus potential energy without spawn spikes', () => {
  const f = new FlightFeedback(), s = sample()
  f.step(s, 20, 0, 1 / 60, options)
  expect(f.energyRate).toBe(0)
  for (let i = 0; i < 240; i++) {
    s.iasKts -= 2 / 60
    s.positionNED[2] -= 4 / 60
    f.step(s, 20, 0, 1 / 60, options)
  }
  expect(f.trend).toBeCloseTo(-2, 1)
  expect(f.energyRate).toBeCloseTo(4, 1)
  expect(f.lines(true)[0]).toContain('177 KT')
  expect(f.lines(false)).toEqual([])
})

it('settles after rolling and compresses on touchdown, with a motion override', () => {
  const f = new FlightFeedback(), s = sample()
  s.angularRateBody[0] = 2
  for (let i = 0; i < 60; i++) f.step(s, 20, 0, 1 / 60, options)
  expect(f.head.roll).toBeGreaterThan(0)
  expect(f.head.roll).toBeLessThanOrEqual(0.08)
  s.angularRateBody[0] = 0
  s.onGround = true
  s.lastTouchdownSinkMS = 3
  f.step(s, 20, 0, 1 / 60, options)
  expect(f.head.y).toBeLessThan(0)
  for (let i = 0; i < 180; i++) f.step(s, 20, 0, 1 / 60, options)
  expect(f.head.roll).toBeCloseTo(0, 5)
  expect(f.head.y).toBeCloseTo(0, 5)
  f.step(s, 20, 1, 1 / 60, restore({ reducedMotion: true }))
  expect(f.head).toEqual({ x: 0, y: 0, z: 0, roll: 0 })
})

it('scales buffet to the airframe and clears recovery after a short hold', () => {
  expect(separatedFlow(20, 30)).toBe(0)
  expect(separatedFlow(20, 20)).toBeGreaterThan(0)
  expect(separatedFlow(-30, 20)).toBe(1)
  const f = new FlightFeedback(), s = sample()
  s.alphaDeg = 23
  f.step(s, 20, 0, 1 / 60, options)
  expect(f.lines(false)[0]).toContain('BUFFET')
  s.alphaDeg = 4
  f.step(s, 20, 0, 1 / 60, options)
  expect(f.lines(false)).toContain('AIRFLOW RESTORED')
  for (let i = 0; i < 120; i++) f.step(s, 20, 0, 1 / 60, options)
  expect(f.lines(false)).toEqual([])
})

it('keeps heavier internal fuel loads slower to rotate on all axes', () => {
  const light = computeMassProperties(F16C, 0, [])
  const heavy = computeMassProperties(F16C, F16C.mass.fuelCapacityKg, [])
  for (const axis of ['Ixx', 'Iyy', 'Izz'] as const) expect(heavy[axis]).toBeGreaterThan(light[axis])
})

it('samples a shared air mass independent of update order and clears it after flight', () => {
  const spawn = () => makeStateVec([0, 0, -500], [100, 0, 0], [1, 0, 0, 0], [0, 0, 0])
  const a = spawn(), b = spawn()
  const step = (v: typeof a) => disturbAirframe(v, 1 / 60, 0, () => 0, 1)
  setAirTime(10)
  try {
    step(a)
    step(spawn())
    step(b)
    expect(a).toEqual(b)
    expect(a).not.toEqual(spawn())
  } finally { setAirTime(null) }
  expect(step(a)).toBe(0)
})

it('responds to cloud, thermal and slope with no runway impulse', () => {
  const clear = getWeather()
  const windy = { ...clear, surfaceWindMS: 15 }
  const flat = () => 0
  expect(sampleAir(0, 0, 0, 0, 0, flat, windy).strength).toBe(0)
  expect(sampleAir(0, 0, 2000, 2000, 0, flat, { ...clear, cloudCover: 'OVERCAST' }).strength)
    .toBeGreaterThan(sampleAir(0, 0, 2000, 2000, 0, flat, clear).strength)
  expect(sampleAir(1130, 0, 100, 100, 0, flat, clear).lift).toBeGreaterThan(0.4)
  expect(sampleAir(0, 0, 200, 100, 0, flat, windy).lift)
    .toBeGreaterThan(sampleAir(0, 0, 200, 100, 0, () => 100, windy).lift)
})
