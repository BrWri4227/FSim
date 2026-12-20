import { describe, expect, it } from 'vitest'
import { frameIndexAt, marksWithin, MAX_MARKS, Replay, type ReplayFrame } from './Replay'
import { damageReport, damageBar, inspectAirframe } from './DamageReport'
import { defaultDamageState, encodeDamageParts } from '../types/damage'
import type { AircraftState, ControlInputs } from '../types/aircraft'

function frames(times: number[]): ReplayFrame[] {
  return times.map(time => ({ time } as ReplayFrame))
}

describe('replay bookmarks', () => {
  it('folds a burst of same-kind events into one mark', () => {
    const r = new Replay('f16c', 'Day' as never)
    r.mark(10, 'hit-dealt', 'Gun hit')
    r.mark(10.4, 'hit-dealt', 'Gun hit')
    r.mark(11.2, 'hit-dealt', 'Gun hit')
    r.mark(11.3, 'near-miss', 'Rounds passed 12 m')
    r.mark(20, 'hit-dealt', 'Gun hit')
    const marks = r.marks()
    expect(marks.map(m => [m.kind, m.count])).toEqual([['hit-dealt', 3], ['near-miss', 1], ['hit-dealt', 1]])
  })

  it('keeps hits on different zones apart and sums their severity', () => {
    const r = new Replay('f16c', 'Day' as never)
    r.mark(5, 'hit-taken', 'Hit: left wing', 'WING_LEFT', 0.2)
    r.mark(5.3, 'hit-taken', 'Hit: engines', 'ENGINE', 0.2)
    r.mark(5.6, 'hit-taken', 'Hit: left wing', 'WING_LEFT', 0.25)
    const [wing, engine] = r.marks()
    expect(wing!.zone).toBe('WING_LEFT')
    expect(wing!.count).toBe(2)
    expect(wing!.severity).toBeCloseTo(0.45)
    expect(engine!.zone).toBe('ENGINE')
  })

  it('stops growing at its cap', () => {
    const r = new Replay('f16c', 'Day' as never)
    for (let i = 0; i < MAX_MARKS + 50; i++) r.mark(i * 10, 'kill', 'Kill')
    expect(r.marks()).toHaveLength(MAX_MARKS)
  })

  it('finds the frame nearest a time, and the marks inside a clip', () => {
    const f = frames([0, 0.05, 0.1, 0.15, 0.2])
    expect(frameIndexAt(f, -3)).toBe(0)
    expect(frameIndexAt(f, 0.11)).toBe(2)
    expect(frameIndexAt(f, 0.14)).toBe(3)
    expect(frameIndexAt(f, 9)).toBe(4)
    const marks = [{ time: 0.1, kind: 'kill' as const, label: '', count: 1 }, { time: 30, kind: 'kill' as const, label: '', count: 1 }]
    expect(marksWithin(f, marks)).toHaveLength(1)
  })

  it('records the visible damage with each frame', () => {
    const r = new Replay('f16c', 'Day' as never)
    const dmg = defaultDamageState(2)
    dmg.wingLeftLost = true
    const s = { positionNED: [0, 0, -1000], attitudeQuat: [1, 0, 0, 0], throttle: 1, iasKts: 300, gCurrent: 1,
      gearPosition: 0, onGround: false } as unknown as AircraftState
    const c = { pitch: 0, roll: 0, yaw: 0 } as ControlInputs
    r.record(0, s, c, encodeDamageParts(dmg))
    expect(r.recording()[0]!.damage).toBe(encodeDamageParts(dmg))
    const solution = { target: { entityId: 'bandit' }, aimPointNED: [100, 100, -1000] } as import('../weapons/GunSight').GunSightSolution
    for (let tick = 1; tick <= 6; tick++) r.record(tick / 60, s, c, 0, tick <= 3 ? solution : null)
    expect(r.recording()[1]?.aim).toMatchObject({ target: 'bandit', horizontal: 45 })
    expect(r.recording()[2]?.aim).toBeUndefined()
  })
})

describe('post-flight damage inspection', () => {
  it('lists only zones that were hit or damaged, with their status and first hit', () => {
    const dmg = defaultDamageState(2)
    dmg.zones.WING_LEFT = 1
    dmg.wingLeftLost = true
    dmg.engines[1]!.damage = 0.9
    dmg.engines[1]!.failed = true
    dmg.zones.ENGINE = 0.9
    const marks = [
      { time: 12, kind: 'hit-taken' as const, label: '', zone: 'WING_LEFT' as const, severity: 0.6, count: 3 },
      { time: 15, kind: 'hit-taken' as const, label: '', zone: 'ENGINE' as const, severity: 0.9, count: 1 },
      { time: 18, kind: 'near-miss' as const, label: '', count: 1 },
    ]
    const rows = inspectAirframe(damageReport(dmg), marks)
    expect(rows.map(r => r.zone)).toEqual(['ENGINE', 'WING_LEFT'])
    expect(rows[0]!.status).toBe('1 of 2 FAILED')
    expect(rows[1]!.status).toBe('LOST')
    expect(rows[1]!.hits).toBe(3)
    expect(rows[1]!.firstHitTime).toBe(12)
  })

  it('lists nothing for an untouched airframe', () => {
    expect(inspectAirframe(damageReport(defaultDamageState(1)), [])).toEqual([])
  })

  it('draws a ten-cell bar', () => {
    expect(damageBar(0)).toBe('░'.repeat(10))
    expect(damageBar(0.45)).toBe('█'.repeat(5) + '░'.repeat(5))
    expect(damageBar(2)).toBe('█'.repeat(10))
  })
})

it('keeps timed world positions when multiple hits merge into a burst bookmark', () => {
  const replay = new Replay('f16c', 'Day' as never)
  replay.mark(1, 'hit-dealt', 'Gun hit', undefined, undefined, [3, 4, 5])
  replay.mark(1.1, 'hit-dealt', 'Gun hit', undefined, undefined, [6, 7, 8])
  expect(replay.marks()[0]?.impacts).toEqual([
    { time: 1, position: [3, 4, 5] }, { time: 1.1, position: [6, 7, 8] },
  ])
})
