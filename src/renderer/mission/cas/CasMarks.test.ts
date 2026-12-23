/**
 * The JTAC's red smoke on Open Field, from the inbound run to the two radio
 * calls. The first group flies it on the real session tick; the second drives
 * CasMarks alone, where the mark's landing point can be chosen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'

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

import { DT, fakeRadio, launchSortie, settle, stubBrowser, type Sortie } from '../../../test/casSession'
import { CasMarks, MARK_TRANSIT_SEC, MAX_MARK_OFFSET_M, type CasJet } from '../../battlefield/CasMarks'
import { resetWeather, setWeather } from '../../physics/WeatherState'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import { getTrailFields } from '../../scene/TrailSmoke'
import type { Vec3 } from '../../types/common'
import { casStartScenario } from '../../ui/CasBriefingScreen'
import { OPEN_FIELD } from '../scenarios'
import { bearingDeg, distanceM, type MapPoint } from './Brief'
import { AIR_BRIEF_DELAY_SEC } from './BriefSequencer'
import { OPEN_FIELD_CAS } from './CasCatalog'

const TASK = OPEN_FIELD_CAS.tasks[0]!
const { ip: IP, target: TARGET } = TASK.brief
/** The middle of the three vehicles, so the one nearest the briefed point. */
const AIM = TASK.roster[1]!
const INBOUND_DEG = bearingDeg(IP, TARGET)
const TRANSIT_TICKS = Math.round(MARK_TRANSIT_SEC / DT)
const ON_THE_WAY = 'Axe 21: Mark on the way'

const velocity = (headingDeg: number, speed = 150): Vec3 => {
  const rad = (headingDeg * Math.PI) / 180
  return [Math.cos(rad) * speed, Math.sin(rad) * speed, 0]
}

/** The correction a JTAC should give from a mark at `from`, worked out independently of CasCalls. */
function expectedOnTop(from: MapPoint, to: MapPoint): string {
  const names = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west']
  const words: Record<number, string> = { 50: 'fifty', 100: 'one hundred', 150: 'one hundred fifty' }
  const direction = names[Math.round(bearingDeg(from, to) / 45) % 8]!
  return `Axe 21: Mark on top. From mark, ${direction} ${words[Math.round(distanceM(from, to) / 50) * 50]}`
}

/** Red puffs laid in a scene, with their positions back in map terms. */
function watchSmoke(scene: THREE.Scene) {
  const spawn = vi.spyOn(getTrailFields(scene).smoke, 'spawn')
  return () => spawn.mock.calls.map(call => call[0])
    .filter(p => p.r > 0.5 && p.g < 0.3 && p.b < 0.3)
    .map(p => ({ ...p, north: -p.z, east: p.x }))
}

beforeEach(() => {
  stubBrowser()
  resetWeather()
})
afterEach(() => {
  vi.unstubAllGlobals()
  resetWeather()
})

// ── On the session tick ──────────────────────────────────────────────────────

const markCalls = (s: Sortie) => s.radio.calls.filter(call => call.text.includes('Mark on'))

/** Fly straight and level for `ticks`, on the heading the jet's velocity gives. */
async function fly(s: Sortie, ticks: number) {
  for (let i = 0; i < ticks; i++) {
    const [n, e, d] = s.player.state.positionNED
    const [vn, ve] = s.player.state.velocityNED
    s.player.state.positionNED = [n + vn * DT, e + ve * DT, d]
    s.flight.tick(DT)
  }
  await settle()
}

/** Let the brief run on until line `n` is on the air. */
async function hearBriefTo(s: Sortie, n: number) {
  for (let guard = 0; guard < 20 && !s.heard().some(text => text.includes(`Line ${n}.`)); guard++) {
    s.radio.finish()
    await settle()
  }
  expect(s.heard().some(text => text.includes(`Line ${n}.`))).toBe(true)
}

async function airSortie() {
  const s = await launchSortie(casStartScenario(OPEN_FIELD, 'air'))
  s.placeAt(IP.north, IP.east)
  return s
}

const turnTo = (s: Sortie, headingDeg: number) => { s.player.state.velocityNED = velocity(headingDeg) }

describe('the first inbound run of an Open Field sortie', () => {
  it('calls the mark, lands red smoke on the ground and gives the correction from it', async () => {
    setWeather({ surfaceWindFromDeg: 270, surfaceWindMS: 6, upperWindFromDeg: 270, upperWindMS: 6 })
    const s = await airSortie()
    turnTo(s, 90) // crossing: not heading in
    const red = watchSmoke(s.scene)
    await fly(s, AIR_BRIEF_DELAY_SEC / DT)
    await hearBriefTo(s, 9)
    s.radio.finish()
    expect(markCalls(s)).toEqual([])

    s.placeAt(IP.north, IP.east)
    turnTo(s, INBOUND_DEG)
    await fly(s, 1)
    expect(markCalls(s).map(call => [call.speaker, call.text, call.clips])).toEqual([
      ['jtac', ON_THE_WAY, ['jtac.mark_on_the_way']],
    ])
    s.radio.finish()

    await fly(s, TRANSIT_TICKS - 2)
    expect(markCalls(s)).toHaveLength(1)
    expect(red()).toEqual([])

    await fly(s, 120)
    const puffs = red()
    expect(puffs.length).toBeGreaterThan(5)
    const origin = { north: puffs[0]!.north, east: puffs[0]!.east }
    // Fixed in the world, on the ground, and drifting with the wind: air from the west moves east.
    for (const puff of puffs) {
      expect([puff.north, puff.east]).toEqual([origin.north, origin.east])
      expect(puff.y).toBeCloseTo(getTerrainHeightAtNED([origin.north, origin.east, 0]) + 1, 3)
      expect(puff.vx).toBeCloseTo(6, 3)
      expect(puff.vz).toBeCloseTo(0, 3)
    }
    const aim = s.em.getGroundTargets().find(u => u.entityId === AIM.id)!.state.positionNED
    const at = { north: aim[0], east: aim[1] }
    expect(distanceM(origin, at)).toBeLessThanOrEqual(MAX_MARK_OFFSET_M)

    expect(markCalls(s).map(call => call.text)).toEqual([ON_THE_WAY, expectedOnTop(origin, at)])
    expect(s.flight.practiceLines()).toContain(expectedOnTop(origin, at))

    s.radio.finish()
    await fly(s, 600)
    expect(markCalls(s)).toHaveLength(2)
  })

  it('keeps a run that began before Line 7 and marks once the line is out', async () => {
    const s = await airSortie()
    turnTo(s, INBOUND_DEG)
    await fly(s, AIR_BRIEF_DELAY_SEC / DT)
    await hearBriefTo(s, 6)
    await fly(s, 60)
    expect(markCalls(s)).toEqual([])

    turnTo(s, INBOUND_DEG + 180)
    await fly(s, 60)
    await hearBriefTo(s, 7)
    await fly(s, 1)
    expect(markCalls(s).map(call => call.text)).toEqual([ON_THE_WAY])
    await fly(s, 60)
    expect(markCalls(s)).toHaveLength(1)
  })

  it('lands the same mark every time the sortie is flown', async () => {
    const landing = async () => {
      const s = await airSortie()
      const red = watchSmoke(s.scene)
      turnTo(s, INBOUND_DEG)
      await fly(s, AIR_BRIEF_DELAY_SEC / DT)
      await hearBriefTo(s, 9)
      await fly(s, TRANSIT_TICKS + 30)
      return [red()[0]!.north, red()[0]!.east]
    }
    expect(await landing()).toEqual(await landing())
  })
})

// ── CasMarks on its own ──────────────────────────────────────────────────────

const southOfTarget = (aim: MapPoint): MapPoint => ({ north: aim.north - 100, east: aim.east })

function harness(options: { scatter?: (aim: MapPoint, seed: string) => MapPoint; task?: typeof TASK } = {}) {
  const scene = new THREE.Scene()
  const radio = fakeRadio()
  const red = watchSmoke(scene)
  const shown: string[] = []
  const marks = new CasMarks(options.task ?? TASK, {
    scene, radio, onText: start => shown.push(start.text), scatter: options.scatter,
  })
  const state = {
    line7: true,
    live: TASK.roster.map(unit => ({
      entityId: unit.id, state: { positionNED: [...unit.positionNED] as Vec3, destroyed: false },
    })),
  }
  /** A jet over a map point on a heading; at the IP heading in unless told otherwise. */
  const jet = (headingDeg = INBOUND_DEG, at: MapPoint = IP): CasJet => ({
    positionNED: [at.north, at.east, -1500], velocityNED: velocity(headingDeg), airborne: true,
  })
  const step = async (who: CasJet | null, seconds = DT) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      marks.update(DT, who, state.live, state.line7)
      marks.transmit()
    }
    await settle()
  }
  const heard = () => radio.calls.map(call => call.text)
  return { scene, marks, radio, red, shown, state, jet, step, heard }
}

describe('a mark with a known landing point', () => {
  it('reads "From mark, north one hundred" for smoke 100 m south of the target', async () => {
    const h = harness({ scatter: southOfTarget })
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(h.heard()).toEqual([ON_THE_WAY, 'Axe 21: Mark on top. From mark, north one hundred'])
    expect(h.radio.calls[1]!.clips).toEqual(['jtac.mark_on_top', 'jtac.from_mark', 'jtac.dir_north', 'jtac.m_100'])
    expect(h.shown).toEqual(h.heard())
  })

  it('does not look for a run until the jet has been to the IP', async () => {
    const h = harness()
    const away = { north: IP.north, east: IP.east + 6000 }
    await h.step(h.jet(bearingDeg(away, TARGET), away), 5)
    expect(h.heard()).toEqual([])
    await h.step(h.jet(90))
    expect(h.heard()).toEqual([])
    await h.step(h.jet(bearingDeg(away, TARGET), away))
    expect(h.heard()).toEqual([ON_THE_WAY])
  })

  it('marks nothing for a jet on the ground or a tasking with no smoke', async () => {
    const parked = harness()
    await parked.step({ ...parked.jet(), airborne: false }, 5)
    expect(parked.heard()).toEqual([])

    const gridOnly = harness({ task: { ...TASK, brief: { ...TASK.brief, mark: 'none' } } })
    await gridOnly.step(gridOnly.jet(), MARK_TRANSIT_SEC + 1)
    expect(gridOnly.heard()).toEqual([])
    expect(gridOnly.red()).toEqual([])
  })

  it('says and draws nothing with no target left to mark', async () => {
    for (const none of [null, [], undefined]) {
      const h = harness()
      h.state.live = none as never
      await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
      expect(h.heard()).toEqual([])
      expect(h.red()).toEqual([])
    }
    const dead = harness()
    for (const unit of dead.state.live) unit.state.destroyed = true
    await dead.step(dead.jet(), MARK_TRANSIT_SEC + 1)
    expect(dead.heard()).toEqual([])
  })
})
