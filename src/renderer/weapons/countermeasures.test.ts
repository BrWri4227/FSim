import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { MissileSystem, CHAFF_RESOLUTION_CELL_M } from './MissileSystem'
import { AIAircraft } from '../ai/AIAircraft'
import { neutralControls } from '../input/neutralControls'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { overallDamage } from '../systems/DamageModel'
import { createSeededRng } from '../combat/rng'
import type { AircraftState } from '../types/aircraft'
import type { FlareContact } from '../types/ir'
import type { Vec3 } from '../types/common'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { SU35 } from '../data/aircraft/su35'
import { AIM9X } from '../data/weapons/aim9x'
import {
  advanceChaff, advanceFlare, CHAFF_LIFE_SEC, chaffSpawn, FLARE_BURN_SEC, FLARE_PEAK_HEAT_KW, flarePairSpawns, type ChaffCloud,
} from '../avionics/CMDS'
import {
  computeHeatSignatureKW, evaluateFlareSeduction, irradiance,
  flareAspectEffectiveness, HEAD_ON_FLARE_EFFECTIVENESS,
} from './IRSeeker'

/**
 * End-to-end countermeasure effectiveness.
 *
 * Every one of these once returned a 100% hit rate — chaff, flares, and a
 * *perfect* beam manoeuvre all did precisely nothing, because the notch gate
 * measured a quantity dominated by the missile's own closure, decoy seduction
 * only redirected guidance for a single frame, and both aspect calculations
 * used broken forward vectors. These pin the behaviour down so it cannot
 * silently regress to "missiles always hit".
 *
 * Seduction is a roll, so each shot is seeded to make a run repeatable. The
 * bounds stay loose: they assert the *shape* of the model, not exact numbers.
 */

type Quat = [number, number, number, number]
type Defence = 'straight' | 'chaff' | 'beam' | 'beam+chaff' | 'flares'

/** Fly a defensive profile against one missile. Returns true if it connected. */
function intercepted(weaponId: string, defence: Defence, launchRangeM: number, fromBehind = false): boolean {
  const scene = new THREE.Scene()
  const target = new PlayerAircraft(F16C, [], scene, true, false)
  const sys = new MissileSystem(scene)
  target.state.positionNED = [0, 0, -6000]
  target.state.velocityNED = [250, 0, 0]
  target.state.attitudeQuat = [1, 0, 0, 0]

  // Head-on by default: the shooter ahead, flying at the target. `fromBehind`
  // puts it in trail instead, the geometry flares work best in.
  const shooter: AircraftState = {
    ...target.state,
    positionNED: [fromBehind ? -launchRangeM : launchRangeM, 0, -6000],
    velocityNED: [fromBehind ? 250 : -250, 0, 0],
    attitudeQuat: fromBehind ? [1, 0, 0, 0] : [0, 0, 0, 1],
  }
  sys.launch(weaponId, shooter, 'player', 'bandit',
    [...target.state.positionNED] as [number, number, number],
    [...target.state.velocityNED] as [number, number, number])

  const dt = 1 / 60
  for (let step = 0; step < 120 * 60; step++) {
    const m = sys.getMissiles().find(x => x.active)
    if (!m) break

    if (defence.includes('beam')) {
      // Velocity held perpendicular to the missile: a textbook notch.
      const bearing = Math.atan2(
        m.positionNED[1] - target.state.positionNED[1],
        m.positionNED[0] - target.state.positionNED[0],
      ) + Math.PI / 2
      target.state.velocityNED = [Math.cos(bearing) * 250, Math.sin(bearing) * 250, 0]
      target.state.attitudeQuat = [Math.cos(bearing / 2), 0, 0, Math.sin(bearing / 2)]
    }
    if (defence.includes('chaff')) {
      const bundle = chaffSpawn(target.state)
      target.cmds.dispenseChaff(bundle.positionNED, bundle.velocityNED)
    }
    if (defence.includes('flares')) {
      target.cmds.dispenseFlarePair(flarePairSpawns(target.state))
    }
    target.cmds.update(dt)

    target.state.positionNED = [
      target.state.positionNED[0] + target.state.velocityNED[0] * dt,
      target.state.positionNED[1] + target.state.velocityNED[1] * dt,
      target.state.positionNED[2] + target.state.velocityNED[2] * dt,
    ]
    // The launcher holds a radar track on the target for the whole flight, as
    // an AI bandit does in game, so ARH rounds get midcourse datalink.
    sys.update(dt, shooter, [], target as never, id => id === 'player' ? target.state : undefined)
    if (overallDamage(target.damage) > 0 || target.state.ejected) return true
  }
  return false
}

// The 80-shot flare checks are prefixes of the 240-shot comparison. Keep
// only the outcomes so either test can still run first or on its own.
const outcomes = new Map<string, boolean[]>()

function hitRate(weaponId: string, defence: Defence, rangeM: number, trials = 40, fromBehind = false): number {
  const key = JSON.stringify([weaponId, defence, rangeM, fromBehind])
  const shots = outcomes.get(key) ?? []
  outcomes.set(key, shots)
  // A spy would record every draw, including all the Three.js object IDs.
  const random = Math.random
  try {
    for (let i = shots.length; i < trials; i++) {
      // Shot i gets the same rolls whatever the weapon, so two weapons are compared on equal luck.
      Math.random = createSeededRng(i)
      shots.push(intercepted(weaponId, defence, rangeM, fromBehind))
    }
  } finally {
    Math.random = random
  }
  return shots.slice(0, trials).filter(Boolean).length / trials
}

const BVR_M = 20000
const WVR_M = 6000
const WVR_TAIL_M = 3000

// Each test flies dozens of full intercepts. The longest takes 10 s alone and
// anything from 12 to over 30 s on a CI runner.
describe('countermeasure effectiveness', { timeout: 120_000 }, () => {
  it('kills an undefended target with every weapon', () => {
    // The control: if this ever drops, the harness is broken rather than the
    // countermeasures being good.
    for (const w of ['r77', 'aim120b']) expect(hitRate(w, 'straight', BVR_M, 20), w).toBeGreaterThan(0.9)
    for (const w of ['r73', 'aim9x']) expect(hitRate(w, 'straight', WVR_M, 20), w).toBeGreaterThan(0.9)
  })

  it('defeats a radar missile with a beam manoeuvre', () => {
    // Notching drops the target's radial velocity into the clutter notch, so the
    // seeker cannot hold lock. This was impossible before: the gate measured
    // missile-minus-target closure, which never falls below a few hundred m/s.
    expect(hitRate('r77', 'beam', BVR_M)).toBeLessThan(0.2)
    expect(hitRate('aim120b', 'beam', BVR_M)).toBeLessThan(0.2)
  })

  it('does not let chaff alone save a target flying straight', () => {
    // Chaff without a beam is doctrinally weak, and should stay that way — the
    // fix must not turn countermeasures into an "ignore missiles" button.
    expect(hitRate('r77', 'chaff', BVR_M)).toBeGreaterThan(0.7)
  })

  it('defeats an IR missile with flares alone', () => {
    // Flares are the primary IR defence; they must work without also requiring
    // a perfect manoeuvre. From behind they are at their best: ~0.57 measured
    // against an R-73 and ~0.63 against the far more flare-resistant AIM-9X.
    expect(hitRate('r73', 'flares', WVR_TAIL_M, 80, true)).toBeLessThan(0.65)
    expect(hitRate('aim9x', 'flares', WVR_TAIL_M, 80, true)).toBeLessThan(0.87)
  })

  it('still lets flares help against a head-on IR shot', () => {
    // Head-on the flares separate from the target too fast to hold the seeker
    // (see flareAspectEffectiveness), so they help less — ~0.73 measured for
    // an R-73 against 1.0 undefended — but they must not become worthless.
    expect(hitRate('r73', 'flares', WVR_M, 80)).toBeLessThan(0.9)
  })

  it('makes a better seeker harder to decoy', () => {
    // AIM-9X flare rejection is 0.82 against the R-73's 0.74. With one roll
    // per flare that gap shows up as a real survivability difference (~0.63
    // vs ~0.57 hit rate from behind). It used to be swamped by re-rolling the
    // same flares four times a second, which fooled both seekers alike.
    const r73 = hitRate('r73', 'flares', WVR_TAIL_M, 240, true)
    const aim9x = hitRate('aim9x', 'flares', WVR_TAIL_M, 240, true)
    expect(aim9x).toBeGreaterThan(r73)
  })
})

describe('countermeasure balance', () => {
  /** A head-on shot from `rangeM`, stepped until the missile is clear of launch. */
  function setup(weaponId: string, rangeM: number): { sys: MissileSystem; target: PlayerAircraft; shooter: AircraftState; step: () => void } {
    const scene = new THREE.Scene()
    const target = new PlayerAircraft(F16C, [], scene, true, false)
    target.state.positionNED = [0, 0, -6000]
    target.state.velocityNED = [250, 0, 0]
    target.state.attitudeQuat = [1, 0, 0, 0]
    const sys = new MissileSystem(scene)
    const shooter: AircraftState = { ...target.state, positionNED: [rangeM, 0, -6000], velocityNED: [-250, 0, 0], attitudeQuat: [0, 0, 0, 1] }
    sys.launch(weaponId, shooter, 'player', 'bandit',
      [...target.state.positionNED] as [number, number, number],
      [...target.state.velocityNED] as [number, number, number])
    const step = (): void => {
      target.state.positionNED = [target.state.positionNED[0] + 250 / 60, 0, -6000]
      sys.update(1 / 60, shooter, [], target as never, id => id === 'player' ? target.state : undefined)
    }
    for (let i = 0; i < 30; i++) step()
    return { sys, target, shooter, step }
  }

  afterEach(() => vi.restoreAllMocks())

  it('gives each flare one roll per missile', () => {
    const { sys, target, step } = setup('r73', 4000)
    // A bright flare right on the target, seen by a seeker that never rejects
    // when the dice say so — first roll fails, every later roll would succeed.
    target.cmds.flares.push({
      positionNED: [...target.state.positionNED] as [number, number, number],
      velocityNED: [...target.state.velocityNED] as [number, number, number],
      heatSignatureKW: FLARE_PEAK_HEAT_KW, ageSec: 0,
    })
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.999)
    step()
    rnd.mockReturnValue(0)
    for (let i = 0; i < 30; i++) step()
    const m = sys.getMissiles()[0]!
    expect(m.rolledFlares?.has(target.cmds.flares[0]!)).toBe(true)
    expect(m.decoy).toBeUndefined()
  })

  it('ignores chaff that has fallen outside the resolution cell around the target', () => {
    const near = setup('r77', 2500)
    const far = setup('r77', 2500)
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const cloud = (offsetM: number) => ({
      positionNED: [near.target.state.positionNED[0] - offsetM, 0, -6000] as [number, number, number],
      velocityNED: [0, 0, 0] as [number, number, number],
      rcsM2: 25, ageSec: 0,
    })
    near.target.cmds.chaffClouds.push(cloud(50))
    far.target.cmds.chaffClouds.push(cloud(CHAFF_RESOLUTION_CELL_M + 800))
    let nearSeduced = false, farSeduced = false
    for (let i = 0; i < 60; i++) {
      near.step(); far.step()
      if (near.sys.getMissiles()[0]?.decoy?.kind === 'CHAFF') nearSeduced = true
      if (far.sys.getMissiles()[0]?.decoy) farSeduced = true
    }
    expect(nearSeduced).toBe(true)
    expect(farSeduced).toBe(false)
  })

  it('lets the AI dispense ejected flare pairs like the player', () => {
    const ai = new AIAircraft(F16C, [], new THREE.Scene(), 'FOLLOW_BEHIND', [0, 0, -6000], [250, 0, 0])
    const start = ai.cmds.flareCount
    ai.update(neutralControls({ dispenseFlare: true, throttle: 1 }), 1 / 60)
    expect(start - ai.cmds.flareCount).toBe(2)
    const [a, b] = ai.cmds.flares
    // The pair separates sideways, not stacked at one point.
    expect(Math.abs(a!.velocityNED[1] - b!.velocityNED[1])).toBeGreaterThan(30)
  })
})

describe('countermeasure fixes', () => {
  it('ages every flare with the local peak heat, remote ones included', () => {
    // NetworkAircraft once decayed remote flares from a peak of 60, not 400.
    const f: FlareContact = { positionNED: [0, 0, 0], velocityNED: [250, 0, 0], heatSignatureKW: FLARE_PEAK_HEAT_KW, ageSec: 0 }
    for (let i = 0; i < 60; i++) advanceFlare(f, 1 / 60)
    expect(f.heatSignatureKW).toBeCloseTo(FLARE_PEAK_HEAT_KW * (1 - 1 / FLARE_BURN_SEC), 0)
  })

  it('lets a fresh flare beat an Su-35 in afterburner seen from behind', () => {
    const state = { ...new PlayerAircraft(SU35, [], new THREE.Scene(), true, false).state, throttle: 1 }
    state.attitudeQuat = [1, 0, 0, 0] // heading north
    const missile: [number, number, number] = [-1500, 0, 0] // directly behind
    const heat = computeHeatSignatureKW(SU35, state, [1500, 0, 0])
    const alwaysFooled = { ...AIM9X.irSeeker!, flareRejectionCapability: 0 }
    expect(evaluateFlareSeduction(
      alwaysFooled,
      irradiance(heat, missile, state.positionNED),
      irradiance(FLARE_PEAK_HEAT_KW, missile, state.positionNED),
    )).toBe(true)
  })

  it('makes flares much less effective against a head-on seeker', () => {
    const state = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false).state
    state.attitudeQuat = [1, 0, 0, 0] // heading north
    const tail = flareAspectEffectiveness(state, [1, 0, 0])  // seeker behind, looking north
    const beam = flareAspectEffectiveness(state, [0, 1, 0])
    const nose = flareAspectEffectiveness(state, [-1, 0, 0]) // seeker ahead, looking south
    expect(tail).toBeCloseTo(1)
    expect(nose).toBeCloseTo(HEAD_ON_FLARE_EFFECTIVENESS)
    expect(beam).toBeGreaterThan(nose)
    expect(beam).toBeLessThan(tail)
  })

  it('chases a decoy that falls behind and reports who it defended', () => {
    // The decoy used to be extrapolated at release velocity, i.e. in formation
    // with the aircraft, and the cue fired on the shooter's side.
    const scene = new THREE.Scene()
    const target = new PlayerAircraft(F16C, [], scene, true, false)
    target.state.positionNED = [0, 0, -6000]
    target.state.velocityNED = [250, 0, 0]
    const sys = new MissileSystem(scene)
    const defended: string[] = []
    sys.setOnDecoySuccess((_type, id) => defended.push(id))
    const shooter: AircraftState = { ...target.state, positionNED: [-3000, 0, -6000], attitudeQuat: [1, 0, 0, 0] }

    let decoySpeed = Infinity
    for (let trial = 0; trial < 20 && decoySpeed === Infinity; trial++) {
      sys.launch('r73', shooter, 'player', 'bandit',
        [...target.state.positionNED] as [number, number, number],
        [...target.state.velocityNED] as [number, number, number])
      for (let step = 0; step < 20 * 60; step++) {
        const m = sys.getMissiles().find(x => x.active)
        if (!m) break
        target.cmds.dispenseFlare([...target.state.positionNED], [...target.state.velocityNED])
        target.cmds.update(1 / 60)
        target.state.positionNED = [target.state.positionNED[0] + 250 / 60, 0, -6000]
        sys.update(1 / 60, shooter, [], target as never)
        // Half a second into a hold the flare has shed most of its speed.
        if (m.decoy && (m.decoyRemainSec ?? 0) < 1.3) { decoySpeed = Math.hypot(...m.decoy.velocityNED); break }
      }
    }
    expect(defended.length).toBeGreaterThan(0)
    expect(defended.every(id => id === 'player')).toBe(true)
    expect(decoySpeed).toBeLessThan(150)
  })
})

describe('decoy motion', () => {
  const level = { positionNED: [0, 0, -6000] as Vec3, velocityNED: [250, 0, 0] as Vec3, attitudeQuat: [1, 0, 0, 0] as Quat }
  const flareFrom = (state: typeof level, burnSec?: number): FlareContact => {
    const s = flarePairSpawns(state)[0]!
    return { ...s, heatSignatureKW: 0, ageSec: 0, ...(burnSec ? { burnSec } : {}) }
  }

  it('kicks flares down from a level jet and up from an inverted one', () => {
    for (let i = 0; i < 50; i++) {
      for (const s of flarePairSpawns(level)) expect(s.velocityNED[2]).toBeGreaterThan(10)
      for (const s of flarePairSpawns({ ...level, attitudeQuat: [0, 1, 0, 0] })) expect(s.velocityNED[2]).toBeLessThan(-10)
    }
  })

  it('makes no two flares alike', () => {
    expect(flarePairSpawns(level)[0]!.velocityNED).not.toEqual(flarePairSpawns(level)[0]!.velocityNED)
  })

  it('lights a flare just clear of the jet, then burns it out in its own time', () => {
    const f = flareFrom(level, 3.6)
    advanceFlare(f, 1 / 60)
    expect(f.heatSignatureKW).toBe(0)
    for (let i = 0; i < 20; i++) advanceFlare(f, 1 / 60)
    expect(f.heatSignatureKW).toBeGreaterThan(FLARE_PEAK_HEAT_KW * 0.8)
    let alive = true
    while (alive) alive = advanceFlare(f, 1 / 60)
    expect(f.ageSec).toBeCloseTo(3.6, 1)
  })

  it('leaves a flare burning on the ground instead of falling through it', () => {
    const ground = getTerrainHeightAtNED([0, 0, 0])
    const f = flareFrom({ ...level, positionNED: [0, 0, -(ground + 30)] })
    for (let i = 0; i < 180; i++) advanceFlare(f, 1 / 60)
    expect(-f.positionNED[2]).toBeCloseTo(ground, 3)
    expect(f.heatSignatureKW).toBeGreaterThan(0)
  })

  it('stops chaff behind the jet, then lets it sink slowly', () => {
    const c: ChaffCloud = { ...chaffSpawn(level), rcsM2: 0, ageSec: 0 }
    for (let i = 0; i < 60; i++) advanceChaff(c, 1 / 60)
    expect(Math.hypot(c.velocityNED[0], c.velocityNED[1])).toBeLessThan(15)
    expect(c.positionNED[0]).toBeLessThan(80)
    while (c.ageSec < CHAFF_LIFE_SEC - 0.1) advanceChaff(c, 1 / 60)
    expect(c.velocityNED[2]).toBeCloseTo(1, 1)
  })
})
