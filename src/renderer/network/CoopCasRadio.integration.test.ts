/** What the JTAC tells a whole team, every pilot's damage report and check-fire, and what he tells one pilot only. */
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
import type { DeviationKind } from '../mission/cas/casDebrief'
import { OPEN_FIELD, TIMBER_EDGE } from '../mission/scenarios'
import type { MultiplayerClient } from './MultiplayerClient'
import type { ServerMessage } from './MultiplayerTypes'

const { coopCas, until, step } = coopCasGames()

const [ARMOUR] = OPEN_FIELD.cas!.tasks as [CasTask]
const [TANK_A, TANK_B, TRUCK] = ARMOUR.targetIds as [string, string, string]
const [TREELINE, COLUMN] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]
const FRIENDLY = TREELINE.roster.find(u => u.role === 'FRIENDLY')!.id
const NEUTRAL = TREELINE.roster.find(u => u.role === 'NEUTRAL')!.id
const THREAT = TREELINE.roster.find(u => u.role === 'THREAT')!.id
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

const DEVIATIONS = Object.keys({
  WRONG_ORDNANCE: true, ATTACK_HEADING: true, MIN_ALTITUDE: true, MAX_ALTITUDE: true, RESTRICTED_SECTOR: true,
  WRONG_TARGET: true, DANGER_CLOSE: true, FRIENDLY_DAMAGED: true, RELEASED_AFTER_ABORT: true,
} satisfies Record<DeviationKind, true>)
/** Everything this game is sent from now on. */
function listenIn(client: MultiplayerClient): ServerMessage[] {
  const heard: ServerMessage[] = []
  client['ws']!.addEventListener('message', event => { heard.push(JSON.parse(String(event.data))) })
  return heard
}
const passes = (p: CoopPilot) => p.flight.attackAssessor.buildDebrief().passes
const mistakes = (p: CoopPilot) => passes(p).flatMap((pass: { deviations: { kind: DeviationKind }[] }) => pass.deviations.map(d => d.kind))
/** Weapons go off this far east of the friendly truck. */
const besideFriendly = (p: CoopPilot, metres: number): [number, number] => {
  const [north, east] = p.unit(FRIENDLY)!.state.positionNED
  return [north, east + metres]
}
const NEAR_MISS = 'Axe 21: Check fire! Friendlies west, seven hundred.'

describe('a mistake is between the JTAC and the pilot who made it', () => {
  /** An unrequested bomb from the west, where Timber Edge allows only a northbound attack. */
  const wrongAttack = (p: CoopPilot) => {
    const { north, east } = TREELINE.brief.target
    const down = p.unit(TREELINE.targetIds[0]!)!.state.positionNED[2]
    // Nose down on the target, inside of the friendlies.
    const bomb = p.release('mk82', { positionNED: [north, east - 500, down - 300], velocityNED: [0, 150, 90] })
    bomb.impact(north, east)
    return bomb
  }

  /** Alpha is told off, aborted, told of a wrong vehicle and warned off the friendlies. */
  async function badDay() {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const sent = listenIn(b.client)
    const reported = (count: number) => listen(pilots, () => pilots.every(p => reports(p).length === count), `report ${count} did not reach both`)
    wrongAttack(a)
    await reported(1)
    wrongAttack(a)
    await reported(2)
    a.release('gbu12').hit(NEUTRAL, 5)
    await reported(3)
    a.release('gbu12').impact(...besideFriendly(a, 100))
    await reported(4)
    return { a, b, sent }
  }

  it('only the pilot at fault hears about his mistakes', async () => {
    const { a, b } = await badDay()
    const told = (p: CoopPilot) => p.texts().filter(text => /off heading|wrong|abort|Check fire!/i.test(text))
    expect(told(a)).toEqual([
      'Axe 21: Off heading, wrong ordnance.',
      'Axe 21: Abort, abort, abort. Off heading, wrong ordnance.',
      expect.stringMatching(/^Axe 21: Negative! You are hitting the wrong target\. From that vehicle, target is/),
      NEAR_MISS,
    ])
    expect(told(b)).toEqual([])
    expect(new Set(mistakes(a))).toEqual(new Set(['ATTACK_HEADING', 'WRONG_ORDNANCE', 'WRONG_TARGET', 'DANGER_CLOSE']))
    expect(passes(b)).toEqual([])
    // The reports that go to everybody are the same for both, with where to move the next weapon.
    expect(reports(b)).toEqual(reports(a))
    expect(reports(b).at(-1)).toMatch(/^Pilot1, Axe 21: No effect\. .*From hits, east/)
  }, 30_000)

  it('a teammate\'s game receives nothing about a mistake', async () => {
    const { a, sent } = await badDay()
    expect(sent.map(m => m.type)).toEqual(expect.arrayContaining(['cas-report', 'cas-check-fire', 'ground-delta']))
    for (const message of sent) {
      const text = JSON.stringify(message)
      for (const kind of DEVIATIONS) expect(text).not.toContain(kind)
      if (!['state', 'weapon-fx', 'ground-delta', 'cas-report'].includes(message.type)) expect(text).not.toContain(a.id)
      if (message.type === 'ground-delta') expect(message.killerId).toBeNull()
      if (message.type === 'cas-report') {
        expect(message.effect).toBe('none')
        expect(['type', 'startedAtMs', 'playerId', 'task', 'effect', 'correction', 'remaining']).toEqual(expect.arrayContaining(Object.keys(message)))
      }
    }
  }, 30_000)

  it('a near miss gives the team a check-fire that names nobody', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE, 3)
    const [a, b, c] = pilots as [CoopPilot, CoopPilot, CoopPilot]
    const sent = listenIn(b.client)
    a.release().impact(...besideFriendly(a, 100))
    await until(pilots, () => [b, c].every(p => checkFires(p).length > 0), 'the team was not warned')
    await step(pilots, 1)
    expect(pilots.map(checkFires)).toEqual([[NEAR_MISS], [CHECK_FIRE_TEXT], [CHECK_FIRE_TEXT]])
    expect(sent.filter(m => m.type === 'cas-check-fire'))
      .toEqual([{ type: 'cas-check-fire', startedAtMs: a.client.getMatchState().startedAtMs }])
    expect(pilots.map(mistakes)).toEqual([['DANGER_CLOSE'], [], []])
  }, 20_000)

  it.each([['first', 0.5], ['last', 2]])('near miss and damage from one attack give one check-fire: near miss %s', async (order, gapSec) => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const near = () => a.release('gbu12').impact(...besideFriendly(a, 100))
    const damage = () => a.release('gbu12').hit(FRIENDLY, 5)
    const [one, two] = order === 'first' ? [near, damage] : [damage, near]
    one()
    await step(pilots, gapSec)
    two()
    await until(pilots, () => pilots.every(p => p.unit(FRIENDLY)!.state.hp < p.unit(FRIENDLY)!.spec.hpMax), 'the damage was not confirmed')
    await step(pilots, 1)
    expect(checkFires(a)).toEqual([order === 'first' ? NEAR_MISS : CHECK_FIRE_TEXT])
    expect(checkFires(b)).toEqual([CHECK_FIRE_TEXT])
    // The one call he got is heard out, and stands for both mistakes.
    expect(a.radio.calls.find(call => /check fire/i.test(call.text))!.signal!.aborted).toBe(false)
    const [pass] = passes(a)
    expect(pass.deviations.map((d: { kind: string; spoken: boolean }) => [d.kind, d.spoken]).sort())
      .toEqual([['DANGER_CLOSE', true], ['FRIENDLY_DAMAGED', true]])
  }, 20_000)

  it('a teammate\'s weapons change nothing in the pilot\'s own record', async () => {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    // Bravo attacks before, during and after a clean pass of Alpha's.
    b.release().hit(NEUTRAL, 5)
    await step(pilots, 0.2)
    expect(passes(a)).toEqual([])
    const [target] = TREELINE.targetIds as [string]
    a.release('gbu12').hit(target, 5)
    await step(pilots, 0.2)
    const before = passes(a)
    expect(before).toMatchObject([{ weapons: [{ weaponId: 'gbu12', count: 1 }], deviations: [], wrongIds: [], friendlyIds: [] }])
    b.release().hit(FRIENDLY, 5)
    wrongAttack(b)
    // Should such an event ever name him on Alpha's own bus.
    const theirs = { shooterId: b.id, weaponId: 'mk82', weaponClass: 'BOMB', releaseId: 'by_hand_1' } as const
    a.bus.emit({ kind: 'RELEASE', ...theirs, shooterState: { positionNED: [0, 0, -3000], velocityNED: [150, 0, 0] } })
    a.bus.emit({ kind: 'IMPACT', ...theirs, impactNED: [...besideFriendly(a, 50), 0] })
    await until(pilots, () => checkFires(a).length > 0, 'he was not warned with the team')
    expect(passes(a)).toEqual(before)
    await listen(pilots, () => pilots.every(p => reports(p).length === 2), 'the reports did not come')
    expect(passes(a)).toMatchObject([{ passId: 1, deviations: [], wrongIds: [], friendlyIds: [] }])
    expect(mistakes(b)).toContain('FRIENDLY_DAMAGED')
  }, 20_000)
})

describe('the kill feed keeps quiet about a mistake', () => {
  async function watched() {
    const { pilots } = await coopCas(TIMBER_EDGE)
    const [a, b] = pilots as [CoopPilot, CoopPilot]
    const feed = pilots.map(p => {
      const notifyKill = vi.fn()
      Object.assign(p.hud, { notifyKill })
      return notifyKill
    })
    const kills = () => pilots.map(p => p.client.getScore(a.id).groundKills)
    return { pilots, a, b, feed, kills, sent: listenIn(b.client) }
  }

  it('the team is not told who destroyed a friendly or a neutral', async () => {
    const { pilots, a, b, feed, sent } = await watched()
    const truck = a.unit(NEUTRAL)!.spec.displayName
    for (const id of [NEUTRAL, FRIENDLY]) {
      a.bomb([id])
      await fell(pilots, id)
      const own = feed[0]!.mock.lastCall!
      expect([own[0], own[1]]).toEqual(['Pilot1', truck])
      expect(feed[1]!.mock.lastCall).toEqual([null, truck, false, false])
    }
    expect(feed.map(f => f.mock.calls.length)).toEqual([2, 2])
    const deltas = sent.filter(m => m.type === 'ground-delta')
    expect(deltas).toMatchObject([NEUTRAL, FRIENDLY].map(id => ({ id, destroyed: true, killerId: null, killerScore: null })))
    await until(pilots, () => pilots.every(p => p.onComplete.mock.calls.length > 0), 'the mission did not end')
    for (const p of [a, b]) expect(p.onComplete.mock.calls[0]![0]).toMatchObject({ outcome: 'failure', groundKills: 0 })
    for (const message of sent.filter(m => !['state', 'weapon-fx', 'cas-report'].includes(m.type))) {
      expect(JSON.stringify(message)).not.toContain(a.id)
    }
  }, 20_000)

  it('ground kills in CAS count targets and threats only', async () => {
    const { pilots, a, feed, kills } = await watched()
    const [target] = TREELINE.targetIds as [string]
    for (const [id, count] of [[NEUTRAL, 0], [target, 1], [THREAT, 2]] as const) {
      a.bomb([id])
      await fell(pilots, id)
      expect(kills()).toEqual([count, count])
      expect(a.em.playerGroundKillCount).toBe(count)
      if (count > 0) for (const f of feed) expect(f.mock.lastCall![0]).toBe('Pilot1')
    }
  }, 20_000)
})
