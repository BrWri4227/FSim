/** What the ship tells the pilot: catapult prompts on deck, glide path on final, the wire caught. */
import { alongLine, CARRIER, GLIDE_DEG, HOOK_AIM_M, LANDING_AREA, nearCarrier, overDeck, PATH_HEIGHT_M } from '../scene/Carrier'
import { LAUNCH_THROTTLE, type DeckEvent } from '../physics/CarrierOps'
import type { AircraftState } from '../types/aircraft'
import { wrapAngle180 } from '../utils/MathUtils'

type Flight = Pick<AircraftState, 'positionNED' | 'velocityNED' | 'onGround' | 'gearDown'>

/** Wind over the deck on carrier missions: 23 knots, close to down the angled deck. */
export const DECK_WIND = { surfaceWindFromDeg: 352, upperWindFromDeg: 352, surfaceWindMS: 12, upperWindMS: 12 }

const DEG = Math.PI / 180

/** Where a jet is on the ship's final approach. Null when it is not on one. */
export function carrierFinal(s: Flight): { distance: number; offset: number; error: number; errorDeg: number } | null {
  const [n, e, d] = s.positionNED
  if (s.onGround || !s.gearDown || !nearCarrier(n, e)) return null
  const { along, off } = alongLine(LANDING_AREA, n, e)
  const distance = HOOK_AIM_M - along
  const track = Math.atan2(s.velocityNED[1], s.velocityNED[0]) / DEG
  if (distance < 0 || Math.abs(off) > 100 + distance * 0.2 || Math.abs(wrapAngle180(track - LANDING_AREA.headingDeg)) > 40) return null
  const height = -d - CARRIER.deckM - PATH_HEIGHT_M
  return {
    distance, offset: off, error: height - distance * Math.tan(GLIDE_DEG * DEG),
    errorDeg: Math.atan2(height, Math.max(distance, 20)) / DEG - GLIDE_DEG,
  }
}

/** Low, slow and close to the ship on purpose: no terrain warnings. */
export function carrierPattern(s: Flight): boolean {
  if (nearCarrier(s.positionNED[0], s.positionNED[1], 700)) return true
  const f = carrierFinal(s)
  return !!f && f.errorDeg > -1 && f.errorDeg < 3 && s.velocityNED[2] < 7
}

/** `blocked` is the catapult in front of the jet if another pilot is on it, else -1. */
export function carrierLines(s: AircraftState, referenceKts: number, keys: { hook: string; catapult: string; brake: string }, blocked = -1): string[] {
  const d = s.deck
  const [n, e] = s.positionNED
  if (s.onGround && overDeck(n, e)) {
    if (!d) return ['CARRIER   F/A-18 ONLY FOR LAUNCH AND LANDING']
    if (d.wire) {
      return d.wire.speedMS > 0 ? ['WIRE ' + (d.wire.index + 1)]
        : ['TRAPPED   WIRE ' + (d.wire.index + 1), s.throttle >= LAUNCH_THROTTLE ? 'THROTTLE TO IDLE' : 'WIRE PULLING BACK   ' + keys.hook + ' RAISES THE HOOK']
    }
    if (d.trappedWire && d.hookDown) return ['CLEAR OF THE WIRE   ' + keys.hook + ' RAISES THE HOOK', ...(s.parkingBrake ? [keys.brake + ' RELEASES THE PARKING BRAKE'] : [])]
    if (d.cat?.phase === 'spotting') return ['HOOKING UP']
    if (d.cat?.phase === 'stroke') return ['LAUNCH']
    if (d.cat) {
      return ['ON CATAPULT ' + (d.cat.index + 1) + (s.flaps === 0 ? '   SET FLAPS' : ''),
        s.throttle >= LAUNCH_THROTTLE ? keys.catapult + ' TO LAUNCH' : 'FULL THROTTLE, THEN ' + keys.catapult + '   (AT IDLE: UNHOOK)']
    }
    if (blocked >= 0) return ['CATAPULT ' + (blocked + 1) + ' IN USE']
    return [d.barDown ? 'ROLL SLOWLY ONTO A CATAPULT' : keys.catapult + ' LOWERS THE LAUNCH BAR']
  }
  const f = carrierFinal(s)
  if (!f) return []
  const path = Math.abs(f.errorDeg) < 0.3 ? 'ON PATH' : Math.max(1, Math.round(Math.abs(f.error))) + (f.error > 0 ? ' M HIGH' : ' M LOW')
  const line = Math.abs(f.offset) < 3 ? 'CENTER' : Math.round(Math.abs(f.offset)) + (f.offset > 0 ? ' M RIGHT' : ' M LEFT')
  return [
    'CARRIER ' + (f.distance / 1000).toFixed(1) + ' KM   ' + path + '   ' + line,
    'REF ' + referenceKts + ' KT' + (d && !d.hookDown ? '   HOOK UP: ' + keys.hook : d ? '   NO FLARE, FULL POWER AT TOUCHDOWN' : ''),
  ]
}

/** Caption for a deck event, and whether the ship's crew also says it aloud. */
export function deckCall(event: DeckEvent, wire: number, keys: { hook: string; catapult: string }): { text: string; spoken?: string } | null {
  switch (event) {
    case 'bar_down': return { text: 'LAUNCH BAR DOWN' }
    case 'bar_up': return { text: 'LAUNCH BAR UP' }
    case 'hook_down': return { text: 'HOOK DOWN' }
    case 'hook_up': return { text: 'HOOK UP' }
    case 'shuttle_hooked': return { text: 'ON THE SHUTTLE. FULL THROTTLE, THEN ' + keys.catapult }
    case 'unhooked': return { text: 'UNHOOKED FROM THE CATAPULT' }
    case 'airborne': return { text: 'AIRBORNE. GEAR UP', spoken: 'Good shot. Airborne.' }
    case 'stopped': return { text: 'TRAPPED, WIRE ' + wire, spoken: 'Trapped. ' + ['One', 'Two', 'Three', 'Four'][wire - 1] + ' wire.' }
    case 'wire_released': return { text: 'WIRE CLEAR' }
    case 'bolter': return { text: 'BOLTER. FULL POWER, GO AROUND', spoken: 'Bolter, bolter, bolter.' }
    default: return null
  }
}

/** Landing signal officer's grade: the third wire is the one to aim for. */
export function trapGrade(wire: number | undefined): string {
  return wire === undefined ? 'No wire' : ['C — wire 1, low', 'B — wire 2', 'A — wire 3', 'C — wire 4, high'][wire - 1]!
}
