/** What the JTAC tells a whole team: every pilot's damage report, and check-fire. */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))
vi.mock('../ui/RespawnOverlay', () => ({ RespawnOverlay: class { dispose = vi.fn() } }))

import { coopCasGames, type CoopPilot } from '../../test/coopCas'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { briefLines } from '../mission/cas/Brief'
import { CHECK_FIRE } from '../mission/cas/CasCalls'
import type { CasTask } from '../mission/cas/CasCatalog'
import { TEAM_REPORT_WAIT_SEC } from '../mission/cas/CasBda'
import { OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'

const { coopCas, until, step } = coopCasGames()

const [ARMOUR] = OPEN_FIELD.cas!.tasks as [CasTask]
const [TANK_A, TANK_B, TRUCK] = ARMOUR.targetIds as [string, string, string]
const [TREELINE, COLUMN] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]
const FRIENDLY = TREELINE.roster.find(u => u.role === 'FRIENDLY')!.id
const CHECK_FIRE_TEXT = `Axe 21: ${CHECK_FIRE.phrase}`

const reports = (p: CoopPilot) => p.texts().filter(text => /remaining/.test(text))
const checkFires = (p: CoopPilot) => p.texts().filter(text => /check fire/i.test(text))
/** The voice clips of a call this pilot heard. */
const clips = (p: CoopPilot, text: string) => p.radio.calls.find(call => call.text === text)!.clips
/** Everyone hears out what is on the air as time passes, until it holds. */
const listen = (pilots: readonly CoopPilot[], predicate: () => boolean, message: string) => until(pilots, () => {
  for (const pilot of pilots) pilot.radio.finish()
  return predicate()
}, message)
const fell = (pilots: readonly CoopPilot[], ...ids: string[]) =>
  until(pilots, () => pilots.every(p => ids.every(id => p.wrecks().includes(id))), 'the targets did not fall')

describe('a damage report for the whole team', () => {
  it('a teammate hears the report and reads whose pass it was', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    // It is not held back by what somebody else has in the air.
    b.player.bombs.drop(BOMB_SPECS['mk82']!, [0, 0, -3000], [0, 0, 0], [1, 0, 0, 0])
    a.bomb([TANK_A])
    await listen(pilots, () => reports(b).length > 0, 'the report did not reach him')
    await step(pilots, 1)
    expect(b.player.bombs.outstandingCount).toBe(1)
    const text = 'Pilot1, Axe 21: One tank destroyed, one tank, one truck remaining. From the smoke, west fifty'
    for (const p of pilots) expect(reports(p)).toEqual([text])
    expect(b.flight.radioText).toBe(text)
    expect(clips(b, text)).toEqual(clips(a, text))
    expect(clips(b, text)).toContain('jtac.destroyed')
    // Only the shooter has it in his own record.
    expect([a, b].map(p => p.flight.casBda.history.length)).toEqual([1, 0])
  }, 20_000)

  it('two reports on one tick are both heard', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bomb([TANK_A])
    b.bomb([TRUCK])
    await listen(pilots, () => pilots.every(p => reports(p).length > 1), 'a report was dropped')
    await step(pilots, 1)
    expect(a.flight.casBda.history[0].atSec).toBeCloseTo(b.flight.casBda.history[0].atSec, 0)
    const [first, second] = reports(a) as [string, string]
    expect(first).toMatch(/^Pilot1, Axe 21: One tank destroyed, one tank remaining/)
    expect(second).toMatch(/^Pilot2, Axe 21: One truck destroyed, one tank remaining/)
    expect(reports(b)).toEqual([second, first])
  }, 20_000)

  it('a report counts what the team still has to destroy', async () => {
    const { pilots } = await coopCas(OPEN_FIELD, 3)
    const [a, b, c] = pilots as [CoopPilot, CoopPilot, CoopPilot]
    b.bomb([TANK_B])
    await fell(pilots, TANK_B)
    a.bomb([TRUCK])
    await fell(pilots, TRUCK)
    await listen(pilots, () => pilots.every(p => reports(p).length > 1), 'a report did not arrive')
    for (const p of [a, b, c]) {
      expect(reports(p).find(text => text.startsWith('Pilot1, '))).toContain('One truck destroyed, one tank remaining')
    }
  }, 20_000)

  it('a pass that hit nothing is reported to the team', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bus.emit({ kind: 'IMPACT', shooterId: 'player', weaponId: 'mk82', weaponClass: 'BOMB', impactNED: [0, 0, 0] })
    await listen(pilots, () => reports(b).length > 0, 'the report did not reach him')
    expect(reports(b)).toEqual(['Pilot1, Axe 21: No effect. Two tanks, one truck remaining'])
    expect(reports(a)).toEqual(reports(b))
  }, 20_000)

  it('the team gets the report of a pilot who is shot down', async () => {
    const { pilots } = await coopCas(OPEN_FIELD)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bomb([TANK_A])
    await fell(pilots, TANK_A)
    a.player.state.ejected = true
    await listen(pilots, () => reports(b).length > 0, 'the report did not reach him')
    expect(reports(b)[0]).toMatch(/^Pilot1, Axe 21: One tank destroyed, one tank, one truck remaining/)
  }, 20_000)
})

describe('the end of a task', () => {
  it('a teammate\'s last report closes the task', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bomb(TREELINE.targetIds)
    await listen(pilots, () => pilots.every(p => p.flight.casSync.task === 1), 'the task was not closed')
    expect(reports(b)).toEqual(reports(a))
    expect(reports(b)).toHaveLength(1)
    expect(reports(b)[0]).toMatch(/^Pilot1, Axe 21: .* no targets remaining$/)
  }, 20_000)

  it('the task closes when the last report does not come', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    vi.spyOn(a.client, 'sendCasReport').mockImplementation(() => {})
    a.bomb(TREELINE.targetIds)
    await fell(pilots, ...TREELINE.targetIds)
    await step(pilots, TEAM_REPORT_WAIT_SEC - 1)
    expect(reports(b)).toEqual([])
    await listen(pilots, () => b.flight.casSync.task === 1, 'the task was not closed')
    expect(reports(b)).toHaveLength(1)
    expect(reports(b)[0]).toMatch(/^Axe 21: .* no targets remaining$/)
    expect(clips(b, reports(b)[0]!)).toEqual([])
  }, 20_000)

  it('two last reports are both heard before the next brief', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bomb(TREELINE.targetIds.slice(0, 1))
    b.bomb(TREELINE.targetIds.slice(1))
    await until(pilots, () => pilots.every(p => reports(p).length === 1), 'nobody got his own report')
    const brief = briefLines(COLUMN.brief)[0]!.text
    await listen(pilots, () => pilots.every(p => p.texts().includes(brief)), 'no brief')
    for (const p of pilots) {
      expect(reports(p)).toHaveLength(2)
      expect(p.texts().indexOf(brief)).toBeGreaterThan(p.texts().indexOf(reports(p)[1]!))
    }
  }, 20_000)
})

describe('check-fire for the whole team', () => {
  it('both pilots hear check-fire when one hits a friendly', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bomb([FRIENDLY], 1)
    await until(pilots, () => checkFires(a).length > 0, 'he was not warned')
    const atMs = performance.now()
    await until(pilots, () => checkFires(b).length > 0, 'the team was not warned')
    expect(performance.now() - atMs).toBeLessThan(500)
    expect(b.unit(FRIENDLY)).toBeDefined()
    for (const p of pilots) {
      expect(checkFires(p)).toEqual([CHECK_FIRE_TEXT])
      expect(p.flight.radioText).toBe(CHECK_FIRE_TEXT)
      expect(p.radio.calls.find(call => call.text === CHECK_FIRE_TEXT)!.priority).toBe('checkfire')
    }
  }, 20_000)

  it('one check-fire covers five seconds of hits', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    for (let i = 0; i < 11; i++) {
      a.bomb([FRIENDLY], 1)
      await step(pilots, 0.3)
      for (const p of pilots) p.radio.finish()
    }
    const left = b.unit(FRIENDLY)!.spec.hpMax - 11 * 1.5
    await until(pilots, () => b.unit(FRIENDLY)!.state.hp <= left, 'the hits were not all confirmed')
    expect(pilots.map(p => checkFires(p).length)).toEqual([1, 1])
    await step(pilots, 6)
    a.bomb([FRIENDLY], 1)
    await until(pilots, () => pilots.every(p => checkFires(p).length === 2), 'the later hit was not called')
  }, 20_000)

  it('a friendly destroyed outright gives check-fire before the mission ends', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    a.bomb([FRIENDLY])
    await until(pilots, () => pilots.every(p => checkFires(p).length === 1), 'not everybody was warned')
    expect(b.onComplete).not.toHaveBeenCalled()
    await until(pilots, () => b.wrecks().includes(FRIENDLY), 'the friendly stands')
  }, 20_000)
})
