/**
 * The JTAC's calls about how an attack is flown, as radio requests. The text and
 * the clip ids come from the same parts, so what is shown and what is said agree.
 */
import type { RadioRequest } from '../../audio/RadioVoice'
import { jtacCall, sentence, type CallPart } from './CasCalls'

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

/** Every part these calls are made of; tools/tts/cas11.json holds the same, as for CAS_CALL_PARTS. */
export const JTAC_CALL_PARTS: readonly CallPart[] = [WHY_ORDNANCE_MID, WHY_ORDNANCE_END]

/** No key: a newer call must not replace a mistake nobody has heard. */
export function wrongOrdnanceRequest(jtac: string): RadioRequest {
  return {
    speaker: 'jtac', ...jtacCall(jtac, sentence(WHY_ORDNANCE_END)),
    priority: 'urgent', maxAgeSec: ATTACK_CALL_MAX_AGE_SEC,
  }
}

/** Every call this module can put on the air. A new call is added here, so its clips are checked. */
export function reachableCalls(jtac: string): readonly RadioRequest[] {
  return [wrongOrdnanceRequest(jtac)]
}
