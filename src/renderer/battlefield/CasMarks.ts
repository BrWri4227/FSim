/**
 * The JTAC's mark for one CAS tasking. `update` runs at the session's Marks
 * step: it watches for runs heading in, times the mark's arrival and keeps it
 * up. `transmit` runs at the comms step and puts the calls on the radio. A run
 * that finds no mark up, or loses it on the way, gets a new one.
 * In a session the server gives the marks: a run asks for one, and the one given
 * is shown and called in every game (`CasMarksDeps.team`).
 * Timers are sim time and geometry is map north and east; only the puffs are in
 * scene axes. Smoke is not a laser spot: only a laser mark goes into `Marks`.
 */
import type * as THREE from 'three'
import type { RadioStart } from '../audio/RadioVoice'
import { CAS_MARK_BURN_SEC, CAS_MARK_TRANSIT_SEC } from '../../shared/combat/groundRules'
import type { CasMark } from '../../shared/network/MultiplayerTypes'
import { createSeededRng } from '../combat/rng'
import { bearingDeg, distanceM, type MapPoint } from '../mission/cas/Brief'
import { IP_ARRIVAL_M, MAX_REFUSALS, type BriefRadio } from '../mission/cas/BriefSequencer'
import {
  FROM_MARK, MARK_ON_THE_WAY, MARK_ON_TOP, jtacCall, offsetSentence, sentence, type CasCall,
} from '../mission/cas/CasCalls'
import type { CasTask } from '../mission/cas/CasCatalog'
import { windNEDAt } from '../physics/WeatherState'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { getTrailFields } from '../scene/TrailSmoke'
import type { Vec3 } from '../types/common'
import { nedToThree } from '../utils/MathUtils'
import { WP_MARK_SEC } from '../weapons/RocketSystem'
import type { Marks } from './Marks'

/** Sim seconds from "on the way" to smoke on the ground. */
export const MARK_TRANSIT_SEC = CAS_MARK_TRANSIT_SEC
/** Sim seconds the smoke burns once it is down. */
export const SMOKE_SEC = CAS_MARK_BURN_SEC
/** Sim seconds the laser stays on once it is called. */
export const LASER_SEC = CAS_MARK_BURN_SEC
/** The source id of the JTAC's laser. */
export const JTAC_LASER_SOURCE = 'jtac'
/** How far from its aimpoint a mark may land. */
export const MAX_MARK_OFFSET_M = 150
/** Far enough off that there is always a correction to give. */
const MIN_MARK_OFFSET_M = 60
/** Heading this close to the target counts as heading in. */
export const INGRESS_ENTER_DEG = 30
/** A run is over once the nose is this far off; the gap stops it repeating. */
export const INGRESS_RESET_DEG = 50
/** Slower than this is not a run. */
const MIN_RUN_SPEED_MS = 30
/** A run without an answer asks the server again this often. */
const ASK_EVERY_SEC = 1
const PUFFS_PER_SEC = 8
/** Puffs thrown up as a white-phosphorus round bursts. */
const BURST_PUFFS = 30

/** How long each kind of smoke burns, and its colour. */
const SMOKE = {
  'red smoke': { sec: SMOKE_SEC, r: 0.85, g: 0.07, b: 0.05 },
  'white WP': { sec: WP_MARK_SEC, r: 0.95, g: 0.95, b: 0.93 },
}
type Smoke = (typeof SMOKE)[keyof typeof SMOKE]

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

/** The team's mark, which the server gives. */
export interface CasMarkTeam {
  /** The last one given, aged to now; null when there was none or it was withdrawn. */
  mark: () => CasMark | null
  ask: (aimId: string) => void
}

export interface CasMarksDeps {
  scene: THREE.Scene
  radio: BriefRadio
  /** A call has gone on the air. */
  onText: (start: RadioStart) => void
  /** Where a mark aimed at `aim` lands. The same seed gives the same point. */
  scatter?: (aim: MapPoint, seed: string) => MapPoint
  /** Where the JTAC's laser spot goes; a laser tasking marks nothing without it. */
  marks?: Pick<Marks, 'set'>
  /** The tasking was given in flight: a run already closing on the target counts without the IP. */
  inFlight?: boolean
  /** Set in a session. */
  team?: CasMarkTeam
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

const standing = (live: readonly MarkableUnit[] | null | undefined, id: string): boolean =>
  !!live?.some(u => u.entityId === id && !u.state.destroyed)

interface Aim extends MapPoint {
  id: string
  positionNED: Vec3
}

/** A mark on its way or up. A laser's origin is the unit it is on. */
interface Mark {
  aim: Aim
  originNED: Vec3
  transitSec: number
  /** Seconds up. */
  ageSec: number
  /** Puffs due but not yet laid. */
  owed: number
}

export class CasMarks {
  private reachedIP = false
  /** Until the first look at the jet, a tasking given in flight has a run to pick up. */
  private pickUp: boolean
  private inbound = false
  /** A run is waiting for its mark. One at a time. */
  private requested = false
  private count = 0
  private mark: Mark | null = null
  /** The number of the team's mark taken up last. */
  private taken: number | null = null
  private askInSec = 0
  private readonly outbox: CasCall[] = []
  /** The last call made; an older one cut off is not repeated. */
  private latest: CasCall | null = null
  /** Withdraws every call handed to the radio. */
  private onAir: AbortController | null = null
  private disposed = false

  constructor(private readonly task: CasTask, private readonly deps: CasMarksDeps) {
    this.pickUp = !!deps.inFlight
  }

  /**
   * One sim step. A null `jet` means there is nobody to mark for: smoke already
   * down burns on, but no run is watched and nothing more is said.
   * `line7Delivered`: the pilot has been told what the mark will be.
   */
  update(dt: number, jet: CasJet | null, live: readonly MarkableUnit[] | null | undefined, line7Delivered: boolean): void {
    if (this.disposed || this.task.brief.mark === 'none') return
    if (this.deps.team && (jet || !this.laser)) this.follow(this.deps.team.mark(), live)
    if (jet) this.watchRun(jet)
    if (this.mark) this.burn(this.mark, dt, live)
    if (!jet) {
      this.silence()
      if (this.laser) {
        this.clear()
        this.taken = null // the team's may still be on when he is back
      }
    } else if (this.requested && line7Delivered && !this.mark) {
      if (this.deps.team) this.ask(this.deps.team, live)
      else this.dispatch(live)
    }
    this.askInSec -= dt
  }

  /** Put the calls made this step on the radio. */
  transmit(): void {
    for (const call of this.outbox.splice(0)) {
      this.latest = call
      this.onAir ??= new AbortController()
      void this.say(call, this.onAir.signal)
    }
  }

  /** The tasking is over: no more mark, and nothing left to say. */
  dispose(): void {
    this.disposed = true
    this.clear()
    this.requested = false
    this.silence()
  }

  private get laser(): boolean {
    return this.task.brief.mark === 'laser'
  }

  /** The smoke this tasking is marked with; null for a laser or no mark. */
  private get smoke(): Smoke | null {
    const { mark } = this.task.brief
    return mark === 'red smoke' || mark === 'white WP' ? SMOKE[mark] : null
  }

  /** Take the mark down, and the laser spot with it. */
  private clear(): void {
    this.mark = null
    if (this.laser) this.deps.marks?.set(JTAC_LASER_SOURCE, null)
  }

  private silence(): void {
    this.outbox.length = 0
    this.onAir?.abort()
    this.onAir = null
  }

  private async say(call: CasCall, signal: AbortSignal): Promise<void> {
    for (let refusals = 0; refusals < MAX_REFUSALS;) {
      const outcome = await this.deps.radio.play({
        speaker: 'jtac', text: call.text, clips: call.clips, signal, onStart: this.deps.onText,
      })
      if (signal.aborted || outcome === 'completed' || outcome === 'unavailable' || outcome === 'cancelled') return
      // Only an urgent call interrupts, so that cannot repeat without a new one.
      if (outcome !== 'interrupted') refusals++
      await this.deps.radio.whenIdle()
      if (signal.aborted || call !== this.latest) return
    }
  }

  /** A run begins heading in, once the jet has been to the IP, and ends turned well away. */
  private watchRun(jet: CasJet): void {
    const [north, east] = jet.positionNED
    if (jet.airborne && distanceM({ north, east }, this.task.brief.ip) <= IP_ARRIVAL_M) this.reachedIP = true
    const off = jet.airborne ? this.headingOffDeg(jet) : null
    const closing = off !== null && off <= INGRESS_ENTER_DEG + 1e-6 // the margin absorbs rounding at the limit
    if (this.pickUp && closing) this.reachedIP = true
    this.pickUp = false
    if (!jet.airborne) return this.endRun()
    if (!this.reachedIP || off === null) return
    if (this.inbound) {
      if (off > INGRESS_RESET_DEG) this.endRun()
    } else if (closing) {
      this.inbound = true
      this.requested = true
    }
  }

  /** A run that found a mark up was served; one that never got any keeps its request. */
  private endRun(): void {
    this.inbound = false
    if (this.mark) this.requested = false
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
      const [north, east, down] = unit.state.positionNED
      const m = distanceM(this.task.brief.target, { north, east })
      if (m < bestM) {
        best = { id, north, east, positionNED: [north, east, down] }
        bestM = m
      }
    }
    return best
  }

  private ask(team: CasMarkTeam, live: readonly MarkableUnit[] | null | undefined): void {
    if (this.askInSec > 1e-9) return // the margin absorbs rounding in the summed steps
    const aim = this.aimpoint(live)
    if (!aim) return
    this.askInSec = ASK_EVERY_SEC
    team.ask(aim.id)
  }

  /** Bring this game to the team's mark. */
  private follow(given: CasMark | null, live: readonly MarkableUnit[] | null | undefined): void {
    if (!given) {
      if (!this.mark) return
      // Withdrawn: the run it was meant for needs another.
      this.clear()
      this.requested = this.inbound
    } else if (given.ageSec >= CAS_MARK_TRANSIT_SEC + CAS_MARK_BURN_SEC) {
      if (this.mark) this.clear()
    } else if (given.seq !== this.taken) this.adopt(given, live)
  }

  /** Take up a mark at its present age. One already down is not called. */
  private adopt({ seq, aimId, ageSec }: CasMark, live: readonly MarkableUnit[] | null | undefined): void {
    this.taken = seq
    this.clear()
    const unit = this.task.roster.find(u => u.id === aimId)
    if (!unit) return
    // A wreck is no longer among the units, but its smoke still stands.
    const [north, east, down] = live?.find(u => u.entityId === aimId)?.state.positionNED ?? unit.positionNED
    const aim: Aim = { id: aimId, north, east, positionNED: [north, east, down] }
    this.count = seq - 1 // the seed, so the point, is the mark's own number in every game
    const upSec = ageSec - MARK_TRANSIT_SEC
    if (!this.start(aim, Math.max(0, -upSec), Math.max(0, upSec))) return
    if (upSec < 0) {
      this.requested = false
      this.outbox.push(jtacCall(this.task.brief.jtac, sentence(MARK_ON_THE_WAY)))
    } else if (this.laser) this.lase(aim)
  }

  private dispatch(live: readonly MarkableUnit[] | null | undefined): void {
    const aim = this.aimpoint(live)
    if (!aim) return
    this.requested = false
    if (this.start(aim, MARK_TRANSIT_SEC, 0)) this.outbox.push(jtacCall(this.task.brief.jtac, sentence(MARK_ON_THE_WAY)))
  }

  /** False when there is nowhere to put it. */
  private start(aim: Aim, transitSec: number, ageSec: number): boolean {
    const originNED = this.laser ? aim.positionNED : this.landingPoint(aim)
    if (!originNED || (this.laser && !this.deps.marks)) return false
    this.mark = { aim, originNED, transitSec, ageSec, owed: 1 }
    return true
  }

  /** Exactly the unit's own point: what a laser Maverick matches. */
  private lase({ positionNED }: Aim): void {
    this.deps.marks!.set(JTAC_LASER_SOURCE, { code: this.task.brief.laserCode, positionNED })
  }

  /** A spot on the ground within reach of the aimpoint; null for a point that is nowhere. */
  private landingPoint(aim: Aim): Vec3 | null {
    const spot = (this.deps.scatter ?? scatterAround)(aim, `${aim.id}:${++this.count}`)
    const off = distanceM(aim, spot)
    if (!Number.isFinite(off)) return null
    const k = off > MAX_MARK_OFFSET_M ? MAX_MARK_OFFSET_M / off : 1
    const north = aim.north + (spot.north - aim.north) * k
    const east = aim.east + (spot.east - aim.east) * k
    return [north, east, -getTerrainHeightAtNED([north, east, 0])]
  }

  private burn(mark: Mark, dt: number, live: readonly MarkableUnit[] | null | undefined): void {
    if (mark.transitSec > 0) {
      mark.transitSec -= dt
      if (mark.transitSec > 1e-9) return // the margin absorbs rounding in the summed steps
      mark.transitSec = 0
      if (!this.land(mark, live)) return this.clear()
    }
    mark.ageSec += dt
    const smoke = this.smoke
    if (mark.ageSec > (smoke?.sec ?? LASER_SEC)) this.clear()
    else if (smoke) this.puff(mark, smoke, dt)
    else if (!this.deps.team && !standing(live, mark.aim.id)) this.clear() // a spot on a wreck is no use to anyone
  }

  /** The mark arrives and is called. False when there is nothing left to mark. */
  private land(mark: Mark, live: readonly MarkableUnit[] | null | undefined): boolean {
    let from = { north: mark.originNED[0], east: mark.originNED[1] }
    // The team's never moves: the server withdraws it, for everyone at once.
    if (!this.deps.team && !standing(live, mark.aim.id)) {
      const aim = this.aimpoint(live)
      if (!aim) return false
      mark.aim = aim
      if (this.laser) mark.originNED = aim.positionNED
      else if (distanceM(from, aim) > MAX_MARK_OFFSET_M) {
        const originNED = this.landingPoint(aim)
        if (!originNED) return false
        mark.originNED = originNED
        from = { north: originNED[0], east: originNED[1] }
      }
    }
    if (this.laser) this.lase(mark.aim)
    const correction = this.laser ? null : offsetSentence(FROM_MARK, from, mark.aim)
    this.outbox.push(jtacCall(this.task.brief.jtac, sentence(MARK_ON_TOP), correction))
    return true
  }

  /** Puffs from a fixed point on the ground, carried off by the wind; white phosphorus bursts first. */
  private puff(mark: Mark, { r, g, b }: Smoke, dt: number): void {
    const fields = getTrailFields(this.deps.scene)
    if (dt <= 0 || fields.frozen) return
    mark.owed += dt * PUFFS_PER_SEC
    const at = nedToThree(mark.originNED)
    const wind = nedToThree(windNEDAt(-mark.originNED[2]))
    if (this.task.brief.mark === 'white WP' && mark.ageSec === dt) { // the step it lands
      for (let i = 0; i < BURST_PUFFS; i++) {
        const angle = Math.random() * 2 * Math.PI
        const out = 6 + Math.random() * 14
        fields.smoke.spawn({
          x: at.x, y: at.y + 1, z: at.z,
          vx: wind.x + Math.cos(angle) * out, vy: 8 + Math.random() * 20, vz: wind.z + Math.sin(angle) * out,
          life: 6 + Math.random() * 6, fadeIn: 0.05, size0: 2, size1: 12,
          r, g, b, alpha: 0.95, drag: 1.2, rise: 0.5,
        })
      }
    }
    for (; mark.owed >= 1; mark.owed--) {
      fields.smoke.spawn({
        x: at.x, y: at.y + 1, z: at.z,
        vx: wind.x, vy: 2.5 + Math.random(), vz: wind.z,
        life: 16 + Math.random() * 4, fadeIn: 0.4, hold: 0.4,
        size0: 5, size1: 24 + Math.random() * 8,
        r, g, b, alpha: 0.85,
      })
    }
  }
}
