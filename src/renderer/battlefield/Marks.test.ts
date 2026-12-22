/**
 * The laser code from the 9-line to the pod and its page (D-10), driven through
 * the real session methods that start, replay and end a tasking. Built with the
 * prototype harness of FlightSession.test: no WebGL, only stubs for the members
 * these paths touch.
 */
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'

// The card is covered by BriefKneeboard.test.ts.
vi.mock('../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    dispose = vi.fn()
  },
}))

import { FlightSession } from '../FlightSession'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { A10C } from '../data/aircraft/a10c'
import { stationStore } from '../data/weapons/stationLoadout'
import { drawFLIRPage } from '../cockpit/MFDPages/FLIRPage'
import { neutralControls } from '../input/neutralControls'
import { DEV_TASKING, type CasBrief } from '../mission/cas/Brief'
import { CAS_BRIEF_DEV, FREE_FLIGHT } from '../mission/scenarios'
import type { ScenarioDescriptor } from '../types/mission'
import { Marks, stepLaserCode, type LaserDigit, type LaserQuery } from './Marks'

/** A tasking with a code that is neither the default nor the shipped one. */
const OTHER: CasBrief = { ...DEV_TASKING, laserCode: 1234 }
const tasked = (brief: CasBrief): ScenarioDescriptor => ({ ...CAS_BRIEF_DEV, brief })

/** A 2D context that accepts any drawing and keeps each text with its colour. */
function recorder() {
  const texts: { text: string; fill: string; x: number; y: number }[] = []
  let fillStyle = ''
  const ctx = new Proxy({}, {
    get: (_t, key) => {
      if (key === 'fillText') return (text: string, x: number, y: number) => { texts.push({ text, x, y, fill: fillStyle }) }
      if (key === 'measureText') return (text: string) => ({ width: text.length * 6 })
      if (key === 'fillStyle') return fillStyle
      return () => {}
    },
    set: (_t, key, value) => {
      if (key === 'fillStyle') fillStyle = String(value)
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, texts }
}

/** What the pod page reads, as drawn for this player. */
function page(player: PlayerAircraft) {
  const r = recorder()
  drawFLIRPage(r.ctx, 256, 242, player.targetingPod.state, player.state.positionNED, [], player.state.attitudeQuat)
  return r.texts
}
const words = (player: PlayerAircraft): string[] => page(player).map(t => t.text)

function session(scenario: ScenarioDescriptor = CAS_BRIEF_DEV) {
  const player = new PlayerAircraft(A10C, [stationStore(A10C, 'W2', 'targeting_pod').store!], new THREE.Scene(), true, false)
  player.targetingPod.toggle()
  const flight = Object.assign(Object.create(FlightSession.prototype), {
    scenario,
    disposed: false,
    player,
    // A radio that never finishes its first line: the brief stays on the air.
    radioVoice: { play: vi.fn(() => new Promise(() => {})), whenIdle: vi.fn(async () => {}) },
    briefing: null, taskingNav: null, taskingPoints: [], kneeboard: null, practiceClockSec: 0,
    nav: { route: [] },
    desk: { setTasking: vi.fn() },
    hud: { setSteerpoint: vi.fn(), setPracticeLines: vi.fn(), render: vi.fn() },
    sceneManager: { camera: {} },
    cameraManager: { getMode: () => 'COCKPIT' },
  })
  const frames = (n = 3): void => {
    for (let i = 0; i < n; i++) player.update(1 / 60, neutralControls(), [])
  }
  return { flight, player, pod: player.targetingPod, frames }
}

describe('the laser code from the 9-line (D-10)', () => {
  it('loads the briefed code into the pod and onto its page', () => {
    const { flight, player, pod } = session(tasked(OTHER))
    flight['startBriefing']()
    expect(pod.state.laserCode).toBe(1234)
    expect(words(player)).toContain('LSR 1234')
  })

  it('briefs a code of its own on the development tasking', () => {
    const { flight, pod } = session()
    flight['startBriefing']()
    expect(pod.state.laserCode).toBe(1511)
  })

  it('leaves an edited code alone through frames and a say again', () => {
    const { flight, pod, frames } = session(tasked(OTHER))
    flight['startBriefing']()
    pod.state.laserCode = 1222
    frames()
    flight['briefing'].sayAgain()
    frames()
    expect(pod.state.laserCode).toBe(1222)
  })

  it('loads the new code when the tasking changes, dropping the edit', () => {
    const { flight, pod } = session(tasked(OTHER))
    flight['startBriefing']()
    pod.state.laserCode = 1222
    flight['scenario'] = tasked({ ...DEV_TASKING, id: 'next', laserCode: 1777 })
    flight['startBriefing']()
    expect(pod.state.laserCode).toBe(1777)
  })

  it('goes back to the default code when the tasking ends', () => {
    const { flight, player, pod } = session(tasked(OTHER))
    flight['startBriefing']()
    flight['endTasking']()
    expect(pod.state.laserCode).toBe(1688)
    expect(words(player)).toContain('LSR 1688')
  })

  it('carries the default code with no tasking at all', () => {
    const { flight, pod } = session(FREE_FLIGHT)
    flight['startBriefing']()
    expect(pod.state.laserCode).toBe(1688)
  })
})

describe('coded laser spots (D-10, D-11)', () => {
  /** 1000 m up at the origin, looking straight down, 5 degrees of half angle. */
  const look = { code: 1688, positionNED: [0, 0, -1000], axisNED: [0, 0, 1], halfFovDeg: 5, maxRangeM: 3000 } as const
  const q = (over: Partial<LaserQuery> = {}): LaserQuery =>
    ({ ...look, positionNED: [...look.positionNED], axisNED: [...look.axisNED], ...over })
  const at = (n: number, e = 0, code = 1688) => ({ code, positionNED: [n, e, 0] as [number, number, number] })

  it('matches only its code, inside the cone and in range, nearest the axis first', () => {
    const marks = new Marks()
    marks.set('jtac:a', at(60))
    marks.set('jtac:b', at(0, 20))
    marks.set('jtac:other', at(0, 0, 1111))
    expect(marks.visibleLaser(q())?.sourceId).toBe('jtac:b')
    expect(marks.visibleLaser(q({ code: 1222 }))).toBeNull()
    expect(marks.visibleLaser(q({ halfFovDeg: 0.5 }))).toBeNull()
    expect(marks.visibleLaser(q({ maxRangeM: 500 }))).toBeNull()
    expect(marks.visibleLaser(q({ axisNED: [1, 0, 0] }))).toBeNull()
  })

  it('reports another code only for a spot actually in view', () => {
    const marks = new Marks()
    marks.set('jtac:a', at(0))
    expect(marks.hasOtherCode(q())).toBe(false)
    expect(marks.hasOtherCode(q({ code: 1111 }))).toBe(true)
    expect(marks.hasOtherCode(q({ code: 1111, halfFovDeg: 5, axisNED: [1, 0, 0] }))).toBe(false)
  })

  it('leaves out an ignored source and whatever the caller cannot see', () => {
    const marks = new Marks()
    marks.set('pod', at(0))
    marks.set('jtac:a', at(30, 0, 1111))
    expect(marks.visibleLaser(q({ ignoreSourceId: 'pod' }))).toBeNull()
    expect(marks.hasOtherCode(q({ sees: () => false }))).toBe(false)
    expect(marks.hasOtherCode(q({ sees: () => true }))).toBe(true)
  })

  it('moves, withdraws and clears spots by source, keeping its own copy', () => {
    const marks = new Marks()
    const spot = at(0)
    marks.set('jtac:a', spot)
    spot.positionNED[0] = 2000
    expect(marks.visibleLaser(q())?.positionNED).toEqual([0, 0, 0])
    marks.set('jtac:a', at(10))
    expect(marks.visibleLaser(q())?.positionNED).toEqual([10, 0, 0])
    marks.set('jtac:b', at(20))
    marks.set('jtac:a', null)
    expect(marks.visibleLaser(q())?.sourceId).toBe('jtac:b')
    marks.clear()
    expect(marks.visibleLaser(q())).toBeNull()
  })

  it('steps the second digit 1 to 7 and the last two 1 to 8, never the first', () => {
    expect(stepLaserCode(1688, 2)).toBe(1788)
    expect(stepLaserCode(1788, 2)).toBe(1188)
    expect(stepLaserCode(1688, 3)).toBe(1618)
    expect(stepLaserCode(1688, 4)).toBe(1681)
    let code = 1111
    for (let i = 0; i < 200; i++) {
      code = stepLaserCode(code, (2 + i % 3) as LaserDigit)
      expect(String(code)).toMatch(/^1[1-7][1-8][1-8]$/)
    }
  })

  it('switches the laser off when the tasking changes', () => {
    const { flight, pod } = session(tasked(OTHER))
    flight['startBriefing']()
    pod.toggleLaser()
    expect(pod.state.laserOn).toBe(true)
    flight['endTasking']()
    expect(pod.state.laserOn).toBe(false)
  })
})
