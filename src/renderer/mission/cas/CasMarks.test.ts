/**
 * The JTAC's mark, from the inbound run to the two radio calls: red smoke on
 * Open Field, a coded laser and white phosphorus on Timber Edge. Some groups fly
 * it on the real session tick; others drive CasMarks alone, where the mark's
 * landing point can be chosen.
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
import {
  CasMarks, INGRESS_ENTER_DEG, INGRESS_RESET_DEG, JTAC_LASER_SOURCE, LASER_SEC, MARK_TRANSIT_SEC,
  MAX_MARK_OFFSET_M, SMOKE_SEC, type CasJet,
} from '../../battlefield/CasMarks'
import { casSortie } from '../../../test/casOpenField'
import { buildPreset } from '../../data/hardpoints/presets'
import { resetWeather, setWeather } from '../../physics/WeatherState'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import { getTrailFields } from '../../scene/TrailSmoke'
import type { Vec3 } from '../../types/common'
import { casStartScenario, recommendedLoadout, type CasStart } from '../../ui/CasBriefingScreen'
import { DEFAULT_LASER_CODE, Marks } from '../../battlefield/Marks'
import { DEPOT_RIDGE, OPEN_FIELD, getScenarioById } from '../scenarios'
import { A10C } from '../../data/aircraft/a10c'
import { buildStationLoadout } from '../../data/weapons/stationLoadout'
import { releaseAirToGround } from '../../weapons/AirToGroundRelease'
import { WP_MARK_SEC } from '../../weapons/RocketSystem'
import { Navigator } from '../Excursion'
import { bearingDeg, distanceM, type MapPoint } from './Brief'
import { AIR_BRIEF_DELAY_SEC } from './BriefSequencer'
import { OPEN_FIELD_CAS, TIMBER_EDGE_CAS } from './CasCatalog'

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

type Puff = { r: number; g: number; b: number }
const RED = (p: Puff) => p.r > 0.5 && p.g < 0.3 && p.b < 0.3
const WHITE = (p: Puff) => p.r > 0.8 && p.g > 0.8 && p.b > 0.8

/** Puffs of one colour laid in a scene, with their positions back in map terms. */
function watchSmoke(scene: THREE.Scene, colour = RED) {
  const spawn = vi.spyOn(getTrailFields(scene).smoke, 'spawn')
  return () => spawn.mock.calls.map(call => call[0])
    .filter(colour)
    .map(p => ({ ...p, north: -p.z, east: p.x }))
}

beforeEach(() => {
  stubBrowser()
  resetWeather()
})
afterEach(() => {
  vi.useRealTimers()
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

function harness(options: {
  scatter?: (aim: MapPoint, seed: string) => MapPoint; task?: typeof TASK; inFlight?: boolean
} = {}) {
  const scene = new THREE.Scene()
  const radio = fakeRadio()
  const red = watchSmoke(scene)
  const white = watchSmoke(scene, WHITE)
  const shown: string[] = []
  const marks = new CasMarks(options.task ?? TASK, {
    scene, radio, onText: start => shown.push(start.text), scatter: options.scatter, inFlight: options.inFlight,
  })
  const state = {
    line7: true,
    live: (options.task ?? TASK).roster.map(unit => ({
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
  return { scene, marks, radio, red, white, shown, state, jet, step, heard }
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

// ── Repeat runs ──────────────────────────────────────────────────────────────

/** Long enough for a mark just asked for to land and burn out. */
const BURN_OUT_SEC = MARK_TRANSIT_SEC + SMOKE_SEC + 1
const HEAD_IN = INBOUND_DEG
const HEAD_AWAY = INBOUND_DEG + 180

type Harness = ReturnType<typeof harness>
const onTheWay = (h: Harness) => h.heard().filter(text => text === ON_THE_WAY).length

describe('a renewed ingress after the smoke has faded', () => {
  it('restores the mark on the next run of an Open Field sortie', async () => {
    const s = await airSortie()
    const red = watchSmoke(s.scene)
    turnTo(s, HEAD_IN)
    await fly(s, AIR_BRIEF_DELAY_SEC / DT)
    await hearBriefTo(s, 9)
    await fly(s, TRANSIT_TICKS + 1)
    expect(markCalls(s)).toHaveLength(2)

    turnTo(s, HEAD_AWAY)
    await fly(s, BURN_OUT_SEC / DT)
    const laid = red().length
    await fly(s, 120)
    expect(red()).toHaveLength(laid) // burnt out, and nothing while flying away
    expect(markCalls(s)).toHaveLength(2)

    turnTo(s, bearingDeg({ north: s.player.state.positionNED[0], east: s.player.state.positionNED[1] }, TARGET))
    await fly(s, TRANSIT_TICKS + 60)
    expect(markCalls(s)).toHaveLength(4)
    expect(markCalls(s)[2]!.text).toBe(ON_THE_WAY)
    expect(red().length).toBeGreaterThan(laid)
  })

  it('lays smoke for sixty sim seconds and no longer', async () => {
    const h = harness()
    await h.step(h.jet(), MARK_TRANSIT_SEC + SMOKE_SEC - 2)
    const before = h.red().length
    await h.step(h.jet(), 1)
    expect(h.red().length).toBeGreaterThan(before)
    await h.step(h.jet(), 2)
    const after = h.red().length
    await h.step(h.jet(), 10)
    expect(h.red()).toHaveLength(after)
    expect(onTheWay(h)).toBe(1) // one long run asks once
  })

  it('counts exactly thirty degrees off as heading in, and no more', async () => {
    const wide = harness()
    await wide.step(wide.jet(HEAD_IN + INGRESS_ENTER_DEG + 0.5), 1)
    await wide.step(wide.jet(HEAD_IN - INGRESS_ENTER_DEG - 0.5), 1)
    expect(wide.heard()).toEqual([])
    await wide.step(wide.jet(HEAD_IN - INGRESS_ENTER_DEG))
    expect(wide.heard()).toEqual([ON_THE_WAY])
  })

  it.each([
    ['inside fifty degrees is still the same run', INGRESS_RESET_DEG - 0.5, 1],
    ['past fifty degrees ends the run', INGRESS_RESET_DEG + 0.5, 2],
  ])('%s', async (_case, offDeg, marks) => {
    const h = harness()
    await h.step(h.jet(), BURN_OUT_SEC)
    await h.step(h.jet(HEAD_IN + offDeg), 1)
    await h.step(h.jet(), 1)
    expect(onTheWay(h)).toBe(marks)
  })

  it('does not repeat itself on samples either side of a threshold', async () => {
    const h = harness()
    for (let i = 0; i < 120; i++) {
      await h.step(h.jet(HEAD_IN + INGRESS_ENTER_DEG + (i % 2 ? 0.1 : -0.1)))
    }
    expect(onTheWay(h)).toBe(1)
  })

  it('marks again on a run during which the old smoke fades', async () => {
    const h = harness()
    await h.step(h.jet(), MARK_TRANSIT_SEC + SMOKE_SEC - 10)
    await h.step(h.jet(HEAD_AWAY), 1)
    await h.step(h.jet(), 5)
    expect(onTheWay(h)).toBe(1) // the old smoke is still up
    await h.step(h.jet(), 10)
    expect(onTheWay(h)).toBe(2)
  })

  it('waits for a new run when the smoke fades on the way out', async () => {
    const h = harness()
    await h.step(h.jet(), MARK_TRANSIT_SEC + SMOKE_SEC - 10)
    await h.step(h.jet(HEAD_AWAY), 1)
    await h.step(h.jet(), 2)
    await h.step(h.jet(HEAD_AWAY), 20)
    expect(onTheWay(h)).toBe(1)
    await h.step(h.jet())
    expect(onTheWay(h)).toBe(2)
  })

  it('takes a new run without going back to the IP', async () => {
    const h = harness()
    await h.step(h.jet(), BURN_OUT_SEC)
    const far = { north: TARGET.north + 6000, east: TARGET.east + 3000 }
    await h.step(h.jet(bearingDeg(far, TARGET) + 180, far), 1)
    await h.step(h.jet(bearingDeg(far, TARGET), far))
    expect(onTheWay(h)).toBe(2)
  })

  it('has no bearing over the target itself, so neither starts nor ends a run', async () => {
    const h = harness()
    await h.step(h.jet(0, TARGET), 1)
    expect(h.heard()).toEqual([])
    await h.step(h.jet(), BURN_OUT_SEC)
    await h.step(h.jet(0, TARGET), 1)
    await h.step(h.jet(), 1)
    expect(onTheWay(h)).toBe(1)
  })
})

describe('time the sim is not running', () => {
  it('neither flies the round, lays smoke nor ages it', async () => {
    const h = harness()
    await h.step(h.jet())
    for (let i = 0; i < 1000; i++) h.marks.update(0, h.jet(), h.state.live, true)
    h.marks.transmit()
    expect(h.heard()).toEqual([ON_THE_WAY])
    expect(h.red()).toEqual([])
  })

  it('gives newly laid puffs the new wind from the same spot', async () => {
    setWeather({ surfaceWindFromDeg: 270, surfaceWindMS: 6, upperWindFromDeg: 270, upperWindMS: 6 })
    const h = harness()
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    const old = h.red().length
    setWeather({ surfaceWindFromDeg: 0, surfaceWindMS: 4, upperWindFromDeg: 0, upperWindMS: 4 })
    await h.step(h.jet(), 1)
    const fresh = h.red().slice(old)
    expect(fresh.length).toBeGreaterThan(0)
    for (const puff of fresh) {
      expect(puff.vx).toBeCloseTo(0, 3)
      expect(puff.vz).toBeCloseTo(4, 3) // from the north blows south, which is +z
      expect([puff.x, puff.z]).toEqual([h.red()[0]!.x, h.red()[0]!.z])
    }
  })
})

describe('a mark that is no longer wanted', () => {
  it('is withdrawn whole when disposed: no smoke, no call, nothing left to say', async () => {
    const h = harness()
    await h.step(h.jet())
    h.marks.dispose()
    expect(h.radio.calls[0]!.signal!.aborted).toBe(true)
    await h.step(h.jet(), BURN_OUT_SEC)
    await h.step(h.jet(HEAD_AWAY), 1)
    await h.step(h.jet(), 1)
    expect(h.heard()).toEqual([ON_THE_WAY])
    expect(h.red()).toEqual([])
  })

  it('takes its queued call off the radio once nobody is there to hear it', async () => {
    const h = harness()
    await h.step(h.jet())
    await h.step(null)
    expect(h.radio.calls[0]!.signal!.aborted).toBe(true)
    await h.step(null, MARK_TRANSIT_SEC + 1)
    expect(h.heard()).toEqual([ON_THE_WAY])
  })

  it.each([
    ['the tasking ends', (s: Sortie) => s.flight.endTasking()],
    ['the session is disposed', (s: Sortie) => s.flight.dispose()],
  ])('stops when %s, and a new sortie starts clean', async (_case, end) => {
    const first = await airSortie()
    const red = watchSmoke(first.scene)
    turnTo(first, HEAD_IN)
    await fly(first, AIR_BRIEF_DELAY_SEC / DT)
    await hearBriefTo(first, 9)
    await fly(first, 1)
    end(first)
    expect(markCalls(first)[0]!.signal!.aborted).toBe(true)
    await fly(first, TRANSIT_TICKS * 2)
    expect(markCalls(first)).toHaveLength(1)
    expect(red()).toEqual([])

    const second = await airSortie()
    turnTo(second, HEAD_IN)
    await fly(second, AIR_BRIEF_DELAY_SEC / DT)
    expect(markCalls(second)).toEqual([])
  })

  it('repeats a call an urgent one cut off, unless a later call has replaced it', async () => {
    const h = harness({ scatter: southOfTarget })
    await h.step(h.jet())
    h.radio.finish('interrupted')
    await settle()
    expect(h.heard()).toEqual([ON_THE_WAY, ON_THE_WAY])
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    const onTop = 'Axe 21: Mark on top. From mark, north one hundred'
    h.radio.finish('interrupted') // the repeat of "on the way", now stale
    await settle()
    expect(h.heard()).toEqual([ON_THE_WAY, ON_THE_WAY, onTop])
    h.radio.finish('interrupted')
    await settle()
    expect(h.heard()).toEqual([ON_THE_WAY, ON_THE_WAY, onTop, onTop])
  })
})

// ── Which unit, and where ────────────────────────────────────────────────────

describe('the unit the smoke is aimed at', () => {
  const place = (h: Harness, index: number, north: number, east: number) => {
    h.state.live[index]!.state.positionNED = [TARGET.north + north, TARGET.east + east, 0]
  }
  const aimed = (scatter: ReturnType<typeof vi.fn>, call = 0) => (scatter.mock.calls[call]![0] as { id: string }).id

  it('is the first in the roster of two equally near, however the units are listed', async () => {
    for (const reversed of [false, true]) {
      const scatter = vi.fn(southOfTarget)
      const h = harness({ scatter })
      place(h, 0, 0, 50)
      place(h, 1, 300, 0)
      place(h, 2, 0, -50)
      if (reversed) h.state.live.reverse()
      await h.step(h.jet())
      expect(aimed(scatter)).toBe(TASK.roster[0]!.id)
    }
  })

  it('is the last target left when it is alone', async () => {
    const scatter = vi.fn(southOfTarget)
    const h = harness({ scatter })
    h.state.live[0]!.state.destroyed = true
    h.state.live[1]!.state.destroyed = true
    await h.step(h.jet())
    expect(aimed(scatter)).toBe(TASK.roster[2]!.id)
  })

  it('is replaced if it dies before the smoke lands', async () => {
    const h = harness({ scatter: southOfTarget })
    place(h, 2, 0, 80)
    await h.step(h.jet())
    h.state.live[1]!.state.destroyed = true
    place(h, 0, 500, 0)
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    // The nearest survivor is 80 m east: the same spot is in reach and is called from.
    const from = southOfTarget({ north: AIM.positionNED[0], east: AIM.positionNED[1] })
    const to = { north: TARGET.north, east: TARGET.east + 80 }
    expect(h.heard()[1]).toBe(expectedOnTop(from, to))
  })

  it('sends the round at the new unit when the old spot is out of its reach', async () => {
    const h = harness({ scatter: southOfTarget })
    place(h, 0, 1000, 0)
    place(h, 2, 0, 900)
    await h.step(h.jet())
    h.state.live[1]!.state.destroyed = true
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(h.heard()[1]).toBe('Axe 21: Mark on top. From mark, north one hundred')
    expect(h.red()[0]!.east).toBeCloseTo(TARGET.east + 900, 3)
  })

  it('leaves no smoke and no call when every target dies before it lands', async () => {
    const h = harness()
    await h.step(h.jet())
    for (const unit of h.state.live) unit.state.destroyed = true
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(h.heard()).toEqual([ON_THE_WAY])
    expect(h.red()).toEqual([])
  })

  it('is a survivor once the first smoke has faded', async () => {
    const scatter = vi.fn(southOfTarget)
    const h = harness({ scatter })
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    h.state.live[1]!.state.destroyed = true
    await h.step(h.jet(), SMOKE_SEC)
    await h.step(h.jet(HEAD_AWAY), 1)
    await h.step(h.jet())
    expect(scatter).toHaveBeenCalledTimes(2)
    expect(aimed(scatter, 1)).not.toBe(AIM.id)
  })
})

describe('the correction from where the smoke landed', () => {
  const at = (north: number, east: number) => (aim: MapPoint) => ({ north: aim.north + north, east: aim.east + east })
  const onTop = async (scatter: (aim: MapPoint) => MapPoint) => {
    const h = harness({ scatter })
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    return h
  }

  it.each([
    [-60, -80, 'north east one hundred'],
    [60, -80, 'south east one hundred'],
    [80, 60, 'south west one hundred'],
    [-30, 45, 'north west fifty'],
  ])('points from the mark to the target (mark %d north, %d east of it)', async (north, east, words) => {
    const h = await onTop(at(north, east))
    expect(h.heard()[1]).toBe(`Axe 21: Mark on top. From mark, ${words}`)
  })

  it('reaches out to exactly 150 m', async () => {
    const h = await onTop(at(-MAX_MARK_OFFSET_M, 0))
    expect(h.heard()[1]).toBe('Axe 21: Mark on top. From mark, north one hundred fifty')
    expect(h.red()[0]!.north).toBeCloseTo(AIM.positionNED[0] - MAX_MARK_OFFSET_M, 3)
  })

  it('pulls a mark further off back to 150 m on the same bearing', async () => {
    const h = await onTop(at(0, 400))
    expect(h.heard()[1]).toBe('Axe 21: Mark on top. From mark, west one hundred fifty')
    expect(h.red()[0]!.east).toBeCloseTo(AIM.positionNED[1] + MAX_MARK_OFFSET_M, 3)
  })

  it('gives no direction for a mark on the target', async () => {
    const h = await onTop(at(0, 0))
    expect(h.heard()[1]).toBe('Axe 21: Mark on top')
    expect(h.radio.calls[1]!.clips).toEqual(['jtac.mark_on_top'])
  })

  it('marks nothing at a point that is not a place', async () => {
    const h = await onTop(at(Number.NaN, 0))
    expect(h.heard()).toEqual([])
    expect(h.red()).toEqual([])
  })
})

// ── Depot Ridge: coordinates only ────────────────────────────────────────────

const DEPOT = DEPOT_RIDGE.cas!.tasks[0]!
const DEPOT_TARGET = DEPOT.brief.target

async function depotStart(start: CasStart) {
  const stores = buildStationLoadout(A10C, recommendedLoadout(DEPOT_RIDGE.cas!).stations).stores
  const s = await launchSortie(casStartScenario(DEPOT_RIDGE, start), { stores })
  // The session's own navigator, so steerpoints sequence as they do in flight.
  const navigator = new Navigator()
  navigator.route = [...s.nav.route] as Navigator['route']
  s.flight.nav = navigator
  return { ...s, navigator }
}

describe.each(['air', 'runway'] as const)('the coordinates-only depot from the %s start', start => {
  it('keeps the target steerpoint through every run, with no mark seen or heard', async () => {
    const s = await depotStart(start)
    const red = watchSmoke(s.scene)
    const target = () => s.navigator.route.find(p => p.name === 'TGT')
    expect(target()).toMatchObject({ north: DEPOT_TARGET.north, east: DEPOT_TARGET.east, hold: true })

    const { ip } = DEPOT.brief
    const inbound = bearingDeg(ip, DEPOT_TARGET)
    const run = async (headingDeg: number, ticks: number) => {
      turnTo(s, headingDeg)
      for (let i = 0; i < ticks; i++) {
        await fly(s, 1)
        s.navigator.step(s.player.state, 1000, DT)
      }
    }
    s.placeAt(ip.north, ip.east)
    await run(inbound, AIR_BRIEF_DELAY_SEC / DT + 2)
    await hearBriefTo(s, 9)
    s.radio.finish()
    for (let pass = 0; pass < 3; pass++) {
      s.placeAt(ip.north, ip.east)
      await run(inbound, TRANSIT_TICKS + 60)
      // Overhead: a steerpoint without `hold` is dropped here.
      s.placeAt(DEPOT_TARGET.north, DEPOT_TARGET.east)
      await run(inbound, 2)
      await run(inbound + 180, 30)
      expect(target()).toBeDefined()
    }

    expect(s.heard().filter(text => !text.includes('Line '))).toEqual([])
    expect(s.heard().filter(text => text.includes('Line 7.'))).toEqual(['Axe 21: Line 7. No mark, grid only'])
    expect(red()).toEqual([])
    expect(s.player.marks['spots'].size).toBe(0)
  }, 30_000)
})

describe('the GBU-38 on the depot coordinates', () => {
  it('takes the 9-line point by default, the pod over it, and keeps what it was released with', async () => {
    const s = await depotStart('air')
    const store = s.player.state.loadedStores.find(st => st.weaponId === 'gbu38')!
    expect(s.player.attackPoint(store)).toEqual({
      source: '9-LINE',
      pointNED: [DEPOT_TARGET.north, DEPOT_TARGET.east,
        -getTerrainHeightAtNED([DEPOT_TARGET.north, DEPOT_TARGET.east, 0])],
    })

    expect(releaseAirToGround({
      store, state: s.player.state, groundTargets: s.em.getGroundTargets(), bombs: s.player.bombs,
      missiles: s.player.missiles, shooterId: 'player', aimPointNED: s.player.attackPoint(store)!.pointNED,
    })).toEqual({ kind: 'RELEASED' })
    const released = () => s.player.bombs['bombs'].map(b => [...b.aimNED!])
    const briefed = released()[0]!
    expect(briefed.slice(0, 2)).toEqual([DEPOT_TARGET.north, DEPOT_TARGET.east])

    const pod = s.player.targetingPod!.state
    pod.active = true
    pod.designatedNED = [DEPOT_TARGET.north + 60, DEPOT_TARGET.east - 40, 0]
    expect(s.player.attackPoint(store)).toEqual({ source: 'POD', pointNED: pod.designatedNED })
    // Neither a new designation nor a moved cue changes a bomb already gone.
    s.player.podCueNED![0] += 500
    expect(released()).toEqual([briefed])
  })
})

// ── Timber Edge: a coded laser spot ──────────────────────────────────────────

const LASER_TASK = TIMBER_EDGE_CAS.tasks[0]!
const CODE = LASER_TASK.brief.laserCode
/** How far a mark just asked for is from having burnt out. */
const LASER_OUT_SEC = MARK_TRANSIT_SEC + LASER_SEC + 1

/** Fly the real Timber Edge sortie with the Mixed CAS load up to a jet ready to run in. */
async function timberSortie() {
  // Each settle is then immediate, not a Windows clock tick.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const stores = buildStationLoadout(A10C, buildPreset(A10C, 'MIXED_CAS')).stores
  const s = await casSortie(getScenarioById('cas_timber_edge')!, { stores })
  const { ip } = LASER_TASK.brief
  const [first, second] = s.units.filter(u => u.role === 'TARGET')
  while (s.player.getSelectedWeaponName() !== 'AGM65E') s.player.cycleWeapon()
  const jtacSpot = () => s.player.marks['spots'].get(JTAC_LASER_SOURCE)
  /** Which tank the JTAC has on the laser. */
  const lased = () => [first!, second!].find(u => s.player.marks.hasCodeAt(CODE, u.state.positionNED))
  const lockOn = (unit: NonNullable<typeof first>) => { s.aim.at = s.place(unit) }
  /** End every call, so that the brief and the mark calls run on. */
  const listen = async (sec: number) => {
    for (let t = 0; t < sec; t += 0.5) {
      await s.flySec(0.5)
      s.radio.finish()
      await settle()
    }
  }
  return { ...s, ip, first: first!, second: second!, jtacSpot, lased, lockOn, listen }
}

describe('the coded JTAC mark on Timber Edge', () => {
  it('lets the Maverick lock on a matching code only, through replay and a second run', async () => {
    const s = await timberSortie()
    const seeker = () => s.player.getMaverickSeeker()!.text
    const pod = s.player.targetingPod!
    expect(pod.state.laserCode).toBe(CODE)
    s.lockOn(s.first)
    await s.fly(2)
    expect(seeker()).toBe(`NO SPOT ${CODE}`)
    expect(s.jtacSpot()).toBeUndefined()

    // Over the IP, nose north: the brief, then the mark once Line 7 is out.
    s.aim.at = s.ip
    await s.listen(20)
    expect(s.heard().filter(text => text.startsWith('Axe 21: Mark'))).toEqual([ON_THE_WAY, 'Axe 21: Mark on top'])
    expect(s.jtacSpot()).toMatchObject({ code: CODE })
    const marked = s.lased()!
    expect(marked).toBeDefined()
    s.lockOn(marked)
    await s.fly(2)
    expect(seeker()).toBe('LOCK')

    // A code the pilot has changed finds nothing, and Say Again leaves it changed.
    pod.state.active = true
    pod.lockEntity(marked.entityId, s.em.getGroundTargets())
    pod.stepCodeDigit(4)
    const edited = pod.state.laserCode
    s.controls.sayAgain = true
    await s.fly(1)
    s.controls.sayAgain = false
    await s.fly(2)
    expect(pod.state.laserCode).toBe(edited)
    expect(seeker()).toBe(`NO SPOT ${edited}`)
    expect(pod.state.noSpot).toBe(true)
    pod.state.laserCode = CODE
    await s.fly(2)
    expect(seeker()).toBe('LOCK')
    expect(pod.state.noSpot).toBe(false)
    expect(pod.state.laserOn).toBe(false)

    // Sixty sim seconds and the laser is off; heading back in brings it again.
    await s.listen(LASER_SEC)
    expect(s.jtacSpot()).toBeUndefined()
    expect(seeker()).toBe(`NO SPOT ${CODE}`)
    const turnedAway = { north: LASER_TASK.brief.target.north + 3000, east: LASER_TASK.brief.target.east }
    s.aim.at = turnedAway // beyond the target and heading away
    await s.fly(2)
    s.aim.at = s.ip
    await s.listen(10)
    expect(s.jtacSpot()).toMatchObject({ code: CODE })
    expect(s.heard().filter(text => text === ON_THE_WAY)).toHaveLength(2)
  })

  it('guides a laser bomb onto the tank it has marked', async () => {
    const hit = async (code: number) => {
      const s = await timberSortie()
      s.aim.at = s.ip
      await s.listen(20)
      const marked = s.lased()!
      s.player.targetingPod!.state.laserCode = code
      const at = s.place(marked)
      s.bomb('gbu12', { north: at.north - 60, east: at.east }, 600)
      await s.flySec(14)
      return marked.state.hp
    }
    expect(await hit(CODE)).toBeLessThanOrEqual(0)
    expect(await hit(DEFAULT_LASER_CODE)).toBeGreaterThan(0)
  })

  it.each([
    ['the tasking ends', (s: Sortie) => s.flight.endTasking()],
    ['the session is disposed', (s: Sortie) => s.flight.dispose()],
    ['the pilot is lost', (s: Sortie) => { s.player.state.ejected = true; s.flight.tick(DT) }],
  ])('takes the spot out of the world when %s', async (_case, end) => {
    const s = await timberSortie()
    s.aim.at = s.ip
    await s.listen(20)
    expect(s.jtacSpot()).toBeDefined()
    end(s)
    expect(s.jtacSpot()).toBeUndefined()
  })
})

describe('a laser mark on its own', () => {
  function laser() {
    const marks = new Marks()
    const set = vi.spyOn(marks, 'set')
    const radio = fakeRadio()
    const shown: string[] = []
    const cas = new CasMarks(LASER_TASK, {
      scene: new THREE.Scene(), radio, marks, onText: start => shown.push(start.text),
    })
    const live = LASER_TASK.roster.map(unit => ({
      entityId: unit.id, state: { positionNED: [...unit.positionNED] as Vec3, destroyed: false },
    }))
    const { ip, target } = LASER_TASK.brief
    const inbound = bearingDeg(ip, target)
    const jet = (headingDeg = inbound): CasJet => ({
      positionNED: [ip.north, ip.east, -1500], velocityNED: velocity(headingDeg), airborne: true,
    })
    const step = async (who: CasJet | null, seconds = DT) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        cas.update(DT, who, live, true)
        cas.transmit()
      }
      await settle()
    }
    const spots = () => [...marks['spots'].values()]
    const lased = () => live.find(u => marks.hasCodeAt(LASER_TASK.brief.laserCode, u.state.positionNED))
    return { cas, set, radio, shown, live, jet, step, spots, lased, inbound }
  }

  it('comes on only when it is called available, on a live target, and goes off after sixty seconds', async () => {
    const h = laser()
    await h.step(h.jet(), MARK_TRANSIT_SEC - 0.5)
    expect(h.spots()).toEqual([])
    expect(h.shown).toEqual([ON_THE_WAY])
    await h.step(h.jet(), 1)
    expect(h.shown).toEqual([ON_THE_WAY, 'Axe 21: Mark on top'])
    expect(h.spots()).toHaveLength(1)
    expect(h.spots()[0]).toMatchObject({ sourceId: JTAC_LASER_SOURCE, code: LASER_TASK.brief.laserCode })
    expect(LASER_TASK.targetIds).toContain(h.lased()!.entityId)
    await h.step(h.jet(), LASER_SEC - 2)
    expect(h.spots()).toHaveLength(1)
    await h.step(h.jet(), 2)
    expect(h.spots()).toEqual([])
  })

  it('goes off when its tank dies and comes back on the other one on the next run', async () => {
    const h = laser()
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    const gone = h.lased()!
    gone.state.destroyed = true
    await h.step(h.jet())
    expect(h.spots()).toEqual([])
    await h.step(h.jet(h.inbound + 180), 1)
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(h.lased()).toBeDefined()
    expect(h.lased()).not.toBe(gone)
  })

  it('moves to a survivor when its tank dies before the laser is on', async () => {
    const h = laser()
    await h.step(h.jet())
    h.live[0]!.state.destroyed = true
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(h.lased()!.entityId).toBe(h.live[1]!.entityId)
  })

  it('restores an expired mark on a new run while targets survive, and not once they are gone', async () => {
    const h = laser()
    await h.step(h.jet(), LASER_OUT_SEC)
    await h.step(h.jet(h.inbound + 180), 1)
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(h.spots()).toHaveLength(1)
    await h.step(h.jet(), LASER_OUT_SEC)
    for (const unit of h.live) unit.state.destroyed = true
    await h.step(h.jet(h.inbound + 180), 1)
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(h.spots()).toEqual([])
  })

  it('takes its spot away once nobody is there to use it, and keeps it away', async () => {
    const h = laser()
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    await h.step(null)
    expect(h.spots()).toEqual([])
    await h.step(null, MARK_TRANSIT_SEC + 1)
    expect(h.spots()).toEqual([])
  })

  it('leaves no spot behind when disposed, and nothing comes on later', async () => {
    const h = laser()
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    h.cas.dispose()
    expect(h.spots()).toEqual([])
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(h.spots()).toEqual([])
  })

  it('never writes to any other source', async () => {
    const h = laser()
    await h.step(h.jet(), LASER_OUT_SEC)
    h.cas.dispose()
    expect(new Set(h.set.mock.calls.map(call => call[0]))).toEqual(new Set([JTAC_LASER_SOURCE]))
  })
})

// ── Timber Edge's second tasking: white phosphorus ───────────────────────────

const WP_TASK = TIMBER_EDGE_CAS.tasks[1]!
const WP_IP = WP_TASK.brief.ip
const WP_TARGET = WP_TASK.brief.target
const WP_HEAD_IN = bearingDeg(WP_IP, WP_TARGET)
/** Short of the IP's range, south of the target. */
const OFF_IP = { north: WP_IP.north, east: WP_IP.east - 6000 }

const wp = (options: Parameters<typeof harness>[0] = {}) => {
  const h = harness({ task: WP_TASK, ...options })
  const jet = (headingDeg = WP_HEAD_IN, at: MapPoint = WP_IP): CasJet => h.jet(headingDeg, at)
  return { ...h, jet }
}

describe('the white WP mark', () => {
  it('bursts on the ground, then stands as a white column drifting with the wind', async () => {
    setWeather({ surfaceWindFromDeg: 270, surfaceWindMS: 6, upperWindFromDeg: 270, upperWindMS: 6 })
    const h = wp()
    await h.step(h.jet(), MARK_TRANSIT_SEC - 0.1)
    expect(h.white()).toEqual([])
    await h.step(h.jet(), 0.1 + DT)
    const burst = h.white()
    expect(burst.length).toBeGreaterThan(20)
    const ground = getTerrainHeightAtNED([burst[0]!.north, burst[0]!.east, 0])
    for (const puff of burst) {
      expect([puff.north, puff.east]).toEqual([burst[0]!.north, burst[0]!.east])
      expect(puff.y).toBeCloseTo(ground + 1, 3)
      expect(puff.vy).toBeGreaterThan(5) // thrown up and out, unlike the smoke that follows
    }
    expect(distanceM(burst[0]!, WP_TARGET)).toBeLessThanOrEqual(MAX_MARK_OFFSET_M + 100)

    await h.step(h.jet(), 2)
    const column = h.white().slice(burst.length)
    expect(column.length).toBeGreaterThan(5)
    for (const puff of column) {
      expect([puff.north, puff.east]).toEqual([burst[0]!.north, burst[0]!.east])
      expect(puff.vx).toBeCloseTo(6, 3)
      expect(puff.vz).toBeCloseTo(0, 3)
    }
    expect(h.red()).toEqual([])
  })

  it('smokes for WP_MARK_SEC, and a new run lays it again', async () => {
    const h = wp()
    await h.step(h.jet(), MARK_TRANSIT_SEC + WP_MARK_SEC - 2)
    const before = h.white().length
    await h.step(h.jet(), 1)
    expect(h.white().length).toBeGreaterThan(before)
    await h.step(h.jet(), 2)
    const after = h.white().length
    await h.step(h.jet(), 5)
    expect(h.white()).toHaveLength(after)

    await h.step(h.jet(WP_HEAD_IN + 180), 1)
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(onTheWay(h)).toBe(2)
    expect(h.white().length).toBeGreaterThan(after + 20)
  })

  it('gives the correction from where it actually landed', async () => {
    const h = wp({ scatter: southOfTarget })
    await h.step(h.jet(), MARK_TRANSIT_SEC + 1)
    expect(h.heard()).toEqual([ON_THE_WAY, 'Axe 21: Mark on top. From mark, north one hundred'])
  })
})

describe('a tasking given in flight', () => {
  it('marks a run already closing on the target, without a visit to the IP', async () => {
    const h = wp({ inFlight: true })
    await h.step(h.jet(bearingDeg(OFF_IP, WP_TARGET), OFF_IP))
    expect(h.heard()).toEqual([ON_THE_WAY])
  })

  it.each<[string, (h: ReturnType<typeof wp>) => CasJet]>([
    ['heading away', h => h.jet(bearingDeg(OFF_IP, WP_TARGET) + 180, OFF_IP)],
    ['on the ground', h => ({ ...h.jet(bearingDeg(OFF_IP, WP_TARGET), OFF_IP), airborne: false })],
  ])('waits for the IP when it arrives with the jet %s', async (_case, at) => {
    const h = wp({ inFlight: true })
    await h.step(at(h))
    await h.step(h.jet(bearingDeg(OFF_IP, WP_TARGET), OFF_IP), 5)
    expect(h.heard()).toEqual([])
    await h.step(h.jet())
    expect(h.heard()).toEqual([ON_THE_WAY])
  })

  it('is the only kind that skips the IP', async () => {
    const h = wp()
    await h.step(h.jet(bearingDeg(OFF_IP, WP_TARGET), OFF_IP), 5)
    expect(h.heard()).toEqual([])
  })
})
