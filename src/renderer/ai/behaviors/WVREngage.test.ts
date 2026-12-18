import { expect, it } from 'vitest'
import { Scene } from 'three'
import { AIAircraft } from '../AIAircraft'
import { runAIBrain } from '../AIBrain'
import { F16C } from '../../data/aircraft/f16c'
import { pursuitMode } from './WVREngage'

export function engagement(range = 4000) {
  const scene = new Scene()
  const pilot = new AIAircraft(F16C, [], scene, 'BVR_ENGAGE', [0, 0, -5000], [250, 0, 0], 'REGULAR', () => 0.99)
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

it('fires one bounded burst for a valid game lead and cancels on alignment loss', () => {
  const { pilot, opponent } = engagement(350)
  opponent.side = 'WINGMAN'
  expect(runAIBrain(pilot, opponent, 0.1).fireGun).toBe(true)
  expect(runAIBrain(pilot, opponent, 0.5).fireGun).toBe(false)
  expect(runAIBrain(pilot, opponent, 1).fireGun).toBe(true)
  opponent.state.positionNED = [0, 350, -5000]
  expect(runAIBrain(pilot, opponent, 0.05).fireGun).toBe(false)
  expect(pilot.gunBurstLeft).toBe(0)
})

it('defends from simulated gunfire and an incoming missile, then resumes pursuit', () => {
  const { pilot, opponent } = engagement(-250)
  opponent.side = 'WINGMAN'
  opponent.gun.fire(opponent.state, opponent.spec)
  opponent.gun.update(0.02, [])
  expect(runAIBrain(pilot, opponent, 0.1).fireGun).toBe(false)
  expect(pilot.defenseLeft).toBeGreaterThan(0)
  opponent.gun.update(0.2, [])
  runAIBrain(pilot, opponent, 1)
  expect(pilot.defenseLeft).toBe(0)
  const evade = runAIBrain(pilot, opponent, 0.1, [{
    id: 'simulated-threat', positionNED: [-800, 50, -5000], velocityNED: [450, 0, 0], guidance: 'IR',
  }])
  expect(evade.dispenseFlare).toBe(true)
  expect(evade.fireGun).toBe(false)
})
