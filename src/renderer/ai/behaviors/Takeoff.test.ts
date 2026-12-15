/**
 * Scramble wingman: full flight model on the real runway. Holds until the
 * leader rolls, then takes off, cleans up and hands over to its next behaviour.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { EntityManager } from '../../entities/EntityManager'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import { F16C } from '../../data/aircraft/f16c'
import { BASE_DEFENSE } from '../../mission/scenarios'
import { applyPlayerSpawn, spawnScenario } from '../../mission/ScenarioSpawner'
import { getAGLM } from '../../scene/TerrainHeight'
import type { AIAircraft } from '../AIAircraft'

const DT = 1 / 60

function setup() {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  applyPlayerSpawn(player, BASE_DEFENSE)
  const em = new EntityManager(scene, player)
  spawnScenario(BASE_DEFENSE, em, player)
  const wm = (em as unknown as { wingmen: AIAircraft[] }).wingmen[0]!
  return { player, em, wm }
}

function run(em: EntityManager, player: PlayerAircraft, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds; t += DT) {
    em.update(DT, player)
    each?.()
  }
}

describe('Scramble wingman tandem takeoff', () => {
  it('spawns on the runway behind the player, gear down, waiting', () => {
    const { player, em, wm } = setup()
    expect(wm.behavior).toBe('TAKEOFF')
    expect(wm.state.onGround).toBe(true)
    expect(wm.state.positionNED[0]).toBeLessThan(player.state.positionNED[0])
    const start = [...wm.state.positionNED]
    run(em, player, 5)
    expect(Math.hypot(wm.state.positionNED[0] - start[0]!, wm.state.positionNED[1] - start[1]!)).toBeLessThan(1)
    expect(wm.damage.structuralFailure).toBe(false)
  })

  it('takes off when the leader rolls and hands over clean', () => {
    const { player, em, wm } = setup()
    run(em, player, 2)
    player.state.velocityNED = [20, 0, 0]          // leader starts its roll
    let maxLateralM = 0
    run(em, player, 90, () => {
      if (wm.state.onGround) maxLateralM = Math.max(maxLateralM, Math.abs(wm.state.positionNED[1]))
    })
    expect(wm.damage.structuralFailure).toBe(false)
    expect(wm.state.onGround).toBe(false)
    expect(maxLateralM).toBeLessThan(30)           // stayed on the runway
    expect(getAGLM(wm.state.positionNED)).toBeGreaterThan(300)
    expect(wm.state.gearDown).toBe(false)
    expect(wm.state.flaps).toBe(0)
    expect(wm.behavior).toBe('WINGMAN_REJOIN')
  }, 60_000)

  it('holds a wingman command given during the roll until airborne', () => {
    const { player, em, wm } = setup()
    em.commandWingmen('ENGAGE')
    expect(wm.behavior).toBe('TAKEOFF')
    player.state.velocityNED = [20, 0, 0]
    run(em, player, 90)
    expect(wm.behavior).toBe('BVR_ENGAGE')
  }, 60_000)
})
