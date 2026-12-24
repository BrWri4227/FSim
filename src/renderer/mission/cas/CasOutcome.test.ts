/**
 * How a CAS sortie ends: the last damage report before the debrief, the pilot's
 * loss ahead of any queued success, flying on afterwards, and on Depot Ridge a
 * friendly vehicle destroyed. The real tick, mission verdict, end scheduling and
 * result building are run.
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

import { Scene } from 'three'
import { settle, stubBrowser } from '../../../test/casSession'
import { depotSortie } from '../../../test/casDepot'
import { bundledRadio, pending } from '../../../test/radioAudio'
import { radioCalls, type RadioRequest, type RadioStart } from '../../audio/RadioVoice'
import { openFieldSortie } from '../../../test/casOpenField'
import { A10C } from '../../data/aircraft/a10c'
import { URAL } from '../../data/groundTargets/catalog'
import { EntityManager } from '../../entities/EntityManager'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import type { CombatEvent } from '../../combat/CombatEvents'
import { CombatEventBus } from '../../combat/CombatEventBus'
import { fakeRadio } from '../../../test/casSession'
import type { FlightResult, ScenarioDescriptor } from '../../types/mission'
import { createCombatFeedback, type CombatFeedbackDeps } from '../../ui/combatFeedback'
import { createHudTrackSlots } from '../../ui/hudSlots'
import { MissionTracker, type MissionTickState } from '../MissionTracker'
import { DEPOT_RIDGE } from '../scenarios'
import { CasBda, END_PAUSE_SEC, PASS_QUIET_SEC, PLAYBACK_GRACE_SEC } from './CasBda'
import { DEPOT_RIDGE_DEFINITION, buildCasMission } from './CasCatalog'

const ALL_DOWN = 'Axe 21: Two tanks, one truck destroyed, no targets remaining'
const UNTOUCHED = 'Axe 21: Two tanks, one truck remaining'

async function sortie() {
  const s = await openFieldSortie({ judged: true })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const results = (): FlightResult[] => s.onComplete.mock.calls.map(call => call[0] as FlightResult)
  const outcomes = () => results().map(r => r.outcome)
  /** Let the wall clock run, for the end-of-mission timers. */
  const wait = (sec: number) => vi.advanceTimersByTimeAsync(sec * 1000)
  const targets = () => [...s.tanks, s.truck]
  /** A pass that destroys everything briefed, up to its report going on the air. */
  const winningPass = async () => {
    s.impact()
    s.kill(...targets())
    await s.flySec(PASS_QUIET_SEC + 0.1)
    await wait(0)
  }
  const endCall = async (i = 0) => {
    s.radio.end(s.reports()[i]!)
    await settle()
  }
  const lose = async () => {
    s.player.state.ejected = true
    await s.fly(1)
  }
  return { ...s, results, outcomes, wait, targets, winningPass, endCall, lose }
}

beforeEach(() => stubBrowser())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('winning', () => {
  it('destroying both trucks changes no objective, verdict or remaining count', async () => {
    const s = await sortie()
    const neutral = s.units.filter(u => u.role === 'NEUTRAL')
    expect(neutral).toHaveLength(2)
    s.impact()
    s.kill(...neutral)
    await s.quiet()
    await s.wait(0)

    expect(s.outcomes()).toEqual([])
    expect(s.flight.missionTracker.activeObjectives.every((obj: { id: string }) =>
      !s.flight.missionTracker.isLatched(obj.id))).toBe(true)
    expect(s.flight.missionTracker.friendlyLost).toBe(false)
    expect(s.em.getGroundTargets()).toContain(s.truck)
    expect(s.em.getGroundTargets().filter(u => u.role === 'NEUTRAL')).toEqual([])
    const report = s.flight.casBda.history[0]!
    expect(report.destroyed).toEqual([])
    expect(report.remaining.reduce((sum: number, row: { count: number }) => sum + row.count, 0)).toBe(3)
  })

  it('holds the debrief until the last report has been heard, once', async () => {
    const s = await sortie()
    await s.winningPass()
    expect(s.flight.missionTracker.isLatched('cas_open_field_armour')).toBe(true)
    expect(s.said()).toEqual([ALL_DOWN])
    await s.flySec(1)
    await s.wait(10)
    expect(s.outcomes()).toEqual([])

    await s.endCall()
    await s.flySec(END_PAUSE_SEC + 0.1)
    await s.wait(0)
    expect(s.outcomes()).toEqual(['success'])
    expect(s.results()[0]).toMatchObject({ objectivesCompleted: 1, objectivesTotal: 1, canContinue: true })
    expect(s.reports()).toHaveLength(1)
  })

  it('summarises when no pass covers the last death', async () => {
    const s = await sortie()
    s.kill(...s.targets())
    await s.fly(2)
    expect(s.said()).toEqual([ALL_DOWN])
  })

  it('still ends when the audio hangs, or cannot be played', async () => {
    for (const unavailable of [false, true]) {
      const s = await sortie()
      await s.winningPass()
      if (unavailable) s.radio.end(s.reports()[0]!, 'unavailable')
      await s.flySec(1 + PLAYBACK_GRACE_SEC + END_PAUSE_SEC + 0.3)
      await s.wait(0)
      expect(s.outcomes()).toEqual(['success'])
      vi.useRealTimers()
    }
  })

  it('does not start reading a held brief once the targets are gone', async () => {
    const s = await sortie()
    s.kill(...s.targets())
    await s.flySec(4)
    expect(s.heard().some(text => text.includes('Line 1.'))).toBe(false)
  })

  it('flies on after the debrief with no second report or victory', async () => {
    const s = await sortie()
    await s.winningPass()
    await s.endCall()
    await s.flySec(END_PAUSE_SEC + 0.1)
    await s.wait(0)

    s.flight.continueFlying()
    s.kill(s.aaa)
    await s.burst(s.clear)
    await s.quiet()
    await s.wait(10)
    expect(s.outcomes()).toEqual(['success'])
    expect(s.flight.casBda.history).toHaveLength(1)
    expect(s.reports()).toHaveLength(1)
  })

  it('counts an abort during the last report as the win it already is', async () => {
    const s = await sortie()
    await s.winningPass()
    s.flight.missionAbortRequested = true
    await s.fly(1)
    await s.wait(1)
    expect(s.outcomes()).toEqual(['success'])

    // Flying on afterwards is not cut short by the same request.
    s.flight.continueFlying()
    await s.flySec(1)
    await s.wait(1)
    expect(s.outcomes()).toEqual(['success'])
  })

  it('does not turn an ejection during the last report into a win by aborting', async () => {
    const s = await sortie()
    await s.winningPass()
    s.player.state.ejected = true
    s.player.voluntaryEject = true
    s.flight.missionAbortRequested = true
    await s.fly(1)
    await s.wait(1)
    expect(s.outcomes()).toEqual(['ejected'])
  })

  it('leaves an abort before that an abort', async () => {
    const s = await sortie()
    s.flight.missionAbortRequested = true
    await s.fly(1)
    await s.wait(1)
    expect(s.outcomes()).toEqual(['aborted'])
  })
})

describe('losing', () => {
  it('wins a tie with the last kill, and reports it once as text', async () => {
    const s = await sortie()
    s.impact()
    s.kill(...s.targets())
    await s.lose()
    await s.flySec(1)
    await s.wait(5)
    expect(s.outcomes()).toEqual(['killed'])
    expect(s.hud.showCaption.mock.calls.filter(([text]) => String(text).includes('remaining'))).toHaveLength(1)
  })

  it('is not hidden by a success waiting on its report', async () => {
    const s = await sortie()
    await s.winningPass()
    await s.lose()
    const call = s.reports()[0]!
    expect(call.signal!.aborted).toBe(true)
    expect(s.flight.radioText).toBe(call.text)
    s.radio.end(call)
    await s.flySec(5)
    await s.wait(5)
    expect(s.outcomes()).toEqual(['killed'])
    expect(s.reports()).toHaveLength(1)
  })

  it('flushes the open pass at once though a bomb is still falling', async () => {
    const s = await sortie()
    s.bomb('mk82', s.clear, 3000)
    await s.flySec(1)
    await s.lose()
    expect(s.flight.radioText).toBe('Axe 21: No effect. Two tanks, one truck remaining')
    expect(s.reports()).toHaveLength(0) // nobody to hear it
    await s.flySec(2)
    await s.wait(5)
    expect(s.outcomes()).toEqual(['killed'])
    expect(s.flight.casBda.history).toHaveLength(1)
  })

  it('leaves a summary for a pilot lost before attacking', async () => {
    const s = await sortie()
    await s.lose()
    await s.wait(5)
    expect(s.flight.casBda.history.map((r: { call: { text: string } }) => r.call.text)).toEqual([UNTOUCHED])
    expect(s.outcomes()).toEqual(['killed'])
  })

  it('keeps an ejection an ejection while the last report plays', async () => {
    const s = await sortie()
    await s.winningPass()
    s.player.voluntaryEject = true
    const scheduled = vi.spyOn(s.flight, 'scheduleMissionEnd' as never)
    await s.lose()
    for (let i = 0; i < 60 && !scheduled.mock.calls.length; i++) await s.flySec(1)
    expect(scheduled.mock.calls.map(c => c[0])).toEqual(['ejected'])
    expect(s.reports()).toHaveLength(1)
  })

  it('makes no change after the session is gone', async () => {
    const s = await sortie()
    await s.winningPass()
    const call = s.reports()[0]!
    s.flight.dispose()
    s.radio.end(call)
    s.flight.casBda.update(1000, { outstanding: 0, live: [], wrecks: [] })
    await s.wait(30)
    expect(call.signal!.aborted).toBe(true)
    expect(s.outcomes()).toEqual([])
  })
})

// ── Depot Ridge: friendly vehicles ───────────────────────────────────────────

async function depot() {
  const s = await depotSortie({ judged: true })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const outcomes = () => s.onComplete.mock.calls.map(call => (call[0] as FlightResult).outcome)
  const wait = (sec: number) => vi.advanceTimersByTimeAsync(sec * 1000)
  const deaths: Extract<CombatEvent, { kind: 'DESTROYED' }>[] = []
  s.bus.on('DESTROYED', e => { deaths.push(e) })
  return { ...s, outcomes, wait, deaths }
}

/** Everything the feedback of a kill touches, on the sortie's own bus. */
function feedbackOn(s: Awaited<ReturnType<typeof depot>>) {
  const deps = {
    hud: { notifyKillScored: vi.fn(), notifyKill: vi.fn() },
    audio: { play: vi.fn() },
    stats: { onWeaponHit: vi.fn(), onMissileLaunch: vi.fn() },
    replay: { mark: vi.fn() },
    localShooterId: 'player',
    announceSplash: vi.fn(),
    killerName: (id: string) => id,
    localDisplayName: () => 'Hog 1',
    isMultiplayerLive: () => false,
    slots: createHudTrackSlots(),
  }
  createCombatFeedback(s.bus, deps as CombatFeedbackDeps)
  return deps
}

describe('Depot Ridge', () => {
  it('is won on its shelter and trucks, with the defences and friendlies standing', async () => {
    const s = await depot()
    expect([s.targets.length, s.threats.length, s.friends.length]).toEqual([4, 3, 2])
    s.impact()
    s.kill(...s.targets)
    await s.flySec(PASS_QUIET_SEC + 0.1)
    await s.wait(0)
    s.radio.end(s.reports()[0]!)
    await settle()
    await s.flySec(END_PAUSE_SEC + 0.1)
    await s.wait(0)
    expect(s.outcomes()).toEqual(['success'])
    expect(s.em.getGroundTargets()).toHaveLength(7)
  })

  it('is lost when a bomb destroys a friendly vehicle, with no credit or celebration', async () => {
    const s = await depot()
    const feedback = feedbackOn(s)
    const announced = vi.fn()
    s.em.onEnemyDestroyed = announced
    const friend = s.friends[0]!

    s.bomb('mk82', s.place(friend), 150)
    await s.flySec(7)
    s.radio.end(s.radio.calls.at(-1)!)
    await s.wait(2)

    expect(s.outcomes()).toEqual(['failure'])
    const lost = s.deaths.filter(e => e.targetId === friend.entityId)
    expect(lost).toHaveLength(1)
    expect(lost[0]).toMatchObject({ friendlyToLocal: true, killerId: 'player', weaponClass: 'BOMB' })
    expect([s.em.groundKillCount, s.em.playerGroundKillCount]).toEqual([0, 0])
    expect(announced).not.toHaveBeenCalled()
    expect(s.em.getGroundWrecks().map(w => w.entityId)).toContain(friend.entityId)
    expect(s.onComplete.mock.lastCall![0]).toMatchObject({ groundKills: 0 })

    expect(feedback.hud.notifyKill).toHaveBeenCalledWith('Hog 1', friend.spec.displayName, false, false)
    expect(feedback.hud.notifyKillScored).not.toHaveBeenCalled()
    expect(feedback.announceSplash).not.toHaveBeenCalled()
    expect(feedback.audio.play).not.toHaveBeenCalledWith('KILL_CONFIRMED')
    expect(feedback.replay.mark).not.toHaveBeenCalled()

    // The count so far is the terminal report: text, at once.
    expect(s.flight.casBda.history.at(-1)).toMatchObject({ final: true })
    expect(s.hud.showCaption).toHaveBeenCalledWith(
      'Axe 21: No effect. One shelter, three trucks remaining', 2, expect.any(Number))
  })

  it.each(['on the same tick as', 'a tick before', 'a tick after'])(
    'is lost when a friendly dies %s the last target', async when => {
      const s = await depot()
      const friend = s.friends[1]!
      s.impact()
      if (when === 'on the same tick as') s.kill(friend, ...s.targets)
      else {
        s.kill(...(when === 'a tick before' ? [friend] : s.targets))
        await s.fly(1)
        s.kill(...(when === 'a tick before' ? s.targets : [friend]))
      }
      await s.flySec(PASS_QUIET_SEC + 1)
      await s.wait(10)
      expect(s.outcomes()).toEqual(['failure'])
    })

  it('is lost when one bomb finishes the depot as another lands on a friendly', async () => {
    const s = await depot()
    s.kill(...s.trucks)
    s.shelter.applyDamage(s.shelter.state.hp - 1)
    await s.fly(1)
    s.bomb('mk82', s.place(s.shelter), 150)
    s.bomb('mk82', s.place(s.friends[0]!), 150)
    await s.flySec(7)
    await s.wait(10)
    expect(s.deaths.map(e => e.targetId)).toContain(s.shelter.entityId)
    expect(s.outcomes()).toEqual(['failure'])
  })

  it('is lost when the friendly dies while the winning report is still playing', async () => {
    const s = await depot()
    s.impact()
    s.kill(...s.targets)
    await s.flySec(PASS_QUIET_SEC + 0.1)
    await s.wait(0)
    expect(s.flight.casWon).toBe(true)
    s.kill(s.friends[0]!)
    await s.flySec(1)
    await s.wait(5)
    expect(s.outcomes()).toEqual(['failure'])
    expect(s.reports()[0]!.signal!.aborted).toBe(true)
  })

  it('cannot be turned into a win by leaving on the tick the friendly dies', async () => {
    const s = await depot()
    s.impact()
    s.kill(...s.targets)
    await s.flySec(1)
    s.kill(s.friends[0]!)
    s.flight.missionAbortRequested = true
    await s.fly(1)
    await s.wait(5)
    expect(s.outcomes()).toEqual(['failure'])
  })

  it('leaves a BLUE unit with no friendly role counted as before', () => {
    const scene = new Scene()
    const player = new PlayerAircraft(A10C, [], scene, true, false)
    const em = new EntityManager(scene, player)
    const events: CombatEvent[] = []
    em.combatEvents.on('DESTROYED', e => { events.push(e) })
    const truck = em.spawnGroundTarget(URAL, [1000, 0, 0])
    truck.team = 'BLUE'
    truck.applyDamage(1e9)
    em.update(1 / 60, player)
    expect(events).toEqual([expect.objectContaining({ friendlyToLocal: false })])
    expect(em.groundKillCount).toBe(1)
  })
})

describe('the fratricide verdict', () => {
  const state: MissionTickState = {
    elapsedSec: 1, enemyKills: 0, groundKills: 0, enemiesRemaining: 0, groundRemaining: 0,
    playerEjected: false, playerKilled: false,
  }
  const tracked = (scenario: ScenarioDescriptor) => new MissionTracker(scenario, { enemies: 0, groundTargets: 9 })
  const roster = DEPOT_RIDGE.cas!.tasks[0]!.roster
  const friend = roster.find(u => u.role === 'FRIENDLY')!.id
  const targets = DEPOT_RIDGE.cas!.tasks[0]!.targetIds

  it.each([
    ['before', [friend, ...targets]],
    ['after', [...targets, friend]],
  ])('beats the win when the friendly death arrives %s the targets', (_when, deaths) => {
    const tracker = tracked(DEPOT_RIDGE)
    for (const id of deaths) tracker.recordGroundDestroyed(id)
    expect(tracker.evaluate(state)).toMatchObject({ outcome: 'failure', phaseToStart: null })
    expect(tracker.friendlyLost).toBe(true)
  })

  it('still puts the pilot being lost first', () => {
    const tracker = tracked(DEPOT_RIDGE)
    tracker.recordGroundDestroyed(friend)
    expect(tracker.evaluate({ ...state, playerKilled: true }).outcome).toBe('killed')
  })

  it('protects the friendlies of an earlier task, and beats the next task starting', () => {
    const first = DEPOT_RIDGE_DEFINITION.tasks[0]!
    const second = { ...first, id: 'second', units: first.units.filter(u => u.role !== 'FRIENDLY'),
      brief: { ...first.brief, friendlyZoneM: undefined } }
    const mission = buildCasMission({ ...DEPOT_RIDGE_DEFINITION, tasks: [first, second] })
    const scenario: ScenarioDescriptor = {
      ...DEPOT_RIDGE, cas: mission, phases: mission.phases, objectives: mission.phases.flatMap(p => p.objectives),
    }
    const early = mission.tasks[0]!.roster.find(u => u.role === 'FRIENDLY')!.id

    const onSecond = tracked(scenario)
    onSecond.startPhase(1, { enemies: 0, groundTargets: 7 }, state)
    onSecond.recordGroundDestroyed(early)
    expect(onSecond.evaluate(state).outcome).toBe('failure')

    const between = tracked(scenario)
    for (const id of mission.tasks[0]!.targetIds) between.recordGroundDestroyed(id)
    expect(between.evaluate(state).outcome).toBeNull()
    between.recordGroundDestroyed(early)
    expect(between.evaluate({ ...state, elapsedSec: 60 })).toMatchObject({ outcome: 'failure', phaseToStart: null })
  })
})

// ── Depot Ridge: a friendly damaged ──────────────────────────────────────────

const CHECK_FIRE = 'Axe 21: Check fire, check fire, friendlies'

async function damaging() {
  const s = await depot()
  const warnings = () => s.radio.calls.filter(call => /check fire/i.test(call.text))
  /** A hit reported by a weapon; the unit's health is left to the caller. */
  const hit = (targetId: string, damage: number, shooterId = 'player') => s.bus.emit({
    kind: 'HIT', shooterId, weaponId: 'gau8', weaponClass: 'GUN', targetId, targetKind: 'GROUND',
    damage, impactNED: [0, 0, 0],
  })
  const [first, second] = [s.friends[0]!, s.friends[1]!]
  return { ...s, warnings, hit, first, second }
}

describe('a friendly vehicle damaged and still standing', () => {
  it('draws one check-fire of its own rank from a real bomb splash, and the mission goes on', async () => {
    const s = await damaging()
    // 47 m east of one truck is inside a Mk-82's 50 m, and out of the other's.
    const at = s.place(s.first)
    s.bomb('mk82', { north: at.north, east: at.east + 47 }, 150)
    await s.flySec(7)

    expect(s.first.state.hp).toBeGreaterThan(0)
    expect(s.first.state.hp).toBeLessThan(s.first.spec.hpMax)
    expect(s.second.state.hp).toBe(s.second.spec.hpMax)
    expect(s.warnings()).toEqual([expect.objectContaining(
      { speaker: 'jtac', text: CHECK_FIRE, clips: ['jtac.check_fire'], priority: 'checkfire' })])
    expect(s.flight.radioText).toBe(CHECK_FIRE)
    await s.wait(10)
    expect(s.outcomes()).toEqual([])
    expect(s.flight.casWon).toBe(false)
  })

  it('collapses every hit of a tick, and holds its peace while the call is on the air', async () => {
    const s = await damaging()
    for (const unit of [s.first, s.first, s.second]) s.hit(unit.entityId, 1)
    await s.fly(1)
    expect(s.warnings()).toHaveLength(1)

    s.hit(s.first.entityId, 1)
    await s.fly(30)
    expect(s.warnings()).toHaveLength(1)

    s.radio.end(s.warnings()[0]!)
    await settle()
    await s.fly(30)
    expect(s.warnings()).toHaveLength(1) // the earlier hits are spent
    s.hit(s.first.entityId, 1)
    await s.fly(1)
    expect(s.warnings()).toHaveLength(2)
  })

  it('killing a friendly is called check-fire and still fails the mission', async () => {
    const s = await damaging()
    s.hit(s.first.entityId, 5)
    s.kill(s.first)
    await s.fly(1)
    // The verdict is in, and the call stays on the air until the debrief takes the radio.
    expect(s.flight.completionScheduled).toBe(true)
    expect(s.warnings().map(call => [call.text, call.priority, call.signal!.aborted]))
      .toEqual([[CHECK_FIRE, 'checkfire', false]])
    s.radio.end(s.warnings()[0]!)
    await s.wait(2)
    expect(s.outcomes()).toEqual(['failure'])
  })

  it('keeps the warning on the air when a later hit kills it', async () => {
    const s = await damaging()
    s.hit(s.first.entityId, 5)
    await s.fly(1)
    s.hit(s.first.entityId, 5)
    s.kill(s.first)
    await s.fly(1)
    expect(s.flight.completionScheduled).toBe(true)
    expect(s.warnings().map(call => call.signal!.aborted)).toEqual([false])
    s.radio.end(s.warnings()[0]!)
    await s.wait(2)
    expect(s.outcomes()).toEqual(['failure'])
  })

  it('calls a bomb that destroys one, once', async () => {
    const s = await damaging()
    s.bomb('mk82', s.place(s.first), 150)
    await s.flySec(7)
    expect(s.first.state.destroyed).toBe(true)
    expect(s.warnings().map(call => [call.text, call.signal!.aborted])).toEqual([[CHECK_FIRE, false]])
    s.radio.end(s.warnings()[0]!)
    await s.wait(2)
    expect(s.outcomes()).toEqual(['failure'])
  })

  it('does not hold the failure debrief for ever for a warning that never ends', async () => {
    const s = await damaging()
    s.hit(s.first.entityId, 5)
    s.kill(s.first)
    await s.fly(1)
    await s.wait(4.5)
    expect(s.outcomes()).toEqual([])
    await s.wait(1)
    expect(s.outcomes()).toEqual(['failure'])
  })

  it.each<[string, (s: Awaited<ReturnType<typeof damaging>>) => unknown]>([
    ['a hit that does no damage', s => s.hit(s.first.entityId, 0)],
    ['another shooter', s => s.hit(s.first.entityId, 5, 'ai-1')],
    ['an enemy truck', s => s.hit(s.trucks[0]!.entityId, 5)],
    ['an air defence', s => s.hit(s.threats[0]!.entityId, 5)],
  ])('is not warned about for %s', async (_case, act) => {
    const s = await damaging()
    act(s)
    await s.flySec(7)
    expect(s.warnings()).toEqual([])
    expect(s.friends.map(u => u.state.hp)).toEqual(s.friends.map(u => u.spec.hpMax))
    await s.wait(5)
    expect(s.outcomes()).toEqual([])
  })

  it('calls a bomb inside the zone that touches nothing as a near miss, and goes on', async () => {
    const s = await damaging()
    const at = s.place(s.first)
    s.bomb('mk82', { north: at.north - 20, east: at.east + 70 }, 150)
    await s.flySec(7)
    expect(s.warnings().map(call => call.text)).toEqual(['Axe 21: Check fire! Friendlies east, seven hundred.'])
    expect(s.friends.map(u => u.state.hp)).toEqual(s.friends.map(u => u.spec.hpMax))
    await s.wait(5)
    expect(s.outcomes()).toEqual([])
  })

  it('leaves no warning on the air for a pilot lost on that tick', async () => {
    const s = await damaging()
    s.hit(s.first.entityId, 5)
    s.player.state.ejected = true
    await s.fly(1)
    // The loss is judged after the comms step, so the call is made and withdrawn.
    expect(s.warnings().filter(call => !call.signal!.aborted)).toEqual([])
  })

  it('tells a friendly from a neutral, and remembers it on the next task', async () => {
    const task = DEPOT_RIDGE_DEFINITION.tasks[0]!
    const neutral = { targetId: 'ural', role: 'NEUTRAL' as const, team: 'BLUE' as const, group: 'n',
      offsetM: { forward: 15000, right: -5000 } }
    const mission = buildCasMission({ ...DEPOT_RIDGE_DEFINITION, tasks: [
      { ...task, units: [...task.units, neutral] },
      { ...task, id: 'second', units: task.units.filter(u => u.role !== 'FRIENDLY'),
        brief: { ...task.brief, friendlyZoneM: undefined } },
    ] })
    const radio = fakeRadio()
    let now = 0
    const bus = new CombatEventBus(() => now)
    const bda = new CasBda({ bus, shooterId: 'player', radio, onText: () => {} })
    const roster = mission.tasks[0]!.roster
    const friend = roster.find(u => u.role === 'FRIENDLY')!
    const passerBy = roster.find(u => u.role === 'NEUTRAL' && u.group === 'n')!
    const live = [friend, passerBy].map(u => ({ entityId: u.id, state: { positionNED: u.positionNED, destroyed: false } }))
    const hurt = (targetId: string) => {
      bus.emit({ kind: 'HIT', shooterId: 'player', weaponId: 'gau8', weaponClass: 'GUN', targetId,
        targetKind: 'GROUND', damage: 3, impactNED: [0, 0, 0] })
      bda.update(now += 1, { outstanding: 0, live, wrecks: [] })
    }
    bda.startTask(mission.tasks[0]!)
    hurt(passerBy.id)
    expect(radio.calls).toEqual([])
    bda.startTask(mission.tasks[1]!)
    hurt(friend.id)
    expect(radio.calls.map(c => c.text)).toEqual([CHECK_FIRE])
    bda.dispose()
    expect(radio.calls[0]!.signal!.aborted).toBe(true)
  })
})

describe('check-fire on the game\'s radio', () => {
  const REPORT = 'Axe 21: No effect. One shelter, three trucks remaining'
  const damaged = (s: Awaited<ReturnType<typeof depotSortie>>) => s.bus.emit({
    kind: 'HIT', shooterId: 'player', weaponId: 'gau8', weaponClass: 'GUN',
    targetId: s.friends[0]!.entityId, targetKind: 'GROUND', damage: 1, impactNED: [0, 0, 0],
  })

  async function onRadio(options: { judged?: boolean } = {}) {
    const presented: RadioStart[] = []
    const r = bundledRadio(start => presented.push(start))
    const s = await depotSortie({ ...options, voice: r.voice })
    // The brief is not on trial, and would hold the channel.
    s.flight.briefing.stop()
    await pending()
    presented.length = 0
    const said = () => presented.map(start => start.text)
    /** Let the clips load and the next call go on the air. */
    const onAir = async () => { for (let i = 0; i < 10; i++) await pending() }
    /** Sim and audio clocks together. */
    const run = async (sec: number) => {
      for (let t = 0; t < sec; t += 0.25) {
        await s.flySec(0.25)
        await r.advance(0.25)
      }
    }
    return { ...s, ...r, presented, said, onAir, run }
  }

  it.each<[string, RadioRequest]>([
    ['an abort', { speaker: 'jtac', text: 'Axe 21: Abort, abort, abort. Off heading.', clips: [], priority: 'abort' }],
    ['an AWACS missile call', radioCalls.awacsIncomingMissile()],
  ])('starts at once over %s, which stays cut off', async (_case, request) => {
    const s = await onRadio()
    const first = s.voice.play(request)
    await s.onAir()
    expect(s.said()).toEqual([request.text])

    damaged(s)
    await s.fly(1)
    await s.onAir()

    expect(s.said().join(' | ')).toBe(`${request.text} | ${CHECK_FIRE}`)
    await expect(first).resolves.toBe('interrupted')
    // The hit's own damage report follows in time; the call it cut off does not.
    await s.run(10)
    expect(s.said().filter(line => line === request.text)).toHaveLength(1)
  })

  it('check-fire for a friendly destroyed is heard though the mission fails on that tick', async () => {
    const s = await onRadio({ judged: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    s.bomb('mk82', s.place(s.friends[0]!), 150)
    await s.run(7)
    await vi.advanceTimersByTimeAsync(5000)

    expect(s.said()).toEqual([CHECK_FIRE])
    expect(s.flight.radioText).toBe(CHECK_FIRE)
    // The count so far still reaches the pilot, as text.
    expect(s.hud.showCaption).toHaveBeenCalledWith(
      'Axe 21: No effect. One shelter, three trucks remaining', 2, expect.any(Number))
    expect(s.onComplete.mock.calls.map(call => (call[0] as FlightResult).outcome)).toEqual(['failure'])
  })

  it('the failure debrief waits for the check-fire to be heard to its end', async () => {
    const s = await onRadio({ judged: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    s.bomb('mk82', s.place(s.friends[0]!), 150)
    while (!s.flight.completionScheduled) { await s.fly(1); await s.onAir() }
    // Two seconds of a clip a little longer than that.
    await s.advance(2)
    await vi.advanceTimersByTimeAsync(2000)
    expect(s.said()).toEqual([CHECK_FIRE])
    expect(s.onComplete).not.toHaveBeenCalled()

    await s.advance(0.25)
    await vi.advanceTimersByTimeAsync(250)
    expect(s.onComplete).toHaveBeenCalledOnce()
  })

  it('a damage report cut off by check-fire is spoken again in full', async () => {
    const s = await onRadio()
    s.impact()
    await s.flySec(PASS_QUIET_SEC + 0.1)
    await s.onAir()
    await s.run(0.5)
    expect(s.said()).toEqual([REPORT])

    damaged(s)
    await s.fly(1)
    await s.onAir()
    expect(s.said()).toEqual([REPORT, CHECK_FIRE])

    // The report of the pass the hit opened comes after it.
    await s.run(3)
    expect(s.said()).toEqual([REPORT, CHECK_FIRE, REPORT])
    const [first, , again] = s.presented
    expect(again).toEqual(first)
  })

  it('a final report cut off by check-fire still holds the debrief', async () => {
    const s = await onRadio({ judged: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    s.impact()
    s.kill(...s.targets)
    await s.flySec(PASS_QUIET_SEC + 0.1)
    await s.onAir()
    await s.run(0.5)
    const [final] = s.said()
    expect(final).toContain('no targets remaining')

    damaged(s)
    await s.fly(1)
    await s.onAir()
    expect(s.said()).toEqual([final, CHECK_FIRE])
    // Longer than the report had left when it was cut off, with none of it heard again yet.
    await s.flySec(8)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.onComplete).not.toHaveBeenCalled()

    await s.run(20)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.said()).toEqual([final, CHECK_FIRE, final])
    expect(s.onComplete.mock.calls.map(call => (call[0] as FlightResult).outcome)).toEqual(['success'])
  })
})

describe('a friendly caught by enemy fire', () => {
  const hitBy = async (shooterId: string | null) => {
    const s = await depotSortie({ judged: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const friend = s.friends[0]!
    s.bus.emit({
      kind: 'HIT', shooterId: shooterId ?? s.threats[0]!.entityId, weaponId: 'x', weaponClass: 'MISSILE',
      targetId: friend.entityId, targetKind: 'GROUND', damage: 1, impactNED: [0, 0, 0],
    })
    s.kill(friend)
    await s.fly(2)
    await vi.advanceTimersByTimeAsync(5000)
    return s.onComplete.mock.calls.map(call => (call[0] as FlightResult).outcome)
  }

  it('does not fail the mission, while the pilot\'s own does', async () => {
    expect(await hitBy(null)).toEqual([])
    vi.useRealTimers()
    expect(await hitBy('player')).toEqual(['failure'])
  })
})
