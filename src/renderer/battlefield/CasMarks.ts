/**
 * The JTAC's mark for one CAS tasking. `update` runs at the session's Marks
 * step: it watches for a run heading in, times the round's flight and lays the
 * smoke. `transmit` runs at the comms step and puts the calls on the radio.
 * Timers are sim time and geometry is map north and east; only the puffs are in
 * scene axes. Red smoke is not a laser spot, so nothing goes into `Marks`.
 */
import type * as THREE from 'three'
import type { RadioStart } from '../audio/RadioVoice'
import { createSeededRng } from '../combat/rng'
import { bearingDeg, distanceM, type MapPoint } from '../mission/cas/Brief'
import { IP_ARRIVAL_M, type BriefRadio } from '../mission/cas/BriefSequencer'
import {
  FROM_MARK, MARK_ON_THE_WAY, MARK_ON_TOP, jtacCall, offsetSentence, sentence, type CasCall,
} from '../mission/cas/CasCalls'
import type { CasTask } from '../mission/cas/CasCatalog'
import { windNEDAt } from '../physics/WeatherState'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { getTrailFields } from '../scene/TrailSmoke'
import type { Vec3 } from '../types/common'
import { nedToThree } from '../utils/MathUtils'

/** Sim seconds from "on the way" to smoke on the ground. */
export const MARK_TRANSIT_SEC = 4
/** How far from its aimpoint a mark may land. */
export const MAX_MARK_OFFSET_M = 150
/** Far enough off that there is always a correction to give. */
const MIN_MARK_OFFSET_M = 60
/** Heading this close to the target counts as heading in. */
export const INGRESS_ENTER_DEG = 30
/** Slower than this is not a run. */
const MIN_RUN_SPEED_MS = 30
const PUFFS_PER_SEC = 8

/** Where the jet is and where it is going. */
export interface CasJet {
  positionNED: Readonly<Vec3>
  velocityNED: Readonly<Vec3>
  airborne: boolean
}

export interface MarkableUnit {
  entityId: string
  state: { positionNED: Readonly<Vec3>; destroyed: boolean }
}

export interface CasMarksDeps {
  scene: THREE.Scene
  radio: BriefRadio
  /** A call has gone on the air. */
  onText: (start: RadioStart) => void
  /** Where a mark aimed at `aim` lands. The same seed gives the same point. */
  scatter?: (aim: MapPoint, seed: string) => MapPoint
}

function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}

function scatterAround(aim: MapPoint, seed: string): MapPoint {
  const rng = createSeededRng(hash(seed))
  const range = MIN_MARK_OFFSET_M + rng() * (MAX_MARK_OFFSET_M - MIN_MARK_OFFSET_M)
  const angle = rng() * 2 * Math.PI
  return { north: aim.north + Math.cos(angle) * range, east: aim.east + Math.sin(angle) * range }
}

interface Aim extends MapPoint { id: string }

interface Smoke {
  aim: Aim
  originNED: Vec3
  transitSec: number
  /** Puffs due but not yet laid. */
  owed: number
}

export class CasMarks {
  private reachedIP = false
  private inbound = false
  /** A run is waiting for its mark. One at a time. */
  private requested = false
  private count = 0
  private smoke: Smoke | null = null
  private readonly outbox: CasCall[] = []

  constructor(private readonly task: CasTask, private readonly deps: CasMarksDeps) {}

  /** One sim step. `line7Delivered`: the pilot has been told what the mark will be. */
  update(dt: number, jet: CasJet | null, live: readonly MarkableUnit[] | null | undefined, line7Delivered: boolean): void {
    if (this.task.brief.mark !== 'red smoke') return
    if (jet) this.watchRun(jet)
    if (this.smoke) this.burn(this.smoke, dt)
    if (this.requested && line7Delivered && !this.smoke) this.dispatch(live)
  }

  /** Put the calls made this step on the radio. */
  transmit(): void {
    for (const call of this.outbox.splice(0)) {
      void this.deps.radio.play({
        speaker: 'jtac', text: call.text, clips: call.clips, onStart: this.deps.onText,
      })
    }
  }

  /** Ask for a mark as a run begins: heading in, once the jet has been to the IP. */
  private watchRun(jet: CasJet): void {
    const [north, east] = jet.positionNED
    if (jet.airborne && distanceM({ north, east }, this.task.brief.ip) <= IP_ARRIVAL_M) this.reachedIP = true
    if (!this.reachedIP || !jet.airborne) return
    const off = this.headingOffDeg(jet)
    if (off === null || this.inbound || off > INGRESS_ENTER_DEG + 1e-6) return
    this.inbound = true
    this.requested = true
  }

  /** Degrees between the jet's course and the bearing to the target; null when there is neither. */
  private headingOffDeg(jet: CasJet): number | null {
    const [vn, ve] = jet.velocityNED
    const here = { north: jet.positionNED[0], east: jet.positionNED[1] }
    const { target } = this.task.brief
    if (Math.hypot(vn, ve) < MIN_RUN_SPEED_MS || distanceM(here, target) < 1) return null
    const course = bearingDeg({ north: 0, east: 0 }, { north: vn, east: ve })
    return Math.abs(((course - bearingDeg(here, target) + 540) % 360) - 180)
  }

  /** The live required unit nearest the briefed point; the first in the roster of equals. */
  private aimpoint(live: readonly MarkableUnit[] | null | undefined): Aim | null {
    let best: Aim | null = null
    let bestM = Infinity
    for (const id of this.task.targetIds) {
      const unit = live?.find(u => u.entityId === id)
      if (!unit || unit.state.destroyed) continue
      const [north, east] = unit.state.positionNED
      const m = distanceM(this.task.brief.target, { north, east })
      if (m < bestM) {
        best = { id, north, east }
        bestM = m
      }
    }
    return best
  }

  private dispatch(live: readonly MarkableUnit[] | null | undefined): void {
    const aim = this.aimpoint(live)
    if (!aim) return
    this.requested = false
    this.smoke = { aim, originNED: this.landingPoint(aim), transitSec: MARK_TRANSIT_SEC, owed: 1 }
    this.outbox.push(jtacCall(this.task.brief.jtac, sentence(MARK_ON_THE_WAY)))
  }

  private landingPoint(aim: Aim): Vec3 {
    const { north, east } = (this.deps.scatter ?? scatterAround)(aim, `${aim.id}:${++this.count}`)
    return [north, east, -getTerrainHeightAtNED([north, east, 0])]
  }

  private burn(smoke: Smoke, dt: number): void {
    if (smoke.transitSec > 0) {
      smoke.transitSec -= dt
      if (smoke.transitSec > 1e-9) return // the margin absorbs rounding in the summed steps
      smoke.transitSec = 0
      this.callOnTop(smoke)
    }
    this.puff(smoke, dt)
  }

  private callOnTop({ aim, originNED }: Smoke): void {
    const from = { north: originNED[0], east: originNED[1] }
    this.outbox.push(jtacCall(this.task.brief.jtac, sentence(MARK_ON_TOP), offsetSentence(FROM_MARK, from, aim)))
  }

  /** Red puffs from a fixed point on the ground, carried off by the wind. */
  private puff(smoke: Smoke, dt: number): void {
    const fields = getTrailFields(this.deps.scene)
    if (dt <= 0 || fields.frozen) return
    smoke.owed += dt * PUFFS_PER_SEC
    const at = nedToThree(smoke.originNED)
    const wind = nedToThree(windNEDAt(-smoke.originNED[2]))
    for (; smoke.owed >= 1; smoke.owed--) {
      fields.smoke.spawn({
        x: at.x, y: at.y + 1, z: at.z,
        vx: wind.x, vy: 2.5 + Math.random(), vz: wind.z,
        life: 16 + Math.random() * 4, fadeIn: 0.4, hold: 0.4,
        size0: 5, size1: 24 + Math.random() * 8,
        r: 0.85, g: 0.07, b: 0.05, alpha: 0.85,
      })
    }
  }
}
