import { expect, it } from 'vitest'
import { Scene } from 'three'
import { AIAircraft } from '../AIAircraft'
import { runAIBrain } from '../AIBrain'
import { F16C } from '../../data/aircraft/f16c'
import { pursuitMode } from './WVREngage'

export function engagement(range = 4000) {
  const scene = new Scene()
  const pilot = new AIAircraft(F16C, [], scene, 'BVR_ENGAGE', [0, 0, -5000], [250, 0, 0])
  const opponent = new AIAircraft(F16C, [], scene, 'BVR_ENGAGE', [range, 0, -5000], [240, 0, 0])
  return { pilot, opponent }
}

it('commits at the merge and uses a distinct exit boundary', () => {
  const { pilot, opponent } = engagement()
  runAIBrain(pilot, opponent, 0.6)
  expect(pilot.visualFight?.stance).toBe('offensive')
  opponent.state.positionNED = [5300, 0, -5000]
  runAIBrain(pilot, opponent, 0.1)
  expect(pilot.visualFight?.targetId).toBe(opponent.entityId)
  opponent.state.positionNED = [6100, 0, -5000]
  runAIBrain(pilot, opponent, 0.1)
  expect(pilot.visualFight).toBeNull()
})

it('chooses lead, pure and lag in distinct game geometries', () => {
  expect(pursuitMode(2500, 30, true)).toBe('lead')
  expect(pursuitMode(2500, 30, false)).toBe('pure')
  expect(pursuitMode(1100, 95, true)).toBe('lag')
})
