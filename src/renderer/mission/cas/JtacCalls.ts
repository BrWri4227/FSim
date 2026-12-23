/**
 * The JTAC's calls about how an attack is flown, as radio requests. The text and
 * the clip ids come from the same parts, so what is shown and what is said agree.
 */
import type { RadioRequest } from '../../audio/RadioVoice'
import { jtacCall, sentence, type CallPart } from './CasCalls'
import type { DeviationKind } from './casDebrief'

/** How old a call about a release may be and still go on the air. */
export const ATTACK_CALL_MAX_AGE_SEC = 5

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

/** Every part these calls are made of; tools/tts/cas11.json holds the same, as for CAS_CALL_PARTS. */
export const JTAC_CALL_PARTS: readonly CallPart[] = [
  WHY_ORDNANCE_MID, WHY_ORDNANCE_END, WHY_HEADING_MID, WHY_HEADING_END, WHY_MIN_MID, WHY_MIN_END,
  WHY_MAX_MID, WHY_MAX_END, WHY_SECTOR_MID, WHY_SECTOR_END,
]

const REASONS: Record<DeviationKind, CallPart> = {
  WRONG_ORDNANCE: WHY_ORDNANCE_END,
  ATTACK_HEADING: WHY_HEADING_END,
  MIN_ALTITUDE: WHY_MIN_END,
  MAX_ALTITUDE: WHY_MAX_END,
  RESTRICTED_SECTOR: WHY_SECTOR_END,
}

/**
 * The call for one kind of mistake, and the early warning of it on the run-in.
 * No key: a newer call must not replace one nobody has heard.
 */
export function deviationRequest(kind: DeviationKind, jtac: string): RadioRequest {
  return {
    speaker: 'jtac', ...jtacCall(jtac, sentence(REASONS[kind])),
    priority: 'urgent', maxAgeSec: ATTACK_CALL_MAX_AGE_SEC,
  }
}

/** Every call this module can put on the air. A new call is added here, so its clips are checked. */
export function reachableCalls(jtac: string): readonly RadioRequest[] {
  return (Object.keys(REASONS) as DeviationKind[]).map(kind => deviationRequest(kind, jtac))
}
