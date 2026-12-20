import type { Vec3 } from '../types/common'
import type { GunSightSolution } from '../weapons/GunSight'
import { quatConjugate, quatRotateVec, v3sub } from '../utils/MathUtils'
import type { AircraftState, ControlInputs } from '../types/aircraft'
import type { TimeOfDayPreset } from '../scene/TimeOfDay'
import type { DamageZone } from '../types/damage'

export interface ReplayFrame {
  time: number
  position: AircraftState['positionNED']
  orientation: AircraftState['attitudeQuat']
  pitch: number
  roll: number
  yaw: number
  throttle: number
  knots: number
  g: number
  gear: number
  aircraft: string
  light: TimeOfDayPreset
  /** Visible damage as `encodeDamageParts` packs it: lost parts, fire, engine smoke. */
  damage?: number
  aim?: { target: string; horizontal: number; vertical: number }
}

export type ReplayMarkKind = 'hit-taken' | 'hit-dealt' | 'near-miss' | 'kill' | 'impact'

/** A moment worth finding again on the replay timeline. */
export interface ReplayMark {
  time: number
  kind: ReplayMarkKind
  label: string
  /** Where a hit taken landed, and how hard (0..1+). */
  zone?: DamageZone
  severity?: number
  /** Events folded into this mark (a gun burst is one mark, not forty). */
  count: number
  impacts?: { time: number; position: Vec3 }[]
}

/** Same-kind events closer together than this are one mark. */
export const MARK_MERGE_SEC = 1.5
/** A long furball cannot grow the mark list without bound. */
export const MAX_MARKS = 400

/** Index of the frame nearest `time` (frames are in time order). */
export function frameIndexAt(frames: readonly ReplayFrame[], time: number): number {
  let lo = 0, hi = frames.length - 1
  if (hi <= 0) return 0
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (frames[mid]!.time < time) lo = mid + 1
    else hi = mid
  }
  const prev = frames[lo - 1]
  return prev && Math.abs(prev.time - time) <= Math.abs(frames[lo]!.time - time) ? lo - 1 : lo
}

/** Marks that fall within the frames' span. */
export function marksWithin(frames: readonly ReplayFrame[], marks: readonly ReplayMark[]): ReplayMark[] {
  const first = frames[0], last = frames.at(-1)
  if (!first || !last) return []
  return marks.filter(m => m.time >= first.time - 0.5 && m.time <= last.time + 0.5)
}

/** Sample the 60 Hz simulation every third step. Never serialize pilot data. */
export class Replay {
  private frames: ReplayFrame[] = []
  private archive: ReplayFrame[] = []
  private stride = 1
  private grounded = true
  private landedAt = -Infinity
  landing?: ReplayFrame[]
  private index = 0
  private tick = 0
  private readonly markList: ReplayMark[] = []
  constructor(private aircraft: string, private light: TimeOfDayPreset) {}
  /**
   * Bookmark an event. A repeat of the same kind (and zone) within
   * `MARK_MERGE_SEC` of the last one extends it instead: its count grows and
   * its severity accumulates.
   */
  mark(time: number, kind: ReplayMarkKind, label: string, zone?: DamageZone, severity?: number, impact?: Vec3): void {
    const point = impact?.every(Number.isFinite) ? { time, position: [...impact] as Vec3 } : undefined
    for (let i = this.markList.length - 1; i >= 0; i--) {
      const m = this.markList[i]!
      if (time - m.time > MARK_MERGE_SEC) break
      if (m.kind !== kind || m.zone !== zone) continue
      m.count++
      if (point && (m.impacts?.length ?? 0) < 128) (m.impacts ??= []).push(point)
      if (severity !== undefined) m.severity = (m.severity ?? 0) + severity
      return
    }
    if (this.markList.length >= MAX_MARKS) return
    this.markList.push({
      time, kind, label, count: 1,
      ...(point ? { impacts: [point] } : {}),
      ...(zone !== undefined ? { zone } : {}),
      ...(severity !== undefined ? { severity } : {}),
    })
  }
  marks(): ReplayMark[] {
    return this.markList.map(m => ({ ...m, ...(m.impacts ? { impacts: m.impacts.map(p => ({ time: p.time, position: [...p.position] as Vec3 })) } : {}) }))
  }
  record(time: number, s: AircraftState, c: ControlInputs, damage = 0, solution?: GunSightSolution | null): void {
    if (s.onGround && !this.grounded && time - this.landedAt > 6) this.landedAt = time
    this.grounded = s.onGround
    if (this.tick++ % 3 !== 0) return
    let aim: ReplayFrame['aim']
    if (solution) {
      const [forward, right, down] = quatRotateVec(quatConjugate(s.attitudeQuat), v3sub(solution.aimPointNED, s.positionNED))
      const horizontal = Math.atan2(right, forward) * 180 / Math.PI
      const vertical = Math.atan2(-down, Math.hypot(right, forward)) * 180 / Math.PI
      if (Number.isFinite(horizontal) && Number.isFinite(vertical)) aim = { target: solution.target.entityId, horizontal, vertical }
    }
    this.frames[this.index] = {
      ...(aim ? { aim } : {}),
      time, position: [...s.positionNED], orientation: [...s.attitudeQuat],
      pitch: c.pitch, roll: c.roll, yaw: c.yaw, throttle: s.throttle,
      knots: s.iasKts, g: s.gCurrent, gear: s.gearPosition, aircraft: this.aircraft, light: this.light,
      ...(damage ? { damage } : {}),
    }
    // Thin older samples uniformly for very long flights, retaining the
    // recent 20 Hz ring at full resolution for touchdown.
    if ((this.tick - 1) % (3 * this.stride) === 0) this.archive.push(this.frames[this.index]!)
    if (this.archive.length >= 36000) {
      this.archive = this.archive.filter((_, i) => i % 2 === 0)
      this.stride *= 2
    }
    this.index = (this.index + 1) % 401
    if (time - this.landedAt <= 4) this.landing = this.snapshot()
  }
  recording(): ReplayFrame[] {
    const frames = this.archive.slice()
    const latest = this.snapshot().at(-1)
    if (latest && latest !== frames.at(-1)) frames.push(latest)
    return frames
  }
  snapshot(): ReplayFrame[] {
    return this.frames.slice(this.index).concat(this.frames.slice(0, this.index))
  }
}

