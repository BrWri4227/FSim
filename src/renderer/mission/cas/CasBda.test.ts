/**
 * The JTAC's damage reports on Open Field, flown on the real session tick with
 * the real jet weapons, ground units and event bus. Only the radio, the screen
 * and the jet's placing are the test's.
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
import { DT, fakeRadio, settle, stubBrowser } from '../../../test/casSession'
import { openFieldSortie as sortie } from '../../../test/casOpenField'
import type { RadioOutcome, RadioRequest, RadioStart } from '../../audio/RadioVoice'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import { HYDRA70_HE } from '../../data/weapons/rockets'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { Vec3 } from '../../types/common'
import { OPEN_FIELD } from '../scenarios'
import { CombatEventBus } from '../../combat/CombatEventBus'
import { CasBda, PASS_QUIET_SEC, PLAYBACK_GRACE_SEC, PLAYBACK_START_SEC, TERMINAL_PASS_SEC } from './CasBda'
import { buildCasMission, OPEN_FIELD_CAS, OPEN_FIELD_DEFINITION, type CasTask } from './CasCatalog'

const QUIET_TICKS = Math.round(PASS_QUIET_SEC / DT)
const TASK = OPEN_FIELD_CAS.tasks[0]!
const [TANK_A, TANK_B, TRUCK] = TASK.targetIds as [string, string, string]
const AAA = TASK.roster.find(u => u.role === 'THREAT')!.id
const LEFT = 'Two tanks, one truck remaining'

/** A report keeper on its own bus and clock, for what a flown sortie cannot arrange. */
function bench(task: CasTask = TASK, radio = fakeRadio(), simRate = () => 1, team = false) {
  let now = 0
  const bus = new CombatEventBus(() => now)
  const shown: RadioStart[] = []
  const bda = new CasBda({ bus, shooterId: 'player', radio, onText: start => shown.push(start), simRate, team })
  bda.startTask(task)
  const wrecks: { entityId: string; positionNED: Readonly<[number, number, number]> }[] = []
  let outstanding = 0
  const step = async (sec: number) => {
    for (let i = Math.round(sec / DT); i > 0; i--) {
      now += DT
      bda.update(now, { outstanding, live: [], wrecks })
    }
    await settle()
  }
  const impact = () => bus.emit({
    kind: 'IMPACT', shooterId: 'player', weaponId: 'gau8', weaponClass: 'GUN', impactNED: [0, 0, 0],
  })
  const hit = (targetId: string, damage: number) => bus.emit({
    kind: 'HIT', shooterId: 'player', weaponId: 'gau8', weaponClass: 'GUN', targetId, targetKind: 'GROUND',
    damage, impactNED: [0, 0, 0],
  })
  const destroyed = (targetId: string, killerId: string | null = 'player') => bus.emit({
    kind: 'DESTROYED', targetId, targetKind: 'GROUND', targetDisplayName: 'x', friendlyToLocal: false,
    killerId, weaponClass: 'GUN',
  })
  /** The wreck a destroyed roster unit leaves. */
  const wreck = (id: string) =>
    wrecks.push({ entityId: id, positionNED: task.roster.find(u => u.id === id)!.positionNED })
  const said = () => radio.calls.map(call => call.text)
  return {
    bus, bda, radio, shown, step, impact, hit, destroyed, wreck, said,
    hold: (rounds: number) => { outstanding = rounds },
    quiet: () => step(PASS_QUIET_SEC + 0.5),
  }
}

beforeEach(() => stubBrowser())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('one weapon pass on Open Field', () => {
  it('is reported once, on the radio and on the comms line, five quiet seconds after the last impact', async () => {
    const s = await sortie()
    let lastImpactSec = 0
    s.bus.on('IMPACT', e => { lastImpactSec = e.t })

    await s.burst(s.clear)
    await s.flySec(1)
    s.kill(s.tanks[0]!)
    await s.fly(1)
    expect(lastImpactSec).toBeGreaterThan(0)

    await s.fly(Math.floor((lastImpactSec + PASS_QUIET_SEC - s.flight.simTimeSec) / DT - 0.5))
    expect(s.said()).toEqual([])
    await s.fly(2)

    const call = 'Axe 21: One tank destroyed, one tank, one truck remaining. From the smoke, west fifty'
    expect(s.said()).toEqual([call])
    expect(s.flight.radioText).toBe(call)
    await s.flySec(20)
    expect(s.reports()).toHaveLength(1)
    expect(s.flight.casBda.history).toHaveLength(1)
    expect(s.flight.casBda.history[0]).toMatchObject({ taskId: 'armour', number: 1, final: false })
  })

  it('does not open without the player attacking', async () => {
    const s = await sortie()
    await s.flySec(20)
    s.bus.emit({ kind: 'IMPACT', shooterId: 'zu', weaponId: 'zu232', weaponClass: 'AAA', impactNED: [0, 0, 0] })
    await s.quiet()
    expect(s.said()).toEqual([])
  })

  it('starts the quiet again for an impact on the very tick it would have closed', async () => {
    const s = await sortie()
    s.impact()
    await s.fly(QUIET_TICKS - 1)
    s.impact()
    await s.fly(QUIET_TICKS - 1)
    expect(s.said()).toEqual([])
    await s.fly(1)
    expect(s.said()).toHaveLength(1)
  })

  it('stays open while a bomb is still falling', async () => {
    const s = await sortie()
    await s.burst(s.clear)
    s.bomb('mk82', s.clear, 1500) // about seventeen seconds in the air
    await s.flySec(16)
    expect(s.player.bombs.outstandingCount).toBe(1)
    expect(s.said()).toEqual([])
    await s.flySec(14)
    expect(s.player.bombs.outstandingCount).toBe(0)
    expect(s.said()).toHaveLength(1)
  })

  it('covers cluster bomblets that land after the dispenser and gunfire overlapping them', async () => {
    const s = await sortie()
    s.bomb('cbu87', s.place(s.tanks[1]!), 900)
    while (s.player.bombs.getBombs().length > 0) await s.fly(6)
    expect(s.player.bombs.outstandingCount).toBe(1) // the bomblets on their way down
    await s.burst(s.clear)
    await s.flySec(25)

    const alive = new Set(s.em.getGroundTargets().map(u => u.entityId))
    const gone = [...s.tanks, s.truck].filter(u => !alive.has(u.entityId))
    expect(gone.length).toBeGreaterThan(0)
    expect(s.reports()).toHaveLength(1)
    const report = s.flight.casBda.history[0]
    const total = (counts: { count: number }[]) => counts.reduce((sum, c) => sum + c.count, 0)
    expect(total(report.destroyed)).toBe(gone.length)
    expect(total(report.remaining)).toBe(3 - gone.length)
  })

  it('reports the next pass on its own, counting only what that pass destroyed', async () => {
    const s = await sortie()
    s.impact()
    s.kill(s.tanks[0]!)
    await s.quiet()
    s.impact()
    s.kill(s.tanks[1]!)
    await s.quiet()
    expect(s.said()).toEqual([
      expect.stringContaining('One tank destroyed, one tank, one truck remaining'),
      expect.stringContaining('One tank destroyed, one truck remaining'),
    ])
    expect(s.flight.casBda.history.map((r: { number: number }) => r.number)).toEqual([1, 2])
  })
})

describe('what a pass report says', () => {
  it('says No effect, where to move, and what remains, for a burst into open ground', async () => {
    const s = await sortie()
    await s.burst(s.clear)
    await s.quiet()
    expect(s.said()).toEqual([`Axe 21: No effect. From hits, north east one thousand two hundred. ${LEFT}`])
    expect(s.em.getGroundTargets()).toHaveLength(6)
  })

  it('reports No effect and one remaining on a single target, then zero remaining', async () => {
    const lone = buildCasMission({
      ...OPEN_FIELD_DEFINITION,
      tasks: [{ ...OPEN_FIELD_DEFINITION.tasks[0]!, units: [OPEN_FIELD_DEFINITION.tasks[0]!.units[2]!] }],
    }).tasks[0]!
    const b = bench(lone)
    b.impact()
    await b.quiet()
    b.impact()
    b.destroyed(lone.targetIds[0]!)
    await b.quiet()
    expect(b.said()).toEqual([
      'Axe 21: No effect. One truck remaining',
      'Axe 21: One truck destroyed, no targets remaining',
    ])
    expect(b.bda.history[1]).toMatchObject({ final: true, remaining: [] })
  })

  it('tells damage from destruction, and never counts it as a kill', async () => {
    const b = bench()
    b.hit(TANK_A, 12)
    await b.quiet()
    b.hit(TANK_A, 0) // a round that did nothing
    await b.quiet()
    b.hit(AAA, 30)
    b.destroyed(AAA)
    await b.quiet()
    expect(b.said()).toEqual([
      `Axe 21: Damage only. ${LEFT}`,
      `Axe 21: No effect. ${LEFT}`,
      `Axe 21: No targets destroyed. ${LEFT}`,
    ])
    expect(b.bda.history.map(r => r.destroyed)).toEqual([[], [], []])
  })

  it('counts each death once, and ignores units that are not on the tasking', async () => {
    const b = bench()
    b.impact()
    b.destroyed('gt:elsewhere:main:0')
    b.destroyed(TRUCK)
    b.destroyed(TRUCK)
    await b.quiet()
    b.impact()
    b.destroyed(TRUCK)
    await b.quiet()
    expect(b.said()).toEqual([
      'Axe 21: One truck destroyed, two tanks remaining',
      'Axe 21: No effect. Two tanks remaining',
    ])
  })

  it('reads the same whatever order equal-time deaths arrive in', async () => {
    const say = async (...order: string[]) => {
      const b = bench()
      b.impact()
      for (const id of order) {
        b.wreck(id)
        b.destroyed(id)
      }
      await b.quiet()
      return b.said()
    }
    const forward = await say(TANK_A, TANK_B)
    expect(forward).toEqual(['Axe 21: Two tanks destroyed, one truck remaining. From the smoke, west one hundred'])
    expect(await say(TANK_B, TANK_A)).toEqual(forward)
  })

  it('points to the nearest survivor from the newest wreck', async () => {
    const s = await sortie()
    s.impact()
    s.kill(s.tanks[0]!)
    await s.quiet()
    s.impact()
    s.kill(s.tanks[1]!)
    await s.quiet()
    expect(s.said()).toEqual([
      'Axe 21: One tank destroyed, one tank, one truck remaining. From the smoke, west fifty',
      'Axe 21: One tank destroyed, one truck remaining. From the smoke, west fifty',
    ])
  })

  it('gives the types alone when there is no wreck to point from', async () => {
    const b = bench()
    b.impact()
    b.destroyed(TANK_A)
    await b.quiet()
    expect(b.said()).toEqual(['Axe 21: One tank destroyed, one tank, one truck remaining'])
  })
})

describe('a report on the radio', () => {
  it('is read again when an urgent call cuts it off, unless a newer one replaces it', async () => {
    const b = bench()
    b.impact()
    await b.quiet()
    b.radio.end(b.radio.calls[0]!, 'interrupted')
    await settle()
    expect(b.said()).toEqual([`Axe 21: No effect. ${LEFT}`, `Axe 21: No effect. ${LEFT}`])

    // Cut off again, but by the time the channel is free there is newer news.
    let free = () => {}
    b.radio.whenIdle = () => new Promise<void>(done => { free = done })
    b.radio.end(b.radio.calls[1]!, 'interrupted')
    b.impact()
    b.destroyed(TRUCK)
    await b.quiet()
    free()
    await settle()
    expect(b.said()).toHaveLength(3)
    expect(b.said()[2]).toContain('One truck destroyed')
  })

  it('gives up on playback that never ends, two seconds after its clips should have', async () => {
    const b = bench()
    b.impact()
    b.destroyed(TANK_A)
    b.destroyed(TANK_B)
    b.destroyed(TRUCK)
    await b.step(PASS_QUIET_SEC + 0.1)
    expect(b.radio.calls).toHaveLength(1)
    await b.step(1 + PLAYBACK_GRACE_SEC - 0.3) // the fake call runs one second
    expect(b.bda.taskReported).toBe(false)
    await b.step(0.5)
    expect(b.bda.taskReported).toBe(true)
    expect(b.radio.calls[0]!.signal!.aborted).toBe(true)
    expect(b.shown).toHaveLength(1)
  })

  it('is not cut off when time is sped up while it plays', async () => {
    let rate = 1
    const b = bench(TASK, fakeRadio(), () => rate)
    b.impact()
    await b.quiet()
    expect(b.said()).toHaveLength(1)
    rate = 4
    // One second of audio and the grace are three real seconds: twelve of sim time at 4x.
    await b.step(4 * (1 + PLAYBACK_GRACE_SEC) - 3)
    expect(b.radio.calls[0]!.signal!.aborted).toBe(false)
    await b.step(3.5)
    expect(b.radio.calls[0]!.signal!.aborted).toBe(true)
  })

  it('is shown as text if the radio never starts it', async () => {
    const calls: RadioRequest[] = []
    const stuck = {
      ...fakeRadio(), calls,
      play: (request: RadioRequest) => new Promise<RadioOutcome>(() => { calls.push(request) }),
    }
    const b = bench(TASK, stuck)
    b.impact()
    await b.quiet()
    expect(b.shown).toEqual([])
    await b.step(PLAYBACK_START_SEC)
    expect(b.shown.map(s => [s.text, s.audible])).toEqual([[`Axe 21: No effect. ${LEFT}`, false]])
  })

  it('does not wait for ever on a weapon that never lands once the targets are gone', async () => {
    const b = bench()
    b.hold(1)
    b.impact()
    b.destroyed(TANK_A)
    b.destroyed(TANK_B)
    b.destroyed(TRUCK)
    await b.step(TERMINAL_PASS_SEC - 1)
    expect(b.said()).toEqual([])
    await b.step(1.5)
    expect(b.said()).toEqual(['Axe 21: Two tanks, one truck destroyed, no targets remaining'])
  })

  it('keeps history across a new tasking and takes nothing late from the old one', async () => {
    const b = bench()
    b.impact()
    await b.quiet()
    const old = b.radio.calls[0]!
    b.bda.startTask(TASK)
    expect(old.signal!.aborted).toBe(true)
    old.onStart!({ speaker: 'jtac', text: old.text, audible: true, durationSec: 1 })
    expect(b.shown).toHaveLength(1)
    expect(b.bda.taskReported).toBe(false)
    b.impact()
    await b.quiet()
    expect(b.bda.history.map(r => r.number)).toEqual([1, 2])
    expect(Object.isFrozen(b.bda.history[0])).toBe(true)
    expect(b.bda.generation).toBe(2)
  })

  it('stops listening when it is disposed', async () => {
    const b = bench()
    b.bda.dispose()
    b.impact()
    await b.quiet()
    expect(b.said()).toEqual([])
    expect(b.bda.history).toEqual([])
  })
})

describe('the correction from where the weapons went off', () => {
  type Sortie = Awaited<ReturnType<typeof sortie>>
  /** Metres from a unit, north and east. */
  const from = (s: Pick<Sortie, 'place'>, unit: Sortie['truck'], north: number, east: number) => {
    const at = s.place(unit)
    return { north: at.north + north, east: at.east + east }
  }
  /** One of the two parked neutral trucks: the one east of the armour. */
  const neutralTruck = (s: Pick<Sortie, 'units'>) => s.units.filter(u => u.spec.id === 'ural')
    .sort((a, b) => b.state.positionNED[1] - a.state.positionNED[1])[0]!
  const bombers = () => createAttackRun(OPEN_FIELD, {
    stores: buildStationLoadout(A10C, { W3: 'mk82*3', E3: 'cbu87' }).stores,
  })
  /** The required truck is already down, so two tanks remain and there is a wreck to refer to. */
  async function twoTanksLeft() {
    const s = await sortie()
    s.impact()
    s.kill(s.truck)
    await s.quiet()
    return s
  }

  it('from hits points from the impacts to the target and not back', async () => {
    const s = await twoTanksLeft()

    s.bomb('mk82', from(s, s.tanks[0]!, -100, -20), 400)
    await s.flySec(16)

    const report = s.flight.casBda.history.at(-1)
    expect(report.call.text).toBe('Axe 21: No effect. From hits, north one hundred. Two tanks remaining')
    // The correction stands in for the wreck reference.
    expect(report.call.clips).toEqual([
      'jtac.no_effect', 'jtac.from_hits', 'jtac.dir_north', 'jtac.m_100',
      'jtac.count_2', 'jtac.unit_tanks', 'jtac.remaining',
    ])
    expect(s.said().at(-1)).toBe(report.call.text)

    // Unequal offsets the other way round: the axes are not swapped either.
    s.bomb('mk82', from(s, s.tanks[1]!, -100, -300), 400)
    await s.flySec(16)

    expect(s.said().at(-1)).toBe('Axe 21: No effect. From hits, east three hundred. Two tanks remaining')
  })

  it('a bomb that fuzes on a vehicle still gives a correction', async () => {
    const s = await bombers()
    const neutral = neutralTruck(s)

    await s.drop('mk82', neutral)
    await s.quiet()

    expect(s.of('HIT').map(e => e.targetId)).toContain(neutral.entityId)
    expect(s.said().join(' | ')).toBe(
      'Axe 21: No targets destroyed. From hits, west four hundred. Two tanks, one truck remaining',
    )
  })

  it('a cluster pass corrects from the pattern centre', async () => {
    const s = await bombers()
    const neutral = neutralTruck(s)

    // The pattern is centred past the truck, which it damages: a correction that
    // counted the victim's position too would read four hundred.
    await s.drop('cbu87', from(s, neutral, 0, 70), { heightM: 900, headingDeg: 90 })
    await s.quiet()

    expect(s.of('HIT').map(e => e.targetId)).toEqual([neutral.entityId])
    expect(s.said().join(' | ')).toBe(
      'Axe 21: No targets destroyed. From hits, west five hundred. Two tanks, one truck remaining',
    )
  })

  it('a gun pass that hits only terrain still gives a correction', async () => {
    const s = await sortie()

    await s.burst(from(s, s.tanks[1]!, -400, 0))
    await s.quiet()

    expect(s.said().join(' | ')).toBe(
      'Axe 21: No effect. From hits, north four hundred. Two tanks, one truck remaining',
    )
  })
})

describe('each of the jet\'s weapons', () => {
  type Sortie = Awaited<ReturnType<typeof sortie>>
  const above = (p: { north: number; east: number }, m: number): Vec3 =>
    [p.north, p.east, -(getTerrainHeightAtNED([p.north, p.east, 0]) + m)]
  const weapons: Record<string, (s: Sortie) => Promise<void> | void> = {
    gun: s => s.burst(s.place(s.truck), 40),
    bomb: s => s.bomb('mk82', s.place(s.truck), 800),
    'cluster bomb': s => s.bomb('cbu87', s.place(s.truck), 900),
    rocket: s => {
      const from = above({ north: s.place(s.truck).north - 800, east: s.place(s.truck).east }, 200)
      const to = above(s.place(s.truck), 0)
      const way: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
      const length = Math.hypot(...way)
      for (let i = 0; i < 4; i++) {
        s.player.rockets.fire(HYDRA70_HE, from, [0, 0, 0], [way[0] / length, way[1] / length, way[2] / length])
      }
    },
    missile: s => {
      const state = {
        ...s.player.state,
        positionNED: above({ north: s.place(s.truck).north - 2000, east: s.place(s.truck).east }, 300),
        velocityNED: [180, 0, 0] as Vec3,
        attitudeQuat: [1, 0, 0, 0] as [number, number, number, number],
      }
      s.player.missiles.launch(
        'agm65d', state, s.truck.entityId, 'player', [...s.truck.state.positionNED] as Vec3, [0, 0, 0])
    },
  }

  it.each(Object.keys(weapons))('%s gives one report that matches what it destroyed', async name => {
    const s = await sortie()
    await weapons[name]!(s)
    await s.flySec(40)
    const alive = new Set(s.em.getGroundTargets().map(u => u.entityId))
    const gone = [...s.tanks, s.truck].filter(u => !alive.has(u.entityId))
    expect(s.reports()).toHaveLength(1)
    const counted = s.flight.casBda.history[0].destroyed
      .reduce((sum: number, c: { count: number }) => sum + c.count, 0)
    expect(counted).toBe(gone.length)
  })
})

describe('a team on one target set', () => {
  const team = () => bench(TASK, fakeRadio(), () => 1, true)

  it('a team report credits only the pilot\'s own kills', async () => {
    const b = team()
    b.hit(TANK_A, 5)
    b.destroyed(TANK_A)
    b.destroyed(TANK_B, 'wingman')
    await b.quiet()
    expect(b.bda.history).toHaveLength(1)
    expect(b.bda.history[0]).toMatchObject({
      effect: 'destroyed', destroyed: [{ targetId: 't90', count: 1 }], remaining: [{ targetId: 'ural', count: 1 }],
    })
  })

  it('a team report counts every loss in what remains', async () => {
    const b = team()
    b.destroyed(TANK_A, 'wingman')
    await b.quiet()
    expect(b.bda.history).toEqual([])
    b.impact()
    await b.quiet()
    expect(b.bda.history[0]).toMatchObject({ effect: 'none', destroyed: [] })
    expect(b.bda.history[0]!.remaining.reduce((n, t) => n + t.count, 0)).toBe(2)
    b.destroyed(TANK_B, 'wingman')
    b.destroyed(TRUCK, 'wingman')
    expect(b.bda.allTargetsDown).toBe(true)
  })

  it('targets that fell before this pilot came are gone, and unreported to him', async () => {
    const b = team()
    b.bda.startTask(TASK, [TANK_A, AAA])
    await b.quiet()
    expect(b.said()).toEqual([])
    b.impact()
    b.destroyed(TRUCK)
    await b.quiet()
    expect(b.bda.history).toHaveLength(1)
    expect(b.bda.history[0]).toMatchObject({
      destroyed: [{ targetId: 'ural', count: 1 }], remaining: [{ targetId: 't90', count: 1 }],
    })
    b.bda.startTask(TASK, TASK.targetIds)
    expect(b.bda.allTargetsDown).toBe(true)
  })

  it('a loss with no known killer is credited to nobody', async () => {
    const b = team()
    b.impact()
    b.destroyed(TANK_A, null)
    await b.quiet()
    expect(b.bda.history[0]).toMatchObject({ effect: 'none', destroyed: [] })
    expect(b.bda.history[0]!.remaining.reduce((n, t) => n + t.count, 0)).toBe(2)
  })
})
