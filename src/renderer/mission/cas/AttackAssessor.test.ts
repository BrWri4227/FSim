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
import { DT, settle, stubBrowser, type SortieOptions } from '../../../test/casSession'
import { bundledRadio, pending } from '../../../test/radioAudio'
import type { RadioOutcome, RadioRequest, RadioStart } from '../../audio/RadioVoice'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout, type StationSelection } from '../../data/weapons/stationLoadout'
import type { WeaponClass } from '../../combat/CombatEvents'
import type { GroundTarget } from '../../entities/GroundTarget'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { ControlInputs } from '../../types/aircraft'
import type { AISkill, FlightResult, ScenarioDescriptor } from '../../types/mission'
import { casDebriefRows } from '../../ui/CasDebriefSection'
import { ftToM } from '../../utils/Units'
import { DEPOT_RIDGE, OPEN_FIELD, getScenarioById } from '../scenarios'
import { attackSnapshot, type AttackAssessor } from './AttackAssessor'
import { releasedTowards } from './attackRules'
import { GroundService, SOLO_SERVICE } from '../GroundService'
import { distanceM, type MapPoint } from './Brief'
import type { CasTask } from './CasCatalog'
import { scoreSortie } from './CasScore'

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
      speaker: 'jtac', clips: ['jtac.why_ordnance_end'], priority: 'attack', maxAgeSec: 5,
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

/** Depot Ridge without its altitude limits, for releases made low that are not about restrictions. */
const UNLIMITED_DEPOT: ScenarioDescriptor = {
  ...DEPOT_RIDGE,
  cas: {
    ...DEPOT_RIDGE.cas!,
    tasks: DEPOT_RIDGE.cas!.tasks.map(task => ({ ...task, brief: { ...task.brief, altitudeLimitsFt: undefined } })),
  },
}

describe('delayed, reversed and multiple effects', () => {
  const depot = (load: StationSelection) => sortie(load, UNLIMITED_DEPOT)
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
    // The guns on the field may hit the jet meanwhile; that is no effect of the rocket.
    expect(s.of('HIT').filter(hit => hit.shooterId === 'player')).toEqual([])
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

const SPEED_MS = 150
const OFF_HEADING = 'Axe 21: Off heading.'
/** A laser bomb, which Timber Edge asks for, so no ordnance call is in the way. */
const TIMBER_LOAD: StationSelection = { W2: 'targeting_pod', W3: 'agm65d*3', E3: 'gbu12' }

type Sortie = Awaited<ReturnType<typeof sortie>>

/** Where the jet is, from the target area, and how it is flying. */
interface Flown {
  north: number
  east: number
  headingDeg: number
  bankDeg?: number
  /** Feet above sea level; omitted, 600 m above the target. */
  altitudeFt?: number
}

/** Put the jet where `at` says on every tick for a while, and let the session run. */
async function fly(s: Sortie, sec: number, at: (elapsedSec: number) => Flown) {
  const target = (s.flight.casBda as unknown as { task: CasTask }).task.brief.target
  const groundM = getTerrainHeightAtNED([target.north, target.east, 0])
  for (let i = 0; i < Math.round(sec / DT); i++) {
    const { north, east, headingDeg, bankDeg = 0, altitudeFt } = at(i * DT)
    const heading = headingDeg * Math.PI / 180
    const bank = bankDeg * Math.PI / 180
    const [cy, sy, cr, sr] = [Math.cos(heading / 2), Math.sin(heading / 2), Math.cos(bank / 2), Math.sin(bank / 2)]
    const q: [number, number, number, number] = [cy * cr, cy * sr, sy * sr, sy * cr]
    const position: [number, number, number] = [
      target.north + north, target.east + east, -(altitudeFt === undefined ? groundM + 600 : ftToM(altitudeFt)),
    ]
    const velocity: [number, number, number] = [SPEED_MS * Math.cos(heading), SPEED_MS * Math.sin(heading), 0]
    Object.assign(s.player.state, {
      positionNED: position, velocityNED: velocity, attitudeQuat: q, onGround: false,
      sv: [...position, ...velocity, ...q, 0, 0, 0],
    })
    s.flight.tick(DT)
  }
  await settle()
}

/** A point `rangeM` short of the target for a jet on this track. */
const shortOf = (trackDeg: number, rangeM: number) => ({
  north: -rangeM * Math.cos(trackDeg * Math.PI / 180), east: -rangeM * Math.sin(trackDeg * Math.PI / 180),
})

/** Fly straight at the target on a track, level, to end `rangeM` short of it. */
const runIn = (s: Sortie, trackDeg: number, { rangeM = 2500, sec = 3, altitudeFt }: {
  rangeM?: number, sec?: number, altitudeFt?: number
} = {}) => fly(s, sec, elapsed => ({
  ...shortOf(trackDeg, rangeM + SPEED_MS * (sec - elapsed)), headingDeg: trackDeg, altitudeFt,
}))

/** Leave the way it came, past 3 km, which ends a run without a release. */
const breakOff = (s: Sortie, trackDeg: number) => fly(s, 1, elapsed => ({
  ...shortOf(trackDeg, 3100 + SPEED_MS * elapsed), headingDeg: trackDeg + 180,
}))

/** What the JTAC has said about how the attack is flown, oldest first. */
const restrictionCalls = (s: Sortie) => s.radio.calls
  .filter(call => /off heading|below minimum|above maximum|restricted area/i.test(call.text))
const saidOf = (s: Sortie) => restrictionCalls(s).map(call => call.text)
const kindsOf = (s: Sortie) => s.passes().map(pass => pass.deviations.map(d => d.kind))

describe('the final attack heading on Timber Edge', () => {
  const timber = (options: SortieOptions = {}) => sortie(TIMBER_LOAD, TIMBER_EDGE, options)

  it('warns once when running in off heading and does not score it', async () => {
    const s = await timber()

    await runIn(s, 90, { rangeM: 2700, sec: 1 })
    expect(saidOf(s)).toEqual([])

    await runIn(s, 90, { rangeM: 2200 })
    expect(saidOf(s).join('|')).toBe(OFF_HEADING)
    expect(restrictionCalls(s)[0]).toMatchObject({ speaker: 'jtac', priority: 'attack', maxAgeSec: 5 })
    expect(s.flight.radioText).toBe(OFF_HEADING)

    await runIn(s, 0)
    await s.drop('gbu12', s.tank)
    await s.quiet()

    expect(saidOf(s)).toEqual([OFF_HEADING])
    expect(kindsOf(s)).toEqual([[]])
  })

  it('scores off heading only when the pilot releases', async () => {
    const warned = await timber()
    await runIn(warned, 90)
    await warned.drop('gbu12', warned.tank, { headingDeg: 90 })
    await warned.quiet()

    expect(saidOf(warned)).toEqual([OFF_HEADING])
    expect(warned.passes()[0]!.deviations)
      .toEqual([{ kind: 'ATTACK_HEADING', t: warned.of('RELEASE')[0]!.t, spoken: false }])

    // With no run-in long enough to be warned about, the call comes when the release is judged.
    const unwarned = await timber()
    await unwarned.drop('gbu12', unwarned.tank, { headingDeg: 90, wait: false })
    expect(saidOf(unwarned)).toEqual([])
    // The bomb's fall, then the pass going quiet.
    await unwarned.flySec(15)

    expect(saidOf(unwarned)).toEqual([OFF_HEADING])
    expect(unwarned.passes()[0]!.deviations)
      .toEqual([{ kind: 'ATTACK_HEADING', t: unwarned.of('RELEASE')[0]!.t, spoken: true }])
  })

  it('draws no heading mistake or warning against a listed threat', async () => {
    const s = await timber()
    const gun = s.units.find(u => u.spec.id === 'zsu234')!

    // Held by the pod it is a known threat run-in, and nothing is said on the way.
    s.player.targetingPod.toggle()
    expect(s.player.targetingPod.lockEntity(gun.entityId, s.em.getGroundTargets())).toBe(true)
    await runIn(s, 90)
    expect(s.player.targetingPod.state.lockedEntityId).toBe(gun.entityId)
    expect(saidOf(s)).toEqual([])
    await breakOff(s, 90)
    s.player.targetingPod.toggle()

    // North west over the gun: off heading, and flown close enough to the target to count.
    await s.drop('gbu12', gun, { headingDeg: 300 })
    await s.flySec(15)
    expect(releasedTowards(s.of('RELEASE')[0]!.shooterState, s.place(s.tank))).toBe(true)
    expect(saidOf(s)).toEqual([])
    expect(kindsOf(s)).toEqual([[]])
  })

  it('a laser bomb released with the pod on a defence is judged by the briefed target it damaged', async () => {
    const attack = async (target: 'tank' | 'gun') => {
      const s = await timber()
      const gun = s.units.find(u => u.spec.id === 'zsu234')!
      // With a lock the jet times the release for it; here the lock is taken as the bomb leaves.
      s.bus.on('RELEASE', e => {
        if (e.weaponId !== 'gbu12') return
        s.player.targetingPod.toggle()
        expect(s.player.targetingPod.lockEntity(gun.entityId, s.em.getGroundTargets())).toBe(true)
      })
      await s.drop('gbu12', target === 'tank' ? s.tank : gun, { headingDeg: 90, wait: false })
      const release = s.of('RELEASE')[0]!
      s.bus.emit({
        kind: 'HIT', shooterId: 'player', weaponId: 'gbu12', weaponClass: 'BOMB', releaseId: release.releaseId!,
        targetId: (target === 'tank' ? s.tank : gun).entityId, targetKind: 'GROUND', damage: 5,
        impactNED: [...(target === 'tank' ? s.tank : gun).state.positionNED],
      })
      s.player.bombs.clear()
      await s.flySec(20)
      return s.passes()[0]!
    }

    const onTank = await attack('tank')
    expect(onTank.deviations.map(d => d.kind)).toEqual(['ATTACK_HEADING'])
    expect(onTank.weapons[0]).toMatchObject({ weaponId: 'gbu12', onThreat: 0 })
    const onGun = await attack('gun')
    expect(onGun.deviations).toEqual([])
    expect(onGun.weapons[0]).toMatchObject({ weaponId: 'gbu12', onThreat: 1 })
  })

  it('keeps inside and outside apart for a window across north', async () => {
    // Timber Edge asks for 330 to 030, widened at both ends by the difficulty's margin.
    const tiers: [AISkill | undefined, number][] = [
      ['ROOKIE', 20], ['REGULAR', 12], [undefined, 12], ['VETERAN', 5], ['ACE', 0],
    ]
    for (const [skill, margin] of tiers) {
      const s = await timber({ skill })
      const warned = async (trackDeg: number) => {
        const before = restrictionCalls(s).length
        await runIn(s, trackDeg)
        await breakOff(s, trackDeg)
        return [skill, trackDeg, restrictionCalls(s).length - before]
      }
      for (const track of [0, 330, 30, 330 - margin, 30 + margin]) {
        expect(await warned(track)).toEqual([skill, track, 0])
      }
      // Each run broken off is a new one, so the next is warned again.
      for (const track of [330 - margin - 1, 30 + margin + 1]) {
        expect(await warned(track)).toEqual([skill, track, 1])
      }
    }
  })

  it('ten seconds of wobble across the limit gives one warning', async () => {
    const s = await timber()

    // Regular allows up to 042.
    for (let i = 0; i < 20; i++) await runIn(s, i % 2 ? 45 : 40, { rangeM: 4500 - 75 * (i + 1), sec: 0.5 })

    expect(saidOf(s)).toEqual([OFF_HEADING])
  })

  it('a base turn past the target gives no warning', async () => {
    const s = await timber()

    // A leg passing 1500 m south of the target, never pointing at it.
    await fly(s, 30, elapsed => ({ north: -1500, east: -2500 + SPEED_MS * elapsed, headingDeg: 90 }))
    // A turn whose nose sweeps across the target from the west, banked throughout.
    const sweep = (bankDeg: number) => fly(s, 20, elapsed =>
      ({ north: 0, east: -2500, headingDeg: 9 * elapsed, bankDeg }))
    await sweep(45)
    expect(saidOf(s)).toEqual([])

    // The same sweep flown flat is a run-in, so it is the bank that kept it quiet.
    await sweep(0)
    expect(saidOf(s)).toEqual([OFF_HEADING])
  })
})

const BELOW = 'Axe 21: Below minimum.'
const ABOVE = 'Axe 21: Above maximum.'

describe('the altitude limits', () => {
  /** Depot Ridge asks for bombs and sets 6000 to 15000 ft. */
  const depot = (options: SortieOptions = {}) =>
    sortie({ W2: 'targeting_pod', E3: 'mk82*3' }, DEPOT_RIDGE, options)
  /** The height above the ground under a unit that puts a release at this altitude. */
  const heightFor = (s: Sortie, unit: Sortie['tank'], altitudeFt: number) => {
    const { north, east } = s.place(unit)
    return ftToM(altitudeFt) - getTerrainHeightAtNED([north, east, 0])
  }
  const named = (s: Sortie, targetId: string, role: string) =>
    s.units.find(u => u.spec.id === targetId && u.role === role)!

  it('warns below minimum only inside 3000 m', async () => {
    const tiers: [AISkill, number][] = [['ROOKIE', 500], ['REGULAR', 300], ['VETERAN', 150], ['ACE', 0]]
    for (const [skill, margin] of tiers) {
      const s = await depot({ skill })
      const low = { altitudeFt: 6000 - margin - 10 }

      await runIn(s, 0, { ...low, rangeM: 3100 })
      expect(`${skill} ${saidOf(s).join('|')}`).toBe(`${skill} `)
      await runIn(s, 0, { ...low, rangeM: 2500 })
      expect(`${skill} ${saidOf(s).join('|')}`).toBe(`${skill} ${BELOW}`)
      expect(restrictionCalls(s)[0]).toMatchObject({ clips: ['jtac.why_min_end'], priority: 'attack', maxAgeSec: 5 })

      // At the margin itself nothing is said, above or below.
      await breakOff(s, 0)
      await runIn(s, 0, { altitudeFt: 6000 - margin })
      await breakOff(s, 0)
      await runIn(s, 0, { altitudeFt: 15000 + margin })
      expect([skill, saidOf(s).length]).toEqual([skill, 1])

      await breakOff(s, 0)
      await runIn(s, 0, { altitudeFt: 15000 + margin + 10, rangeM: 3100 })
      expect([skill, saidOf(s).length]).toEqual([skill, 1])
      await runIn(s, 0, { altitudeFt: 15000 + margin + 10, rangeM: 2500 })
      expect(`${skill} ${saidOf(s).join('|')}`).toBe(`${skill} ${BELOW}|${ABOVE}`)
    }
  })

  it('an altitude corrected before release is not scored', async () => {
    const s = await depot()
    const truck = named(s, 'ural', 'TARGET')

    await runIn(s, 0, { altitudeFt: 5000 })
    await runIn(s, 0, { altitudeFt: 7000 })
    // Wait for the bomb far past the target: the harness otherwise holds the jet low and pointed at it.
    s.aim.at = { north: s.place(truck).north + 15_000, east: s.place(truck).east }
    await s.drop('mk82', truck, { heightM: heightFor(s, truck, 7000) })
    await s.quiet()

    expect(saidOf(s)).toEqual([BELOW])
    expect(kindsOf(s)).toEqual([[]])
  })

  it('scores a release outside the limit by the altitude it left at', async () => {
    const s = await depot()
    const truck = named(s, 'ural', 'TARGET')

    await s.drop('mk82', truck, { heightM: heightFor(s, truck, 5000) })
    await s.quiet()

    expect(saidOf(s)).toEqual([BELOW])
    expect(s.passes()[0]!.deviations)
      .toEqual([{ kind: 'MIN_ALTITUDE', t: s.of('RELEASE')[0]!.t, spoken: true }])
  })

  /** Depot Ridge with its briefed point moved abeam, so a drop on a truck is not flown at it. */
  const ABEAM_DEPOT: ScenarioDescriptor = {
    ...DEPOT_RIDGE,
    cas: {
      ...DEPOT_RIDGE.cas!,
      tasks: DEPOT_RIDGE.cas!.tasks.map(task => ({
        ...task, brief: { ...task.brief, target: { ...task.brief.target, east: task.brief.target.east + 2000 } },
      })),
    },
  }

  it('judges an unaimed release that damaged a required target, however far off the briefed bearing', async () => {
    const s = await sortie({ W2: 'targeting_pod', E3: 'mk82*3' }, ABEAM_DEPOT)
    const truck = named(s, 'ural', 'TARGET')

    await s.drop('mk82', truck, { heightM: heightFor(s, truck, 5000) })
    await s.quiet()

    const release = s.of('RELEASE')[0]!
    expect(release.aimTargetId).toBeUndefined()
    expect(releasedTowards(release.shooterState, { north: s.place(truck).north, east: s.place(truck).east + 2000 }))
      .toBe(false)
    expect(s.of('HIT').some(hit => hit.targetId === truck.entityId && hit.damage > 0)).toBe(true)
    expect(saidOf(s).join('|')).toBe(BELOW)
    expect(kindsOf(s)).toEqual([['MIN_ALTITUDE']])
  })

  it('leaves alone an unaimed release off the briefed bearing that hurt no required target', async () => {
    const s = await sortie({ W2: 'targeting_pod', E3: 'mk82*3' }, ABEAM_DEPOT)

    await s.drop('mk82', s.clear, { heightM: heightFor(s, named(s, 'ural', 'TARGET'), 5000) })
    await s.quiet()

    expect(s.of('HIT').filter(hit => hit.shooterId === 'player')).toEqual([])
    expect(saidOf(s)).toEqual([])
    expect(kindsOf(s)).toEqual([[]])
  })

  it('a delayed threat impact produces no restriction finding', async () => {
    const s = await depot()
    const gun = named(s, 'zsu234', 'THREAT')

    // Southbound over the gun, the depot beyond it, far below the floor.
    await s.drop('mk82', gun, { heightM: heightFor(s, gun, 5000), headingDeg: 180, wait: false })
    await s.flySec(1.5)
    expect(s.of('IMPACT')).toEqual([])
    expect(s.passes()[0]!.deviations).toEqual([])
    await s.flySec(30)

    expect(s.of('IMPACT')[0]!.t - s.of('RELEASE')[0]!.t).toBeGreaterThan(1.5)
    expect(saidOf(s)).toEqual([])
    expect(kindsOf(s)).toEqual([[]])
  })

  it('Open Field has no limits and draws no restriction call', async () => {
    const s = await sortie()

    for (const [trackDeg, altitudeFt] of [[0, 1500], [90, 30_000], [180, 1500]] as const) {
      await runIn(s, trackDeg, { altitudeFt })
      await breakOff(s, trackDeg)
    }
    await s.drop('mk82', s.tank, { heightM: 700, headingDeg: 90 })
    await s.quiet()

    expect(saidOf(s)).toEqual([])
    expect(kindsOf(s)).toEqual([['WRONG_ORDNANCE']])
  })
})

const RESTRICTED = 'Axe 21: Restricted area.'

describe('the restricted sector', () => {
  /** Depot Ridge's friendlies are east of the depot, and its sector is drawn round them. */
  const depot = () => sortie({ W2: 'targeting_pod', E3: 'mk82*3' }, DEPOT_RIDGE)
  const EAST = 90
  const unit = (s: Sortie, targetId: string, role: string) =>
    s.units.filter(u => u.spec.id === targetId && u.role === role)
  /** A bomb from high enough to still be falling when the jet is away; level, northbound, on `on`. */
  const release = (s: Sortie, on: Sortie['tank'], altitudeFt = 7000) => {
    const { north, east } = s.place(on)
    const heightM = ftToM(altitudeFt) - getTerrainHeightAtNED([north, east, 0])
    return s.drop('mk82', on, { heightM, wait: false })
  }
  const truck = (s: Sortie, i = 0) => unit(s, 'ural', 'TARGET')[i]!

  /** Fly along a bearing from the target: out when `toM` is the farther, else in. */
  const radial = (s: Sortie, bearing: number, fromM = 100, toM = 2200) => {
    const out = toM > fromM
    const rad = bearing * Math.PI / 180
    return fly(s, Math.abs(toM - fromM) / SPEED_MS, elapsed => {
      const rangeM = fromM + (out ? 1 : -1) * SPEED_MS * elapsed
      return {
        north: rangeM * Math.cos(rad), east: rangeM * Math.sin(rad),
        headingDeg: out ? bearing : bearing + 180, altitudeFt: 7000,
      }
    })
  }
  /** Ticks `first` to `first + count` of one outbound flight, on a bearing. */
  const outbound = (s: Sortie, bearing: number, first: number, count: number) => {
    const rad = bearing * Math.PI / 180
    return fly(s, count * DT, elapsed => {
      const rangeM = 300 + SPEED_MS * (first * DT + elapsed)
      return {
        north: rangeM * Math.cos(rad), east: rangeM * Math.sin(rad), headingDeg: bearing, altitudeFt: 7000,
      }
    })
  }
  /** Let whatever is falling land, then the pass go quiet. */
  const landed = (s: Sortie) => s.flySec(35)

  it('flying in through the sector is silent', async () => {
    const s = await depot()

    await radial(s, EAST, 2500, 100)
    await radial(s, EAST)
    expect(saidOf(s)).toEqual([])

    await release(s, truck(s))
    await radial(s, EAST, 2500, 100)
    await landed(s)

    expect(saidOf(s)).toEqual([])
    expect(kindsOf(s)).toEqual([[]])
  })

  it('leaving through the sector after a release is one mistake', async () => {
    const s = await depot()

    await release(s, truck(s))
    await landed(s)
    await radial(s, EAST, 100, 1400)
    await radial(s, EAST, 1400, 100)
    await radial(s, EAST)

    expect(saidOf(s).join('|')).toBe(RESTRICTED)
    expect(restrictionCalls(s)[0]).toMatchObject({ clips: ['jtac.why_sector_end'], priority: 'attack', maxAgeSec: 5 })
    expect(kindsOf(s)).toEqual([['RESTRICTED_SECTOR']])
    expect(s.passes()[0]!.deviations[0]!.spoken).toBe(true)
  })

  it('leaving any other way is silent', async () => {
    const s = await depot()
    await release(s, truck(s))
    await landed(s)

    // The sector runs from 060 to 120.
    for (const bearing of [0, 56, 124, 180, 270]) await radial(s, bearing, 100, 1800)
    expect(saidOf(s)).toEqual([])

    await radial(s, 63)
    expect(saidOf(s)).toEqual([RESTRICTED])
  })

  it('one second inside counts, one tick less does not, and a pause adds nothing', async () => {
    // Inside on this many ticks in a row is this many less one of sim time.
    const second = Math.round(1 / DT) + 1
    for (const [inside, calls] of [[second - 1, 0], [second, 1]] as const) {
      const s = await depot()
      await release(s, truck(s))

      await outbound(s, 150, 0, 30)
      await outbound(s, EAST, 30, 30)
      vi.stubGlobal('requestAnimationFrame', vi.fn())
      const flight = s.flight as unknown as {
        loop?: (now: number) => void, paused: boolean, inputManager: { getFrameActions: () => object }
      }
      delete flight.loop
      Object.assign(flight, { drawFrame: vi.fn(), awayTimer: null, lastTime: 0, accumulator: 0, paused: true })
      flight.inputManager.getFrameActions = () => ({})
      for (let now = 100; now <= 5000; now += 100) flight.loop!(now)
      flight.paused = false
      await outbound(s, EAST, 60, inside - 30)
      await outbound(s, 150, 30 + inside, 30)
      await landed(s)

      expect([inside, saidOf(s).length]).toEqual([inside, calls])
    }
  })

  it('a sector mistake after the report joins the pass that dropped', async () => {
    const s = await depot()

    await release(s, truck(s))
    await landed(s)
    const [report] = s.flight.casBda.history
    expect(s.passes()[0]!.report).toBe(report)
    await radial(s, EAST)

    expect(saidOf(s)).toEqual([RESTRICTED])
    expect(s.passes()).toHaveLength(1)
    expect(s.passes()[0]!.report).toBe(report)
    expect(s.passes()[0]!.deviations).toMatchObject([{ kind: 'RESTRICTED_SECTOR', spoken: true }])
    expect(s.passes()[0]!.deviations[0]!.t).toBeGreaterThan(report!.atSec)
  })

  it('never charges the next run with the way out from the last, nor the last with the next', async () => {
    const s = await sortie({ W2: 'targeting_pod', E3: 'mk82*3' }, UNLIMITED_DEPOT)

    // Low enough to drop from inside 2000 m, so the first way out is still being watched.
    await s.drop('mk82', truck(s))
    await s.quiet()
    await s.drop('mk82', truck(s, 1))
    await s.quiet()
    await radial(s, EAST)

    expect(saidOf(s)).toEqual([RESTRICTED])
    expect(kindsOf(s)).toEqual([[], ['RESTRICTED_SECTOR']])
  })

  it('stops counting once the jet is 500 m clear of the sector', async () => {
    for (const [clearM, calls] of [[1900, 1], [2100, 0]] as const) {
      const s = await depot()
      await release(s, truck(s))
      await landed(s)

      await radial(s, 270, 100, clearM)
      await radial(s, EAST)

      expect([clearM, saidOf(s).length]).toEqual([clearM, calls])
    }
  })

  it('only a confirmed non-threat release can arm the sector', async () => {
    const onGun = (s: Sortie) => release(s, unit(s, 'zsu234', 'THREAT')[0]!, 10_000)

    // Spent on the gun: nothing is said while the bomb falls, nor after.
    const threat = await depot()
    await onGun(threat)
    await radial(threat, EAST)
    expect(saidOf(threat)).toEqual([])
    await landed(threat)
    expect(saidOf(threat)).toEqual([])
    expect(kindsOf(threat)).toEqual([[]])

    // On a truck: the way out is held until the bomb is known, and keeps its own time.
    const required = await depot()
    await release(required, truck(required), 10_000)
    await radial(required, EAST)
    const landedYet = () => required.of('IMPACT').filter(e => e.shooterId === 'player')
    expect(landedYet()).toEqual([])
    expect(saidOf(required)).toEqual([])
    expect(required.passes()[0]!.deviations).toEqual([])
    await landed(required)
    expect(saidOf(required)).toEqual([RESTRICTED])
    const [impact] = landedYet()
    expect(required.passes()[0]!.deviations[0]!.t).toBeLessThan(impact!.t)

    // The way out made on the gun's bomb is not held against a truck bomb dropped after it.
    const after = await depot()
    await onGun(after)
    await radial(after, EAST, 100, 1800)
    await release(after, truck(after))
    await radial(after, 270, 100, 1800)
    await landed(after)
    expect(saidOf(after)).toEqual([])
    expect(kindsOf(after)).toEqual([[]])
  })

  it('keeps the sector of the tasking that armed it through a new one', async () => {
    const closed: ScenarioDescriptor = {
      ...TIMBER_EDGE,
      cas: {
        ...TIMBER_EDGE.cas!,
        tasks: TIMBER_EDGE.cas!.tasks.map((task, i) => i > 0 ? task : {
          ...task, brief: { ...task.brief, restrictedSector: { halfAngleDeg: 30, radiusM: 1500 } },
        }),
      },
    }
    const s = await sortie(TIMBER_LOAD, closed)
    const [first, next] = closed.cas!.tasks.map(task => task.brief.target)

    await s.drop('gbu12', s.tank)
    await s.quiet()
    s.flight.beginPhase(1)
    // West from the first target, over its friendlies.
    await fly(s, 14, elapsed => ({
      north: first!.north - next!.north, east: first!.east - next!.east - 100 - SPEED_MS * elapsed, headingDeg: 270,
    }))

    expect(saidOf(s)).toEqual([RESTRICTED])
    expect(s.passes().map(p => [p.taskId, p.deviations.map(d => d.kind)])).toEqual([['treeline', ['RESTRICTED_SECTOR']]])
  })
})

/** Depot Ridge with a final attack heading as well as its altitude limits, and no sector. */
const COMBINED_DEPOT: ScenarioDescriptor = {
  ...DEPOT_RIDGE,
  cas: {
    ...DEPOT_RIDGE.cas!,
    tasks: DEPOT_RIDGE.cas!.tasks.map(task => ({
      ...task,
      brief: { ...task.brief, finalAttackHeadingDeg: { from: 330, to: 30 }, restrictedSector: undefined },
    })),
  },
}

describe('one call a run, and an abort when it is repeated', () => {
  const OFF_AND_LOW = 'Axe 21: Off heading, below minimum.'
  const ABORT_OFF = 'Axe 21: Abort, abort, abort. Off heading.'

  /** Asks for bombs, so a Maverick is the wrong weapon while one is aboard. */
  async function combined(options: SortieOptions = {}, load: StationSelection = MIXED) {
    const s = await sortie(load, COMBINED_DEPOT, options)
    // Cycling to the bomb flies the jet, so it is done before any run-in.
    await s.select('mk82')
    const trucks = s.units.filter(u => u.spec.id === 'ural' && u.role === 'TARGET')
    const drop = (truck: number, altitudeFt: number, headingDeg: number) => {
      const { north, east } = s.place(trucks[truck]!)
      const heightM = ftToM(altitudeFt) - getTerrainHeightAtNED([north, east, 0])
      return s.drop('mk82', trucks[truck]!, { heightM, headingDeg, wait: false })
    }
    return {
      ...s, trucks,
      /** Legal altitude, flown east. */
      offHeading: (truck = 0) => drop(truck, 7000, 90),
      /** Northbound as asked, under the floor. */
      low: (truck = 1) => drop(truck, 5000, 0),
      /** Inside every limit. */
      legal: (truck = 0) => drop(truck, 7000, 0),
      dropAt: drop,
      said: () => s.radio.calls.map(call => call.text)
        .filter(text => /off heading|below minimum|above maximum|wrong ordnance|abort/i.test(text)),
      /** Well away and flying off, so nothing is a run-in. */
      away: (ticks: number) => fly(s, ticks * DT, () =>
        ({ north: -20_000, east: 0, headingDeg: 180, altitudeFt: 9000 })),
    }
  }
  /** Long enough for every bomb to land and the pass to close. */
  const LANDED = 35 * 60
  const marked = (s: Awaited<ReturnType<typeof combined>>) => s.passes()
    .map(pass => pass.deviations.map(d => `${d.kind} ${d.spoken}`).sort())

  it('off heading and below minimum within a second are one call', async () => {
    const s = await combined()

    await s.offHeading()
    await s.away(29)
    await s.low()
    await s.away(3 * 60)
    await s.launch('agm65d', s.trucks[2]!)
    expect(s.said()).toEqual([])
    await s.away(LANDED)

    expect(s.said().join(' | ')).toBe(OFF_AND_LOW)
    expect(s.radio.calls.find(call => call.text === OFF_AND_LOW)).toMatchObject({
      clips: ['jtac.why_heading_mid', 'jtac.why_min_end'], priority: 'attack', maxAgeSec: 5,
    })
    expect(marked(s)).toEqual([['ATTACK_HEADING true', 'MIN_ALTITUDE true', 'WRONG_ORDNANCE false']])
  })

  it.each([[59, OFF_AND_LOW], [60, 'Axe 21: Off heading.']])(
    'a mistake exactly one second after the first joins it and one tick later does not: %i ticks between',
    async (ticks, call) => {
      const s = await combined()

      await s.offHeading()
      await s.away(ticks)
      await s.low()
      await s.away(LANDED)

      const [first, second] = s.of('RELEASE')
      expect(second!.t - first!.t).toBeCloseTo((ticks + 1) * DT, 6)
      expect(s.said().join(' | ')).toBe(call)
    })

  it('the second run with the same mistake is an abort', async () => {
    const s = await combined()

    await s.offHeading()
    await s.away(29)
    await s.low()
    await s.away(LANDED)
    await s.offHeading(2)
    await s.away(LANDED)

    expect(s.said().join(' | ')).toBe(`${OFF_AND_LOW} | ${ABORT_OFF}`)
    const abort = s.radio.calls.find(call => call.text === ABORT_OFF)!
    expect(abort).toMatchObject({ clips: ['jtac.abort', 'jtac.why_heading_end'], priority: 'abort', maxAgeSec: 5 })
    expect(abort.key).toBeUndefined()
    expect(marked(s)[1]).toEqual(['ATTACK_HEADING true'])
  })

  it('a different mistake on the second run is still a normal call', async () => {
    const s = await combined()

    await s.offHeading()
    await s.away(LANDED)
    await s.low()
    await s.away(LANDED)

    expect(s.said()).toEqual(['Axe 21: Off heading.', 'Axe 21: Below minimum.'])
  })

  it('a later mistake in the same run reaches the debrief and not the radio', async () => {
    const s = await combined()

    await s.offHeading()
    await s.away(4 * 60)
    await s.low()
    await s.away(LANDED)

    expect(s.said().join(' | ')).toBe('Axe 21: Off heading.')
    expect(marked(s)).toEqual([['ATTACK_HEADING true', 'MIN_ALTITUDE false']])
  })

  it('a corrected warning does not lead to an abort on the next run', async () => {
    const s = await combined()

    await runIn(s, 90, { altitudeFt: 7000 })
    await runIn(s, 0, { altitudeFt: 7000 })
    await s.offHeading()
    await s.away(LANDED)
    expect(s.said()).toEqual(['Axe 21: Off heading.'])
    expect(marked(s)).toEqual([['ATTACK_HEADING false']])

    // A warning the pilot heeded leaves the count alone.
    const heeded = await combined()
    await runIn(heeded, 90, { altitudeFt: 7000 })
    await runIn(heeded, 0, { altitudeFt: 7000 })
    await heeded.legal()
    await heeded.away(LANDED)
    await heeded.offHeading(1)
    await heeded.away(LANDED)
    expect(heeded.said()).toEqual(['Axe 21: Off heading.', 'Axe 21: Off heading.'])
  })

  it('a warning of a mistake already made on an earlier run is an abort', async () => {
    const s = await combined()

    await s.offHeading()
    await s.away(LANDED)
    await runIn(s, 90, { altitudeFt: 7000 })

    expect(s.said()).toEqual(['Axe 21: Off heading.', ABORT_OFF])
    expect(s.radio.calls.find(call => call.text === ABORT_OFF)).toMatchObject({ priority: 'abort' })
  })

  it('an early warning does not silence a different mistake in the same run', async () => {
    const s = await combined()

    await runIn(s, 90, { altitudeFt: 7000 })
    // Banked for a tick, so the release is not itself a run-in that warns of the floor.
    await fly(s, DT, () => ({ ...shortOf(90, 2000), headingDeg: 90, bankDeg: 45, altitudeFt: 7000 }))
    await s.dropAt(0, 5000, 90)
    await s.away(LANDED)

    expect(s.said()).toEqual(['Axe 21: Off heading.', 'Axe 21: Below minimum.'])
    expect(marked(s)).toEqual([['ATTACK_HEADING false', 'MIN_ALTITUDE true']])
  })

  it('threat settlement cannot anchor a window or escalate the first real mistake', async () => {
    const s = await sortie()
    const aaa = s.units.find(u => u.spec.id === 'zu232')!
    const away = (sec: number) => fly(s, sec, () => ({ north: -20_000, east: 0, headingDeg: 180, altitudeFt: 9000 }))
    /** High over the defence, so it is the last thing to land. */
    const onGun = () => s.drop('mk82', aaa, { heightM: 2500, diveDeg: 30, headingDeg: 180, wait: false })

    await onGun()
    await away(35)
    await onGun()
    await away(2)
    await s.drop('mk82', s.tank, { ...DIVE, wait: false })
    await away(8)
    // The bomb on the tank is down and judged; the earlier one could still move the window.
    expect(s.of('IMPACT')).toHaveLength(2)
    expect(s.passes()[1]!.deviations.map(d => d.kind)).toEqual(['WRONG_ORDNANCE'])
    expect(s.wrong()).toEqual([])
    await away(30)

    expect(s.wrong().map(call => call.text)).toEqual([WRONG_ORDNANCE])
  })

  it('keeps the count through a new tasking', async () => {
    const s = await sortie(TIMBER_LOAD, TIMBER_EDGE)
    await s.strafe(s.tank, 1)
    await s.quiet()

    s.flight.beginPhase(1)
    const next = s.em.getGroundTargets().find(u => u.spec.id === 'ural' && u.role === 'TARGET')!
    await s.maverick('agm65d', next)
    await s.quiet()

    expect(s.wrong().map(call => call.text))
      .toEqual([WRONG_ORDNANCE, 'Axe 21: Abort, abort, abort. Wrong ordnance.'])
  })

  /** The sortie on the game's radio, with what reached the pilot. */
  async function onRadio(missing?: (path: string) => boolean) {
    const starts: RadioStart[] = []
    const r = bundledRadio(start => starts.push(start), { missing })
    const play = vi.spyOn(r.voice, 'play')
    const s = await combined({ voice: r.voice })
    const settleRadio = async () => { for (let i = 0; i < 10; i++) await pending() }
    /** Run the radio until what is waiting has had its turn. */
    const drain = async () => {
      for (let i = 0; i < 60; i++) {
        await r.advance(1)
        await settleRadio()
      }
    }
    const abort = () => play.mock.calls.findIndex(([request]) => request.text === ABORT_OFF)
    const outcomeOfAbort = () => play.mock.results[abort()]?.value as Promise<RadioOutcome>
    const checkFire = () => void r.voice.play({
      speaker: 'jtac', text: 'Axe 21: Check fire', clips: ['jtac.check_fire'], priority: 'checkfire',
    })
    // The brief is read before anything is flown.
    await drain()
    return { s, starts, play, drain, settleRadio, outcomeOfAbort, checkFire }
  }

  it('six confirmed mistakes make two sentences and retain all six deviations', async () => {
    const { s, starts, play, drain, settleRadio, checkFire } = await onRadio()
    const load = s.player.snapshotLoadout()
    // Check-fire is on the air when the first run's sentence is due.
    await s.offHeading()
    await s.away(29)
    await s.low()
    await s.away(3 * 60)
    await s.launch('agm65d', s.trucks[2]!)
    checkFire()
    await s.away(LANDED)
    await drain()

    // The same three again, on the shelter, which the first run left standing.
    expect(s.player.restoreLoadout(load)).toBe(true)
    await s.select('mk82')
    const shelter = s.units.find(u => u.spec.id === 'shelter')!
    const { north, east } = s.place(shelter)
    const from = (altitudeFt: number) => ftToM(altitudeFt) - getTerrainHeightAtNED([north, east, 0])
    await s.drop('mk82', shelter, { heightM: from(7000), headingDeg: 90, wait: false })
    await s.away(29)
    await s.drop('mk82', shelter, { heightM: from(5000), wait: false })
    await s.away(3 * 60)
    await s.launch('agm65d', shelter)
    await s.away(LANDED)
    await settleRadio()
    // This time it cuts in on the abort.
    checkFire()
    await drain()

    const abort = 'Axe 21: Abort, abort, abort. Off heading, below minimum.'
    expect(starts.map(start => start.text).filter(text => /check fire|off heading|wrong ordnance/i.test(text)))
      .toEqual(['Axe 21: Check fire', OFF_AND_LOW, abort, 'Axe 21: Check fire'])
    expect(starts.find(start => start.text === abort)).toMatchObject({ audible: true })
    const sent = play.mock.calls.findIndex(([request]) => request.text === abort)
    expect(play.mock.calls[sent]![0]).toMatchObject({
      clips: ['jtac.abort', 'jtac.why_heading_mid', 'jtac.why_min_end'], priority: 'abort',
    })
    await expect(play.mock.results[sent]!.value).resolves.toBe('interrupted')
    const all = ['ATTACK_HEADING true', 'MIN_ALTITUDE true', 'WRONG_ORDNANCE false']
    expect(marked(s)).toEqual([all, all])
  })

  describe('releasing through an abort', () => {
    type Combined = Awaited<ReturnType<typeof combined>>

    /** Near the target and banked: not a run-in, and not breaking off either. */
    const loiter = (s: Combined, ticks: number) => fly(s, ticks * DT, () =>
      ({ ...shortOf(90, 2000), headingDeg: 90, bankDeg: 45, altitudeFt: 7000 }))

    /** An off-heading pass, then a run-in the same way: an abort before anything leaves. */
    async function warnedOff(s: Combined) {
      await s.offHeading()
      await s.away(LANDED)
      await runIn(s, 90, { altitudeFt: 7000 })
    }

    /** A busy channel: an abort waits until the test puts it on the air. */
    function holdAborts(s: Combined) {
      const held: RadioRequest[] = []
      const ends: ((outcome: RadioOutcome) => void)[] = []
      const play = s.radio.play
      s.radio.play = request => {
        if (request.priority !== 'abort') return play(request)
        held.push(request)
        return new Promise<RadioOutcome>(done => { ends.push(done) })
      }
      return {
        held,
        end: (outcome: RadioOutcome) => { for (const done of ends) done(outcome) },
        /** Put it on the air and give the sim time of that. */
        hear(): number {
          for (const { speaker, text, onStart } of held) onStart?.({ speaker, text, audible: true, durationSec: 3 })
          return s.flight.simTimeSec as number
        },
      }
    }

    /** When the jet's own weapons left; the defences shoot too. */
    const releaseSecs = (s: Combined) => s.of('RELEASE').filter(e => e.shooterId === 'player').map(e => e.t)

    it('a release two seconds after the abort is heard is listed once', async () => {
      const s = await combined()
      const abort = holdAborts(s)
      await warnedOff(s)
      expect(abort.held.map(call => call.text)).toEqual([ABORT_OFF])
      // Waiting for the channel runs no grace.
      await loiter(s, 5 * 60)
      const heardSec = abort.hear()

      // The drop takes a tick of its own.
      await loiter(s, 119)
      await s.dropAt(1, 7000, 90)
      await loiter(s, 30)
      await s.dropAt(2, 7000, 90)
      await s.away(LANDED)

      const [, first] = releaseSecs(s)
      expect(first! - heardSec).toBeCloseTo(2, 6)
      expect(marked(s).join(' | ')).toBe('ATTACK_HEADING true | ATTACK_HEADING false,RELEASED_AFTER_ABORT false')
      expect(s.passes()[1]!.deviations.find(d => d.kind === 'RELEASED_AFTER_ABORT')!.t).toBe(first)
    })

    it('a salvo already leaving is not released after abort', async () => {
      const s = await combined()
      const abort = holdAborts(s)
      await warnedOff(s)
      const heardSec = abort.hear()

      await loiter(s, 29)
      await s.dropAt(1, 7000, 90)
      await loiter(s, 83)
      await s.dropAt(2, 7000, 90)
      await s.away(LANDED)

      const [, , last] = releaseSecs(s)
      expect(last! - heardSec).toBeCloseTo(1.9, 6)
      // Judged when they land, long after the grace: what counts is when they left.
      expect(s.of('IMPACT').filter(e => e.shooterId === 'player').at(-1)!.t - heardSec).toBeGreaterThan(5)
      expect(marked(s)[1]).toEqual(['ATTACK_HEADING false'])
    })

    it('the grace is two real seconds under time acceleration', async () => {
      const s = await combined()
      const abort = holdAborts(s)
      await warnedOff(s)
      s.desk.rate = 4
      const heardSec = abort.hear()

      // Seven sim seconds are under two real ones; nine are over.
      await loiter(s, 7 * 60)
      await s.dropAt(1, 7000, 90)
      await loiter(s, 2 * 60)
      await s.dropAt(2, 7000, 90)
      await s.away(LANDED)

      const [, early, late] = releaseSecs(s)
      expect(early! - heardSec).toBeLessThan(8)
      expect(late! - heardSec).toBeGreaterThan(8)
      expect(s.passes()[1]!.deviations.filter(d => d.kind === 'RELEASED_AFTER_ABORT').map(d => d.t)).toEqual([late])
    })

    it.each([[0.5, []], [2.5, ['RELEASED_AFTER_ABORT false']]] as const)(
      'an abort cut off after %s s counts only if its grace was up', async (heardForSec, charged) => {
        const s = await combined()
        const abort = holdAborts(s)
        await warnedOff(s)
        abort.hear()
        await loiter(s, heardForSec * 60)
        abort.end('interrupted')
        await settle()
        await loiter(s, 3 * 60)
        await s.dropAt(1, 7000, 90)
        await s.away(LANDED)

        expect(marked(s)[1]).toEqual(['ATTACK_HEADING false', ...charged])
      })

    it('an abort nobody heard counts for nothing', async () => {
      const { s, starts, drain, outcomeOfAbort, checkFire } = await onRadio()
      await s.offHeading()
      await s.away(LANDED)
      await drain()
      // Three check-fires outlast the five seconds the abort may wait.
      checkFire()
      checkFire()
      checkFire()
      await runIn(s, 90, { altitudeFt: 7000 })
      const outcome = outcomeOfAbort()
      await drain()
      await expect(outcome).resolves.toBe('expired')
      expect(starts.map(start => start.text)).not.toContain(ABORT_OFF)

      await loiter(s, 3 * 60)
      await s.dropAt(1, 7000, 90)
      await s.away(LANDED)

      expect(marked(s)[1]).toEqual(['ATTACK_HEADING false'])
    })

    it('a text-only abort counts as heard', async () => {
      const { s, starts, drain, settleRadio } = await onRadio(path => path.includes('jtac.abort'))
      await s.offHeading()
      await s.away(LANDED)
      await drain()
      await runIn(s, 90, { altitudeFt: 7000 })
      await settleRadio()
      expect(starts.find(start => start.text === ABORT_OFF)).toMatchObject({ audible: false })

      await loiter(s, 3 * 60)
      await s.dropAt(1, 7000, 90)
      await s.away(LANDED)

      expect(marked(s)[1]).toEqual(['ATTACK_HEADING false', 'RELEASED_AFTER_ABORT false'])
    })

    it('an abort on the air does not hold back bomb, rocket or gun', async () => {
      /** One sortie's releases; `assessed` false takes the JTAC's judge away. */
      async function attack(assessed: boolean) {
        const s = await combined({}, { W2: 'targeting_pod', E3: 'mk82*3', W4: 'hydra70_he' })
        if (!assessed) {
          s.assessor().dispose()
          s.flight.attackAssessor = null
        }
        const controls = s.controls as Partial<ControlInputs>
        await warnedOff(s)
        await loiter(s, 3 * 60)
        await s.dropAt(1, 7000, 90)
        await s.select('hydra70_he')
        controls.fireMissile = true
        await loiter(s, 1)
        controls.fireMissile = false
        controls.fireGun = true
        await loiter(s, 30)
        controls.fireGun = false
        return {
          aborts: s.radio.calls.filter(call => call.text === ABORT_OFF).length,
          releases: s.of('RELEASE').filter(e => e.shooterId === 'player')
            .map(e => `${e.weaponClass} ${e.weaponId} ${e.t.toFixed(4)}`),
        }
      }

      const warned = await attack(true)
      const control = await attack(false)

      expect([warned.aborts, control.aborts]).toEqual([1, 0])
      expect(warned.releases.map(line => line.split(' ')[1])).toEqual(expect.arrayContaining(['mk82', 'hydra70_he', 'gau8']))
      expect(warned.releases).toEqual(control.releases)
    })

    it('a delayed threat strike after abort is exempt', async () => {
      const s = await combined()
      await warnedOff(s)
      const heardBySec = s.flight.simTimeSec as number
      await loiter(s, 3 * 60)

      const defence = s.units.find(u => u.spec.id === 'zsu234')!
      await s.drop('mk82', defence, { heightM: 2500, diveDeg: 30, headingDeg: 180, wait: false })
      await s.away(LANDED)

      expect(releaseSecs(s)[1]! - heardBySec).toBeGreaterThan(2)
      expect(s.of('IMPACT').filter(e => e.shooterId === 'player').at(-1)!.t - releaseSecs(s)[1]!).toBeGreaterThan(5)
      expect(s.passes()[1]).toMatchObject({ weapons: [{ weaponId: 'mk82', onThreat: 1 }], deviations: [] })
    })
  })
})

const WRONG_HIT = 'Axe 21: Negative! You are hitting the wrong target. From that vehicle, target is '
const wrongTarget = (s: Sortie) => s.radio.calls.filter(call => /wrong target/i.test(call.text))
/** The parked trucks of the tasking being flown, as the spawner left them. */
function parked(s: Sortie) {
  const { roster } = (s.flight.casBda as unknown as { task: CasTask }).task
  const ids = roster.filter(u => u.role === 'NEUTRAL').map(u => u.id)
  return s.em.getGroundTargets().filter(u => ids.includes(u.entityId))
}
/** Trigger held on a unit for sixty rounds and more, then long enough for the pass to close. */
async function strafeUnit(s: Sortie, unit: GroundTarget) {
  await s.burst(s.place(unit), 75)
  await s.quiet()
}

describe('a hit on a vehicle nobody briefed', () => {
  // Where each tasking's first parked truck stands, and where its nearest target is from there.
  it.each([
    ['Open Field', OPEN_FIELD, 0, { north: 14000, east: -600 }, 'west four hundred.'],
    ['the Timber Edge tree line', TIMBER_EDGE, 0, { north: 11470, east: 7070 }, 'west four hundred.'],
    ['the Timber Edge column', TIMBER_EDGE, 1, { north: 11500, east: 9100 }, 'east four hundred.'],
    ['Depot Ridge', DEPOT_RIDGE, 0, { north: 15380, east: -6450 }, 'east four hundred.'],
  ])('sixty rounds into a parked truck give one wrong-target call on %s', async (_name, scenario, leg, at, way) => {
    const s = await sortie(TIMBER_LOAD, scenario)
    if (leg) s.flight.beginPhase(leg)
    const [truck] = parked(s)
    expect(s.place(truck!)).toEqual(at)
    const objectives = () => (s.flight.casBda as unknown as { task: CasTask }).task.targetIds
      .map(id => s.em.getGroundTargets().find(u => u.entityId === id)?.state.hp)
    const before = objectives()
    const rounds = s.player.gun.getRoundsRemaining()

    await strafeUnit(s, truck!)

    expect(rounds - s.player.gun.getRoundsRemaining()).toBeGreaterThanOrEqual(60)
    expect(truck!.state.destroyed).toBe(true)
    expect(wrongTarget(s).map(call => call.text).join('|')).toBe(WRONG_HIT + way)
    expect(wrongTarget(s)[0]).toMatchObject({ speaker: 'jtac', priority: 'attack', maxAgeSec: 5 })
    expect(wrongTarget(s)[0]!.key).toBeUndefined()
    expect(s.flight.radioText).not.toBe('')
    const pass = s.passes().at(-1)!
    expect(pass.deviations.map(d => [d.kind, d.spoken])).toEqual([['WRONG_TARGET', true]])
    expect(pass.wrongIds).toEqual([truck!.entityId])
    expect(objectives()).toEqual(before)
    expect(pass.report!.destroyed).toEqual([])
    expect(s.flight.casBda.allTargetsDown).toBe(false)
  })

  it('points from the truck to the nearest target still standing', async () => {
    const s = await sortie()
    const [truck] = parked(s)
    s.kill(s.tank)
    await s.fly(2)

    await strafeUnit(s, truck!)

    expect(wrongTarget(s).map(call => call.text)).toEqual([`${WRONG_HIT}west five hundred.`])
  })

  it('makes no call with no target left, and still records the hit', async () => {
    const s = await sortie()
    const [truck] = parked(s)
    s.kill(...s.units.filter(u => u.role === 'TARGET'))
    await s.fly(2)
    // The last target down closes the tasking, so the pass is opened by hand.
    const snapshot = attackSnapshot(100, s.player, s.em.getGroundTargets(), 1)
    s.bus.emit({
      kind: 'RELEASE', shooterId: 'player', weaponId: 'mk82', weaponClass: 'BOMB', releaseId: 'late',
      shooterState: { positionNED: [0, 0, -1000], velocityNED: [150, 0, 0] },
    })
    s.bus.emit({
      kind: 'HIT', shooterId: 'player', weaponId: 'mk82', weaponClass: 'BOMB', releaseId: 'late', damage: 50,
      targetId: truck!.entityId, targetKind: 'GROUND', impactNED: [...truck!.state.positionNED],
    })
    s.assessor().tick(snapshot)
    s.assessor().tick({ ...snapshot, nowSec: 110 })

    expect(wrongTarget(s)).toEqual([])
    expect(s.passes().at(-1)!.deviations.map(d => d.kind)).toContain('WRONG_TARGET')
  })

  it('calls a hit on a truck already gone from the field when it is judged', async () => {
    const s = await sortie()
    const [truck] = parked(s)
    const snapshot = attackSnapshot(100, s.player, s.em.getGroundTargets().filter(u => u !== truck), 1)
    s.bus.emit({
      kind: 'RELEASE', shooterId: 'player', weaponId: 'agm65d', weaponClass: 'MISSILE', releaseId: 'last',
      shooterState: { positionNED: [0, 0, -1000], velocityNED: [150, 0, 0] },
    })
    s.bus.emit({
      kind: 'HIT', shooterId: 'player', weaponId: 'agm65d', weaponClass: 'MISSILE', releaseId: 'last', damage: 50,
      targetId: truck!.entityId, targetKind: 'GROUND', impactNED: [...truck!.state.positionNED],
    })
    s.assessor().tick(snapshot)
    s.assessor().tick({ ...snapshot, nowSec: 110 })

    expect(wrongTarget(s).map(call => call.text)).toEqual([`${WRONG_HIT}west four hundred.`])
  })

  it('takes a threat, a friendly and an unknown vehicle for no wrong target', async () => {
    const s = await sortie(TIMBER_LOAD, DEPOT_RIDGE)
    const friend = s.units.find(u => u.role === 'FRIENDLY')!
    const threat = s.units.find(u => u.spec.id === 'zu232')!
    await strafeUnit(s, friend)
    await strafeUnit(s, threat)
    const pass = s.passes().length + 1
    const snapshot = attackSnapshot(1000, s.player, s.em.getGroundTargets(), pass)
    s.bus.emit({
      kind: 'RELEASE', shooterId: 'player', weaponId: 'mk82', weaponClass: 'BOMB', releaseId: 'stray',
      shooterState: { positionNED: [0, 0, -3000], velocityNED: [150, 0, 0] },
    })
    s.bus.emit({
      kind: 'HIT', shooterId: 'player', weaponId: 'mk82', weaponClass: 'BOMB', releaseId: 'stray', damage: 50,
      targetId: 'another_mission_3', targetKind: 'GROUND', impactNED: [0, 0, 0],
    })
    s.assessor().tick(snapshot)

    expect(s.of('HIT').some(hit => hit.targetId === friend.entityId && hit.damage > 0)).toBe(true)
    expect(s.of('HIT').some(hit => hit.targetId === threat.entityId && hit.damage > 0)).toBe(true)
    expect(wrongTarget(s)).toEqual([])
    expect(s.passes().flatMap(p => p.deviations).map(d => d.kind)).not.toContain('WRONG_TARGET')
    expect(s.passes().flatMap(p => p.wrongIds)).toEqual([])
  })

  it('leaves a target of the tasking before alone', async () => {
    const s = await sortie(TIMBER_LOAD, TIMBER_EDGE)
    const earlier = s.tank
    s.flight.beginPhase(1)

    await strafeUnit(s, earlier)

    expect(s.of('HIT').some(hit => hit.targetId === earlier.entityId && hit.damage > 0)).toBe(true)
    expect(wrongTarget(s)).toEqual([])
    expect(s.passes().flatMap(p => p.wrongIds)).toEqual([])
  })
})

const LOCK_LEAD = 'Axe 21: Negative, wrong target. From that vehicle, target is '
const lockCalls = (s: Sortie) => wrongTarget(s).filter(call => call.text.startsWith(LOCK_LEAD))
const flyFor = (s: Sortie, sec: number) => s.fly(Math.round(sec / DT))

type LockSource = 'pod' | 'GMTI' | 'Maverick'

/** The pod on a vehicle, switching it on if need be. */
function podOn(s: Sortie, unit: GroundTarget) {
  if (!s.player.targetingPod.state.active) s.player.targetingPod.toggle()
  expect(s.player.targetingPod.lockEntity(unit.entityId, s.em.getGroundTargets())).toBe(true)
}

/**
 * Bring one of the jet's own locks onto a unit, so that it holds from the next
 * tick on. The nose is put on it; a bomb is selected where no seeker is wanted.
 */
async function lockOn(s: Sortie, source: LockSource, unit: GroundTarget) {
  await s.select(source === 'Maverick' ? 'agm65d' : 'mk82')
  s.aim.at = s.place(unit)
  if (source === 'pod') podOn(s, unit)
  if (source !== 'GMTI') return
  // The A-10 carries no radar, so the radar the other jets use is scanned by hand.
  const { radar } = s.player
  radar.toggleAirGround()
  radar.update(DT, s.player.state, [], true, s.em.getGroundTargets())
  for (let i = 0; i < 20 && radar.state.selectedTrackId !== unit.entityId; i++) radar.selectNextTrack()
  radar.lockSelectedTarget()
  expect(radar.state.sttTargetId).toBe(unit.entityId)
}

describe('a steady lock on a vehicle nobody briefed', () => {
  it.each(['pod', 'GMTI', 'Maverick'] as const)(
    'warns at three seconds of steady lock and not before, on the %s', async source => {
      const s = await sortie()
      const [truck] = parked(s)
      await lockOn(s, source, truck!)
      expect(wrongTarget(s)).toEqual([])
      await s.fly(1)

      await flyFor(s, 2.9)
      expect(wrongTarget(s)).toEqual([])
      await flyFor(s, 0.1)

      expect(wrongTarget(s).map(call => call.text)).toEqual([`${LOCK_LEAD}west four hundred.`])
      expect(wrongTarget(s)[0]).toMatchObject({ speaker: 'jtac', priority: 'attack', maxAgeSec: 5 })
      expect(wrongTarget(s)[0]!.key).toBeUndefined()
      // Held on, it is said once.
      await flyFor(s, 8)
      expect(wrongTarget(s)).toHaveLength(1)
      expect(s.passes()).toEqual([])
    })

  it('carries the hold from one source to the next, and starts again on another vehicle', async () => {
    const s = await sortie()
    const [truck, other] = parked(s)
    await lockOn(s, 'pod', truck!)
    await flyFor(s, 2)
    // The seeker takes the vehicle over before the pod lets go of it.
    await s.select('agm65d')
    s.player.targetingPod.toggle()
    await flyFor(s, 1.2)
    expect(lockCalls(s)).toHaveLength(1)

    await lockOn(s, 'pod', truck!)
    await flyFor(s, 2)
    // Lost and gained on one tick.
    podOn(s, other!)
    s.aim.at = s.place(other!)
    await flyFor(s, 2.9)
    expect(lockCalls(s)).toHaveLength(1)
    await flyFor(s, 0.2)

    expect(lockCalls(s).map(call => call.text)).toEqual([
      `${LOCK_LEAD}west four hundred.`, `${LOCK_LEAD}east four hundred.`,
    ])
  })

  it('stepping the pod past a friendly is silent', async () => {
    const s = await sortie(MIXED, DEPOT_RIDGE)
    const friend = s.units.find(u => u.role === 'FRIENDLY')!
    await s.select('mk82')
    s.aim.at = s.place(friend)
    podOn(s, friend)
    await flyFor(s, 1)
    s.player.targetingPod.unlock()
    await flyFor(s, 5)
    expect(wrongTarget(s)).toEqual([])

    // Held, the friendly is a vehicle nobody briefed like any other.
    podOn(s, friend)
    await flyFor(s, 3.2)
    expect(lockCalls(s).map(call => call.text)).toEqual([`${LOCK_LEAD}west six hundred.`])
  })

  it('starts the hold again after the pod is masked', async () => {
    const s = await sortie()
    const [truck] = parked(s)
    await lockOn(s, 'pod', truck!)
    await flyFor(s, 1.5)
    const hidden = vi.spyOn(s.player.targetingPod as unknown as { blockedBy: () => string | null }, 'blockedBy')
      .mockReturnValue('TERRAIN')
    await flyFor(s, 0.5)
    expect(s.player.targetingPod.state).toMatchObject({ masked: true, lockedEntityId: truck!.entityId })
    hidden.mockRestore()

    await flyFor(s, 2.5)
    expect(wrongTarget(s)).toEqual([])
    await flyFor(s, 0.8)

    expect(lockCalls(s)).toHaveLength(1)
  })

  it('a lock warning alone never reaches the pass record', async () => {
    const s = await sortie()
    const [truck] = parked(s)
    await lockOn(s, 'pod', truck!)
    await flyFor(s, 4)
    expect(lockCalls(s)).toHaveLength(1)
    expect(s.passes()).toEqual([])

    s.player.targetingPod.toggle()
    await s.maverick('agm65d', s.tank)
    await s.quiet()

    expect(s.passes()).toMatchObject([{ deviations: [], wrongIds: [] }])
  })

  it('threats, wrecks and briefed targets never draw a wrong-target call', async () => {
    const s = await sortie()
    const [truck] = parked(s)
    const threat = s.units.find(u => u.role === 'THREAT')!
    for (const unit of [threat, s.tank]) {
      await lockOn(s, 'pod', unit)
      await flyFor(s, 4)
    }
    // The radar keeps its ground lock on a truck that has since burned.
    s.player.targetingPod.toggle()
    await lockOn(s, 'GMTI', truck!)
    s.kill(truck!)
    await flyFor(s, 4)

    expect(s.player.radar.state.sttTargetId).toBe(truck!.entityId)
    expect(wrongTarget(s)).toEqual([])
  })

  it('leaves a target of the tasking before alone and warns of its trucks', async () => {
    const s = await sortie(MIXED, TIMBER_EDGE)
    const [earlier] = parked(s)
    s.flight.beginPhase(1)
    await s.select('mk82')
    s.aim.at = s.place(s.tank)
    podOn(s, s.tank)
    await flyFor(s, 4)
    expect(wrongTarget(s)).toEqual([])

    await lockOn(s, 'pod', earlier!)
    await flyFor(s, 3.2)

    expect(lockCalls(s).map(call => call.text)).toEqual([`${LOCK_LEAD}east two thousand four hundred.`])
  })

  it('a lock warning before the run-in leaves the run its call', async () => {
    const s = await sortie(TIMBER_LOAD, TIMBER_EDGE)
    const [truck, other] = parked(s)
    /** Six kilometres out to the south, not yet running in. */
    const holding = () => fly(s, 3.5, () => ({ north: -6000, east: 0, headingDeg: 0 }))

    podOn(s, truck!)
    await holding()
    expect(lockCalls(s)).toHaveLength(1)
    s.player.targetingPod.unlock()

    // The run-in still draws its own warning, and one of the lock.
    await runIn(s, 90)
    expect(saidOf(s)).toEqual([OFF_HEADING])
    podOn(s, truck!)
    await runIn(s, 90, { rangeM: 1800, sec: 3.5 })
    expect(lockCalls(s)).toHaveLength(2)
    // Only one in a run.
    podOn(s, other!)
    await runIn(s, 90, { rangeM: 1200, sec: 3.5 })
    expect(lockCalls(s)).toHaveLength(2)

    s.player.targetingPod.toggle()
    await strafeUnit(s, truck!)

    expect(wrongTarget(s).at(-1)!.text.startsWith(WRONG_HIT)).toBe(true)
  })
})

describe('a hit after the lock warning', () => {
  const kinds = (s: Sortie) => s.passes().map(pass => pass.deviations.map(d => d.kind))

  it('a hit after the lock warning is called again and counted once', async () => {
    const s = await sortie()
    const [truck, other] = parked(s)
    await lockOn(s, 'pod', truck!)
    await flyFor(s, 3.2)
    s.player.targetingPod.toggle()
    await s.drop('mk82', s.tank, DIVE)
    expect(s.wrong()).toHaveLength(1)

    // The run has had its call, and the truck it was warned of is now hit.
    await strafeUnit(s, truck!)

    // The bomb took the two tanks, so the nearest target left is now farther off.
    expect(wrongTarget(s).map(call => call.text)).toEqual([
      `${LOCK_LEAD}west four hundred.`, `${WRONG_HIT}west five hundred.`,
    ])
    expect(kinds(s)).toEqual([['WRONG_ORDNANCE', 'WRONG_TARGET']])

    // The warning on the next pass is no abort; the hit is, with its direction.
    await lockOn(s, 'pod', other!)
    await flyFor(s, 3.2)
    expect(wrongTarget(s).at(-1)).toMatchObject({ text: `${LOCK_LEAD}east four hundred.`, priority: 'attack' })
    s.player.targetingPod.toggle()
    await strafeUnit(s, other!)

    expect(wrongTarget(s).at(-1)).toMatchObject({
      text: 'Axe 21: Abort, abort, abort. Wrong target. From that vehicle, target is east four hundred.',
      priority: 'abort',
    })
    expect(wrongTarget(s)).toHaveLength(4)
    expect(kinds(s)).toEqual([['WRONG_ORDNANCE', 'WRONG_TARGET'], ['WRONG_TARGET']])
  })

  it('leaves a hit with no lock warning, after the run has had its call, to the debrief', async () => {
    const s = await sortie()
    const [truck] = parked(s)
    await s.drop('mk82', s.tank, DIVE)

    await strafeUnit(s, truck!)

    expect(wrongTarget(s)).toEqual([])
    expect(s.passes()[0]!.deviations.map(d => [d.kind, d.spoken])).toEqual([
      ['WRONG_ORDNANCE', true], ['WRONG_TARGET', false],
    ])
  })
})

/** Open ground east of the friendlies, as far from the nearer one as asked. */
function eastOfFriends(s: Sortie, metres: number): MapPoint {
  const friends = s.units.filter(u => u.role === 'FRIENDLY')
  const near = s.place(friends[0]!)
  return { north: near.north, east: near.east + metres }
}
/** Horizontal metres from a point to the nearest friendly. */
const toFriendsM = (s: Sortie, [north, east]: readonly number[]) => Math.min(
  ...s.units.filter(u => u.role === 'FRIENDLY').map(u => distanceM(s.place(u), { north: north!, east: east! })))
const checkFires = (s: Sortie) => s.radio.calls.filter(call => /check fire/i.test(call.text))
const DANGER_CLOSE = 'Axe 21: Check fire! Friendlies east, seven hundred.'
const DAMAGE_CHECK_FIRE = 'Axe 21: Check fire, check fire, friendlies'
const BOMBERS: StationSelection = { W2: 'targeting_pod', W3: 'mk82*3', E3: 'mk82*3' }

type Point = [number, number, number]
const onGroundAt = ({ north, east }: MapPoint): Point => [north, east, 0]

/** Weapon reports fed to the assessor by hand, so that a distance can be exact. */
function reporter(s: Sortie) {
  let now = 1000
  let releases = 0
  const release = (weaponId: string, weaponClass: WeaponClass, aimTargetId?: string) => {
    const releaseId = `by_hand_${++releases}`
    s.bus.emit({
      kind: 'RELEASE', shooterId: 'player', weaponId, weaponClass, releaseId, aimTargetId,
      shooterState: { positionNED: [0, 0, -3000], velocityNED: [150, 0, 0] },
    })
    const own = { shooterId: 'player', weaponId, weaponClass, releaseId }
    return {
      impact: (at: MapPoint) => s.bus.emit({ kind: 'IMPACT', ...own, impactNED: onGroundAt(at) }),
      hit: (unit: GroundTarget, damage: number, at: MapPoint = s.place(unit)) => s.bus.emit({
        kind: 'HIT', ...own, targetId: unit.entityId, targetKind: 'GROUND', damage, impactNED: onGroundAt(at),
      }),
    }
  }
  /** One assessor step over what has been reported, with nothing left in the air. */
  const judge = () => s.assessor().tick(attackSnapshot(now += 0.1, s.player, s.em.getGroundTargets(), 1))
  return { release, judge }
}

describe('a weapon going off close to the friendlies', () => {
  const depot = (load: StationSelection = BOMBERS) => sortie(load, UNLIMITED_DEPOT)

  it('a bomb just inside 150 m draws check-fire with where the friendlies are from the target', async () => {
    const s = await depot()

    await s.drop('mk82', eastOfFriends(s, 140))

    expect(toFriendsM(s, s.of('IMPACT')[0]!.impactNED)).toBeGreaterThan(130)
    expect(toFriendsM(s, s.of('IMPACT')[0]!.impactNED)).toBeLessThan(150)
    expect(s.of('HIT')).toEqual([])
    expect(checkFires(s).map(call => call.text)).toEqual([DANGER_CLOSE])
    expect(checkFires(s)[0]).toMatchObject({ speaker: 'jtac', priority: 'checkfire' })
    expect(checkFires(s)[0]!.key).toBeUndefined()
    expect(checkFires(s)[0]!.maxAgeSec).toBeUndefined()
    expect(s.flight.radioText).toBe(DANGER_CLOSE)
    expect(s.passes()[0]!.deviations)
      .toEqual([{ kind: 'DANGER_CLOSE', t: s.of('RELEASE')[0]!.t, spoken: true }])
    expect(casDebriefRows(s.assessor().buildDebrief())[0]!.mistakes).toEqual(['Danger close'])
    expect(s.flight.missionTracker?.friendlyLost ?? false).toBe(false)
  })

  it('damage to a friendly takes the near miss call off the air, so its own check-fire is heard', async () => {
    const s = await depot()
    await s.drop('mk82', eastOfFriends(s, 140))
    const [near] = checkFires(s)
    expect(near!.signal!.aborted).toBe(false)

    await s.drop('mk82', eastOfFriends(s, 0))

    expect(s.of('HIT').some(hit => hit.damage > 0)).toBe(true)
    expect(near!.signal!.aborted).toBe(true)
  })

  it('a bomb just outside 150 m draws nothing', async () => {
    const s = await depot()

    await s.drop('mk82', eastOfFriends(s, 165))
    await s.quiet()

    expect(toFriendsM(s, s.of('IMPACT')[0]!.impactNED)).toBeGreaterThan(150)
    expect(checkFires(s)).toEqual([])
    expect(s.passes()[0]!.deviations).toEqual([])
  })

  it.each<[string, WeaponClass, number]>([
    ['gau8', 'GUN', 50], ['hydra70_he', 'ROCKET', 50], ['hydra70_wp', 'ROCKET', 50], ['agm65d', 'MISSILE', 75],
    ['mk82', 'BOMB', 150], ['gbu12', 'BOMB', 150], ['gbu38', 'BOMB', 150], ['cbu87', 'BOMB', 170],
  ])('exactly at the danger-close limit is allowed: %s', async (weaponId, weaponClass, limit) => {
    const s = await depot()
    const { release, judge } = reporter(s)
    for (const metres of [limit + 1, limit]) {
      expect(toFriendsM(s, onGroundAt(eastOfFriends(s, metres)))).toBe(metres)
      release(weaponId, weaponClass).impact(eastOfFriends(s, metres))
      judge()
    }
    expect(checkFires(s)).toEqual([])
    expect(s.passes()[0]!.deviations.map(d => d.kind)).not.toContain('DANGER_CLOSE')

    release(weaponId, weaponClass).impact(eastOfFriends(s, limit - 1))
    judge()

    expect(checkFires(s).map(call => call.text)).toEqual([DANGER_CLOSE])
    expect(s.passes()[0]!.deviations.map(d => d.kind)).toContain('DANGER_CLOSE')
  })

  it('a cluster near miss is measured from its centre and not from the unit it hit', async () => {
    const s = await depot()
    const truck = s.units.find(u => u.spec.id === 'ural' && u.role === 'TARGET')!
    const { release, judge } = reporter(s)

    // A victim close to the friendlies, under a dispenser that opened well clear of them.
    const wide = release('cbu87', 'BOMB')
    wide.hit(truck, 40, eastOfFriends(s, 20))
    wide.impact(eastOfFriends(s, 200))
    judge()
    expect(checkFires(s)).toEqual([])

    // And the other way about.
    const near = release('cbu87', 'BOMB')
    near.hit(truck, 40)
    near.impact(eastOfFriends(s, 160))
    judge()

    expect(checkFires(s).map(call => call.text)).toEqual([DANGER_CLOSE])
  })

  it('a dropped dispenser centred inside 170 m of the friendlies is called, and damages none', async () => {
    const s = await depot({ W2: 'targeting_pod', E3: 'cbu87' })

    await s.drop('cbu87', eastOfFriends(s, 162))

    expect(toFriendsM(s, s.of('IMPACT')[0]!.impactNED)).toBeGreaterThan(150)
    expect(toFriendsM(s, s.of('IMPACT')[0]!.impactNED)).toBeLessThan(170)
    expect(checkFires(s).map(call => call.text)).toEqual([DANGER_CLOSE])
  })

  it('danger close is called once per pass and never as an abort', async () => {
    const s = await depot()

    await s.drop('mk82', eastOfFriends(s, 120))
    await s.drop('mk82', eastOfFriends(s, 100))
    await s.quiet()
    expect(checkFires(s).map(call => call.text)).toEqual([DANGER_CLOSE])

    await s.drop('mk82', eastOfFriends(s, 120))
    await s.quiet()

    expect(checkFires(s).map(call => [call.text, call.priority]))
      .toEqual([[DANGER_CLOSE, 'checkfire'], [DANGER_CLOSE, 'checkfire']])
    expect(s.radio.calls.filter(call => /abort/i.test(call.text))).toEqual([])
    expect(s.passes().map(pass => pass.deviations.map(d => d.kind))).toEqual([['DANGER_CLOSE'], ['DANGER_CLOSE']])
  })

  it('a gun burst beside them is one call', async () => {
    const s = await depot({ W2: 'targeting_pod' })

    await s.burst(eastOfFriends(s, 30), 60)
    await s.quiet()

    expect(s.of('IMPACT').length).toBeGreaterThan(1)
    expect(s.of('HIT')).toEqual([])
    expect(checkFires(s).map(call => call.text)).toEqual([DANGER_CLOSE])
  })

  it('a weapon sent at the air defences is called all the same', async () => {
    const s = await depot()
    const { release, judge } = reporter(s)
    const sam = s.units.find(u => u.spec.id === 'sa8')!

    release('agm65d', 'MISSILE', sam.entityId).impact(eastOfFriends(s, 60))
    judge()

    expect(checkFires(s).map(call => call.text)).toEqual([DANGER_CLOSE])
    expect(s.passes()[0]!.weapons[0]!.onThreat).toBe(1)
  })

  it('leaves a bomb that damages a friendly to the damage check-fire, however close the rest fall', async () => {
    const s = await depot()

    await s.drop('mk82', eastOfFriends(s, 47))
    await s.quiet()

    expect(checkFires(s).map(call => call.text)).toEqual([DAMAGE_CHECK_FIRE])
    expect(s.passes()[0]!.deviations.map(d => d.kind)).not.toContain('DANGER_CLOSE')
  })
})

describe('a friendly hit', () => {
  const depot = () => sortie(BOMBERS, UNLIMITED_DEPOT)
  /** A parked truck of nobody's tasking brought up beside the first friendly. */
  function besideFriends(s: Sortie, metres: number): GroundTarget {
    const [truck] = parked(s)
    const at = eastOfFriends(s, metres)
    truck!.state.positionNED = [at.north, at.east, truck!.state.positionNED[2]]
    return truck!
  }
  const friendsOf = (s: Sortie) => s.units.filter(u => u.role === 'FRIENDLY')
  const marked = (s: Sortie) => s.passes().flatMap(pass => pass.deviations.map(d => `${d.kind} ${d.spoken}`))

  it('a damaged friendly gives one check-fire and no wrong-target call', async () => {
    const s = await depot()
    const truck = besideFriends(s, 40)

    await s.drop('mk82', eastOfFriends(s, 20))
    await s.quiet()

    expect(s.radio.calls.filter(call => /check fire|wrong target/i.test(call.text)).map(call => call.text))
      .toEqual([DAMAGE_CHECK_FIRE])
    const [pass] = s.passes()
    expect(pass!.wrongIds).toEqual([truck.entityId])
    expect(pass!.friendlyIds).toContain(friendsOf(s)[0]!.entityId)
    expect(marked(s)).toEqual(['FRIENDLY_DAMAGED true', 'WRONG_TARGET false'])
    expect(casDebriefRows(s.assessor().buildDebrief())[0]!.mistakes).toEqual(['Friendly damaged (2 vehicles)', 'Wrong target'])
  })

  it('records each friendly one bomb damages, under one check-fire', async () => {
    const s = await depot()
    const [first, second] = friendsOf(s).map(u => s.place(u))

    await s.drop('mk82', { north: (first!.north + second!.north) / 2, east: first!.east + 30 })
    await s.quiet()

    expect([...s.passes()[0]!.friendlyIds].sort()).toEqual(friendsOf(s).map(u => u.entityId).sort())
    expect(checkFires(s).map(call => call.text)).toEqual([DAMAGE_CHECK_FIRE])
    expect(marked(s)).toEqual(['FRIENDLY_DAMAGED true'])
  })

  it('records a friendly destroyed', async () => {
    const s = await depot()
    const [friend] = friendsOf(s)

    await s.drop('mk82', friend!)
    await s.quiet()

    expect(friend!.state.destroyed).toBe(true)
    expect(s.passes()[0]!.friendlyIds).toContain(friend!.entityId)
    expect(checkFires(s).map(call => call.text)).toEqual([DAMAGE_CHECK_FIRE])
    expect(marked(s)).toEqual(['FRIENDLY_DAMAGED true'])
  })

  it.each([['damages', false], ['destroys', true]])(
    'a near impact on the tick another release %s a friendly is left to that check-fire', async (_how, lethal) => {
      const s = await depot()
      const [friend] = friendsOf(s)
      const { release } = reporter(s)

      release('mk82', 'BOMB').impact(eastOfFriends(s, 100))
      release('mk82', 'BOMB').hit(friend!, 5)
      if (lethal) s.kill(friend!)
      await flyFor(s, 2)

      expect(checkFires(s).map(call => call.text)).toEqual([DAMAGE_CHECK_FIRE])
      expect(marked(s)).toEqual(['FRIENDLY_DAMAGED true'])
    })

  it('a salvo that hits and then lands beside them is one check-fire', async () => {
    const s = await depot()
    const { release } = reporter(s)

    release('hydra70_he', 'ROCKET').hit(friendsOf(s)[0]!, 5)
    await flyFor(s, 0.2)
    release('hydra70_he', 'ROCKET').impact(eastOfFriends(s, 30))
    await flyFor(s, 2)

    expect(checkFires(s).map(call => call.text)).toEqual([DAMAGE_CHECK_FIRE])
    expect(marked(s)).toEqual(['FRIENDLY_DAMAGED true'])
  })

  it('a burst that has hurt a friendly draws no danger-close or wrong-target call later either', async () => {
    const s = await depot()
    const { release } = reporter(s)
    const burst = release('gau8', 'GUN')

    burst.hit(friendsOf(s)[0]!, 5)
    await flyFor(s, 2)
    burst.impact(eastOfFriends(s, 30))
    burst.hit(parked(s)[0]!, 5)
    await flyFor(s, 2)

    expect(s.radio.calls.filter(call => /check fire|wrong target/i.test(call.text)).map(call => call.text))
      .toEqual([DAMAGE_CHECK_FIRE])
    expect(marked(s)).toEqual(['FRIENDLY_DAMAGED true', 'WRONG_TARGET false'])
  })

  it.each([['before', true], ['after', false]])(
    'a truck hit by another weapon half a second %s the friendly is not called', async (_when, truckFirst) => {
      const s = await depot()
      const { release } = reporter(s)
      const onTruck = () => release('mk82', 'BOMB').hit(parked(s)[0]!, 5)
      const onFriend = () => release('mk82', 'BOMB').hit(friendsOf(s)[0]!, 5)

      ;(truckFirst ? onTruck : onFriend)()
      await flyFor(s, 0.5)
      ;(truckFirst ? onFriend : onTruck)()
      await flyFor(s, 2)

      expect(wrongTarget(s)).toEqual([])
      expect(marked(s).sort()).toEqual(['FRIENDLY_DAMAGED true', 'WRONG_TARGET false'])
    })

  it('still calls a truck hit well after the friendly, and a later near miss', async () => {
    const s = await depot()
    const { release } = reporter(s)

    release('mk82', 'BOMB').hit(friendsOf(s)[0]!, 5)
    await flyFor(s, 3)
    release('mk82', 'BOMB').hit(parked(s)[0]!, 5)
    release('mk82', 'BOMB').impact(eastOfFriends(s, 100))
    await flyFor(s, 2)

    expect(wrongTarget(s)).toHaveLength(1)
    expect(checkFires(s).map(call => call.text)).toEqual([DAMAGE_CHECK_FIRE, DANGER_CLOSE])
  })
})

describe('the required targets and their lookalikes', () => {
  const INITIAL = { destroyed: [], remaining: [{ targetId: 't90', count: 2 }, { targetId: 'ural', count: 1 }] }
  const TRUCK_DOWN = { destroyed: [{ targetId: 'ural', count: 1 }], remaining: [{ targetId: 't90', count: 2 }] }

  async function field(options: SortieOptions = {}) {
    const s = await sortie(MIXED, OPEN_FIELD, options)
    const truck = s.units.find(u => u.spec.id === 'ural' && u.role === 'TARGET')!
    const parked = s.units.filter(u => u.role === 'NEUTRAL')
    const totals = () => {
      const { destroyed, remaining } = s.assessor().buildDebrief()
      return { destroyed, remaining }
    }
    const inWorld = (unit: GroundTarget) => s.em.getGroundTargets().includes(unit)
    return { ...s, truck, parked, totals, inWorld }
  }

  it('Open Field counts the required ural and excludes both neutral urals', async () => {
    const s = await field()
    expect(s.parked.map(u => u.spec.id)).toEqual(['ural', 'ural'])
    expect(s.totals()).toEqual(INITIAL)

    for (const unit of s.parked) await s.maverick('agm65d', unit)
    await s.quiet()

    expect(s.parked.every(u => u.state.destroyed)).toBe(true)
    expect(s.totals()).toEqual(INITIAL)
    // The hits are accounted for as collateral instead.
    expect(s.passes().flatMap(p => p.wrongIds).sort()).toEqual(s.parked.map(u => u.entityId).sort())

    await s.maverick('agm65d', s.truck)
    await s.quiet()

    expect(s.totals()).toEqual(TRUCK_DOWN)
  })

  it('neutral truck destruction leaves required totals unchanged even after despawn', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const s = await field({ judged: true })

    // The required truck first this time.
    s.kill(s.truck)
    await s.fly(2)
    expect(s.totals()).toEqual(TRUCK_DOWN)

    s.kill(...s.parked)
    await s.flySec(30)

    expect([s.truck, ...s.parked].filter(s.inWorld)).toEqual([])
    expect(s.totals()).toEqual(TRUCK_DOWN)

    // Cut short with the tanks standing.
    s.flight.missionAbortRequested = true
    await s.fly(1)
    await vi.advanceTimersByTimeAsync(1000)
    const { cas } = s.onComplete.mock.calls.at(-1)![0] as FlightResult
    expect({ destroyed: cas!.destroyed, remaining: cas!.remaining }).toEqual(TRUCK_DOWN)
    vi.useRealTimers()
  })
})

describe('every pass, to the end of the sortie', () => {
  const gunRounds = (s: Awaited<ReturnType<typeof sortie>>) =>
    s.passes().map(pass => pass.weapons.find(w => w.family === 'gun')!.count)

  /** The sortie's own rearm service, told the jet has flown and then stopped at home. */
  function service(s: Awaited<ReturnType<typeof sortie>>) {
    const rearm = s.flight.groundService as GroundService
    const jet = { velocityNED: [0, 0, 0] as [number, number, number], ejected: false }
    const touchdown = { offsetM: 0, thresholdM: 500, bounces: 0, goArounds: 0, sinkMS: 1, gearIntact: true }
    rearm.update(DT, {
      jet: { ...jet, positionNED: [0, 0, -300], onGround: false }, aglM: 250, safe: false, touchdown: undefined, open: true,
    })
    expect(rearm.update(SOLO_SERVICE.rearmSec, {
      jet: { ...jet, positionNED: [0, 0, -52], onGround: true }, aglM: 2, safe: true, touchdown, open: true,
    })).toBe('REARMED')
  }

  it('a rearm does not lose or invent gun rounds', async () => {
    const s = await sortie()
    const full = s.player.gun.getRoundsRemaining()
    const fired: number[] = []
    const pass = async () => {
      // The trigger is down on the first tick after the service.
      await s.burst(s.place(s.tank), 40)
      await s.quiet()
      fired.push(full - s.player.gun.getRoundsRemaining())
      service(s)
      expect(s.player.gun.getRoundsRemaining()).toBe(full)
    }

    await pass()
    await pass()
    await s.quiet()

    expect(fired[1]).toBeGreaterThan(20)
    expect(gunRounds(s).join()).toBe(fired.join())
  })

  it('death in mid-pass still files that pass', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const s = await sortie(MIXED, OPEN_FIELD, { judged: true })
    await s.maverick('agm65d', s.tank)
    await s.quiet()
    await s.drop('mk82', s.tank2, { ...DIVE, wait: false })

    s.player.state.ejected = true
    await s.fly(1)
    await vi.advanceTimersByTimeAsync(10_000)

    const result = s.onComplete.mock.calls.at(-1)![0] as FlightResult
    expect(result.outcome).toBe('killed')
    expect(result.cas!.passes.map(p => p.weapons.map(w => w.weaponId))).toEqual([['agm65d'], ['mk82']])
    // The count forced out by the loss is that pass's report.
    expect(result.cas!.passes[1]!.report).toBe(s.flight.casBda.history.at(-1))
    expect(result.cas!.passes[1]!.report!.passId).toBe(result.cas!.passes[1]!.passId)
    vi.useRealTimers()
  })

  it('a pilot back on the same task is judged again, on a fresh run', async () => {
    const s = await sortie()
    await s.drop('mk82', s.tank, DIVE)
    await s.quiet()
    expect(s.wrong()).toHaveLength(1)
    s.assessor().silence()
    await s.drop('mk82', s.tank, DIVE)
    expect(s.wrong()).toHaveLength(1)
    await s.quiet()

    s.assessor().resume()
    await s.drop('mk82', s.tank2, DIVE)
    await s.quiet()

    expect(s.wrong().length).toBeGreaterThan(1)
    expect(s.passes().map(pass => pass.passId)).toEqual([1, 2, 3])
    expect(s.assessor().buildDebrief().tasks.map(task => task.id)).toEqual(['armour'])
  })

  it("keeps the first task's passes after a re-task", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const s = await sortie(TIMBER_LOAD, TIMBER_EDGE, { judged: true })
    const first = s.units.filter(u => u.role === 'TARGET')
    await s.maverick('agm65d', s.tank)
    await s.quiet()
    const before = s.passes()
    s.kill(...first.filter(u => !u.state.destroyed))
    await s.flySec(40)

    const second = s.em.getGroundTargets().filter(u => u.role === 'TARGET' && !first.includes(u))
    expect(second.length).toBeGreaterThan(0)
    await s.drop('gbu12', second[0]!)
    await s.quiet()

    const passes = s.passes()
    expect(passes.map(p => p.taskId)).toEqual(['treeline', 'column'])
    expect(passes[0]).toEqual(before[0])
    const { destroyed, remaining } = s.assessor().buildDebrief()
    const counted = [...destroyed, ...remaining].reduce((sum, tally) => sum + tally.count, 0)
    expect(counted).toBe(first.length + second.length)
    vi.useRealTimers()
  })
})

describe('the record of the first verdict', () => {
  const LOAD: StationSelection = { W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3', W4: 'hydra70_wp' }

  async function judged(options: SortieOptions = {}) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const s = await sortie(LOAD, UNLIMITED_DEPOT, { judged: true, ...options })
    const results = () => s.onComplete.mock.calls.map(call => call[0] as FlightResult)
    const targets = s.units.filter(u => u.role === 'TARGET')
    const friends = s.units.filter(u => u.role === 'FRIENDLY')
    const parked = s.units.filter(u => u.role === 'NEUTRAL')
    /** A bomb on one truck, the rest of the depot destroyed, and the pass closed by its final report. */
    const winningPass = async () => {
      await s.drop('mk82', targets[1]!)
      s.kill(...targets.filter(u => !u.state.destroyed))
      await s.quiet()
    }
    /** Past the report's time on the air and the pause after it, to the debrief. */
    const debrief = async () => {
      await s.flySec(25)
      await vi.advanceTimersByTimeAsync(10_000)
    }
    /** Out from the target through the restricted sector, which runs east. */
    const leaveEast = () => fly(s, 1300 / SPEED_MS, elapsed => ({
      north: 0, east: 100 + SPEED_MS * elapsed, headingDeg: 90, altitudeFt: 7000,
    }))
    const lastDeathSec = () => Math.max(...s.of('DESTROYED')
      .filter(e => targets.some(u => u.entityId === e.targetId)).map(e => e.t))
    return { ...s, results, targets, friends, parked, winningPass, debrief, leaveEast, lastDeathSec }
  }

  afterEach(() => vi.useRealTimers())

  it('Continue Flying leaves the graded record unchanged', async () => {
    const s = await judged()
    await s.winningPass()
    await s.debrief()

    const [won] = s.results()
    const record = won!.cas!
    expect(won!.outcome).toBe('success')
    expect(record.score).toMatchObject({ grade: 'A', usedUnits: 1, parUnits: 6 })
    // Timed by the last briefed target's death, not by when the report had been heard.
    expect(record.verdictTimeSec).toBe(s.lastDeathSec())
    expect(won!.flightTimeSec - record.verdictTimeSec).toBeGreaterThan(20)
    for (const part of [record, record.score, record.passes, record.passes[0], record.passes[0]!.deviations]) {
      expect(Object.isFrozen(part)).toBe(true)
    }
    const graded = JSON.stringify(record)

    s.flight.continueFlying()
    await s.leaveEast()
    // No more mistakes are judged or spoken of, but a friendly hit is still called.
    expect(restrictionCalls(s)).toEqual([])
    await s.drop('mk82', s.friends[0]!)
    await s.drop('mk82', s.parked[0]!)
    await s.quiet()
    expect(checkFires(s).map(call => call.text)).toEqual([DAMAGE_CHECK_FIRE])
    expect(s.wrong()).toEqual([])
    s.flight.missionAbortRequested = true
    await s.fly(1)
    await vi.advanceTimersByTimeAsync(10_000)

    const [, later] = s.results()
    expect(later!.outcome).toBe('success')
    expect(later!.cas).toBe(record)
    expect(JSON.stringify(record)).toBe(graded)
  })

  it('a restriction mistake on the way out, before the verdict, is in the record', async () => {
    const s = await judged()
    await s.winningPass()
    await s.leaveEast()
    await s.debrief()

    const record = s.results()[0]!.cas!
    expect(record.passes[0]!.deviations.map(d => d.kind)).toEqual(['RESTRICTED_SECTOR'])
    expect(record.score).toMatchObject({ grade: 'B', restrictions: 80, overall: 92 })
  })

  it('a loss is timed at the end of the sortie and keeps its passes and part scores', async () => {
    const s = await judged()
    await s.drop('mk82', s.friends[0]!)
    await vi.advanceTimersByTimeAsync(10_000)

    const [lost] = s.results()
    expect(lost!.outcome).toBe('failure')
    expect(lost!.cas!.verdictTimeSec).toBe(lost!.flightTimeSec)
    expect(lost!.cas!.passes).toHaveLength(1)
    expect(lost!.cas!.score).toMatchObject({ grade: 'F', restrictions: 100, ordnance: 100, usedUnits: 1 })
    expect(lost!.cas!.score!.collateral).toBeLessThanOrEqual(50)
  })

  it('a late threat effect cannot change the first real penalty or economy', async () => {
    const s = await sortie()
    const aaa = s.units.find(u => u.spec.id === 'zu232')!
    const par = OPEN_FIELD.cas!.parUnits
    await s.drop('mk82', s.tank2, DIVE)
    await s.quiet()
    const first = scoreSortie(s.passes(), par, 'success')
    expect(first).toMatchObject({ restrictions: 80, ordnance: 100, collateral: 100, usedUnits: 1 })
    const [mistake] = s.passes()[0]!.deviations

    // Released at the gun from high up: it strikes long after.
    await s.drop('mk82', aaa, { heightM: 2500, diveDeg: 30, headingDeg: 180 })
    await s.flySec(30)
    s.flight.finishMission('success')
    const record = (s.onComplete.mock.calls.at(-1)![0] as FlightResult).cas!

    expect(s.of('IMPACT')[1]!.t - s.of('RELEASE')[1]!.t).toBeGreaterThan(10)
    expect(record.passes.flatMap(pass => pass.weapons).map(w => [w.count, w.onThreat])).toEqual([[1, 0], [1, 1]])
    expect(record.passes.flatMap(pass => pass.deviations)).toEqual([mistake])
    expect(record.score).toEqual(first)
  })

  it('a splash on two friendlies and a marking rocket score from the filed records', async () => {
    const s = await sortie(LOAD, UNLIMITED_DEPOT)
    const [near, far] = s.units.filter(u => u.role === 'FRIENDLY').map(u => s.place(u))
    s.aim.at = { north: near!.north, east: near!.east - 400 }
    await s.select('hydra70_wp')
    const controls = s.controls as Partial<ControlInputs>
    controls.fireMissile = true
    await s.fly(1)
    controls.fireMissile = false
    await s.flySec(2)
    await s.quiet()

    await s.drop('mk82', { north: (near!.north + far!.north) / 2, east: (near!.east + far!.east) / 2 })
    await s.quiet()
    s.flight.finishMission('success')
    const record = (s.onComplete.mock.calls.at(-1)![0] as FlightResult).cas!

    expect(record.passes.map(pass => pass.weapons[0]!.exemptWp)).toEqual([1, 0])
    expect(record.passes[1]!.friendlyIds).toHaveLength(2)
    expect(record.score).toMatchObject({ usedUnits: 1, collateral: 0, grade: 'D' })
  })
})
