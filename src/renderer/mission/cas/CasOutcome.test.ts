/**
 * How an Open Field sortie ends: the last damage report before the debrief,
 * the pilot's loss ahead of any queued success, and flying on afterwards. The
 * real tick, mission verdict, end scheduling and result building are run.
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

import { settle, stubBrowser } from '../../../test/casSession'
import { openFieldSortie } from '../../../test/casOpenField'
import type { FlightResult } from '../../types/mission'
import { END_PAUSE_SEC, PASS_QUIET_SEC, PLAYBACK_GRACE_SEC } from './CasBda'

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
