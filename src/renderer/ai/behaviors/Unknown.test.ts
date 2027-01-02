/** The unknown aircraft, flown by the real flight model. */
import { Scene } from 'three'
import { expect, it } from 'vitest'
import { F16C } from '../../data/aircraft/f16c'
import { SU27 } from '../../data/aircraft/su27'
import { Aircraft } from '../../entities/Aircraft'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import { AIAircraft, type AIBehavior } from '../AIAircraft'
import { runAIBrain } from '../AIBrain'
import { LOOP_ALT_M, LOOP_CENTRE_NE, LOOP_RADIUS_M, loopPose } from './Unknown'

const DT = 1 / 60

function fly(behavior: AIBehavior, seconds: number, pilotAt: [number, number, number], each: (ai: AIAircraft, t: number) => void,
  start = loopPose([0, 0])) {
  const scene = new Scene()
  const pilot = new Aircraft(F16C, [], scene)
  pilot.state.positionNED = pilotAt
  const ai = new AIAircraft(SU27, [], scene, behavior, start.positionNED, start.velocityNED)
  for (let t = 0; t < seconds; t += DT) {
    const controls = runAIBrain(ai, pilot, DT)
    expect(controls.fireGun || controls.fireMissile).toBe(false)
    ai.update(controls, DT)
    each(ai, t)
  }
  return ai
}

it('holds its loop steadily enough to fly alongside', () => {
  const offLoop = (ai: AIAircraft) => Math.hypot(
    ai.state.positionNED[0] - LOOP_CENTRE_NE[0], ai.state.positionNED[1] - LOOP_CENTRE_NE[1]) - LOOP_RADIUS_M
  fly('UNKNOWN_LOITER', 540, [0, 0, 0], (ai, t) => {
    if (t < 30) return
    expect(Math.abs(offLoop(ai))).toBeLessThan(800)
    expect(Math.abs(ai.state.altitudeM - LOOP_ALT_M)).toBeLessThan(300)
    expect(Math.hypot(...ai.state.velocityNED)).toBeGreaterThan(160)
    expect(Math.hypot(...ai.state.velocityNED)).toBeLessThan(220)
    expect(Math.abs(ai.state.rollDeg)).toBeLessThan(40)
  })
}, 60_000)

it.each([['seaward', loopPose([0, 0]), [20_000, 20_000, -5000]], ['over land', loopPose([0, 0]), [60_000, 60_000, -5000]]] as const)(
  'dives away fast and low, %s', (_way, start, pilotAt) => {
    let top = 0
    let lowest = Infinity
    const ai = fly('UNKNOWN_RUN', 300, [...pilotAt], a => {
      top = Math.max(top, Math.hypot(...a.state.velocityNED))
      lowest = Math.min(lowest, a.state.altitudeM - getTerrainHeightAtNED(a.state.positionNED))
      expect(a.damage.structuralFailure).toBe(false)
      expect(Math.hypot(a.state.positionNED[0], a.state.positionNED[1])).toBeLessThan(150_000)
    }, start)
    expect(top).toBeGreaterThan(330)
    expect(lowest).toBeGreaterThan(80)
    expect(ai.state.altitudeM).toBeLessThan(3500)
  }, 60_000)

it('keeps its radar off', () => {
  const ai = fly('UNKNOWN_LOITER', 0.1, [44_000, 25_000, -5500], () => {})
  const pilot = new Aircraft(F16C, [], new Scene())
  pilot.state.positionNED = [50_000, 35_000, -5500]
  ai.updateRadarVsBandit(1, pilot)
  expect(ai.radar.state).toMatchObject({ mode: 'OFF', sttTargetId: null })
  expect(ai.radar.getTrack(pilot.entityId)).toBeFalsy()
})
