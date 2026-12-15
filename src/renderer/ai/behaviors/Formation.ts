import type { ControlInputs } from '../../types/aircraft'
import type { AIAircraft } from '../AIAircraft'
import type { Aircraft } from '../../entities/Aircraft'
import { clamp } from '../../utils/MathUtils'
import { flyVelocity } from './FlightDirector'

/** A formation position relative to the leader, in a level frame along the leader's track (m). */
export interface FormationSlot {
  forward: number
  right: number
  up: number
}

/**
 * REJOIN: route formation off the leader's left wing — the briefed position,
 * and the same offset the airborne scenarios spawn the wingman at, so it
 * starts the mission already in place.
 */
export const REJOIN_SLOT: FormationSlot = { forward: -80, right: -200, up: 0 }
/** COVER: combat spread, back and high on the right, clear to watch the leader's six. */
export const COVER_SLOT: FormationSlot = { forward: -650, right: 380, up: 120 }

/** Closure (m/s) commanded per metre of slot error: a ~10 s settling time constant. */
const POSITION_GAIN = 0.1
const VERTICAL_GAIN = 0.12
/** Largest horizontal correction on top of the leader's velocity (m/s). */
const MAX_CLOSURE_MS = 110
/**
 * Deceleration (m/s²) the closure is planned against, idle and boards out. A
 * long rejoin caps its overtake at what it can stop from in the distance left.
 */
const PLANNED_DECEL_MS2 = 2.5
const MAX_VERTICAL_MS = 25
/** Speed band the wingman will fly, whatever the geometry asks for (m/s TAS). */
const MIN_SPEED_MS = 140
const MAX_SPEED_MS = 420
/** Inside this the wingman is pushed off the leader before anything else. */
const MIN_SEPARATION_M = 150
const SEPARATION_PUSH_MS = 60
/** How far ahead (s) the closest approach to the leader is predicted. */
const CPA_LOOKAHEAD_S = 4
/** …and stacked vertically away from it, the way a wingman avoids a leader breaking into him. */
const SEPARATION_STACK_MS = 25
/** Leader below this horizontal speed (vertical, or on the ground) keeps the last track frame. */
const MIN_FRAME_SPEED_MS = 40
const MAX_BANK_DEG = 60
/**
 * Far from the slot, bank like a fighter rejoining, not a formation wingman.
 * Stays under the 75° where the FBW's attitude hold (and so the director's
 * pitch channel) lets go; past it the jet just sags nose-low.
 */
const REJOIN_BANK_DEG = 72
const FAR_FROM_SLOT_M = 3000

/**
 * Hold a formation slot on `leader`.
 *
 * The slot lives in a level frame along the leader's ground track. It used to
 * hang off the leader's body axes, so a 90° bank swung "high right" to 380 m
 * underneath, and a pull dragged the trail slot down with the nose.
 *
 * Guidance is a velocity command: the leader's own velocity, plus how the slot
 * itself moves while the leader turns, plus a correction proportional to the
 * slot error. A wingman ahead of its slot therefore slows down and lets the
 * leader catch up instead of trying to turn around and fly back to it.
 */
export function holdSlot(self: AIAircraft, leader: Aircraft, slot: FormationSlot, dt: number): ControlInputs {
  const lp = leader.state.positionNED
  const lv = leader.state.velocityNED
  const sp = self.state.positionNED

  // Level frame along the leader's track (N, E).
  const lh = Math.hypot(lv[0], lv[1])
  if (lh > MIN_FRAME_SPEED_MS || self.formationTrack === null) {
    const hdg = lh > MIN_FRAME_SPEED_MS ? Math.atan2(lv[1], lv[0]) : leader.state.headingDeg * Math.PI / 180
    self.formationTrack = [Math.cos(hdg), Math.sin(hdg)]
  }
  const [fN, fE] = self.formationTrack
  const rN = -fE, rE = fN

  const offN = fN * slot.forward + rN * slot.right
  const offE = fE * slot.forward + rE * slot.right
  const slotPos: [number, number, number] = [lp[0] + offN, lp[1] + offE, lp[2] - slot.up]

  // The slot's own velocity: the leader's, plus ω × offset while it turns.
  const omega = (leader.state.headingRateDegPerSec ?? 0) * Math.PI / 180
  const slotVN = lv[0] - omega * offE
  const slotVE = lv[1] + omega * offN

  const eN = slotPos[0] - sp[0]
  const eE = slotPos[1] - sp[1]
  const eD = slotPos[2] - sp[2]
  const eH = Math.hypot(eN, eE)

  let cN = POSITION_GAIN * eN
  let cE = POSITION_GAIN * eE
  const cH = Math.hypot(cN, cE)
  const cMax = Math.min(MAX_CLOSURE_MS, Math.sqrt(2 * PLANNED_DECEL_MS2 * eH))
  if (cH > cMax) { cN *= cMax / cH; cE *= cMax / cH }

  // Going to pass too close to the leader: open out before anything else.
  // Judged at the predicted closest approach over the next few seconds, not
  // the present range — a leader breaking into his wingman closes 150 m in
  // well under a second, too late to start moving once it is already that close.
  const sv = self.state.velocityNED
  const pN = sp[0] - lp[0], pE = sp[1] - lp[1], pD = sp[2] - lp[2]
  const rvN = sv[0] - lv[0], rvE = sv[1] - lv[1], rvD = sv[2] - lv[2]
  const rv2 = rvN * rvN + rvE * rvE + rvD * rvD
  const tCpa = rv2 > 1 ? clamp(-(pN * rvN + pE * rvE + pD * rvD) / rv2, 0, CPA_LOOKAHEAD_S) : 0
  const dN = pN + rvN * tCpa, dE = pE + rvE * tCpa, dD = pD + rvD * tCpa
  const miss = Math.hypot(dN, dE, dD)
  let stackD = 0
  if (miss < MIN_SEPARATION_M) {
    const close = 1 - miss / MIN_SEPARATION_M
    // Separation outranks the slot: a leader breaking into his wingman drags
    // the slot straight across his own flight path.
    cN *= 1 - close
    cE *= 1 - close
    const dH = Math.hypot(dN, dE)
    if (dH > 1) {
      cN += SEPARATION_PUSH_MS * close * dN / dH
      cE += SEPARATION_PUSH_MS * close * dE / dH
    }
    // Go high if level or above the leader, low if already below (NED: +down).
    stackD = (dD > 10 ? 1 : -1) * SEPARATION_STACK_MS * close
  }

  let vN = slotVN + cN
  let vE = slotVE + cE
  const vH = Math.hypot(vN, vE)
  const clampedH = clamp(vH, MIN_SPEED_MS, MAX_SPEED_MS)
  if (vH > 1) { vN *= clampedH / vH; vE *= clampedH / vH } else { vN = fN * clampedH; vE = fE * clampedH }
  const vD = clamp(lv[2] + VERTICAL_GAIN * eD + stackD, -MAX_VERTICAL_MS, MAX_VERTICAL_MS)

  const maxBankDeg = eH > FAR_FROM_SLOT_M ? REJOIN_BANK_DEG : MAX_BANK_DEG
  // Feed the leader's turn forward once near the slot; far out, just intercept.
  const turnRateFF = eH > FAR_FROM_SLOT_M ? 0 : omega
  return flyVelocity(self, [vN, vE, vD], dt, { maxBankDeg, turnRateFF })
}
