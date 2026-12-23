/**
 * Judges how the player attacks on a solo CAS sortie, one release at a time.
 *
 * The bus listeners only buffer. `tick` runs at the session's comms step, before
 * the damage report's, on what is left aboard and in the air after that tick. A
 * release is filed under its releaseId and judged only once that id is no longer
 * outstanding, so an effect that is still to come can never retract a call.
 */
import type { RadioStart } from '../../audio/RadioVoice'
import type { CombatEventBus } from '../../combat/CombatEventBus'
import type { CombatEvent } from '../../combat/CombatEvents'
import type { PlayerAircraft } from '../../entities/PlayerAircraft'
import type { Vec3 } from '../../types/common'
import type { LoadedStore } from '../../types/weapons'
import { AIM_CONE_DEG, weaponFamily, weaponFootprintM, type WeaponFamily } from './attackRules'
import type { BriefRadio } from './BriefSequencer'
import type { CasReport } from './CasBda'
import type { CasRosterUnit, CasTask } from './CasCatalog'
import type { CasDebrief, DeviationKind, PassDeviation, PassRecord, PassWeapon } from './casDebrief'
import { wrongOrdnanceRequest } from './JtacCalls'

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
  liveUnits: readonly LiveUnit[]
  /** Stores and gun bursts with an effect still to come. */
  unresolvedReleaseIds: ReadonlySet<string>
  /** The vehicle the targeting pod holds; null while it has none or is masked. */
  podTargetId: string | null
  /** The pass CasBda has open. */
  passId: number | null
}

export function attackSnapshot(
  nowSec: number, jet: PlayerAircraft, liveUnits: readonly LiveUnit[], passId: number | null,
): AttackSnapshot {
  const pod = jet.targetingPod?.state
  return {
    nowSec,
    stores: jet.state.loadedStores,
    gunRounds: jet.gun.getRoundsRemaining(),
    liveUnits,
    unresolvedReleaseIds: new Set([
      ...jet.bombs.unresolvedReleaseIds, ...jet.rockets.unresolvedReleaseIds, ...jet.gun.unresolvedReleaseIds,
      ...jet.missiles.getMissiles().map(missile => missile.id),
    ]),
    podTargetId: pod && !pod.masked ? pod.lockedEntityId : null,
    passId,
  }
}

export interface AttackAssessorDeps {
  bus: CombatEventBus
  /** Whose releases are judged. */
  shooterId: string
  radio: Pick<BriefRadio, 'play'>
  /** Show a call on the comms line. */
  onText: (start: RadioStart) => void
}

type Release = Extract<CombatEvent, { kind: 'RELEASE' }>
type Effect = Extract<CombatEvent, { kind: 'HIT' | 'IMPACT' }>

interface Entry {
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
  count: number
  effects: Effect[]
  settled: boolean
  onThreat: boolean
}

interface OpenPass {
  passId: number
  taskId: string
  startSec: number
  entries: Entry[]
  deviations: PassDeviation[]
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
  /** Units of every tasking so far, so one despawned this tick is still known. */
  private readonly roster = new Map<string, CasRosterUnit>()
  private releases: Release[] = []
  private effects: Effect[] = []
  private readonly entries = new Map<string, Entry>()
  private readonly open = new Map<number, OpenPass>()
  private readonly filed: PassRecord[] = []
  private readonly calls = new Set<AbortController>()
  private readonly off: (() => void)[]

  constructor(private readonly deps: AttackAssessorDeps) {
    const { bus, shooterId } = deps
    const effect = (e: Effect) => {
      if (e.shooterId === shooterId && e.releaseId !== undefined) this.effects.push(e)
    }
    this.off = [
      bus.on('RELEASE', e => {
        if (e.shooterId === shooterId && e.releaseId !== undefined) this.releases.push(e)
      }),
      bus.on('HIT', effect),
      bus.on('IMPACT', effect),
    ]
  }

  /** Judge by a new tasking from now on. */
  startTask(task: CasTask): void {
    this.task = task
    for (const unit of task.roster) this.roster.set(unit.id, unit)
  }

  /** One sim step, after this tick's events. */
  tick(snapshot: AttackSnapshot): void {
    for (const release of this.releases.splice(0)) this.record(release, snapshot)
    this.drain()
    for (const pass of this.open.values()) {
      for (const entry of pass.entries) {
        if (!entry.settled && !snapshot.unresolvedReleaseIds.has(entry.releaseId)) this.settle(pass, entry)
      }
    }
  }

  /** CasBda closed the pass: file it and forget its releases. */
  onPassClosed(passId: number, _taskId: string, _closedSec: number, report: CasReport): void {
    this.drain()
    const pass = this.open.get(passId)
    if (!pass) return
    this.open.delete(passId)
    this.filed.push(this.passRecord(pass, report))
    for (const [key, entry] of this.entries) {
      if (pass.entries.includes(entry)) this.entries.delete(key)
    }
  }

  /** The sortie so far. Takes nothing away, so the pilot can fly on. */
  buildDebrief(): CasDebrief {
    this.drain()
    const passes = [...this.filed, ...[...this.open.values()].map(pass => this.passRecord(pass, null))]
    return { passes: passes.sort((a, b) => a.passId - b.passId) }
  }

  /** Nothing more to be said on the radio. */
  silence(): void {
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
    this.task = null
  }

  private record(e: Release, snapshot: AttackSnapshot): void {
    const task = this.task
    const family = weaponFamily(e.weaponId, e.weaponClass)
    // With no pass open the tasking is over, and there is nothing left to judge it against.
    if (!task || !family || snapshot.passId === null) return
    let pass = this.open.get(snapshot.passId)
    if (!pass) {
      pass = { passId: snapshot.passId, taskId: task.id, startSec: e.t, entries: [], deviations: [] }
      this.open.set(snapshot.passId, pass)
    }
    // A guided weapon goes where its seeker or the pod points, not where the jet is heading.
    const guided = e.aimTargetId !== undefined || family === 'lgb' || family === 'jdam'
    const entry: Entry = {
      releaseId: e.releaseId!,
      weaponId: e.weaponId,
      family,
      t: e.t,
      aimId: guided ? e.aimTargetId ?? snapshot.podTargetId : this.pointedAt(e, snapshot),
      aimGuessed: !guided,
      requestedAboard: this.carriesRequested(snapshot.stores, snapshot.gunRounds),
      count: 1,
      effects: [],
      settled: false,
      onThreat: false,
    }
    pass.entries.push(entry)
    this.entries.set(keyOf(e), entry)
  }

  private drain(): void {
    for (const effect of this.effects.splice(0)) this.entries.get(keyOf(effect))?.effects.push(effect)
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

  private required(id: string): boolean {
    return this.task!.targetIds.includes(id)
  }

  /** Where the release went off. */
  private detonations(entry: Entry): Readonly<Vec3>[] {
    return entry.effects.map(effect => effect.impactNED)
  }

  private nearestM(at: Readonly<Vec3>, wanted: (unit: CasRosterUnit) => boolean): number {
    let nearest = Infinity
    for (const unit of this.roster.values()) {
      if (wanted(unit)) nearest = Math.min(nearest, horizontalM(at, unit.positionNED))
    }
    return nearest
  }

  /** Spent on a listed air-defence threat, which is always allowed. */
  private spentOnThreat(entry: Entry): boolean {
    // Damage to a briefed target outweighs a guess that it was meant for the defences.
    if (entry.aimId !== null && this.roster.get(entry.aimId)?.role === 'THREAT' &&
      !(entry.aimGuessed && this.damagedRequired(entry))) return true
    const footprint = weaponFootprintM(entry.weaponId, entry.family)
    return this.detonations(entry).some(at => {
      const threat = this.nearestM(at, unit => unit.role === 'THREAT')
      return threat <= footprint && threat < this.nearestM(at, unit => this.required(unit.id))
    })
  }

  private damagedRequired(entry: Entry): boolean {
    return entry.effects.some(e => e.kind === 'HIT' && e.damage > 0 && this.required(e.targetId))
  }

  /** It went for a briefed target: by what it hurt, by its aim, or failing an aim by where it fell. */
  private attackedRequired(entry: Entry): boolean {
    if (this.damagedRequired(entry)) return true
    if (entry.aimId !== null) return this.required(entry.aimId)
    const { north, east, radiusM } = this.task!.brief.target
    return this.detonations(entry).some(at => horizontalM(at, [north, east, 0]) <= radiusM)
  }

  private settle(pass: OpenPass, entry: Entry): void {
    entry.settled = true
    entry.onThreat = this.spentOnThreat(entry)
    if (entry.onThreat || this.task!.requestedWeapons.includes(entry.family)) return
    if (!entry.requestedAboard || !this.attackedRequired(entry)) return
    this.mistake(pass, 'WRONG_ORDNANCE', entry.t)
  }

  /** One of each kind for a pass, called once. */
  private mistake(pass: OpenPass, kind: DeviationKind, t: number): void {
    const known = pass.deviations.find(d => d.kind === kind)
    if (known) {
      known.t = Math.min(known.t, t)
      return
    }
    const deviation: PassDeviation = { kind, t, spoken: false }
    pass.deviations.push(deviation)
    void this.say(deviation)
  }

  private async say(deviation: PassDeviation): Promise<void> {
    const controller = new AbortController()
    this.calls.add(controller)
    await this.deps.radio.play({
      ...wrongOrdnanceRequest(this.task!.brief.jtac),
      signal: controller.signal,
      onStart: start => {
        deviation.spoken = true
        this.deps.onText(start)
      },
    })
    this.calls.delete(controller)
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
      if (entry.onThreat) weapon.onThreat += entry.count
    }
    return {
      passId: pass.passId,
      taskId: pass.taskId,
      startSec: pass.startSec,
      weapons: [...weapons.values()],
      deviations: pass.deviations.map(deviation => ({ ...deviation })),
      report,
    }
  }
}
