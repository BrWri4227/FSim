/**
 * Judges how the player attacks on a CAS sortie, one release at a time. In a team
 * every pilot is judged in his own game, and only he is told.
 *
 * On the run-in `tick` also warns of a limit the pilot is outside, while he can
 * still correct, and at any time of a lock held on a vehicle nobody briefed. A
 * warning is not a mistake: only a release or a hit is. A weapon that goes off
 * close to the friendlies draws check-fire on that tick; one that damages them
 * is the damage reports' to call, and no wrong-target call goes with it. A run is one
 * approach, ended by its pass closing or by breaking off with nothing released.
 * JtacCallPolicy decides what is said of a run's warnings and mistakes, and when.
 * An abort stops nothing: a release made after it went on the air is listed.
 *
 * The bus listeners only buffer. `tick` runs at the session's comms step, before
 * the damage report's, on what is left aboard and in the air after that tick. A
 * release is filed under its releaseId and judged only once that id is no longer
 * outstanding, so an effect that is still to come can never retract a call. A
 * release still unjudged when its pass is filed stays in the list as a weapon
 * used and counts as no mistake.
 *
 * The restricted sector judges the way out only: it is watched from a release
 * until the jet is clear, and a mistake there joins the pass that released, even
 * one already filed.
 *
 * The first verdict freezes the sortie's record and its grade (CAS-05). Flying on
 * after it adds no mistake and draws no call for one; check-fire is still given.
 *
 * It keeps its own copy of the tasking, so it does not depend on the brief being
 * on screen.
 */
import type { RadioRequest, RadioStart } from '../../audio/RadioVoice'
import type { CombatEventBus } from '../../combat/CombatEventBus'
import type { CombatEvent } from '../../combat/CombatEvents'
import type { PlayerAircraft } from '../../entities/PlayerAircraft'
import type { Vec3 } from '../../types/common'
import type { AISkill, MissionOutcome } from '../../types/mission'
import type { LoadedStore } from '../../types/weapons'
import {
  ABORT_GRACE_SEC, AIM_CONE_DEG, COMBINE_WINDOW_SEC, LOCK_HOLD_SEC, RUN_IN, SECTOR_RULES, brokenRestrictions, dangerCloseLimitM,
  hitsCorrection, insideSector, isFinitePose, isRunningIn, mergeDetonations, releasedTowards, restrictionMargin,
  weaponFamily, weaponFootprintM, type Detonation, type RunInPose, type WeaponFamily,
} from './attackRules'
import { distanceM, restrictedBearings, type MapPoint, type RestrictedBearings } from './Brief'
import type { BriefRadio } from './BriefSequencer'
import { CHECK_FIRE_GAP_SEC, type CasReport } from './CasBda'
import type { TargetTally } from './CasCalls'
import type { CasRosterUnit, CasTask } from './CasCatalog'
import type {
  CasAttacks, CasDebrief, DeviationKind, PassDeviation, PassRecord, PassWeapon, SpokenKind,
} from './casDebrief'
import {
  JtacCallPolicy, checkFireCall, directionAndDistance, wrongTargetCall, type DirectionAndDistance, type WrongVehicle,
} from './JtacCalls'
import { scoreSortie, type CasScore } from './CasScore'

type CarriedStore = Pick<LoadedStore, 'hardpointId' | 'weaponId' | 'remainingRounds'>

interface LiveUnit {
  entityId: string
  state: { positionNED: Readonly<Vec3>; destroyed?: boolean }
}

/** The jet and the field as they stand after one tick. */
export interface AttackSnapshot {
  nowSec: number
  stores: readonly CarriedStore[]
  gunRounds: number
  /** The pilot is out: nothing more is said to him. */
  pilotLost: boolean
  liveUnits: readonly LiveUnit[]
  /** Stores and gun bursts with an effect still to come. */
  unresolvedReleaseIds: ReadonlySet<string>
  /** The vehicle the targeting pod holds; null while it has none or is masked. */
  podTargetId: string | null
  /** Vehicles held by the pod's track, a radar ground lock or the Maverick seeker. */
  lockedIds: readonly string[]
  /** The pass CasBda has open. */
  passId: number | null
  /** How the jet is flying, for the run-in. */
  pose: RunInPose
}

export function attackSnapshot(
  nowSec: number, jet: PlayerAircraft, liveUnits: readonly LiveUnit[], passId: number | null,
): AttackSnapshot {
  const pod = jet.targetingPod?.state
  const radar = jet.radar.state
  const seeker = jet.getMaverickSeeker()
  const locks = [
    pod?.tracking && !pod.masked ? pod.lockedEntityId : null,
    radar.mode === 'GMTI' ? radar.sttTargetId : null,
    // A seeker that refuses can still be looking at something.
    seeker?.refusal === null ? seeker.target?.entityId : null,
  ]
  return {
    nowSec,
    stores: jet.state.loadedStores,
    gunRounds: jet.gun.getRoundsRemaining(),
    pilotLost: jet.state.ejected,
    liveUnits,
    unresolvedReleaseIds: new Set([
      ...jet.bombs.unresolvedReleaseIds, ...jet.rockets.unresolvedReleaseIds, ...jet.gun.unresolvedReleaseIds,
      ...jet.missiles.getMissiles().map(missile => missile.id),
    ]),
    podTargetId: pod && !pod.masked ? pod.lockedEntityId : null,
    lockedIds: locks.filter(id => typeof id === 'string'),
    passId,
    pose: {
      positionNED: jet.state.positionNED, velocityNED: jet.state.velocityNED,
      bankDeg: jet.state.rollDeg, airborne: !jet.state.onGround,
    },
  }
}

export interface AttackAssessorDeps {
  bus: CombatEventBus
  /** Whose releases are judged. */
  shooterId: string
  radio: Pick<BriefRadio, 'play'>
  /** Show a call on the comms line. */
  onText: (start: RadioStart) => void
  /** What the jet took off with; a rearm puts the same load back. */
  takeoff: { stores: readonly CarriedStore[]; gunRounds: number }
  /** The difficulty chosen for the sortie, which sets the margin past a limit. */
  skill?: AISkill
  /** The mission's ordnance par, which the grade is scored against. */
  parUnits: number
  /** Sim seconds per real second, for time acceleration: speech does not speed up. */
  simRate?: () => number
  /**
   * In a team only: the pilot is being called off for a near miss. That call and
   * the damage reports' then cover each other, so one attack draws one.
   */
  onNearMiss?: () => void
}

type SoloDebrief = CasDebrief & { score: CasScore }
type Release = Extract<CombatEvent, { kind: 'RELEASE' }>
type Effect = Extract<CombatEvent, { kind: 'HIT' | 'IMPACT' }>

interface Entry {
  pass: OpenPass
  releaseId: string
  weaponId: string
  family: WeaponFamily
  t: number
  /** The unit it was aimed at when it left; null where that cannot be told. */
  aimId: string | null
  /** The aim is a guess from the flight path, not a seeker's or the pod's. */
  aimGuessed: boolean
  /** A requested weapon was still aboard when it left. */
  requestedAboard: boolean
  /** The jet took off without any requested weapon. */
  noneLoaded: boolean
  /** Stores, or gun rounds fired so far in the burst. */
  count: number
  /** The jet as it left. */
  shooter: Release['shooterState']
  run: Run
  effects: Effect[]
  settled: boolean
  onThreat: boolean
  exemptWp: boolean
  /** It has damaged a friendly. */
  hurtFriendly: boolean
  /** When the jet, on its way out, had since been in the restricted sector long enough. */
  crossedSec: number | null
}

/** One approach to the target. */
interface Run {
  released: boolean
  egress: EgressWatch | null
  /** It has had its warning of a lock on a wrong vehicle. */
  lockWarned: boolean
  /** It has had its check-fire for a near miss. */
  dangerCalled: boolean
  /** When a release of it last damaged a friendly. */
  hurtSec: number
}

/** The way out after a run's releases, over the sector of the tasking they were made on. */
interface EgressWatch {
  run: Run
  pass: OpenPass
  target: MapPoint
  sector: RestrictedBearings
  /** The run's releases, oldest first. */
  entries: Entry[]
  insideSinceSec: number | null
  rangeM: number
  /** The jet is clear of the sector, or on another attack: nothing more is counted. */
  over: boolean
}

const newRun = (): Run =>
  ({ released: false, egress: null, lockWarned: false, dangerCalled: false, hurtSec: -Infinity })

interface OpenPass {
  passId: number
  taskId: string
  startSec: number
  entries: Entry[]
  deviations: PassDeviation[]
  wrongIds: Set<string>
  friendlyIds: Set<string>
}

/** Frozen at every level, so that nothing later can reach into the record. */
function freezeAll<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) freezeAll(child)
    Object.freeze(value)
  }
  return value
}

const keyOf = (e: Release | Effect): string => `${e.shooterId}|${e.weaponClass}|${e.releaseId}`

const horizontalM = (a: Readonly<Vec3>, b: Readonly<Vec3>): number => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Degrees between the direction of flight and the line to a point. */
function offFlightPathDeg(from: Release['shooterState'], to: Readonly<Vec3>): number {
  const line = [0, 1, 2].map(i => to[i]! - from.positionNED[i]!)
  const v = from.velocityNED
  const lengths = Math.hypot(...line) * Math.hypot(...v)
  if (!(lengths > 0)) return 180
  const cos = (line[0]! * v[0] + line[1]! * v[1] + line[2]! * v[2]) / lengths
  return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI
}

export class AttackAssessor {
  private task: CasTask | null = null
  private readonly tasks: CasAttacks['tasks'][number][] = []
  /** Units of every tasking so far, so one despawned this tick is still known. */
  private readonly roster = new Map<string, CasRosterUnit>()
  private releases: Release[] = []
  private effects: Effect[] = []
  /** Required targets of every tasking so far, and when each destroyed ground unit died. */
  private readonly targets = new Set<string>()
  private readonly dead = new Map<string, number>()
  /** The ground units as of the latest tick. */
  private liveUnits: readonly LiveUnit[] = []
  /** Vehicles under a lock, whichever source holds it, since when. */
  private readonly holds = new Map<string, { sinceSec: number; judged: boolean }>()
  /** Vehicles of this tasking a lock warning has been made for. */
  private readonly warned = new Set<string>()
  /** The gun burst that rounds now being fired belong to. */
  private burst: Entry | null = null
  private gunRounds: number
  private readonly entries = new Map<string, Entry>()
  private readonly open = new Map<number, OpenPass>()
  private readonly filed: { pass: OpenPass; record: PassRecord }[] = []
  private readonly watches = new Set<EgressWatch>()
  private readonly calls = new Set<AbortController>()
  /** Lasts the sortie, so a re-task keeps the counts. */
  private readonly policy = new JtacCallPolicy((request, heard, run) => void this.transmit(request, heard, run))
  /** Runs whose first abort is on the air or just heard, and the real seconds of grace each has left. */
  private readonly graces = new Map<object, number>()
  /** When the grace after a run's first abort was up; a run with none heard that long is not here. */
  private readonly abortedSec = new WeakMap<object, number>()
  /** The check-fire for a near miss, until it ends. */
  private nearMissCall: AbortController | null = null
  /** Sim time of the latest tick, which is when a call starting now is heard. */
  private nowSec = 0
  private run = newRun()
  private runningIn = false
  /** When the jet came onto the line it has held since. */
  private onLineSec: number | null = null
  private rangeM = Infinity
  /** Silenced: there are no more run-ins to warn of until the next tasking or jet. */
  private stoodDown = false
  /** The first verdict's record; once it is made there are no more mistakes to find. */
  private graded: SoloDebrief | null = null
  private readonly off: (() => void)[]

  constructor(private readonly deps: AttackAssessorDeps) {
    const { bus, shooterId } = deps
    this.gunRounds = deps.takeoff.gunRounds
    const effect = (e: Effect) => {
      if (e.shooterId === shooterId && e.releaseId !== undefined) this.effects.push(e)
    }
    this.off = [
      bus.on('RELEASE', e => {
        if (e.shooterId === shooterId && e.releaseId !== undefined) this.releases.push(e)
      }),
      bus.on('HIT', effect),
      bus.on('IMPACT', effect),
      bus.on('DESTROYED', e => {
        if (e.targetKind === 'GROUND') this.dead.set(e.targetId, e.t)
      }),
    ]
  }

  /**
   * Judge by a new tasking from now on. Passes of the last one are filed as they
   * stand. `gone`: units lost before this pilot came.
   */
  startTask(task: CasTask, gone: readonly string[] = []): void {
    this.drain()
    for (const pass of [...this.open.values()]) this.file(pass, null)
    this.silence()
    this.task = task
    this.resume()
    this.tasks.push({ id: task.id, name: task.name })
    this.warned.clear()
    for (const unit of task.roster) this.roster.set(unit.id, unit)
    for (const id of task.targetIds) this.targets.add(id)
    for (const id of gone) if (!this.dead.has(id)) this.dead.set(id, this.nowSec)
  }

  /** Judge and warn again on a fresh run: a new tasking, or the same one with a new jet. */
  resume(): void {
    this.run = newRun()
    this.runningIn = false
    this.onLineSec = null
    this.rangeM = Infinity
    this.stoodDown = false
    this.holds.clear()
  }

  /** One sim step, after this tick's events. */
  tick(snapshot: AttackSnapshot): void {
    const realSec = (snapshot.nowSec - this.nowSec) / Math.max(1, this.deps.simRate?.() ?? 1)
    this.nowSec = snapshot.nowSec
    for (const [run, leftSec] of this.graces) {
      if (leftSec - realSec > 1e-6) this.graces.set(run, leftSec - realSec)
      else {
        this.graces.delete(run)
        this.abortedSec.set(run, this.nowSec)
      }
    }
    this.liveUnits = snapshot.liveUnits
    for (const release of this.releases.splice(0)) this.record(release, snapshot)
    // One gun fires one burst at a time, so the rounds gone this tick are the latest burst's.
    // A rearm puts the takeoff load back between two ticks, so a rise is counted down from that.
    const before = snapshot.gunRounds > this.gunRounds ? this.deps.takeoff.gunRounds : this.gunRounds
    if (this.burst) this.burst.count += Math.max(0, before - snapshot.gunRounds)
    this.gunRounds = snapshot.gunRounds
    const struck = this.drain()
    if (snapshot.pilotLost) this.silence()
    this.followNearMisses(struck)
    this.followRunIn(snapshot)
    this.followLocks(snapshot)
    for (const pass of this.open.values()) {
      for (const entry of pass.entries) {
        if (!entry.settled && !snapshot.unresolvedReleaseIds.has(entry.releaseId)) {
          this.settle(entry, snapshot.pilotLost)
        }
      }
    }
    this.followEgress(snapshot)
    // After everything this tick could have confirmed.
    this.policy.tick(snapshot.nowSec, run => this.unsettledSec(run))
  }

  /**
   * Where to move the next weapon, from where this pass's went off (D-10): only
   * judged releases, and nothing spent on a defence or fired at aircraft. CasBda
   * asks while it composes the pass's damage report, after this tick's `tick`.
   */
  correctionFor(passId: number): DirectionAndDistance | null {
    const pass = this.open.get(passId)
    if (!pass || !this.task) return null
    const places = pass.entries
      .filter(entry => entry.settled && !entry.onThreat && entry.family !== 'aam')
      .flatMap(entry => this.contacts(entry).filter(contact => !this.atThreat(entry, contact)))
    const ends = hitsCorrection(places, this.standingTargets(this.task))
    return ends && directionAndDistance(ends.from, ends.to)
  }

  /** CasBda closed the pass: file it and forget its releases. */
  onPassClosed(passId: number, _taskId: string, _closedSec: number, report: CasReport): void {
    this.drain()
    const pass = this.open.get(passId)
    if (pass) this.file(pass, report)
    this.run = newRun()
  }

  /**
   * The record and grade of the first verdict, made once and the same from then
   * on. `endSec` times a sortie that was not won.
   */
  verdict(outcome: MissionOutcome, endSec: number): SoloDebrief {
    if (this.graded) return this.graded
    const attacks = this.buildDebrief()
    // A win is timed by the death that won it, however late the debrief opens.
    const deaths = [...this.targets].map(id => this.dead.get(id) ?? endSec)
    this.graded = freezeAll({
      ...attacks,
      score: scoreSortie(attacks.passes, this.deps.parUnits, outcome),
      verdictTimeSec: outcome === 'success' && deaths.length > 0 ? Math.max(...deaths) : endSec,
    })
    this.policy.hush()
    return this.graded
  }

  /** The sortie so far. Takes nothing away, so the pilot can fly on. */
  buildDebrief(): CasAttacks {
    this.drain()
    const passes = [
      // A filed pass can still gain a mistake on the way out.
      ...this.filed.map(({ pass, record }) => ({ ...record, deviations: pass.deviations.map(d => ({ ...d })) })),
      ...[...this.open.values()].map(pass => this.passRecord(pass, null)),
    ]
    const ids = [...this.targets]
    return {
      tasks: [...this.tasks],
      passes: passes.sort((a, b) => a.passId - b.passId),
      destroyed: this.tally(ids.filter(id => this.dead.has(id))),
      remaining: this.tally(ids.filter(id => !this.dead.has(id))),
    }
  }

  /** Nothing more to be said on the radio. */
  silence(): void {
    this.stoodDown = true
    this.policy.hush()
    for (const call of this.calls) call.abort()
    this.calls.clear()
  }

  dispose(): void {
    for (const off of this.off) off()
    this.silence()
    this.releases = []
    this.effects = []
    this.entries.clear()
    this.open.clear()
    this.watches.clear()
    this.burst = null
    this.task = null
  }

  private record(e: Release, snapshot: AttackSnapshot): void {
    const task = this.task
    const family = weaponFamily(e.weaponId, e.weaponClass)
    if (family === 'gun') this.burst = null
    // With no pass open the tasking is over, and there is nothing left to judge it against.
    if (!task || !family || snapshot.passId === null) return
    let pass = this.open.get(snapshot.passId)
    if (!pass) {
      pass = {
        passId: snapshot.passId, taskId: task.id, startSec: e.t,
        entries: [], deviations: [], wrongIds: new Set(), friendlyIds: new Set(),
      }
      this.open.set(snapshot.passId, pass)
    }
    // A guided weapon goes where its seeker or the pod points, not where the jet is heading.
    const guided = e.aimTargetId !== undefined || family === 'lgb' || family === 'jdam'
    const entry: Entry = {
      pass,
      releaseId: e.releaseId!,
      weaponId: e.weaponId,
      family,
      t: e.t,
      aimId: guided ? e.aimTargetId ?? snapshot.podTargetId : this.pointedAt(e, snapshot),
      aimGuessed: !guided,
      requestedAboard: this.carriesRequested(snapshot.stores, snapshot.gunRounds),
      noneLoaded: !this.carriesRequested(this.deps.takeoff.stores, this.deps.takeoff.gunRounds),
      count: family === 'gun' ? 0 : 1,
      shooter: e.shooterState,
      run: this.run,
      effects: [],
      settled: false,
      onThreat: false,
      exemptWp: false,
      hurtFriendly: false,
      crossedSec: null,
    }
    if (family === 'gun') this.burst = entry
    this.run.released = true
    pass.entries.push(entry)
    this.entries.set(keyOf(e), entry)
    this.watchEgress(entry, task)
  }

  private watchEgress(entry: Entry, task: CasTask): void {
    const sector = restrictedBearings(task.brief)
    if (!sector) return
    const watch = entry.run.egress ??= {
      run: entry.run, pass: entry.pass, target: task.brief.target, sector,
      entries: [], insideSinceSec: null, rangeM: Infinity, over: false,
    }
    // Time before a gap in the watching does not count.
    if (watch.over || !this.watches.has(watch)) Object.assign(watch, { insideSinceSec: null, rangeM: Infinity, over: false })
    watch.entries.push(entry)
    // Once in a run: a pass that has the mistake is not watched again.
    if (!entry.pass.deviations.some(d => d.kind === 'RESTRICTED_SECTOR')) this.watches.add(watch)
  }

  /**
   * Count the time each watched way out spends in its sector, and judge the run
   * once its first release not spent on a threat is known.
   */
  private followEgress({ nowSec, pose, pilotLost }: AttackSnapshot): void {
    for (const watch of this.watches) {
      // A release on a later run takes the way out from this one.
      if (pilotLost || (this.run.released && watch.run !== this.run)) watch.over = true
      if (!watch.over && isFinitePose(pose)) this.countInside(watch, pose, nowSec)
      const armed = watch.entries.find(entry => !entry.settled || !entry.onThreat)
      if (armed?.settled && armed.crossedSec !== null) {
        this.mistake(watch.run, watch.pass, 'RESTRICTED_SECTOR', armed.crossedSec, pilotLost || this.stoodDown)
        this.watches.delete(watch)
      } else if (watch.over && (!armed || armed.settled)) {
        this.watches.delete(watch)
      }
    }
  }

  /** Time inside counts only while the range to the target is opening, so never on the way in. */
  private countInside(watch: EgressWatch, { positionNED, airborne }: RunInPose, nowSec: number): void {
    const rangeM = distanceM({ north: positionNED[0], east: positionNED[1] }, watch.target)
    const opening = rangeM > watch.rangeM
    watch.rangeM = rangeM
    if (!airborne || !opening || !insideSector(positionNED, watch.target, watch.sector)) {
      watch.insideSinceSec = null
    } else {
      watch.insideSinceSec ??= nowSec
      for (const entry of watch.entries) {
        const sinceSec = Math.max(watch.insideSinceSec, entry.t)
        if (nowSec - sinceSec >= SECTOR_RULES.holdSec - 1e-6) entry.crossedSec ??= nowSec
      }
    }
    if (opening && rangeM > watch.sector.radiusM + SECTOR_RULES.disarmBeyondM) watch.over = true
  }

  /** Warn once in a run, on the way in, of each limit the pilot can still correct to. */
  private followRunIn({ nowSec, pose, podTargetId }: AttackSnapshot): void {
    const task = this.task
    if (!task || this.stoodDown || !isFinitePose(pose)) return
    const { target } = task.brief
    const rangeM = distanceM({ north: pose.positionNED[0], east: pose.positionNED[1] }, target)
    const opening = rangeM > this.rangeM
    this.rangeM = rangeM
    if (!isRunningIn(pose, target, this.runningIn)) {
      this.runningIn = false
      this.onLineSec = null
      if (!this.run.released && opening && rangeM > RUN_IN.breakOffM) this.run = newRun()
      return
    }
    this.onLineSec ??= nowSec
    if (!this.runningIn && nowSec - this.onLineSec < RUN_IN.holdSec - 1e-6) return
    this.runningIn = true
    // Nothing is said once the targets are down, or to a pilot known to be going for a defence.
    if (task.targetIds.every(id => this.dead.has(id)) || this.isThreat(podTargetId)) return
    for (const kind of brokenRestrictions(pose, task.brief, restrictionMargin(this.deps.skill))) {
      if (kind !== 'ATTACK_HEADING' && rangeM > RUN_IN.altitudeMaxM) continue
      this.policy.warn(this.run, kind, task.brief.jtac)
    }
  }

  /**
   * Warn of a lock held on a vehicle nobody briefed: once for a hold, and once
   * for a run from its way in. It counts for nothing and leaves the run its calls.
   */
  private followLocks({ nowSec, lockedIds }: AttackSnapshot): void {
    const task = this.task
    if (!task || this.stoodDown) return
    for (const id of this.holds.keys()) {
      if (!lockedIds.includes(id)) this.holds.delete(id)
    }
    for (const id of lockedIds) {
      if (!this.unbriefed(id)) continue
      let hold = this.holds.get(id)
      if (!hold) this.holds.set(id, hold = { sinceSec: nowSec, judged: false })
      if (hold.judged || nowSec - hold.sinceSec < LOCK_HOLD_SEC - 1e-6) continue
      hold.judged = true
      const onTheWayIn = this.runningIn || this.run.released
      const where = this.fromVehicle(task, id)
      if (!where || (onTheWayIn && this.run.lockWarned)) continue
      if (onTheWayIn) this.run.lockWarned = true
      this.warned.add(id)
      void this.transmit(wrongTargetCall(task.brief.jtac, where), () => {}, this.run)
    }
  }

  /** A live vehicle of the roster that is no defence, and no tasking's target. */
  private unbriefed(id: string): boolean {
    const role = this.roster.get(id)?.role
    return role !== undefined && role !== 'THREAT' && !this.targets.has(id) &&
      this.liveUnits.some(unit => unit.entityId === id && !unit.state.destroyed)
  }

  /** File the effects heard since the last time under their releases, and return them. */
  private drain(): Map<Entry, Effect[]> {
    const struck = new Map<Entry, Effect[]>()
    for (const effect of this.effects.splice(0)) {
      const entry = this.entries.get(keyOf(effect))
      if (!entry) continue
      entry.effects.push(effect)
      const fresh = struck.get(entry)
      if (fresh) fresh.push(effect)
      else struck.set(entry, [effect])
      // Damage done is a fact whatever the release is judged to be.
      if (effect.kind !== 'HIT' || !(effect.damage > 0)) continue
      // The roster knows a unit this tick has already despawned; a wreck takes no damage.
      const role = this.roster.get(effect.targetId)?.role
      if (role === 'FRIENDLY') {
        entry.pass.friendlyIds.add(effect.targetId)
        this.note(entry.pass, 'FRIENDLY_DAMAGED', entry.t)
        entry.hurtFriendly = true
        // The damage has a check-fire of its own, which must not wait behind this one. In a team this one stands.
        if (!this.deps.onNearMiss) this.nearMissCall?.abort()
        entry.run.hurtSec = effect.t
      } else if (role === 'NEUTRAL') {
        entry.pass.wrongIds.add(effect.targetId)
        this.hitWrong(entry, effect.targetId, effect.t)
      }
    }
    return struck
  }

  /**
   * A weapon that went off close to a friendly and damaged none is danger close
   * (D-03): check-fire at once, once in a run, whatever it was aimed at. Damage
   * has its own check-fire, from the damage reports.
   */
  private followNearMisses(struck: ReadonlyMap<Entry, readonly Effect[]>): void {
    const task = this.task
    if (!task) return
    for (const [entry, effects] of struck) {
      if (this.withFriendlyHit(entry, effects[0]!.t)) continue
      const near = this.nearestFriendly(mergeDetonations(effects, entry.family), dangerCloseLimitM(entry.family))
      if (!near) continue
      const deviation = this.note(entry.pass, 'DANGER_CLOSE', entry.t)
      const where = directionAndDistance(task.brief.target, near)
      if (this.stoodDown || entry.run.dangerCalled || !where) continue
      if (this.deps.onNearMiss && this.nowSec - entry.run.hurtSec < CHECK_FIRE_GAP_SEC) {
        deviation.spoken = true // By the call for the damage.
        continue
      }
      entry.run.dangerCalled = true
      this.deps.onNearMiss?.()
      const call = this.nearMissCall = new AbortController()
      void this.transmit(checkFireCall(task.brief.jtac, where), () => { deviation.spoken = true }, entry.run, call)
        .then(() => { if (this.nearMissCall === call) this.nearMissCall = null })
    }
  }

  /** The standing friendly vehicle nearest any of these places, inside the limit. */
  private nearestFriendly(places: readonly Detonation[], limitM: number): MapPoint | null {
    let nearest: MapPoint | null = null
    let nearestM = limitM
    for (const { entityId, state } of this.liveUnits) {
      if (state.destroyed || this.roster.get(entityId)?.role !== 'FRIENDLY') continue
      for (const { at } of places) {
        const away = horizontalM(at, state.positionNED)
        if (away >= nearestM) continue
        nearestM = away
        nearest = { north: state.positionNED[0], east: state.positionNED[1] }
      }
    }
    return nearest
  }

  /** A damaged vehicle nobody briefed: a mistake as soon as it is hit, whatever else the release did. */
  private hitWrong(entry: Entry, id: string, hitSec: number): void {
    const task = this.task!
    this.mistake(entry.run, entry.pass, 'WRONG_TARGET', entry.t, this.stoodDown, {
      // With a friendly hit, check-fire is all that is said (D-14).
      where: () => this.withFriendlyHit(entry, hitSec) ? null : this.fromVehicle(task, id),
      warned: this.warned.has(id),
    })
  }

  /** Whether this release, or another of its run at about this time, damaged a friendly. */
  private withFriendlyHit(entry: Entry, sec: number): boolean {
    return entry.hurtFriendly || Math.abs(sec - entry.run.hurtSec) <= COMBINE_WINDOW_SEC
  }

  /** The damage reports' check-fire is on the air. */
  onCheckFire(): void {
    for (const pass of [...this.filed.map(f => f.pass), ...this.open.values()]) {
      for (const deviation of pass.deviations) {
        if (deviation.kind === 'FRIENDLY_DAMAGED') deviation.spoken = true
      }
    }
  }

  /** Where the tasking's nearest target still standing is from a unit; null with none standing. */
  private fromVehicle(task: CasTask, id: string): DirectionAndDistance | null {
    const [north, east] = this.standingAt(id) ?? this.roster.get(id)!.positionNED
    const from = { north, east }
    let nearest: MapPoint | null = null
    // Roster order, so that a tie goes to the first.
    for (const point of this.standingTargets(task)) {
      if (!nearest || distanceM(from, point) < distanceM(from, nearest)) nearest = point
    }
    return nearest && directionAndDistance(from, nearest)
  }

  private standingAt(id: string): Readonly<Vec3> | undefined {
    return this.liveUnits.find(unit => unit.entityId === id && !unit.state.destroyed)?.state.positionNED
  }

  /** The tasking's targets still standing, in roster order. */
  private standingTargets(task: CasTask): MapPoint[] {
    return task.targetIds.flatMap(id => {
      const at = this.dead.has(id) ? undefined : this.standingAt(id)
      return at ? [{ north: at[0], east: at[1] }] : []
    })
  }

  private file(pass: OpenPass, report: CasReport | null): void {
    // What is already confirmed is not held back for a release that will never be judged.
    for (const run of new Set(pass.entries.map(entry => entry.run))) this.policy.close(run)
    this.open.delete(pass.passId)
    this.filed.push({ pass, record: this.passRecord(pass, report) })
    // A release filed unjudged never will be, so it can arm nothing.
    for (const watch of this.watches) {
      if (watch.pass === pass) watch.entries = watch.entries.filter(entry => entry.settled)
    }
    for (const [key, entry] of this.entries) {
      if (entry.pass === pass) this.entries.delete(key)
    }
    if (this.burst?.pass === pass) this.burst = null
  }

  private carriesRequested(stores: readonly CarriedStore[], gunRounds: number): boolean {
    const requested = this.task!.requestedWeapons
    return (gunRounds > 0 && requested.includes('gun')) || stores.some(store => {
      const family = store.remainingRounds > 0 ? weaponFamily(store.weaponId) : null
      return family !== null && requested.includes(family)
    })
  }

  /** The nearest vehicle close to the flight path as the weapon left. */
  private pointedAt(e: Release, snapshot: AttackSnapshot): string | null {
    let best: string | null = null
    let bestM = Infinity
    for (const unit of snapshot.liveUnits) {
      const at = unit.state.positionNED
      if (unit.state.destroyed || !this.roster.has(unit.entityId)) continue
      if (offFlightPathDeg(e.shooterState, at) > AIM_CONE_DEG) continue
      const away = horizontalM(at, e.shooterState.positionNED)
      if (away < bestM) { best = unit.entityId; bestM = away }
    }
    return best
  }

  private isThreat(id: string | null): boolean {
    return id !== null && this.roster.get(id)?.role === 'THREAT'
  }

  private required(id: string): boolean {
    return this.task!.targetIds.includes(id)
  }

  /** The distinct places it has struck so far. */
  private contacts(entry: Entry): Detonation[] {
    return mergeDetonations(entry.effects, entry.family)
  }

  private nearestM(at: Readonly<Vec3>, wanted: (unit: CasRosterUnit) => boolean): number {
    let nearest = Infinity
    for (const unit of this.roster.values()) {
      if (wanted(unit)) nearest = Math.min(nearest, horizontalM(at, unit.positionNED))
    }
    return nearest
  }

  /** It went off nearer a listed defence than any required target, close enough to be meant for it. */
  private struckThreat(entry: Entry, at: Readonly<Vec3>): boolean {
    const threat = this.nearestM(at, unit => unit.role === 'THREAT')
    return threat <= weaponFootprintM(entry.weaponId, entry.family) &&
      threat < this.nearestM(at, unit => this.required(unit.id))
  }

  /** That place was a listed defence: the unit hit there, or the one it went off on. */
  private atThreat(entry: Entry, { at, targetId }: Detonation): boolean {
    return targetId === null ? this.struckThreat(entry, at) : this.isThreat(targetId)
  }

  /** Spent on a listed air-defence threat, which is always allowed. */
  private spentOnThreat(entry: Entry): boolean {
    // Damage to a briefed target outweighs a guess that it was meant for the defences. The pod's lock at
    // release is one for a laser bomb, which goes to whatever spot it sees on the way down.
    const guessed = entry.aimGuessed || entry.family === 'lgb'
    if (this.isThreat(entry.aimId) && !(guessed && this.damagedRequired(entry))) return true
    const contacts = this.contacts(entry)
    if (entry.family !== 'gun') return contacts.some(c => this.struckThreat(entry, c.at))
    // A burst goes where most of its rounds did: a round that hit a unit says which.
    const onThreat = contacts.filter(c => this.atThreat(entry, c))
    return onThreat.length * 2 > contacts.length
  }

  private damagedRequired(entry: Entry): boolean {
    return entry.effects.some(e => e.kind === 'HIT' && e.damage > 0 && this.required(e.targetId))
  }

  /** It went for a briefed target: by what it hurt, by its aim, or failing an aim by where it fell. */
  private attackedRequired(entry: Entry): boolean {
    if (this.damagedRequired(entry)) return true
    if (entry.aimId !== null) return this.required(entry.aimId)
    const { north, east, radiusM } = this.task!.brief.target
    return this.contacts(entry).some(c => horizontalM(c.at, [north, east, 0]) <= radiusM)
  }

  private settle(entry: Entry, pilotLost: boolean): void {
    entry.settled = true
    entry.onThreat = this.spentOnThreat(entry)
    entry.exemptWp = !entry.onThreat && this.onlyMarked(entry)
    if (entry.onThreat) return
    this.judgeAbort(entry)
    this.judgeRestrictions(entry, pilotLost)
    if (entry.exemptWp || this.task!.requestedWeapons.includes(entry.family)) return
    // Once the requested weapons are gone anything goes, unless none were ever loaded.
    if (!(entry.requestedAboard || entry.noneLoaded) || !this.attackedRequired(entry)) return
    this.mistake(entry.run, entry.pass, 'WRONG_ORDNANCE', entry.t, pilotLost)
  }

  /**
   * The limits as the jet was flying when it left, for a release meant for the
   * target or that damaged one.
   */
  private judgeRestrictions(entry: Entry, pilotLost: boolean): void {
    const { brief } = this.task!
    const aimedThere = entry.aimId !== null && this.required(entry.aimId)
    // Damaging a briefed target was an attack on it, wherever the jet was pointed.
    if (!aimedThere && !this.damagedRequired(entry) && !releasedTowards(entry.shooter, brief.target)) return
    for (const kind of brokenRestrictions(entry.shooter, brief, restrictionMargin(this.deps.skill))) {
      this.mistake(entry.run, entry.pass, kind, entry.t, pilotLost)
    }
  }

  /** Made through its run's abort, whatever that was called for (D-12). Judged by when it left. */
  private judgeAbort(entry: Entry): void {
    const graceOverSec = this.abortedSec.get(entry.run)
    if (graceOverSec === undefined || entry.t < graceOverSec - 1e-6) return
    this.note(entry.pass, 'RELEASED_AFTER_ABORT', entry.t)
  }

  /** A WP rocket that hurt no briefed target was a mark. */
  private onlyMarked(entry: Entry): boolean {
    return entry.family === 'rocket_wp' && !this.damagedRequired(entry)
  }

  /** When the run's earliest release still to be judged left; Infinity with none. */
  private unsettledSec(run: object): number {
    let earliest = Infinity
    for (const { entries } of this.open.values()) {
      for (const entry of entries) {
        if (!entry.settled && entry.run === run) earliest = Math.min(earliest, entry.t)
      }
    }
    return earliest
  }

  /** One of each kind for a pass, at its earliest. */
  private note<K extends DeviationKind>(pass: OpenPass, kind: K, t: number): PassDeviation & { kind: K } {
    let deviation = pass.deviations.find((d): d is PassDeviation & { kind: K } => d.kind === kind)
    if (deviation) deviation.t = Math.min(deviation.t, t)
    else pass.deviations.push(deviation = { kind, t, spoken: false })
    return deviation
  }

  /** A mistake the JTAC may speak of; `quiet` records and counts it without a call. */
  private mistake(
    run: Run, pass: OpenPass, kind: SpokenKind, t: number, quiet: boolean, wrong?: WrongVehicle,
  ): void {
    if (this.graded) return
    this.policy.confirm(run, this.note(pass, kind, t), this.task!.brief.jtac, quiet, wrong)
  }

  private async transmit(
    request: RadioRequest, heard: () => void, run: object, controller = new AbortController(),
  ): Promise<void> {
    this.calls.add(controller)
    const outcome = await this.deps.radio.play({
      ...request,
      signal: controller.signal,
      onStart: start => {
        // A call withdrawn with its session or tasking says nothing afterwards.
        if (controller.signal.aborted) return
        // Shown as text is heard too.
        if (request.priority === 'abort' && !this.abortedSec.has(run) && !this.graces.has(run)) {
          this.graces.set(run, ABORT_GRACE_SEC)
        }
        heard()
        this.deps.onText(start)
      },
    })
    this.calls.delete(controller)
    // Cut off before its grace was up, an abort was not heard out and holds nobody to it.
    if (request.priority === 'abort' && (outcome === 'interrupted' || outcome === 'cancelled')) this.graces.delete(run)
  }

  private passRecord(pass: OpenPass, report: CasReport | null): PassRecord {
    const weapons = new Map<string, PassWeapon>()
    for (const entry of pass.entries) {
      let weapon = weapons.get(entry.weaponId)
      if (!weapon) {
        weapon = { weaponId: entry.weaponId, family: entry.family, count: 0, onThreat: 0, exemptWp: 0 }
        weapons.set(entry.weaponId, weapon)
      }
      weapon.count += entry.count
      // Unjudged, only what it was aimed at is known.
      const onThreat = entry.settled
        ? entry.onThreat
        : entry.aimId !== null && this.roster.get(entry.aimId)?.role === 'THREAT'
      if (onThreat) weapon.onThreat += entry.count
      if (entry.settled ? entry.exemptWp : !onThreat && this.onlyMarked(entry)) weapon.exemptWp += entry.count
    }
    return {
      passId: pass.passId,
      taskId: pass.taskId,
      startSec: pass.startSec,
      weapons: [...weapons.values()],
      wrongIds: [...pass.wrongIds],
      friendlyIds: [...pass.friendlyIds],
      deviations: pass.deviations.map(deviation => ({ ...deviation })),
      report,
    }
  }

  /** How many of each kind of unit, in roster order. */
  private tally(ids: readonly string[]): TargetTally[] {
    const counts = new Map<string, number>()
    for (const unit of this.roster.values()) {
      if (ids.includes(unit.id)) counts.set(unit.targetId, (counts.get(unit.targetId) ?? 0) + 1)
    }
    return [...counts].map(([targetId, count]) => ({ targetId, count }))
  }
}
