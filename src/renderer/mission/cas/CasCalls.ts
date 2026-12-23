/**
 * The JTAC's short CAS calls, put together from reusable clips. Each part
 * carries its comms text, spoken form and clip id, so what is shown and what is
 * said come from one place. tools/tts/cas11.json holds the same parts for the
 * generator; CasRadio.test.ts fails until the two agree.
 */
import { COMPASS, bearingDeg, compass, distanceM, type MapPoint } from './Brief'

export interface CallPart {
  /** Id in radioManifest.json. */
  clipId: string
  phrase: string
  spoken: string
}

/** Part of a call. `parts` is null when there is no clip for it, so the call is text only. */
export interface CallSentence {
  phrase: string
  parts: readonly CallPart[] | null
}

/** A call ready for the radio. */
export interface CasCall {
  text: string
  clips: string[]
}

const part = (id: string, phrase: string, spoken: string): CallPart => ({ clipId: `jtac.${id}`, phrase, spoken })

export const MARK_ON_THE_WAY = part('mark_on_the_way', 'Mark on the way', 'Mark on the way.')
export const MARK_ON_TOP = part('mark_on_top', 'Mark on top', 'Mark on top.')
/** What an offset is measured from. */
export const FROM_MARK = part('from_mark', 'From mark', 'From mark,')

const direction = (name: string): CallPart => part(`dir_${name.replace(' ', '_')}`, name, `${name},`)

/** Offsets are called to the nearest step; less than half a step has no direction. */
export const DISTANCE_STEP_M = 50
/** The distances that have a clip. Add to this as a longer call needs one. */
const DISTANCES: Record<number, CallPart> = Object.fromEntries(
  ([[50, 'fifty'], [100, 'one hundred'], [150, 'one hundred fifty']] as const)
    .map(([metres, words]) => [metres, part(`m_${metres}`, words, `${words}.`)]),
)

/** Every part a call can be made of. */
export const CAS_CALL_PARTS: readonly CallPart[] = [
  MARK_ON_THE_WAY, MARK_ON_TOP, FROM_MARK, ...COMPASS.map(direction), ...Object.values(DISTANCES),
]

export const sentence = (only: CallPart): CallSentence => ({ phrase: only.phrase, parts: [only] })

/** "From mark, north one hundred": where `to` is from `from`. Null when they coincide. */
export function offsetSentence(reference: CallPart, from: MapPoint, to: MapPoint): CallSentence | null {
  const metres = Math.round(distanceM(from, to) / DISTANCE_STEP_M) * DISTANCE_STEP_M
  if (!(metres > 0)) return null
  const way = direction(compass(bearingDeg(from, to)))
  const far = DISTANCES[metres]
  return {
    phrase: `${reference.phrase}, ${way.phrase} ${far?.phrase ?? `${metres} metres`}`,
    parts: far ? [reference, way, far] : null,
  }
}

/** The sentences as one transmission from the JTAC. */
export function jtacCall(jtac: string, ...sentences: (CallSentence | null)[]): CasCall {
  const said = sentences.filter(s => s !== null)
  return {
    text: `${jtac}: ${said.map(s => s.phrase).join('. ')}`,
    clips: said.every(s => s.parts) ? said.flatMap(s => s.parts!.map(p => p.clipId)) : [],
  }
}
