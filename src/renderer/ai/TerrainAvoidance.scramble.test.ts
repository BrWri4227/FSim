/**
 * Full flight model, real terrain, real AI brain: the Scramble waves used to
 * spawn at runway height 45 km north (inside the hills) and BVR then dove at a
 * player still on the runway. Every bandit must stay clear of the ground.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { BASE_DEFENSE } from '../mission/scenarios'
import { applyPlayerSpawn, spawnPhase } from '../mission/ScenarioSpawner'
import { getAGLM } from '../scene/TerrainHeight'
import type { AIAircraft } from './AIAircraft'

const DT = 1 / 60
const SIM_S = 150

describe('Scramble: Base Defense terrain clearance', () => {
  for (const phase of BASE_DEFENSE.phases!.filter(p => p.enemies?.length)) {
    it(`${phase.name} bandits never hit the ground with the player on the runway`, () => {
      const scene = new THREE.Scene()
      const player = new PlayerAircraft(F16C, [], scene, true, false)
      applyPlayerSpawn(player, BASE_DEFENSE)
      const em = new EntityManager(scene, player)
      spawnPhase(phase, em, player)
      const enemies = (em as unknown as { enemies: AIAircraft[] }).enemies
      const all = [...enemies]
      expect(all.length).toBeGreaterThan(0)

      let minAgl = Infinity
      for (let t = 0; t < SIM_S; t += DT) {
        em.update(DT, player)
        for (const ai of all) minAgl = Math.min(minAgl, getAGLM(ai.state.positionNED))
      }
      expect(minAgl).toBeGreaterThan(60)
    }, 120_000)
  }
})
