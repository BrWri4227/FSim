/**
 * The JTAC's calls about how an attack is flown: the radio requests, and when one
 * is made. The text and the clip ids come from the same parts, so what is shown
 * and what is said agree.
 *
 * A run is one approach. Each kind of mistake is spoken of once in it, whether
 * as the early warning or in the run's one mistake call, which takes every
 * mistake within COMBINE_WINDOW_SEC of the first (D-13). A kind that was a
 * mistake on another run of the sortie is an abort (D-11). Only a confirmed
 * mistake counts: a warning the pilot heeds does not.
 *
 * A call about a wrong vehicle ends with where the target is from it (D-04). A
 * hit on a vehicle warned of while locked is called whatever the run has had.
 *
 * Check-fire is its own call, outside all of that (D-14).
 */
import type { RadioRequest } from '../../audio/RadioVoice'
import { COMBINE_WINDOW_SEC, CORRECTION_MAX_M, JTAC_CALL_MAX_AGE_SEC } from './attackRules'
import { bearingDeg, compass, COMPASS, distanceM, sayHundreds, type MapPoint } from './Brief'
import {
  DISTANCES, direction, jtacCall, reportSentences, sentence, type CallPart, type CallSentence, type PassEffect,
} from './CasCalls'
import type { PassDeviation, SpokenKind } from './casDebrief'

/** Absorbs rounding in the summed sim steps. */
const EPSILON_SEC = 1e-6

/** Leads an escalated call. */
export const ABORT: CallPart = {
  clipId: 'jtac.abort', phrase: 'Abort, abort, abort', spoken: 'Abort, abort, abort.',
}

/** A reason said before another one, so the voice carries on. */
export const WHY_ORDNANCE_MID: CallPart = {
  clipId: 'jtac.why_ordnance_mid', phrase: 'wrong ordnance', spoken: 'wrong ordnance,',
}
/** The same reason as the last or only one. */
export const WHY_ORDNANCE_END: CallPart = {
  clipId: 'jtac.why_ordnance_end', phrase: 'Wrong ordnance.', spoken: 'Wrong ordnance.',
}

export const WHY_HEADING_MID: CallPart = {
  clipId: 'jtac.why_heading_mid', phrase: 'off heading', spoken: 'off heading,',
}
export const WHY_HEADING_END: CallPart = {
  clipId: 'jtac.why_heading_end', phrase: 'Off heading.', spoken: 'Off heading.',
}
export const WHY_MIN_MID: CallPart = {
  clipId: 'jtac.why_min_mid', phrase: 'below minimum', spoken: 'below minimum,',
}
export const WHY_MIN_END: CallPart = {
  clipId: 'jtac.why_min_end', phrase: 'Below minimum.', spoken: 'Below minimum.',
}
export const WHY_MAX_MID: CallPart = {
  clipId: 'jtac.why_max_mid', phrase: 'above maximum', spoken: 'above maximum,',
}
export const WHY_MAX_END: CallPart = {
  clipId: 'jtac.why_max_end', phrase: 'Above maximum.', spoken: 'Above maximum.',
}
export const WHY_SECTOR_MID: CallPart = {
  clipId: 'jtac.why_sector_mid', phrase: 'restricted area', spoken: 'restricted area,',
}
export const WHY_SECTOR_END: CallPart = {
  clipId: 'jtac.why_sector_end', phrase: 'Restricted area.', spoken: 'Restricted area.',
}

export const WHY_TARGET_MID: CallPart = {
  clipId: 'jtac.why_target_mid', phrase: 'wrong target', spoken: 'wrong target,',
}
export const WHY_TARGET_END: CallPart = {
  clipId: 'jtac.why_target_end', phrase: 'Wrong target.', spoken: 'Wrong target.',
}
/** A vehicle only locked, and one a weapon has damaged (D-01). */
const WRONG_LOCK: CallPart = {
  clipId: 'jtac.wrong_lock', phrase: 'Negative, wrong target', spoken: 'Negative, wrong target.',
}
const WRONG_HIT: CallPart = {
  clipId: 'jtac.wrong_hit', phrase: 'Negative! You are hitting the wrong target',
  spoken: 'Negative! You are hitting the wrong target.',
}
const FROM_VEHICLE: CallPart = {
  clipId: 'jtac.from_vehicle', phrase: 'From that vehicle, target is', spoken: 'From that vehicle, target is',
}
const FROM_HITS: CallPart = { clipId: 'jtac.from_hits', phrase: 'From hits,', spoken: 'From hits,' }
const CHECKFIRE_FRIENDLIES: CallPart = {
  clipId: 'jtac.checkfire_friendlies', phrase: 'Check fire! Friendlies', spoken: 'Check fire! Friendlies',
}

/** A round distance in words, as the comms line shows it and, at the end, as it is said. */
const distanceWords = (metres: number): string => sayHundreds(metres).replace(/fife/g, 'five').replace(/niner/g, 'nine')

/** Past the distances of CAS_CALL_PARTS: the hundreds to nine hundred, then the thousands. */
const FAR_DISTANCES: Record<number, CallPart> = Object.fromEntries(
  [600, 700, 800, 900, ...Array.from({ length: 9 }, (_, i) => (i + 1) * 1000)].map(metres => [metres, {
    clipId: `jtac.m_${metres}`, phrase: distanceWords(metres),
    spoken: metres < 1000 ? `${sayHundreds(metres)}.` : sayHundreds(metres),
  }]),
)

/** Where one thing is from another, as a call gives it. */
export interface DirectionAndDistance {
  /** One of the eight compass points. */
  direction: string
  metres: number
}

/** To the nearest 100 m, or 50 m under 75 m; null for a position that is not one. */
export function directionAndDistance(from: MapPoint, to: MapPoint): DirectionAndDistance | null {
  const far = distanceM(from, to)
  if (!Number.isFinite(far)) return null
  return { direction: compass(bearingDeg(from, to)), metres: far < 75 ? 50 : Math.round(far / 100) * 100 }
}

/** The clips for a distance; null past the longest, which leaves the call as text. */
function distanceParts(metres: number): CallPart[] | null {
  const rest = metres < 1000 ? metres : metres % 1000
  const thousands = metres - rest
  const parts = [thousands ? FAR_DISTANCES[thousands] : null, rest ? DISTANCES[rest] ?? FAR_DISTANCES[rest] : null]
    .filter(part => part !== null)
  return parts.every(part => part !== undefined) ? parts : null
}

/** "<lead> north three hundred.", with `pause` shown after the direction. */
function located(lead: CallPart, { direction: way, metres }: DirectionAndDistance, pause = ''): CallSentence {
  const far = distanceParts(metres)
  return {
    phrase: `${lead.phrase} ${way}${pause} ${metres === 50 ? DISTANCES[50]!.phrase : distanceWords(metres)}.`,
    parts: far && [lead, direction(way), ...far],
  }
}

const fromVehicle = (where: DirectionAndDistance): CallSentence => located(FROM_VEHICLE, where)

/** "From hits, north one hundred": the correction, as one sentence of a damage report (D-10). */
export function fromHitsSentence(where: DirectionAndDistance): CallSentence {
  const { phrase, parts } = located(FROM_HITS, where)
  // The calls join their sentences with a full stop of their own.
  return { phrase: phrase.replace(/\.$/, ''), parts }
}

/** A near miss of the friendlies, who are `where` from the target. No key and no age limit: it is always said. */
export function checkFireCall(jtac: string, where: DirectionAndDistance): RadioRequest {
  return { speaker: 'jtac', ...jtacCall(jtac, located(CHECKFIRE_FRIENDLIES, where, ',')), priority: 'checkfire' }
}

/** The warning for a lock held on a wrong vehicle. It never escalates: only a hit counts. */
export function wrongTargetCall(jtac: string, where: DirectionAndDistance): RadioRequest {
  return {
    speaker: 'jtac', ...jtacCall(jtac, sentence(WRONG_LOCK), fromVehicle(where)),
    priority: 'urgent', maxAgeSec: JTAC_CALL_MAX_AGE_SEC,
  }
}

/** Every part these calls are made of; tools/tts/cas11.json holds the same, as for CAS_CALL_PARTS. */
export const JTAC_CALL_PARTS: readonly CallPart[] = [
  ABORT, WHY_ORDNANCE_MID, WHY_ORDNANCE_END, WHY_HEADING_MID, WHY_HEADING_END, WHY_MIN_MID, WHY_MIN_END,
  WHY_MAX_MID, WHY_MAX_END, WHY_SECTOR_MID, WHY_SECTOR_END, WHY_TARGET_MID, WHY_TARGET_END,
  WRONG_LOCK, WRONG_HIT, FROM_VEHICLE, FROM_HITS, CHECKFIRE_FRIENDLIES, ...Object.values(FAR_DISTANCES),
]

/** `order`: where the reason comes in a combined call. */
const REASONS: Record<SpokenKind, { order: number; mid: CallPart; end: CallPart }> = {
  WRONG_ORDNANCE: { order: 4, mid: WHY_ORDNANCE_MID, end: WHY_ORDNANCE_END },
  ATTACK_HEADING: { order: 0, mid: WHY_HEADING_MID, end: WHY_HEADING_END },
  MIN_ALTITUDE: { order: 1, mid: WHY_MIN_MID, end: WHY_MIN_END },
  MAX_ALTITUDE: { order: 2, mid: WHY_MAX_MID, end: WHY_MAX_END },
  RESTRICTED_SECTOR: { order: 3, mid: WHY_SECTOR_MID, end: WHY_SECTOR_END },
  // Last, so that the direction follows its reason.
  WRONG_TARGET: { order: 5, mid: WHY_TARGET_MID, end: WHY_TARGET_END },
}

/** "Off heading, below minimum.": the reasons as one sentence, in their own order. */
function reasonSentence(kinds: readonly SpokenKind[]): CallSentence {
  const reasons = [...kinds].sort((a, b) => REASONS[a].order - REASONS[b].order).map(kind => REASONS[kind])
  const parts = reasons.map((reason, i) => i < reasons.length - 1 ? reason.mid : reason.end)
  const said = parts.map(part => part.phrase.charAt(0).toLowerCase() + part.phrase.slice(1)).join(', ')
  return { phrase: said.charAt(0).toUpperCase() + said.slice(1), parts }
}

/**
 * The call for one or more mistakes, or for the early warning of one. `where` is
 * given with a wrong vehicle. No key: a newer call must not replace one nobody
 * has heard.
 */
export function deviationRequest(
  kinds: readonly SpokenKind[], jtac: string, abort = false, where?: DirectionAndDistance,
): RadioRequest {
  // A wrong vehicle on its own has fuller words; after an abort it is a reason like any other.
  const reasons = !abort && kinds.join() === 'WRONG_TARGET' ? sentence(WRONG_HIT) : reasonSentence(kinds)
  const said = jtacCall(
    jtac, abort ? sentence(ABORT) : null,
    // The calls join their sentences with a full stop of their own.
    where ? { ...reasons, phrase: reasons.phrase.replace(/\.$/, '') } : reasons,
    where ? fromVehicle(where) : null,
  )
  return { speaker: 'jtac', ...said, priority: abort ? 'abort' : 'urgent', maxAgeSec: JTAC_CALL_MAX_AGE_SEC }
}

/** Every distance with a clip, and one made of two, each in one direction or another. */
const SAMPLE_REFERENCES: readonly DirectionAndDistance[] = [
  50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000,
].map((metres, i) => ({ direction: COMPASS[i % COMPASS.length]!, metres }))
/** The reference a set of reasons with a wrong vehicle is listed with. */
const SAMPLE_WHERE: DirectionAndDistance = { direction: 'north', metres: 300 }

/** Every distance a correction can be. */
const CORRECTION_DISTANCES = [50, ...Array.from({ length: CORRECTION_MAX_M / 100 }, (_, i) => (i + 1) * 100)]
/** The reports a correction can be part of: those of a pass that destroyed no target. */
const CORRECTED_EFFECTS: readonly PassEffect[] = ['damaged', 'other', 'none']

/** A damage report with each correction, the effects and directions in turn. */
const correctedReports = (jtac: string): RadioRequest[] => CORRECTION_DISTANCES.map((metres, i) => ({
  speaker: 'jtac',
  ...jtacCall(jtac, ...reportSentences(
    CORRECTED_EFFECTS[i % CORRECTED_EFFECTS.length]!, [], [{ targetId: 't90', count: 2 }],
    fromHitsSentence({ direction: COMPASS[i % COMPASS.length]!, metres }),
  )),
}))

/**
 * Every call this module can put on the air or has words in. A new call is added
 * here, so its clips are checked.
 */
export function reachableCalls(jtac: string): readonly RadioRequest[] {
  const kinds = Object.keys(REASONS) as SpokenKind[]
  /** Every set of reasons but the empty one, a bit of `mask` for each. */
  const sets = Array.from({ length: (1 << kinds.length) - 1 }, (_, i) =>
    kinds.filter((_, bit) => (i + 1) & (1 << bit)))
  const mistakes = [false, true].flatMap(abort => sets.map(set =>
    deviationRequest(set, jtac, abort, set.includes('WRONG_TARGET') ? SAMPLE_WHERE : undefined)))
  return [...mistakes, ...SAMPLE_REFERENCES.flatMap(where =>
    [wrongTargetCall(jtac, where), checkFireCall(jtac, where)]), ...correctedReports(jtac)]
}

type SpokenDeviation = PassDeviation & { kind: SpokenKind }

/** A confirmed mistake waiting to be said. The pass's own record, so its time stays true. */
interface Due {
  deviation: SpokenDeviation
  jtac: string
  wrong?: WrongVehicle
}

/** The vehicle a wrong-target mistake is about, asked when its call is made. */
export interface WrongVehicle {
  /** Where the target is from it now; null with none left, and then nothing is said of it. */
  where: () => DirectionAndDistance | null
  /** It was warned of while locked, so its hit is owed a call (D-13 does not hold it back). */
  warned: boolean
}

interface RunCalls {
  /** Kinds warned of or confirmed on this run. */
  told: Set<SpokenKind>
  due: Due[]
  /** The run has had its mistake call. */
  called: boolean
}

/** Decides what is said about each run, over one sortie. A run is any object that stands for it. */
export class JtacCallPolicy {
  private readonly runs = new Map<object, RunCalls>()
  /** The runs each kind has been a mistake on. */
  private readonly mistakes = new Map<SpokenKind, Set<object>>()

  /** `say` puts a request about `run` on the air and runs `heard` if it gets there. */
  constructor(private readonly say: (request: RadioRequest, heard: () => void, run: object) => void) {}

  /** The early warning of a limit, said at once and on its own. It counts for nothing. */
  warn(run: object, kind: SpokenKind, jtac: string): void {
    const { told } = this.of(run)
    if (told.has(kind)) return
    told.add(kind)
    this.say(deviationRequest([kind], jtac, this.repeated(kind, run)), () => {}, run)
  }

  /** A mistake that can no longer be taken back. `quiet` counts it and never says it. */
  confirm(run: object, deviation: SpokenDeviation, jtac: string, quiet: boolean, wrong?: WrongVehicle): void {
    const { kind } = deviation
    this.mistakes.set(kind, (this.mistakes.get(kind) ?? new Set()).add(run))
    const calls = this.of(run)
    if (!quiet && !calls.told.has(kind) && (!calls.called || wrong?.warned)) {
      calls.due.push({ deviation, jtac, wrong })
    }
    calls.told.add(kind)
  }

  /**
   * Make the calls whose window has closed. `unsettledSec` is the time of a run's
   * earliest release still to be judged, which may yet move or join the window.
   */
  tick(nowSec: number, unsettledSec: (run: object) => number): void {
    for (const [run, { due }] of this.runs) {
      if (due.length === 0) continue
      const endSec = windowEndSec(due)
      if (nowSec >= endSec - 2 * EPSILON_SEC && unsettledSec(run) > endSec) this.speak(run)
    }
  }

  /** The run's pass is being filed: call what is confirmed now. */
  close(run: object): void {
    this.speak(run)
  }

  /** Nothing waiting is to be said. */
  hush(): void {
    for (const calls of this.runs.values()) calls.due.length = 0
  }

  private speak(run: object): void {
    const calls = this.of(run)
    const due = calls.due.splice(0)
    if (due.length === 0) return
    const endSec = windowEndSec(due)
    this.call(run, due.filter(({ deviation }) => deviation.t <= endSec))
    // Later mistakes are for the debrief, but for a warned vehicle's hit.
    this.call(run, due.filter(({ deviation, wrong }) => deviation.t > endSec && wrong?.warned))
  }

  /** One call for these mistakes of a run. */
  private call(run: object, due: readonly Due[]): void {
    let where: DirectionAndDistance | undefined
    const said = due.filter(({ wrong }) => {
      if (!wrong) return true
      where = wrong.where() ?? undefined
      return where !== undefined
    })
    if (said.length === 0) return
    const kinds = said.map(({ deviation }) => deviation.kind)
    this.of(run).called = true
    this.say(
      deviationRequest(kinds, said[0]!.jtac, kinds.some(kind => this.repeated(kind, run)), where),
      () => { for (const { deviation } of said) deviation.spoken = true },
      run,
    )
  }

  /** The kind was already a mistake on some other run. */
  private repeated(kind: SpokenKind, run: object): boolean {
    const runs = this.mistakes.get(kind)
    return runs !== undefined && (runs.size > 1 || !runs.has(run))
  }

  private of(run: object): RunCalls {
    let calls = this.runs.get(run)
    if (!calls) {
      calls = { told: new Set(), due: [], called: false }
      this.runs.set(run, calls)
    }
    return calls
  }
}

/** The last instant a mistake can have and still be in the call. */
const windowEndSec = (due: readonly Due[]): number =>
  Math.min(...due.map(({ deviation }) => deviation.t)) + COMBINE_WINDOW_SEC + EPSILON_SEC
