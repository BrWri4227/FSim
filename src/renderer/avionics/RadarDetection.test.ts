import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { computeDetectionRange } from './RadarDetection'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { hasOnboardRadar } from '../data/aircraft/capabilities'
import { F16C } from '../data/aircraft/f16c'
import { F22 } from '../data/aircraft/f22'
import { MIG29 } from '../data/aircraft/mig29'
import { SU57 } from '../data/aircraft/su57'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { neutralControls } from '../input/neutralControls'
import { CAP_WITH_WINGMAN } from '../mission/scenarios'
import { applyPlayerSpawn, spawnScenario } from '../mission/ScenarioSpawner'

const SU57_RCS = SU57.rcsTableM2[0]!
/** The furthest a bandit takes a head-on shot (BVREngage). */
const AI_HEAD_ON_SHOT_M = 32_000

const FIGHTERS = AIRCRAFT_ROSTER.filter(s => !s.novelty && hasOnboardRadar(s) && s.nation === 'USA')

describe('radar detection range', () => {
  it('differs by aircraft', () => {
    expect(computeDetectionRange(F22, 5)).toBeGreaterThan(computeDetectionRange(F16C, 5) * 2)
    expect(computeDetectionRange(F16C, 5)).toBeGreaterThan(computeDetectionRange(MIG29, 5))
  })

  it('still sees a stealthy target later than a conventional one', () => {
    expect(computeDetectionRange(F16C, SU57_RCS)).toBeLessThan(computeDetectionRange(F16C, 5) * 0.5)
  })

  it.each(FIGHTERS.map(s => [s.id, s] as const))('%s has the CAP bandits on its scope before they can shoot', (_id, spec) => {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(spec, [], scene, true, false)
    const em = new EntityManager(scene, player)
    applyPlayerSpawn(player, CAP_WITH_WINGMAN)
    spawnScenario(CAP_WITH_WINGMAN, em, player)
    const level = neutralControls({ throttle: 1 })
    let seenAtM = 0
    for (let i = 0; i < 40 * 60 && seenAtM === 0; i++) {
      player.update(1 / 60, level, em.getHostiles(), undefined, em.getGroundTargets())
      em.update(1 / 60, player)
      if (player.radar.state.tracks.length > 0) {
        const p = player.state.positionNED
        const q = player.radar.state.tracks[0]!.positionNED
        seenAtM = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
      }
    }
    expect(seenAtM).toBeGreaterThan(AI_HEAD_ON_SHOT_M)
  })
})
