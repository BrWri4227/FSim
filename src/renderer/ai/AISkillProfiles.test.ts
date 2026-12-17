import { expect, it } from 'vitest'
import { Scene } from 'three'
import { AIAircraft } from './AIAircraft'
import { runAIBrain } from './AIBrain'
import { AI_PROFILES, AI_SKILLS } from './AISkillProfiles'
import { F16C } from '../data/aircraft/f16c'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'

it('applies the difficulty choice and an authored override to the same airframe', () => {
  const scene = new Scene()
  const em = new EntityManager(scene, new PlayerAircraft(F16C, [], scene, true, false), 'ACE')
  const ace = em.spawnEnemy(F16C, [], 'BVR_ENGAGE', [0, 0, -5000], [250, 0, 0])
  const rookie = em.spawnEnemy(F16C, [], 'BVR_ENGAGE', [0, 0, -5000], [250, 0, 0], 'ROOKIE')
  const target = new AIAircraft(F16C, [], scene, 'FLY_STRAIGHT', [4800, 0, -5000], [240, 0, 0])
  runAIBrain(ace, target, 0.25)
  runAIBrain(rookie, target, 0.25)
  expect(ace.visualFight?.stance).toBe('offensive')
  expect(rookie.visualFight).toBeNull()
  expect(ace.spec).toBe(rookie.spec)
  expect(ace.damage).toEqual(rookie.damage)
})

it('provides all ten decision dimensions for every supported tier', () => {
  const profiles = AI_SKILLS.map(skill => AI_PROFILES[skill])
  expect(profiles.map(profile => Object.keys(profile).length)).toEqual([10, 10, 10, 10])
  for (const key of Object.keys(profiles[0]!) as (keyof typeof profiles[number])[]) {
    expect(profiles[0]![key], key).not.toBe(profiles[3]![key])
  }
})
