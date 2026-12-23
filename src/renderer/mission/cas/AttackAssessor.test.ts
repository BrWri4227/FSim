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
import type { ScenarioDescriptor } from '../../types/mission'
import { OPEN_FIELD } from '../scenarios'
import type { AttackAssessor } from './AttackAssessor'
import { distanceM, type MapPoint } from './Brief'

beforeEach(() => stubBrowser())
afterEach(() => vi.unstubAllGlobals())

const WRONG_ORDNANCE = 'Axe 21: Wrong ordnance.'
/** Mavericks, which Open Field asks for, and bombs, which it does not. */
const MIXED: StationSelection = { W2: 'targeting_pod', W3: 'agm65d*3', E3: 'mk82*3' }
/** A dive steep enough to put the nose on the target and long enough to arm the bomb. */
const DIVE = { heightM: 700, diveDeg: 30 }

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
