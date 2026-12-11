/**
 * Other pilots' flares and chaff reach the effects: before, they decoyed
 * missiles but were never drawn, and the host's AI sent none at all.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { EntityManager } from './EntityManager'
import { PlayerAircraft } from './PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { MIG29 } from '../data/aircraft/mig29'
import type { NetCountermeasureState, NetPlayerState } from '../network/MultiplayerTypes'

function netState(cm: NetCountermeasureState | null): NetPlayerState {
  return {
    positionNED: [1000, 0, -5000],
    velocityNED: [200, 0, 0],
    attitudeQuat: [1, 0, 0, 0],
    throttle: 0.6,
    ejected: false,
    structuralFailure: false,
    radar: { mode: 'RWS', sttTargetId: null },
    missiles: [],
    countermeasures: cm,
  }
}

const cm = (flares: number, chaff: number): NetCountermeasureState => ({
  flares: Array.from({ length: flares }, (_, i) => ({
    positionNED: [990 - i * 5, 0, -5000] as [number, number, number],
    velocityNED: [150, 0, 0] as [number, number, number],
    heatSignatureKW: 900,
    ageSec: 0.2 + i * 0.4,
  })),
  chaffClouds: Array.from({ length: chaff }, (_, i) => ({
    positionNED: [985 - i * 5, 0, -5000] as [number, number, number],
    velocityNED: [150, 0, 0] as [number, number, number],
    rcsM2: 20,
    ageSec: 0.3 + i * 0.4,
  })),
})

function makeManager(): EntityManager {
  const scene = new THREE.Scene()
  return new EntityManager(scene, new PlayerAircraft(F16C, [], scene, true, false))
}

describe('remote countermeasures', () => {
  it('collects flares and chaff from remote players and the host\'s AI', () => {
    const em = makeManager()
    em.upsertRemotePlayer('peer_1', MIG29, netState(cm(2, 1)), 'Bandit', 'RED')
    em.upsertRemoteAI('ai_1', MIG29, netState(cm(1, 1)), 'MiG-29', 'RED')
    expect(em.getAllRemoteFlares()).toHaveLength(3)
    expect(em.getAllRemoteChaff()).toHaveLength(2)
  })

  it('draws a teammate\'s flares too', () => {
    const em = makeManager()
    em.setLocalTeam('BLUE')
    em.upsertRemotePlayer('peer_1', F16C, netState(cm(1, 0)), 'Ally', 'BLUE')
    expect(em.getAllRemoteFlares()).toHaveLength(1)
  })

  it('keeps the same flare objects across a re-sync', () => {
    const em = makeManager()
    em.upsertRemotePlayer('peer_1', MIG29, netState(cm(2, 0)), 'Bandit', 'RED')
    const before = em.getAllRemoteFlares()
    em.upsertRemotePlayer('peer_1', MIG29, netState(cm(2, 0)), 'Bandit', 'RED')
    const after = em.getAllRemoteFlares()
    expect(after[0]).toBe(before[0])
    expect(after[1]).toBe(before[1])
  })

  it('treats a null payload as unchanged', () => {
    const em = makeManager()
    em.upsertRemotePlayer('peer_1', MIG29, netState(cm(2, 1)), 'Bandit', 'RED')
    em.upsertRemotePlayer('peer_1', MIG29, netState(null), 'Bandit', 'RED')
    expect(em.getAllRemoteFlares()).toHaveLength(2)
    expect(em.getAllRemoteChaff()).toHaveLength(1)
  })
})
