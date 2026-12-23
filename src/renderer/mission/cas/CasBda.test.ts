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

import { DT, launchSortie, settle, stubBrowser, type SortieOptions } from '../../../test/casSession'
import { createSeededRng } from '../../combat/rng'
import { BOMB_SPECS } from '../../data/weapons/bombs'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { Vec3 } from '../../types/common'
import { casStartScenario } from '../../ui/CasBriefingScreen'
import { OPEN_FIELD } from '../scenarios'
import { PASS_QUIET_SEC } from './CasBda'
import type { MapPoint } from './Brief'

const QUIET_TICKS = Math.round(PASS_QUIET_SEC / DT)
const ground = (p: MapPoint): number => getTerrainHeightAtNED([p.north, p.east, 0])

/** Open Field from the air start, with the jet's own weapons working. */
async function sortie(options: SortieOptions = {}) {
  const s = await launchSortie(casStartScenario(OPEN_FIELD, 'air'), { weapons: true, ...options })
  s.controls.fireGun = false
  s.player.state.invincible = true // The gun beside the targets is not what is on trial.
  s.player.gun.setRng(createSeededRng(1))
  s.player.rockets.setRng(createSeededRng(2))
  s.player.bombs.setRng(createSeededRng(3))

  const units = [...s.em.getGroundTargets()]
  const tanks = units.filter(u => u.spec.id === 't90')
  const truck = units.find(u => u.spec.id === 'ural')!
  const aaa = units.find(u => u.spec.id === 'zu232')!
  const place = (unit: (typeof units)[number]): MapPoint =>
    ({ north: unit.state.positionNED[0], east: unit.state.positionNED[1] })
  /** Open ground well clear of every unit. */
  const clear: MapPoint = { north: place(truck).north - 900, east: place(truck).east + 900 }

  /** Hold the jet south of `at`, nose on it, `heightM` above it. */
  const aim = { at: clear, backM: 600, heightM: 200 }
  const pose = () => {
    const height = ground(aim.at) + aim.heightM
    const pitch = -Math.atan2(aim.heightM, aim.backM)
    const q: [number, number, number, number] = [Math.cos(pitch / 2), 0, Math.sin(pitch / 2), 0]
    const speed = 150
    const velocity: Vec3 = [speed * Math.cos(pitch), 0, -speed * Math.sin(pitch)]
    const position: Vec3 = [aim.at.north - aim.backM, aim.at.east, -height]
    Object.assign(s.player.state, {
      positionNED: position, velocityNED: velocity, attitudeQuat: q, onGround: false,
      sv: [...position, ...velocity, ...q, 0, 0, 0],
    })
  }
  const fly = async (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      pose()
      s.flight.tick(DT)
    }
    await settle()
  }
  const flySec = (sec: number) => fly(Math.round(sec / DT))
  /** Squeeze the trigger at a point for a few ticks. */
  const burst = async (at: MapPoint, ticks = 20) => {
    aim.at = at
    s.controls.fireGun = true
    await fly(ticks)
    s.controls.fireGun = false
  }
  /** Let a bomb go over a point, from a standstill so that it falls onto it. */
  const bomb = (id: string, at: MapPoint, aboveM: number) => {
    s.player.bombs.drop(BOMB_SPECS[id]!, [at.north, at.east, -(ground(at) + aboveM)], [0, 0, 0], [1, 0, 0, 0])
  }
  const kill = (...dead: typeof units) => { for (const unit of dead) unit.applyDamage(1e9) }
  /** An impact of the player's own, as a weapon reports one. */
  const impact = (at: MapPoint = clear) => s.bus.emit({
    kind: 'IMPACT', shooterId: 'player', weaponId: 'gau8', weaponClass: 'GUN', impactNED: [at.north, at.east, 0],
  })
  /** The damage reports put on the radio. */
  const reports = () => s.radio.calls.filter(call => /remaining/i.test(call.text))
  const said = () => reports().map(call => call.text)
  const quiet = () => flySec(PASS_QUIET_SEC + 1)

  return { ...s, units, tanks, truck, aaa, place, clear, fly, flySec, burst, bomb, kill, impact, reports, said, quiet }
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

    while (s.flight.simTimeSec + DT < lastImpactSec + PASS_QUIET_SEC - 0.001) await s.fly(1)
    expect(s.said()).toEqual([])
    await s.fly(2)

    expect(s.said()).toEqual(['Axe 21: One tank destroyed, one tank, one truck remaining'])
    expect(s.flight.radioText).toBe('Axe 21: One tank destroyed, one tank, one truck remaining')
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
    await s.flySec(12)
    expect(s.player.bombs.outstandingCount).toBe(1)
    expect(s.said()).toEqual([])
    await s.flySec(14)
    expect(s.player.bombs.outstandingCount).toBe(0)
    expect(s.said()).toHaveLength(1)
  })

  it('covers cluster bomblets that land after the dispenser and gunfire overlapping them', async () => {
    const s = await sortie()
    s.bomb('cbu87', s.place(s.tanks[1]!), 900)
    let opened = false
    while (!opened) {
      await s.fly(1)
      opened = s.player.bombs.getBombs().length === 0
    }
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
      'Axe 21: One tank destroyed, one tank, one truck remaining',
      expect.stringContaining('One tank destroyed, one truck remaining'),
    ])
    expect(s.flight.casBda.history.map((r: { number: number }) => r.number)).toEqual([1, 2])
  })
})
