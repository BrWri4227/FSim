/**
 * The Phase 8, 10 and 11 behaviour the JTAC callouts build on, run through the
 * real systems. The names are recorded in 12-01-SUMMARY.md, rows C1, C2, C4,
 * C5, C7 and C14.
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

import { attacker } from '../../../test/casAttack'
import { depotSortie } from '../../../test/casDepot'
import { openFieldSortie } from '../../../test/casOpenField'
import { stubBrowser } from '../../../test/casSession'
import { WEAPON_IDS } from '../../../shared/registry/ids'
import { RadioVoice, type RadioStart } from '../../audio/RadioVoice'
import type { CombatEvent } from '../../combat/CombatEvents'
import { A10C } from '../../data/aircraft/a10c'
import { buildPreset } from '../../data/hardpoints/presets'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import { OPEN_FIELD_CAS } from './CasCatalog'

const tankKiller = () => buildStationLoadout(A10C, buildPreset(A10C, 'TANK_KILLER')).stores

beforeEach(stubBrowser)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('C1: gun release and impact', () => {
  it('reports one GUN RELEASE per burst and a GUN IMPACT where rounds reach the ground', async () => {
    const s = await openFieldSortie()
    const events: CombatEvent[] = []
    s.bus.onAny(e => events.push(e))
    const gunReleases = () => events.flatMap(e => e.kind === 'RELEASE' && e.weaponClass === 'GUN' ? [e] : [])
    const gunImpacts = () => events.flatMap(e => e.kind === 'IMPACT' && e.weaponClass === 'GUN' ? [e] : [])

    await s.burst(s.clear)
    await s.flySec(3)
    expect(gunReleases()).toHaveLength(1)
    expect(gunReleases()[0]).toMatchObject({ shooterId: 'player', weaponId: 'gau8' })
    expect(gunReleases()[0]!.shooterState.positionNED).toHaveLength(3)
    expect(gunImpacts().length).toBeGreaterThan(0)
    for (const { impactNED } of gunImpacts()) {
      expect(-impactNED[2]).toBeCloseTo(getTerrainHeightAtNED(impactNED), 3)
    }

    await s.burst(s.clear)
    expect(gunReleases()).toHaveLength(2)
  })
})

describe('C2: ground roles and the roster', () => {
  it('keeps id, type, role, group and position after the units are gone', async () => {
    const s = await openFieldSortie()
    const { roster } = OPEN_FIELD_CAS.tasks[0]!
    expect(s.units.map(u => [u.entityId, u.spec.id, u.role, u.groupId]))
      .toEqual(roster.map(u => [u.id, u.targetId, u.role, u.group]))
    const before = JSON.stringify(roster)

    s.kill(...s.units)
    await s.fly(1)
    expect(s.em.getGroundTargets()).toHaveLength(0)
    expect(JSON.stringify(s.flight.scenario.cas.tasks[0].roster)).toBe(before)
  })
})

describe('C4: one report per pass', () => {
  it('closes a pass once', async () => {
    const s = await openFieldSortie()
    s.impact()
    await s.quiet()
    expect(s.flight.casBda.history).toEqual([expect.objectContaining({ number: 1, kind: 'pass', effect: 'none' })])
    await s.quiet()
    expect(s.flight.casBda.history).toHaveLength(1)
    expect(s.said()).toHaveLength(1)
  })
})

describe('C5: damaged and destroyed friendlies', () => {
  it('asks for one check-fire of its own rank, and loses the mission to a friendly death', async () => {
    const s = await depotSortie({ judged: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const friend = s.friends[0]!
    const at = s.place(friend)

    // 47 m east of one truck is inside a Mk-82's 50 m, and out of the other's.
    s.bomb('mk82', { north: at.north, east: at.east + 47 }, 150)
    await s.flySec(7)
    expect(friend.state.destroyed).toBe(false)
    expect(s.radio.calls.filter(call => /check fire/i.test(call.text))).toEqual([expect.objectContaining(
      { speaker: 'jtac', clips: ['jtac.check_fire'], priority: 'checkfire' })])

    s.kill(friend)
    await s.fly(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(s.flight.missionTracker.friendlyLost).toBe(true)
    expect(s.onComplete.mock.calls.map(call => call[0].outcome)).toEqual(['failure'])
  })
})

describe('C7: what the jet is locked on', () => {
  it('gives the pod and Maverick seeker lock ids, and keeps the pod id while masked', async () => {
    const s = await openFieldSortie({ stores: tankKiller() })
    const tank = s.tanks[0]!
    const pod = s.player.targetingPod
    s.aim.at = s.place(tank)
    pod.toggle()
    expect(pod.lockEntity(tank.entityId, s.units)).toBe(true)
    for (let i = 0; i < 10 && s.player.getSelectedWeaponName() !== 'AGM65D'; i++) s.player.cycleWeapon()
    await s.flySec(2)
    expect(pod.state).toMatchObject({ lockedEntityId: tank.entityId, masked: false })
    expect(s.player.getMaverickSeeker()).toMatchObject(
      { weaponId: 'agm65d', source: 'POD', refusal: null, target: { entityId: tank.entityId } })

    // Over the far side of the tank, still heading away from it.
    s.aim.at = { north: s.place(tank).north + 3000, east: s.place(tank).east }
    await s.flySec(2)
    expect(pod.state).toMatchObject({ lockedEntityId: tank.entityId, masked: true })
    expect(s.player.getMaverickSeeker()).toMatchObject({ target: null })
  })

  it('has registry ids for the Phase 10 stores it carries', async () => {
    expect(WEAPON_IDS).toEqual(expect.arrayContaining(
      ['agm65d', 'agm65h', 'agm65e', 'gbu12', 'gbu38', 'cbu87', 'hydra70_he', 'hydra70_wp']))
    const s = await openFieldSortie({ stores: tankKiller() })
    const a = attacker(s)
    expect([a.left('agm65d'), a.left('agm65h')]).toEqual([3, 3])
  })
})

describe('C14: radio outcomes', () => {
  /** Web Audio reduced to a clock and sources that end when the test says. */
  function voice() {
    const sources: { onended: (() => void) | null }[] = []
    const context = {
      currentTime: 0, sampleRate: 24000, state: 'running',
      createBuffer: (_: number, frames: number, rate: number) => ({ duration: frames / rate }),
      createBufferSource: () => {
        const source = { buffer: null, onended: null, connect() {}, disconnect() {}, start() {}, stop() {} }
        sources.push(source)
        return source
      },
      addEventListener() {}, removeEventListener() {},
    }
    const shown: RadioStart[] = []
    const radio = new RadioVoice({
      context: context as unknown as AudioContext, destination: {} as AudioNode,
      present: start => shown.push(start), loadClip: async () => null,
    })
    return { radio, shown, end: () => sources.at(-1)!.onended!() }
  }
  const loaded = () => new Promise<void>(done => setTimeout(done, 0))

  it('falls back to text, reports interruption and cancellation, and says when it is idle', async () => {
    const { radio, shown, end } = voice()
    const routine = radio.play({ speaker: 'jtac', text: 'routine', clips: ['jtac.check_fire'] })
    await loaded()
    expect(shown).toEqual([expect.objectContaining({ text: 'routine', audible: false })])

    let idle = false
    void radio.whenIdle().then(() => { idle = true })
    const urgent = radio.play({ speaker: 'jtac', text: 'urgent', clips: [], priority: 'urgent' })
    await expect(routine).resolves.toBe('interrupted')
    await loaded()
    expect(idle).toBe(false)
    end()
    await expect(urgent).resolves.toBe('unavailable')
    await loaded()
    expect(idle).toBe(true)

    const withdrawn = new AbortController()
    const last = radio.play({ speaker: 'jtac', text: 'last', clips: [], signal: withdrawn.signal })
    withdrawn.abort()
    await expect(last).resolves.toBe('cancelled')
  })
})
