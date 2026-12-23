/**
 * How the JTAC judges an attack: real releases from the jet's own stations on a
 * CAS sortie, the real weapon systems, event bus, session tick and damage
 * reports. The radio is a stand-in that records every request.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

import { createAttackRun } from '../../../test/casAttackRun'
import { stubBrowser, type SortieOptions } from '../../../test/casSession'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout, type StationSelection } from '../../data/weapons/stationLoadout'
import type { ControlInputs } from '../../types/aircraft'
import type { ScenarioDescriptor } from '../../types/mission'
import { DEPOT_RIDGE, OPEN_FIELD, getScenarioById } from '../scenarios'
import type { AttackAssessor } from './AttackAssessor'
import { distanceM, type MapPoint } from './Brief'

beforeEach(() => stubBrowser())
afterEach(() => vi.unstubAllGlobals())

const WRONG_ORDNANCE = 'Axe 21: Wrong ordnance.'
/** Mavericks, which Open Field asks for, and bombs, which it does not. */
const MIXED: StationSelection = { W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3' }
/** A dive steep enough to put the nose on the target and long enough to arm the bomb. */
const DIVE = { heightM: 700, diveDeg: 30 }
const TIMBER_EDGE = getScenarioById('cas_timber_edge')!
/** Aim this far past a unit for a rocket's drop to land on it. */
const WP_OVER_M = 20

async function sortie(load: StationSelection = MIXED, scenario: ScenarioDescriptor = OPEN_FIELD, options: SortieOptions = {}) {
  const stores = buildStationLoadout(A10C, load).stores
  const s = await createAttackRun(scenario, { stores, ...options })
  const assessor = () => s.flight.attackAssessor as AttackAssessor
  /** The wrong-ordnance requests made so far. */
  const wrong = () => s.radio.calls.filter(call => /wrong ordnance/i.test(call.text))
  const passes = () => assessor().buildDebrief().passes
  const [tank, tank2] = s.tanksOf()
  return { ...s, assessor, wrong, passes, tank: tank!, tank2: tank2! }
}

/** How far the direction of flight is from the line to a point on the ground, in degrees. */
function offNoseDeg(release: { positionNED: readonly number[]; velocityNED: readonly number[] }, at: readonly number[]) {
  const to = [0, 1, 2].map(i => at[i]! - release.positionNED[i]!)
  const v = release.velocityNED
  const dot = to[0]! * v[0]! + to[1]! * v[1]! + to[2]! * v[2]!
  return Math.acos(dot / (Math.hypot(...to) * Math.hypot(...v))) * 180 / Math.PI
}

describe('a wrong weapon on a briefed target', () => {
  it('calls wrong ordnance once for an unrequested bomb on a briefed tank', async () => {
    const s = await sortie()

    await s.drop('mk82', s.tank, DIVE)

    expect(s.wrong().map(call => call.text).join('|')).toBe(WRONG_ORDNANCE)
    expect(s.wrong()[0]).toMatchObject({
      speaker: 'jtac', clips: ['jtac.why_ordnance_end'], priority: 'urgent', maxAgeSec: 5,
    })
    expect(s.wrong()[0]!.key).toBeUndefined()
    expect(s.flight.radioText).toBe(WRONG_ORDNANCE)

    // A second bomb in the same pass is in the list and draws no second call.
    await s.drop('mk82', s.tank2, DIVE)
    await s.quiet()

    expect(s.wrong()).toHaveLength(1)
    const [pass, ...others] = s.passes()
    expect(others).toEqual([])
    expect(pass!.weapons).toEqual([{ weaponId: 'mk82', family: 'bomb', count: 2, onThreat: 0, exemptWp: 0 }])
    expect(pass!.deviations).toEqual([{ kind: 'WRONG_ORDNANCE', t: s.of('RELEASE')[0]!.t, spoken: true }])
    expect(pass!.startSec).toBe(s.of('RELEASE')[0]!.t)
    expect(pass!.taskId).toBe('armour')
    expect(pass!.report).toBe(s.flight.casBda.history[0])
    expect(pass!.report!.passId).toBe(pass!.passId)
  })

  it('a requested Maverick on the same dive draws no call', async () => {
    const s = await sortie()

    await s.maverick('agm65d', s.tank)
    await s.quiet()

    expect(s.tank.state.destroyed).toBe(true)
    expect(s.wrong()).toEqual([])
    expect(s.passes()).toMatchObject([{
      weapons: [{ weaponId: 'agm65d', family: 'maverick', count: 1 }], deviations: [],
    }])
  })

  it('files each pass on its own, and calls each', async () => {
    const s = await sortie()

    await s.drop('mk82', s.tank, DIVE)
    await s.quiet()
    await s.drop('mk82', s.tank2, DIVE)
    await s.quiet()

    expect(s.wrong()).toHaveLength(2)
    expect(s.passes().map(p => p.deviations.map(d => d.kind))).toEqual([['WRONG_ORDNANCE'], ['WRONG_ORDNANCE']])
    expect(new Set(s.passes().map(p => p.passId)).size).toBe(2)
  })

  it('no provisional call escapes before a delayed threat impact', async () => {
    const s = await sortie()
    const aaa = s.units.find(u => u.spec.id === 'zu232')!
    const threat: MapPoint = s.place(aaa)
    expect(distanceM(threat, s.place(s.tank))).toBeGreaterThan(300)

    // Southbound, nose past the gun on the tank: the bomb falls short, onto the gun.
    await s.drop('mk82', aaa, { heightM: 1500, diveDeg: 30, headingDeg: 180 })
    await s.quiet()

    const release = s.of('RELEASE')[0]!
    const off = (unit: typeof aaa) => offNoseDeg(release.shooterState, unit.state.positionNED)
    expect(offNoseDeg(release.shooterState, s.tank.state.positionNED)).toBeLessThan(10)
    expect(offNoseDeg(release.shooterState, s.tank.state.positionNED)).toBeLessThan(off(aaa))
    const impact = s.of('IMPACT')[0]!
    expect(impact.t - release.t).toBeGreaterThan(5)
    expect(distanceM({ north: impact.impactNED[0], east: impact.impactNED[1] }, threat)).toBeLessThan(50)
    expect(s.wrong()).toEqual([])
    expect(s.passes()).toMatchObject([{
      weapons: [{ weaponId: 'mk82', count: 1, onThreat: 1 }], deviations: [],
    }])
  })
})

describe('delayed, reversed and multiple effects', () => {
  const depot = (load: StationSelection) => sortie(load, DEPOT_RIDGE)
  const named = (s: Awaited<ReturnType<typeof sortie>>, targetId: string, role: string) =>
    s.units.find(u => u.spec.id === targetId && u.role === role)!
  /** The gun burst and the selected Maverick both leave on one tick. */
  const gunAndMaverick = async (s: Awaited<ReturnType<typeof sortie>>) => {
    await s.select('agm65d')
    s.controls.fireGun = true
    await s.launch('agm65d', s.tank)
    s.controls.fireGun = false
    const [first, second] = s.of('RELEASE')
    expect(second!.t).toBe(first!.t)
    await s.flySec(15)
  }

  it('judges carried stores after the release tick has spent them', async () => {
    // Timber Edge asks for a laser bomb or a Maverick: the gun is neither.
    const last = await sortie({ W2: 'targeting_pod', W3: 'agm65d' }, TIMBER_EDGE)
    await gunAndMaverick(last)
    expect(last.left('agm65d')).toBe(0)
    expect(last.wrong()).toEqual([])

    const spare = await sortie({ W2: 'targeting_pod', W3: 'agm65d*3' }, TIMBER_EDGE)
    await gunAndMaverick(spare)
    expect(spare.left('agm65d')).toBe(2)
    expect(spare.wrong()).toHaveLength(1)
  })

  it('resolves a unit destroyed earlier in the same tick from the roster', async () => {
    const s = await depot({ W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3' })
    const friend = named(s, 'ural', 'FRIENDLY')

    await s.drop('mk82', friend)
    await s.quiet()

    expect(friend.state.destroyed).toBe(true)
    expect(s.em.getGroundTargets()).not.toContain(friend)
    expect(s.passes()[0]!.friendlyIds).toContain(friend.entityId)
    expect(s.passes()[0]!.wrongIds).toEqual([])

    // The seeker takes the truck nearest its nose, which need not be the one flown at.
    await s.maverick('agm65d', named(s, 'ural', 'TARGET'))
    await s.quiet()
    const struck = s.units.find(u => u.entityId === s.of('RELEASE').filter(r => r.shooterId === 'player').pop()!.aimTargetId)!
    expect([struck.spec.id, struck.role, struck.state.destroyed]).toEqual(['ural', 'TARGET', true])
    expect(s.assessor().buildDebrief().destroyed).toEqual([{ targetId: 'ural', count: 1 }])
    expect(s.assessor().buildDebrief().remaining)
      .toEqual([{ targetId: 'shelter', count: 1 }, { targetId: 'ural', count: 2 }])
  })

  it('a jet without a requested weapon is called once on each pass', async () => {
    const s = await depot({ W2: 'targeting_pod', W3: 'agm65d*3', E3: 'agm65d*3' })
    const trucks = s.units.filter(u => u.spec.id === 'ural' && u.role === 'TARGET')

    await s.launch('agm65d', trucks[0]!)
    await s.maverick('agm65d', trucks[1]!)
    await s.quiet()
    expect(s.wrong()).toHaveLength(1)

    await s.maverick('agm65d', trucks[2]!)
    await s.quiet()
    expect(s.wrong()).toHaveLength(2)
    expect(s.passes().map(p => p.deviations.length)).toEqual([1, 1])
  })

  it('a late threat strike never calls or escalates even after the combine window', async () => {
    const s = await sortie()
    const aaa = named(s, 'zu232', 'THREAT')

    await s.drop('mk82', aaa, { heightM: 2500, diveDeg: 30, headingDeg: 180 })
    await s.flySec(30)

    expect(s.of('IMPACT')[0]!.t - s.of('RELEASE')[0]!.t).toBeGreaterThan(10)
    expect(s.wrong()).toEqual([])
    expect(s.passes()[0]!.deviations).toEqual([])

    // The first real mistake afterwards is still an ordinary first call.
    await s.drop('mk82', s.tank, DIVE)
    expect(s.wrong().map(call => call.text)).toEqual([WRONG_ORDNANCE])
  })

  it('reversed same-model releases and repeated splash keep only the required-target mistake', async () => {
    for (const gunFirst of [true, false]) {
      const s = await sortie()
      const aaa = named(s, 'zu232', 'THREAT')
      // Whichever is released first falls from higher up, so it lands last.
      const high = 2500
      const onGun = () => s.drop('mk82', aaa, { heightM: gunFirst ? high : 700, diveDeg: 30, headingDeg: 180, wait: false })
      const onArmour = () => s.drop('mk82', s.tank2, { heightM: gunFirst ? 700 : high, diveDeg: 30, wait: false })
      for (const release of gunFirst ? [onGun, onArmour] : [onArmour, onGun]) await release()
      await s.flySec(30)

      const [first, second] = s.of('RELEASE')
      expect(s.of('IMPACT').map(e => e.releaseId)).toEqual([second!.releaseId, first!.releaseId])
      expect(s.of('HIT').length).toBeGreaterThan(1)
      expect(s.wrong()).toHaveLength(1)
      expect(s.passes()[0]!.weapons).toEqual([{ weaponId: 'mk82', family: 'bomb', count: 2, onThreat: 1, exemptWp: 0 }])
      expect(s.passes()[0]!.deviations)
        .toEqual([{ kind: 'WRONG_ORDNANCE', t: (gunFirst ? second : first)!.t, spoken: true }])
    }
  })

  it('judges a level bomb, aimed at nothing, when it lands', async () => {
    const s = await sortie()

    await s.drop('mk82', s.tank, { wait: false })
    await s.flySec(2)
    expect(s.wrong()).toEqual([])
    expect(s.passes()[0]!.deviations).toEqual([])

    await s.flySec(15)
    expect(offNoseDeg(s.of('RELEASE')[0]!.shooterState, s.tank.state.positionNED)).toBeGreaterThan(10)
    expect(s.wrong()).toHaveLength(1)
  })

  it('counts a cluster bomb once', async () => {
    const s = await sortie({ W2: 'targeting_pod', W3: 'agm65d*3', E3: 'cbu87' })

    await s.drop('cbu87', s.tank)

    expect(s.of('HIT').length).toBeGreaterThan(0)
    expect(s.wrong()).toHaveLength(1)
    expect(s.passes()[0]!.weapons).toEqual([{ weaponId: 'cbu87', family: 'cluster', count: 1, onThreat: 0, exemptWp: 0 }])
  })

  it('threat aim, mixed bursts, expired shots, WP and rearm settle once by release ID', async () => {
    const s = await depot({ W2: 'targeting_pod', W3: 'mk82', E3: 'agm65d*3', W4: 'hydra70_wp' })
    const load = s.player.snapshotLoadout()
    const trucks = s.units.filter(u => u.spec.id === 'ural' && u.role === 'TARGET')
    const sam = named(s, 'sa8', 'THREAT')
    const last = () => s.passes()[s.passes().length - 1]!

    // Aimed at a defence: allowed.
    await s.maverick('agm65d', sam)
    await s.quiet()
    expect(last().weapons).toEqual([{ weaponId: 'agm65d', family: 'maverick', count: 1, onThreat: 1, exemptWp: 0 }])

    // A burst at the defences and one at the depot, in one pass: rounds are counted.
    await s.burst(s.place(named(s, 'zsu234', 'THREAT')), 40)
    await s.flySec(3)
    expect(s.wrong()).toEqual([])
    const before = s.player.gun.getRoundsRemaining()
    await s.burst(s.place(trucks[0]!), 40)
    await s.quiet()
    const gun = last().weapons.find(w => w.family === 'gun')!
    expect(gun.count).toBeGreaterThan(20)
    expect(gun.onThreat).toBeGreaterThan(0)
    expect(gun.count - gun.onThreat).toBe(before - s.player.gun.getRoundsRemaining())
    expect(s.wrong()).toHaveLength(1)

    // A bomb that vanishes without an effect is judged by what it was aimed at.
    await s.drop('mk82', trucks[1]!, { ...DIVE, wait: false })
    s.player.bombs.clear()
    await s.quiet()
    expect(s.left('mk82')).toBe(0)

    // The requested bombs are gone: a substitute is allowed until the jet rearms.
    await s.maverick('agm65d', trucks[1]!)
    await s.quiet()
    expect(last().deviations).toEqual([])
    expect(s.player.restoreLoadout(load)).toBe(true)
    await s.maverick('agm65d', trucks[2]!)
    await s.quiet()
    expect(last().deviations.map(d => d.kind)).toEqual(['WRONG_ORDNANCE'])
  })

  it('leaves a marking rocket out unless it hurts a briefed target', async () => {
    const s = await sortie({ W2: 'targeting_pod', W3: 'agm65d*3', W4: 'hydra70_wp' })
    const truck = named(s, 'ural', 'TARGET')
    const fire = async (at: MapPoint) => {
      s.aim.at = at
      await s.select('hydra70_wp')
      const controls = s.controls as Partial<ControlInputs>
      controls.fireMissile = true
      await s.fly(1)
      controls.fireMissile = false
      // Past the rocket's flight, then long enough for the pass to close.
      await s.flySec(2)
      await s.quiet()
    }
    const short = { north: s.place(truck).north - 80, east: s.place(truck).east }

    await fire(short)
    expect(s.of('HIT')).toEqual([])
    expect(s.wrong()).toEqual([])
    expect(s.passes()[0]!.weapons).toEqual([{ weaponId: 'hydra70_wp', family: 'rocket_wp', count: 1, onThreat: 0, exemptWp: 1 }])

    await fire({ north: s.place(truck).north + WP_OVER_M, east: s.place(truck).east })
    expect(s.of('HIT').some(hit => hit.targetId === truck.entityId && hit.damage > 0)).toBe(true)
    expect(s.wrong()).toHaveLength(1)
    expect(s.passes()[1]!.weapons[0]!.exemptWp).toBe(0)
  })

  it('judges a burst that runs the gun dry while the trigger is still held', async () => {
    const s = await depot({ W2: 'targeting_pod', E3: 'mk82' })
    s.aim.at = s.place(named(s, 'ural', 'TARGET'))
    s.controls.fireGun = true

    await s.flySec(30)

    expect(s.player.gun.getRoundsRemaining()).toBe(0)
    expect(s.wrong()).toHaveLength(1)
    expect(s.passes()[0]!.deviations).toHaveLength(1)
  })

  it('files a release still in the air when the pilot is lost, with no mistake and no call', async () => {
    const s = await sortie()

    await s.drop('mk82', s.tank, { ...DIVE, wait: false })
    s.player.state.ejected = true
    s.flight.casBda.lose()
    await s.flySec(20)

    expect(s.wrong()).toEqual([])
    expect(s.passes()).toHaveLength(1)
    expect(s.passes()[0]).toMatchObject({ weapons: [{ weaponId: 'mk82', count: 1 }], deviations: [] })
    expect(s.passes()[0]!.report).toBe(s.flight.casBda.history[0])
  })

  it('keeps the first tasking pass and judges the next by its own requested list', async () => {
    const s = await sortie({ W2: 'targeting_pod', W3: 'agm65d*3', E3: 'gbu12' }, TIMBER_EDGE)
    await s.strafe(s.tank, 1)
    await s.quiet()
    expect(s.wrong()).toHaveLength(1)

    s.flight.beginPhase(1)
    const next = s.em.getGroundTargets().find(u => u.spec.id === 'ural' && u.role === 'TARGET')!
    await s.strafe(next, 1)
    await s.quiet()

    expect(s.wrong()).toHaveLength(1)
    expect(s.passes().map(p => [p.taskId, p.deviations.length])).toEqual([['treeline', 1], ['column', 0]])
  })
})
