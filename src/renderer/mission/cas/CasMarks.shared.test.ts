/** The JTAC's mark in a session: asked for by the runs, given by the server. Solo rules: CasMarks.test.ts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { fakeRadio, DT, settle, stubBrowser } from '../../../test/casSession'
import type { CasMark } from '../../../shared/network/MultiplayerTypes'
import { CasMarks, JTAC_LASER_SOURCE, LASER_SEC, MARK_TRANSIT_SEC, SMOKE_SEC, type CasJet } from '../../battlefield/CasMarks'
import { Marks } from '../../battlefield/Marks'
import { getTrailFields } from '../../scene/TrailSmoke'
import type { Vec3 } from '../../types/common'
import { WP_MARK_SEC } from '../../weapons/RocketSystem'
import { bearingDeg } from './Brief'
import { OPEN_FIELD_CAS, TIMBER_EDGE_CAS, type CasTask } from './CasCatalog'

const SMOKE_TASK = OPEN_FIELD_CAS.tasks[0]!
const LASER_TASK = TIMBER_EDGE_CAS.tasks[0]!
const WP_TASK = TIMBER_EDGE_CAS.tasks[1]!
const ON_THE_WAY = 'Axe 21: Mark on the way'

beforeEach(() => stubBrowser())
afterEach(() => { vi.unstubAllGlobals() })

/** One pilot's marks; `team.mark` is what the server last said, and ages with the steps. */
function pilot(task: CasTask = SMOKE_TASK) {
  const scene = new THREE.Scene()
  const spawn = vi.spyOn(getTrailFields(scene).smoke, 'spawn')
  const radio = fakeRadio()
  const spots = new Marks()
  const team = { mark: null as CasMark | null }
  const asked: string[] = []
  const marks = new CasMarks(task, {
    scene, radio, onText: () => {}, marks: spots,
    team: { mark: () => team.mark, ask: aimId => asked.push(aimId) },
  })
  const live = task.roster.map(u => ({ entityId: u.id, state: { positionNED: [...u.positionNED] as Vec3, destroyed: false } }))
  const { ip, target } = task.brief
  const jet = (offDeg = 0): CasJet => {
    const rad = (bearingDeg(ip, target) + offDeg) * Math.PI / 180
    return { positionNED: [ip.north, ip.east, -1500], velocityNED: [Math.cos(rad) * 150, Math.sin(rad) * 150, 0], airborne: true }
  }
  const step = async (who: CasJet | null, seconds = DT, line7 = true) => {
    for (let i = Math.round(seconds / DT); i > 0; i--) {
      if (team.mark) team.mark = { ...team.mark, ageSec: team.mark.ageSec + DT }
      marks.update(DT, who, live, line7)
      marks.transmit()
    }
    await settle()
  }
  const puffs = () => spawn.mock.calls.map(([p]) => ({ north: -p.z, east: p.x }))
  const spot = () => spots['spots'].get(JTAC_LASER_SOURCE)
  const give = (seq: number, aimId = task.targetIds[0]!, ageSec = 0) => { team.mark = { seq, aimId, ageSec } }
  const kill = (id: string) => { live.find(u => u.entityId === id)!.state.destroyed = true }
  return { marks, team, asked, live, jet, step, puffs, spot, give, kill, heard: () => radio.calls.map(c => c.text) }
}
const [FIRST, SECOND] = SMOKE_TASK.targetIds as [string, string]

describe('asking', () => {
  it('a run asks for a mark, once a second until one is given, and makes none itself', async () => {
    const p = pilot()
    await p.step(p.jet(90), 1)
    expect(p.asked).toEqual([])
    await p.step(p.jet(), 2.5)
    expect(p.asked).toHaveLength(3)
    expect(new Set(p.asked).size).toBe(1)
    expect(SMOKE_TASK.targetIds).toContain(p.asked[0])
    expect([p.heard(), p.puffs()]).toEqual([[], []])
    p.give(1, p.asked[0])
    await p.step(p.jet(), MARK_TRANSIT_SEC + SMOKE_SEC + 5)
    expect(p.asked).toHaveLength(3)
  })

  it('waits for Line 7 and does not ask with nothing left to mark', async () => {
    const p = pilot()
    await p.step(p.jet(), 1, false)
    expect(p.asked).toEqual([])
    for (const id of SMOKE_TASK.targetIds) p.kill(id)
    await p.step(p.jet(), 1)
    expect(p.asked).toEqual([])
  })

  it('a run begun under a teammate\'s mark asks when that has faded', async () => {
    const p = pilot()
    p.give(1, FIRST, 30)
    await p.step(p.jet(90))
    await p.step(p.jet(), MARK_TRANSIT_SEC + SMOKE_SEC - 31)
    expect(p.asked).toEqual([])
    await p.step(p.jet(), 1.5)
    expect(p.asked).toHaveLength(1)
  })
})

describe('taking up the mark', () => {
  it('a mark is called and burns for a pilot who asked for none', async () => {
    const p = pilot()
    p.give(1)
    await p.step(p.jet(90), MARK_TRANSIT_SEC - 0.5)
    expect(p.heard()).toEqual([ON_THE_WAY])
    expect(p.puffs()).toEqual([])
    await p.step(p.jet(90), 1)
    expect(p.heard()).toHaveLength(2)
    expect(p.puffs().length).toBeGreaterThan(0)
    await p.step(p.jet(90), SMOKE_SEC)
    const burnt = p.puffs().length
    await p.step(p.jet(90), 2)
    expect(p.puffs()).toHaveLength(burnt)
    expect(p.heard()).toHaveLength(2)
  })

  it('the number and the target decide the point, whatever a game has seen before', async () => {
    const early = pilot()
    const late = pilot()
    early.give(1, SECOND)
    await early.step(early.jet(90), 10)
    const before = early.puffs().length
    late.live.shift() // his world has only the wreck
    for (const p of [early, late]) {
      p.give(2, FIRST, 10)
      await p.step(p.jet(90), 1)
    }
    expect(early.puffs()[before]).toEqual(late.puffs()[0])
    expect(early.puffs()[0]).not.toEqual(late.puffs()[0])
  })

  it('the same mark sent again neither moves nor starts afresh', async () => {
    const p = pilot()
    p.give(1, FIRST)
    await p.step(p.jet(90), 10)
    for (const lateSec of [0.2, -0.2, 0]) {
      p.give(1, FIRST, p.team.mark!.ageSec + lateSec)
      await p.step(p.jet(90), 1)
    }
    expect(p.heard()).toHaveLength(2)
    expect(new Set(p.puffs().map(at => `${at.north},${at.east}`)).size).toBe(1)
  })

  it('one already down burns for the rest of its time without a call', async () => {
    const p = pilot()
    p.give(1, FIRST, 34)
    await p.step(p.jet(90), 29)
    const nearly = p.puffs().length
    expect(nearly).toBeGreaterThan(200)
    await p.step(p.jet(90), 2)
    const burnt = p.puffs().length
    await p.step(p.jet(90), 2)
    expect(p.puffs()).toHaveLength(burnt)
    expect(p.heard()).toEqual([])
  })

  it('one that has burnt out is not shown', async () => {
    const p = pilot()
    p.give(1, FIRST, MARK_TRANSIT_SEC + SMOKE_SEC)
    await p.step(p.jet(90), 1)
    expect(p.puffs()).toEqual([])
    await p.step(p.jet())
    expect(p.asked).toHaveLength(1)
  })

  it('goes out on the team\'s clock in a game that ran slowly', async () => {
    const p = pilot()
    p.give(1, FIRST, 10)
    await p.step(p.jet(90), 1)
    p.give(1, FIRST, MARK_TRANSIT_SEC + SMOKE_SEC)
    const burnt = p.puffs().length
    await p.step(p.jet(90), 1)
    expect(p.puffs()).toHaveLength(burnt)
  })

  it('every kind lasts as long as the server counts', () => {
    expect([SMOKE_SEC, LASER_SEC, WP_MARK_SEC]).toEqual([60, 60, 60])
    expect(WP_TASK.brief.mark).toBe('white WP')
  })
})

describe('losing the mark', () => {
  it('never moves to another target by itself, and asks again for the run it was meant for', async () => {
    const p = pilot()
    await p.step(p.jet())
    p.give(1, p.asked[0])
    await p.step(p.jet(), 1)
    p.kill(p.asked[0]!)
    p.team.mark = null
    await p.step(p.jet())
    expect(p.asked).toHaveLength(2)
    expect(p.asked[1]).not.toBe(p.asked[0])
    await p.step(p.jet(), 0.5)
    expect(p.puffs()).toEqual([])
    p.give(2, p.asked[1])
    await p.step(p.jet(), MARK_TRANSIT_SEC + 1)
    expect(p.heard()).toHaveLength(3)
    expect(p.puffs().length).toBeGreaterThan(0)
  })

  it('asks for nothing when nobody is heading in', async () => {
    const p = pilot()
    p.give(1)
    await p.step(p.jet(90), 1)
    p.team.mark = null
    await p.step(p.jet(90), 3)
    expect(p.asked).toEqual([])
  })

  it('the laser follows what the server says, and comes back for a pilot who was out of his jet', async () => {
    const p = pilot(LASER_TASK)
    p.give(1)
    await p.step(p.jet(90), MARK_TRANSIT_SEC + 1)
    expect(p.spot()).toMatchObject({ code: LASER_TASK.brief.laserCode, positionNED: LASER_TASK.roster[0]!.positionNED })
    await p.step(null, 5)
    expect(p.spot()).toBeUndefined()
    await p.step(p.jet(90))
    expect(p.spot()).toBeDefined()
    expect(p.heard()).toHaveLength(2)
    p.team.mark = null
    await p.step(p.jet(90))
    expect(p.spot()).toBeUndefined()
  })
})
