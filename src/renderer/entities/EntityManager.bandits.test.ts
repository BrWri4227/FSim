/**
 * Host AI targeting in a session: bandits fight every human on the host's
 * side, not just the host, and leave the other team alone.
 */
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import type { Aircraft } from './Aircraft'
import type { NetPlayerState } from '../network/MultiplayerTypes'

const brainSubjects = new Map<string, string>()

vi.mock('../ai/AIBrain', async () => {
  const { neutralControls } = await import('../input/neutralControls')
  return {
    runAIBrain: (self: Aircraft, subject: Aircraft) => {
      brainSubjects.set(self.entityId, subject.entityId)
      return neutralControls({ throttle: 0.6 })
    },
  }
})

const { EntityManager } = await import('./EntityManager')
const { PlayerAircraft } = await import('./PlayerAircraft')
const { F16C } = await import('../data/aircraft/f16c')
const { MIG29 } = await import('../data/aircraft/mig29')

function netState(pos: [number, number, number]): NetPlayerState {
  return {
    positionNED: pos,
    velocityNED: [200, 0, 0],
    attitudeQuat: [1, 0, 0, 0],
    throttle: 0.6,
    ejected: false,
    structuralFailure: false,
    radar: { mode: 'RWS', sttTargetId: null },
    missiles: [],
    countermeasures: null,
  }
}

/**
 * Add a remote pilot and pin its position. A NetworkAircraft only moves when
 * its interpolation buffer is stepped at render time, so set it directly.
 */
function addRemote(
  em: InstanceType<typeof EntityManager>, id: string, team: 'BLUE' | 'RED', pos: [number, number, number],
): void {
  em.upsertRemotePlayer(id, F16C, netState(pos), id, team)
  const remote = em.getAllAircraft().find(a => a.entityId === id)!
  remote.state.positionNED = [...pos]
}

function setup() {
  brainSubjects.clear()
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  player.state.positionNED = [0, 0, -5000]
  const em = new EntityManager(scene, player)
  em.setLocalTeam('BLUE')
  return { player, em }
}

describe('EntityManager bandit targeting', () => {
  it('goes after a teammate who is closer than the host', () => {
    const { player, em } = setup()
    addRemote(em, 'peer_2', 'BLUE', [30_000, 0, -5000])
    const ai = em.spawnEnemy(MIG29, [], 'BVR_ENGAGE', [35_000, 0, -5000], [-250, 0, 0])
    em.update(1 / 60, player)
    expect(brainSubjects.get(ai.entityId)).toBe('peer_2')
  })

  it('never targets a pilot on the other team', () => {
    const { player, em } = setup()
    addRemote(em, 'peer_3', 'RED', [30_000, 0, -5000])
    const ai = em.spawnEnemy(MIG29, [], 'BVR_ENGAGE', [35_000, 0, -5000], [-250, 0, 0])
    em.update(1 / 60, player)
    expect(brainSubjects.get(ai.entityId)).toBe(player.entityId)
  })

  it('sticks with its target unless another pilot is clearly closer', () => {
    const { player, em } = setup()
    addRemote(em, 'peer_2', 'BLUE', [20_000, 0, -5000])
    const ai = em.spawnEnemy(MIG29, [], 'BVR_ENGAGE', [10_500, 0, -5000], [-250, 0, 0])
    ai.targetId = player.entityId          // 10.5 km to the host, 9.5 km to peer_2
    em.update(1 / 60, player)
    expect(brainSubjects.get(ai.entityId)).toBe(player.entityId)
  })

  it('keeps flying a bandit near a distant teammate instead of culling it', () => {
    const { player, em } = setup()
    addRemote(em, 'peer_2', 'BLUE', [150_000, 0, -5000])
    const ai = em.spawnEnemy(MIG29, [], 'BVR_ENGAGE', [145_000, 0, -5000], [-250, 0, 0])
    em.update(1 / 60, player)
    expect(ai.simCulled).toBe(false)
    expect(brainSubjects.get(ai.entityId)).toBe('peer_2')
  })
})
