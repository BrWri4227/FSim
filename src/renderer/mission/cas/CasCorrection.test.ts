/**
 * The correction from the impacts, inside the damage report: its limits as pure
 * rules, then Open Field on the real session tick with the jet's own weapon
 * systems. Where an order of events cannot be flown, they are put on the real
 * bus by hand. The radio is a stand-in, or the game's own with bundled clips.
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
import { openFieldSortie } from '../../../test/casOpenField'
import { stubBrowser } from '../../../test/casSession'
import { bundledRadio, pending } from '../../../test/radioAudio'
import type { RadioStart } from '../../audio/RadioVoice'
import type { WeaponClass } from '../../combat/CombatEvents'
import { A10C } from '../../data/aircraft/a10c'
import { HYDRA70_HE } from '../../data/weapons/rockets'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import type { GroundTarget } from '../../entities/GroundTarget'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { Vec3 } from '../../types/common'
import { OPEN_FIELD } from '../scenarios'
import type { AttackAssessor } from './AttackAssessor'
import { CORRECTION_MAX_M, CORRECTION_MIN_M, hitsCorrection } from './attackRules'
import type { MapPoint } from './Brief'
import { directionAndDistance } from './JtacCalls'

beforeEach(() => stubBrowser())
afterEach(() => vi.unstubAllGlobals())

const LEFT = 'Two tanks, one truck remaining'
const NO_CORRECTION = `Axe 21: No effect. ${LEFT}`
const NORTH_100 = `Axe 21: No effect. From hits, north one hundred. ${LEFT}`

const at = (north: number, east = 0): { at: Vec3 } => ({ at: [north, east, 0] })
/** The correction as it would be said, from places to targets. */
function called(places: readonly { at: Vec3 }[], targets: readonly MapPoint[]) {
  const ends = hitsCorrection(places, targets)
  return ends && directionAndDistance(ends.from, ends.to)
}

describe('what a correction can be given for', () => {
  const origin = [{ north: 0, east: 0 }]

  it.each([
    [49, null], [50, 50], [74, 50], [75, 100], [9900, 9900], [9901, null],
  ])('%i m short of the target is called as %s', (short, metres) => {
    expect([CORRECTION_MIN_M, CORRECTION_MAX_M]).toEqual([50, 9900])
    expect(called([at(-short)], origin)).toEqual(metres === null ? null : { direction: 'north', metres })
  })

  it('takes the median north and the median east, so a long tail does not drag it', () => {
    const tail = [at(-300, -10), at(-310, 0), at(-290, 10), at(-2000, 900), at(-2100, 950)]
    expect(hitsCorrection(tail, origin)!.from).toEqual({ north: -310, east: 10 })
  })

  it('takes the mean of the middle two of an even count', () => {
    const places = [at(-100, 40), at(-900, 0), at(-300, 20), at(-500, 60)]
    expect(hitsCorrection(places, origin)!.from).toEqual({ north: -400, east: 30 })
  })

  it('gives the first of two targets equally near', () => {
    const east = { north: 0, east: 200 }
    const west = { north: 0, east: -200 }
    expect(hitsCorrection([at(0)], [east, west])!.to).toBe(east)
    expect(hitsCorrection([at(0)], [west, east])!.to).toBe(west)
  })

  it('has nothing to say without a place or a target, and ignores a place that is not one', () => {
    expect(hitsCorrection([], origin)).toBeNull()
    expect(hitsCorrection([at(-300)], [])).toBeNull()
    expect(hitsCorrection([at(Number.NaN)], origin)).toBeNull()
    expect(called([at(-300), at(Number.NaN), at(Number.POSITIVE_INFINITY)], origin))
      .toEqual({ direction: 'north', metres: 300 })
  })
})

async function sortie() {
  const stores = buildStationLoadout(A10C, { W3: 'mk82*3', E3: 'mk82*3' }).stores
  const s = await createAttackRun(OPEN_FIELD, { stores })
  const [tank, tank2] = s.tanksOf()
  const neutral = s.units.filter(u => u.spec.id === 'ural')
    .sort((a, b) => b.state.positionNED[1] - a.state.positionNED[1])[0]!
  const aaa = s.units.find(u => u.spec.id === 'zu232')!
  const assessor = s.flight.attackAssessor as AttackAssessor
  const correction = vi.spyOn(assessor, 'correctionFor')
  /** Metres from a unit, north and east. */
  const from = (unit: GroundTarget, north: number, east = 0): MapPoint => {
    const { north: n, east: e } = s.place(unit)
    return { north: n + north, east: e + east }
  }
  const onGround = ({ north, east }: MapPoint): Vec3 => [north, east, -getTerrainHeightAtNED([north, east, 0])]

  let releases = 0
  /** A release of the player's, and what it did, as a weapon system reports them. */
  const release = (weaponId = 'mk82', weaponClass: WeaponClass = 'BOMB') => {
    const own = { shooterId: 'player', weaponId, weaponClass, releaseId: `by_hand_${++releases}` }
    s.bus.emit({ kind: 'RELEASE', ...own, shooterState: { positionNED: [0, 0, -3000], velocityNED: [150, 0, 0] } })
    return {
      impact: (point: MapPoint) => s.bus.emit({ kind: 'IMPACT', ...own, impactNED: onGround(point) }),
      hit: (unit: GroundTarget, point: MapPoint = s.place(unit)) => s.bus.emit({
        kind: 'HIT', ...own, targetId: unit.entityId, targetKind: 'GROUND', damage: 1, impactNED: onGround(point),
      }),
    }
  }
  /** The pass closes and is reported. */
  const report = async () => {
    await s.quiet()
    return s.said().at(-1)
  }
  return { ...s, tank: tank!, tank2: tank2!, aaa, neutral, correction, from, release, report, onGround }
}

describe('a report with a kill, or with nothing to correct from', () => {
  it('a pass with a kill keeps the wreck reference and adds no second one', async () => {
    const s = await sortie()

    s.bomb('mk82', s.place(s.tank), 400)
    s.bomb('mk82', s.from(s.tank2, -100), 500) // a miss in the same pass
    await s.flySec(16)

    expect(s.said().join(' | '))
      .toBe('Axe 21: One tank destroyed, one tank, one truck remaining. From the smoke, west fifty')
    const { clips } = s.flight.casBda.history[0].call
    expect(clips.filter((id: string) => id.startsWith('jtac.from_'))).toEqual(['jtac.from_smoke'])
    expect(s.correction).not.toHaveBeenCalled()
  })

  it('no correction under fifty metres, for a threat pass or without impacts', async () => {
    const s = await sortie()
    const said: (string | undefined)[] = []

    s.bomb('mk82', s.from(s.tank, -40), 400)
    await s.flySec(16)
    said.push(s.said().at(-1))

    await s.burst(s.place(s.aaa), 30)
    await s.quiet()
    said.push(s.said().at(-1))

    // A rocket sent straight up is gone before it comes down.
    s.player.rockets.fire(HYDRA70_HE, [13000, -1000, -2000], [0, 0, 0], [0, 0, -1])
    await s.flySec(30)
    said.push(s.said().at(-1))

    expect(said).toEqual([
      `Axe 21: Damage only. ${LEFT}`, `Axe 21: No targets destroyed. ${LEFT}`, NO_CORRECTION,
    ])
    expect(s.correction.mock.results.map(r => r.value)).toEqual([null, null, null])
  })
})

describe('which impacts a correction comes from', () => {
  it('a rocket salvo splashing a vehicle counts each warhead once', async () => {
    const s = await sortie()
    const truck = s.place(s.neutral)
    const start: Vec3 = [truck.north - 300, truck.east, s.onGround(truck)[2] - 100]
    const to = s.onGround(s.from(s.neutral, 25)) // they drop this much short
    const way: Vec3 = [to[0] - start[0], to[1] - start[1], to[2] - start[2]]
    const length = Math.hypot(...way)

    for (let i = 0; i < 4; i++) {
      s.player.rockets.fire(HYDRA70_HE, start, [0, 0, 0], [way[0] / length, way[1] / length, way[2] / length])
    }
    await s.flySec(20)

    expect(s.of('HIT').map(e => e.targetId)).toContain(s.neutral.entityId)
    expect(s.said().at(-1)).toBe(`Axe 21: No targets destroyed. From hits, west four hundred. ${LEFT}`)
  })

  it('a repeated event is one place', async () => {
    const s = await sortie()

    s.release().impact(s.from(s.tank2, -100))
    const second = s.release()
    for (let i = 0; i < 3; i++) second.impact(s.from(s.tank2, -500))

    expect(await s.report()).toBe(`Axe 21: No effect. From hits, north three hundred. ${LEFT}`)
  })

  it.each(['threat first', 'miss first'])(
    'leaves a defence out whatever order the releases arrive in, %s', async order => {
      const s = await sortie()
      const releases = [
        () => s.release().hit(s.aaa),
        () => s.release().impact(s.from(s.tank2, -100)),
      ]

      for (const drop of order === 'threat first' ? releases : releases.reverse()) drop()

      expect(await s.report()).toBe(`Axe 21: No targets destroyed. From hits, north one hundred. ${LEFT}`)
    })

  it('leaves out the rounds of a burst that went into a defence, when most did not', async () => {
    const s = await sortie()
    const burst = s.release('gau8', 'GUN')

    burst.impact(s.from(s.tank2, -100))
    burst.impact(s.from(s.tank2, -300))
    burst.hit(s.aaa) // counted, it would be the third and pull the median to one hundred

    expect(await s.report()).toBe(`Axe 21: No targets destroyed. From hits, north two hundred. ${LEFT}`)
  })

  it('takes nothing from a burst that went mostly into a defence, strays and all', async () => {
    const s = await sortie()
    const burst = s.release('gau8', 'GUN')

    burst.hit(s.aaa, s.from(s.aaa, 0, 1))
    burst.hit(s.aaa, s.from(s.aaa, 0, -2))
    burst.impact(s.from(s.tank2, -100))

    expect(await s.report()).toBe(`Axe 21: No targets destroyed. ${LEFT}`)
  })

  it('takes nothing from a missile fired at aircraft', async () => {
    const s = await sortie()

    s.release('aim9m', 'MISSILE').impact(s.from(s.tank2, -400))

    expect(await s.report()).toBe(NO_CORRECTION)
  })
})

describe('a corrected report on the radio', () => {
  it('is heard from the bundled clips, saying what was filed', async () => {
    const presented: RadioStart[] = []
    const r = bundledRadio(start => presented.push(start))
    const s = await openFieldSortie({ voice: r.voice })
    s.flight.briefing.stop()
    const tank = s.place(s.tanks[1]!)

    s.bomb('mk82', { north: tank.north - 1200, east: tank.east }, 400)
    for (let t = 0; t < 30; t += 0.25) {
      await s.flySec(0.25)
      await r.advance(0.25)
    }

    const [filed] = s.flight.casBda.history
    expect(filed.call.text).toBe(`Axe 21: No effect. From hits, north one thousand two hundred. ${LEFT}`)
    expect(filed.call.clips.slice(0, 5)).toEqual(
      ['jtac.no_effect', 'jtac.from_hits', 'jtac.dir_north', 'jtac.m_1000', 'jtac.m_200'])
    expect(presented.filter(start => start.text === filed.call.text).map(start => start.audible)).toEqual([true])
  })

  it('interrupted reports replay the identical correction once', async () => {
    const presented: RadioStart[] = []
    const r = bundledRadio(start => presented.push(start))
    const s = await openFieldSortie({ voice: r.voice })
    // The brief is not on trial, and would hold the channel.
    s.flight.briefing.stop()
    const correction = vi.spyOn(s.flight.attackAssessor as AttackAssessor, 'correctionFor')
    const heard = () => presented.map(start => start.text).filter(text => /remaining|Check fire/.test(text))
    /** Sim and audio clocks together. */
    const run = async (sec: number) => {
      for (let t = 0; t < sec; t += 0.25) {
        await s.flySec(0.25)
        await r.advance(0.25)
      }
    }

    const tank = s.place(s.tanks[1]!)
    s.bomb('mk82', { north: tank.north - 100, east: tank.east }, 400)
    for (let i = 0; i < 100 && heard().length === 0; i++) await run(0.25)
    expect(heard()).toEqual([NORTH_100])

    const interrupt = r.voice.play({
      speaker: 'jtac', text: 'Axe 21: Check fire', clips: ['jtac.check_fire'], priority: 'checkfire',
    })
    for (let i = 0; i < 10; i++) await pending()
    s.kill(s.tanks[1]!) // what the replay reports does not move with the field
    await run(20)
    await interrupt

    expect(heard()).toEqual([NORTH_100, 'Axe 21: Check fire', NORTH_100])
    expect(presented.every(start => start.audible)).toBe(true)
    expect(s.flight.casBda.history.map((h: { call: { text: string } }) => h.call.text)).toEqual([NORTH_100])
    expect(correction).toHaveBeenCalledOnce()
  })
})
