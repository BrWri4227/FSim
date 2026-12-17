/**
 * Reproduction suite for the CONCERNS.md entry "Single missile hit never destroys an aircraft".
 *
 * Status: LIVE. Fixed by HIT-03 in Phase 2. Until then the repro below is an
 * `it.fails`: it documents the wrong behaviour without turning CI red. When
 * HIT-03 lands, flip the `it.fails` to `it` in the same change; never delete it.
 *
 * Cause, read from MissileSystem.update() and Warhead.ts:
 *  - A fused hit applies `lethality * lethality * 1.15` to ONE zone, picked by
 *    hitZoneFromMissileApproach from the missile's world (NED) velocity only.
 *  - Any approach with a large east/west component (beam, 45-degree) picks
 *    WING_LEFT or WING_RIGHT via Math.random. A destroyed wing alone is not
 *    `isAirframeLost` (types/damage.ts: structuralFailure, FUSELAGE >= 1 or
 *    COCKPIT >= 1), and the secondary fragments add only 0.15 per zone.
 *  - So a dead-centre hit from most aspects leaves the target flying.
 *
 * Phase 1 is behaviour-neutral. This file is a tripwire for the Phase 1
 * refactors: a refactor that changes warhead damage turns a control red, and
 * one that accidentally fixes the bug turns the repro unexpectedly green.
 *
 * Every case builds its own scene, missile system and target; nothing is shared
 * between tests, so results do not depend on file or test order.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { MissileSystem } from './MissileSystem'
import { MISSILE_SPECS, getStoreDragPenalty } from '../data/weapons/catalog'
import { F16C } from '../data/aircraft/f16c'
import { isAirframeLost, type DamageZone } from '../types/damage'
import type { Vec3 } from '../types/common'
import type { LoadedStore } from '../types/weapons'

const DT = 1 / 60
const ALT_M = -5000
const MISSILE_SPEED = 1000
/** The target flies north at this speed, nose north. */
const TARGET_VEL: Vec3 = [300, 0, 0]

function store(weaponId: string): LoadedStore {
  const spec = MISSILE_SPECS[weaponId]
  return {
    hardpointId: F16C.hardpoints[0]!.id,
    weaponId,
    category: spec?.category ?? 'BOMB',
    massKg: spec?.massKg ?? 227,
    dragPenalty: spec ? getStoreDragPenalty(spec) : 0.0025,
    remainingRounds: 1,
  }
}

function jet(id: string): PlayerAircraft {
  const stores = [store('aim120b')]
  const a = new PlayerAircraft(F16C, stores, new THREE.Scene(), true, false)
  a.state.loadedStores = stores
  Object.defineProperty(a, 'entityId', { value: id })
  return a
}

interface Aspect {
  name: string
  /** Missile velocity direction (NED, unit). */
  dir: Vec3
  /** Math.random value for the beam wing pick: < 0.5 left wing, otherwise right. */
  random: number
}

const S = Math.SQRT1_2
/** Aspects as seen from the target, which flies north with its nose north. */
const ASPECTS: Aspect[] = [
  { name: 'head-on', dir: [-1, 0, 0], random: 0.5 },
  { name: 'tail', dir: [1, 0, 0], random: 0.5 },
  { name: 'beam from the left', dir: [0, 1, 0], random: 0.1 },
  { name: 'beam from the right', dir: [0, -1, 0], random: 0.9 },
  { name: '45 degrees off the nose, right', dir: [-S, -S, 0], random: 0.9 },
]

interface Shot {
  hits: { zone: DamageZone; severity: number }[]
  lost: boolean
  missileGone: boolean
}

/**
 * One guided AIM-120 placed so that its closest approach to the target falls
 * mid-tick at zero miss distance. The first update fuses it on the guided
 * branch at full lethality. `enemies` false runs the same shot with an empty list.
 */
function fireAt(aspect: Aspect, enemies = true): Shot {
  const own = jet('shooter').state
  own.positionNED = [-20000, 0, ALT_M]
  own.velocityNED = [250, 0, 0]
  own.attitudeQuat = [1, 0, 0, 0]

  const bandit = jet('bandit')
  bandit.state.positionNED = [0, 0, ALT_M]
  bandit.state.velocityNED = [...TARGET_VEL] as Vec3
  bandit.state.attitudeQuat = [1, 0, 0, 0]

  const ms = new MissileSystem(new THREE.Scene())
  const hits: Shot['hits'] = []
  ms.setOnTargetHit((_t, zone, severity) => { hits.push({ zone, severity }) })
  ms.launch('aim120b', own, 'bandit', 'shooter',
    [...bandit.state.positionNED] as Vec3, [...bandit.state.velocityNED] as Vec3)

  const m = ms.getMissiles()[0]!
  const vM: Vec3 = [aspect.dir[0] * MISSILE_SPEED, aspect.dir[1] * MISSILE_SPEED, aspect.dir[2] * MISSILE_SPEED]
  const relV: Vec3 = [TARGET_VEL[0] - vM[0], TARGET_VEL[1] - vM[1], TARGET_VEL[2] - vM[2]]
  // Target - missile = -relV * dt/2, so the two meet half-way through the tick.
  const tPos = bandit.state.positionNED
  m.positionNED = [tPos[0] + relV[0] * DT / 2, tPos[1] + relV[1] * DT / 2, tPos[2] + relV[2] * DT / 2]
  m.velocityNED = vM
  m.ageSec = 2
  m.burnActive = false

  vi.spyOn(Math, 'random').mockReturnValue(aspect.random)
  try {
    ms.update(DT, own, enemies ? [bandit] : [], undefined, id => id === 'bandit' ? bandit.state : undefined)
  } finally {
    vi.restoreAllMocks()
  }
  return { hits, lost: isAirframeLost(bandit.damage), missileGone: ms.getMissiles().length === 0 }
}

afterEach(() => { vi.restoreAllMocks() })

describe('one-shot missile kill (HIT-03)', () => {
  // Control: a head-on, dead-centre hit maps to FUSELAGE at severity >= 1 and
  // destroys the target. This proves the harness can observe a kill.
  it('control: a head-on fused hit at lethality 1 lands on FUSELAGE and destroys the target', () => {
    const shot = fireAt(ASPECTS[0]!)
    expect(shot.missileGone).toBe(true)
    expect(shot.hits).toHaveLength(1)
    expect(shot.hits[0]!.zone).toBe('FUSELAGE')
    expect(shot.hits[0]!.severity).toBeCloseTo(1.15)
    expect(shot.lost).toBe(true)
  })

  // Harness guard, a plain `it`: every aspect fuses at full lethality, so the
  // repro below can only fail on the kill outcome, never on a missed fuse.
  it('control: every approach aspect fuses on its first tick at full lethality', () => {
    for (const aspect of ASPECTS) {
      const shot = fireAt(aspect)
      expect(shot.missileGone, aspect.name).toBe(true)
      expect(shot.hits, aspect.name).toHaveLength(1)
      expect(shot.hits[0]!.severity, aspect.name).toBeCloseTo(1.15)
    }
  })

  it.fails('a direct missile hit destroys a fighter with high probability across approach aspects', () => {
    let kills = 0
    for (const aspect of ASPECTS) {
      if (fireAt(aspect).lost) kills++
    }
    expect(kills / ASPECTS.length).toBeGreaterThanOrEqual(0.8)
  })

  it('empty probe: the same shots with no enemies produce zero hit callbacks and throw nothing', () => {
    expect(() => {
      for (const aspect of ASPECTS) {
        const shot = fireAt(aspect, false)
        expect(shot.hits, aspect.name).toHaveLength(0)
        expect(shot.lost, aspect.name).toBe(false)
      }
    }).not.toThrow()
  })
})
