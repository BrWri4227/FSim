import type { AircraftSpec, ControlInputs } from '../types/aircraft'
import type { StateVec } from '../types/common'
import type { FlightPenalties } from '../types/damage'
import { computeAtmosphere, thrustLapseFromDensity } from './Atmosphere'
import { computeAeroCoeffs, CLLP_DAMP_GAIN, CNR_DAMP_GAIN, CNBETA_STAB_GAIN } from './AeroCoefficients'
import { computeControlDeltas } from './ControlEffectiveness'
import { groundEffectDeltas } from './GroundEffect'
import { flapInducedDragCD } from './FlapModel'
import { interp1D } from '../utils/TableLookup'
import { computeMassProperties, type InertiaMatrix, type MassProperties } from './MassProperties'
import { computeFlightKinematics, eulerFromQuat } from './FlightKinematics'
import { separatedFlow } from './TurbulenceNoise'
import { DEG2RAD, clamp, quatFromEulerZYX } from '../utils/MathUtils'

const G0 = 9.80665

// ─── Module-level RK4 scratch buffers ────────────────────────────────────────
// Safe to use at module scope: JS is single-threaded and stepRK4 is not reentrant.
// Using plain arrays (not Float64Array) so the JIT keeps the same type inference
// as the rest of the physics code.
const _k1:  number[] = new Array(13).fill(0)
const _k2:  number[] = new Array(13).fill(0)
const _k3:  number[] = new Array(13).fill(0)
const _k4:  number[] = new Array(13).fill(0)
const _svT: number[] = new Array(13).fill(0)  // intermediate sv (sv2 / sv3 / sv4)

// ─── Inline helpers ───────────────────────────────────────────────────────────


/** Write a + b*s into out (no allocation). */
function addScaledSVInto(a: ArrayLike<number>, b: ArrayLike<number>, s: number, out: number[]): void {
  for (let i = 0; i < 13; i++) out[i] = a[i]! + b[i]! * s
}

/** Write sv + (k1 + 2*k2 + 2*k3 + k4)*s into out (no allocation). */
function weightedRK4SumInto(
  sv: ArrayLike<number>,
  k1: ArrayLike<number>, k2: ArrayLike<number>,
  k3: ArrayLike<number>, k4: ArrayLike<number>,
  s: number, out: number[]
): void {
  for (let i = 0; i < 13; i++) {
    out[i] = sv[i]! + (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!) * s
  }
}

/** Pitch stick → elevator fraction: linear + cubic blend (see AeroTable.pitchGearingLinear). */
export function pitchStickToElevator(spec: AircraftSpec, stick: number): number {
  const lin = spec.aero.pitchGearingLinear ?? 1
  return lin * stick + (1 - lin) * stick * stick * stick
}

/**
 * Fly-by-wire stability augmentation evaluated inside the derivative, so the
 * feedback sees the state at every RK4 stage and adds no frame of lag (a
 * per-frame controller with lag is what made the old auto-rudder hunt).
 */
export interface ControlLaws {
  /** Yaw damper: rudder opposes yaw rate in excess of the coordinated rate. */
  yawDamper: boolean
  /** Turn coordinator gain 0..1: rudder drives sideslip to zero. */
  turnCoordination: number
  /** Short-period damper: elevator opposes alpha rate (not steady pitch rate). */
  pitchDamper: boolean
  /**
   * Roll-rate hold: with the roll stick centred the ailerons stop the roll, so
   * the bank stays where the pilot left it instead of coasting on.
   */
  rollDamper?: boolean
  /**
   * Gear-down landing gains: the low-speed high-alpha pitch assist is off, so a
   * firm pull in the flare can't snap the jet past the AoA limit.
   */
  landingGains?: boolean
}

/** Roll damper gain, non-dimensional: aileron rad per unit p̂ (= p·b/2V). */
const ROLL_DAMPER_GAIN = 6

/** Yaw damper gain, non-dimensional: rudder rad per unit r̂ (= r·b/2V) of error. */
const YAW_DAMPER_GAIN = 60
/** Turn coordinator gain: rudder rad per rad of sideslip. */
const TURN_COORD_GAIN = 1.1
/** Share of the turn coordinator left while the engines are making unequal thrust. */
const ENGINE_OUT_COORD_FRACTION = 0.25
/** Pitch damper gain, non-dimensional: elevator rad per unit q̂ (= q·c/2V) of alpha-rate. */
const PITCH_DAMPER_GAIN = 28

// ─── Core derivative (writes into pre-allocated out buffer) ──────────────────

function computeDerivativeInto(
  sv: ArrayLike<number>,
  spec: AircraftSpec,
  controls: ControlInputs,
  massKg: number,
  penalties: FlightPenalties,
  storeDragCD: number,
  flapCL: number,
  flapCD: number,
  flapCm: number,
  inertia: InertiaMatrix,
  cgBodyM: import('../types/common').Vec3,
  actualThrustN: number,
  fuelKg: number,
  minAltM: number,
  out: number[],
  laws?: ControlLaws,
): void {
  const kin = computeFlightKinematics(sv)
  const { vx, vy, vz, qw, qx, qy, qz, atm, mach, vt, alphaDeg, betaDeg } = kin
  const p = kin.pRate
  const qr = kin.qRate
  const r = kin.rRate

  // Control surface deflections (radians) with FCS limits applied
  const maxPitchRad = 28 * DEG2RAD
  // ~25–28° aileron travel typical for fighters; caps peak roll rate closer to published limits
  const maxRollRad  = 27 * DEG2RAD
  const maxYawRad   = 24 * DEG2RAD
  const pitchRadCmd = -pitchStickToElevator(spec, controls.pitch) * maxPitchRad * penalties.pitchAuthorityMultiplier
  // Raw stick (before gearing) drives the FBW pitch assist and thrust vectoring.
  const pitchStickFrac = -controls.pitch * penalties.pitchAuthorityMultiplier
  const rollRadCmd  =  controls.roll  * maxRollRad  * penalties.rollAuthorityMultiplier
  // Rudder sign: CNdr < 0 (standard convention, +δr = trailing edge left = nose
  // left), so right pedal (+yaw) is a negative deflection.
  const yawRadCmd   = -controls.yaw   * maxYawRad
  // Lost parts (DamageModel): wing lift, roll damping, fin stability and rudder.
  const liftMult = penalties.liftMultiplier ?? 1
  const rollAuth = penalties.rollAuthorityMultiplier
  const yawAuth = penalties.yawAuthorityMultiplier ?? 1

  // Gravity in body frame — specialized conjugate-rotate for gNED=[0,0,G0] (no allocations)
  const gBody_x = 2 * G0 * (qz * qx - qw * qy)
  const gBody_y = 2 * G0 * (qw * qx + qz * qy)
  const gBody_z =     G0 * (1 - 2 * (qx * qx + qy * qy))

  // Aerodynamic coefficients (before control increments)
  const aeroCoeffs = computeAeroCoeffs(
    spec.aero, alphaDeg, betaDeg, mach,
    p, qr, r, spec.mass.wingspanM, spec.mass.macM, vt
  )

  const betaRad = betaDeg * DEG2RAD
  const bSpan = spec.mass.wingspanM
  const cMac = spec.mass.macM
  const vRef = Math.max(vt, 30)
  let pitchDamped: number
  let rollDamped: number
  let yawDamped: number
  if (laws) {
    // Pedal input fades the lateral augmentation out so deliberate rudder
    // (slips, knife-edge, snap rolls) is never fought.
    const assist = 1 - clamp(Math.abs(controls.yaw) / 0.3, 0, 1)
    // Coordinated yaw rate: the r that keeps sideslip constant, from
    // v̇ = a_y − r·u + p·w = 0. Covers both the steady turn (g·sinφcosθ/u) and
    // rolling about the velocity vector at AoA (p·tanα). The damper acts only on
    // yaw rate beyond this, so it never resists a turn — it only kills the wag.
    const uBody = Math.max(kin.u, 30)
    const rCoord = (gBody_y + kin.w * p) / uBody
    let rudder = yawRadCmd
    if (laws.yawDamper) {
      const rErrHat = (r - rCoord) * bSpan / (2 * vRef)
      rudder += clamp(YAW_DAMPER_GAIN * rErrHat, -0.6 * maxYawRad, 0.6 * maxYawRad) * assist
    }
    // The turn coordinator trims out sideslip from manoeuvring, not from a dead
    // engine: on a twin flying on one, holding the slip off is the pilot's
    // rudder, as it is in the real jets.
    const coordGain = (penalties.thrustYawArmM ?? 0) !== 0 ? ENGINE_OUT_COORD_FRACTION : 1
    rudder -= TURN_COORD_GAIN * laws.turnCoordination * coordGain * betaRad * assist

    // Inertial roll-coupling cancellation. A fast roll spins the airframe's
    // mass about the body x-axis, and the product of inertia (Ixz) plus the
    // Ixx/Iyy/Izz mismatch turn that into pitch and yaw moments: roughly
    // −Ixz·p² in pitch, which drives the nose down every revolution, and the
    // resulting q feeds back into yaw. Uncompensated, a held aileron roll cones
    // into a corkscrewing barrel roll. Fly-by-wire jets feed these terms forward
    // to the stabilator and rudder so the jet rolls about its own axis.
    const qBarS = Math.max(atm.dynamicPressurePa, 1) * spec.mass.wingAreaM2
    const cmDe = interp1D(spec.controlEffectiveness.machBreakpoints, spec.controlEffectiveness.CMde, mach)
    const cnDr = interp1D(spec.controlEffectiveness.machBreakpoints, spec.controlEffectiveness.CNdr, mach)
    const pitchCouple = (inertia.Ixx - inertia.Izz) * p * r + inertia.Ixz * (p * p - r * r)
    const yawCouple = -((inertia.Ixx - inertia.Iyy) * p * qr - inertia.Ixz * qr * r)
    const couplingElevator = Math.abs(cmDe) > 1e-6 ? pitchCouple / (qBarS * cMac * cmDe) : 0
    const couplingRudder = Math.abs(cnDr) > 1e-6 ? yawCouple / (qBarS * bSpan * cnDr) : 0
    rudder += clamp(couplingRudder, -0.5 * maxYawRad, 0.5 * maxYawRad)
    yawDamped = clamp(rudder, -maxYawRad, maxYawRad)
    let aileron = rollRadCmd
    if (laws.rollDamper) {
      const rollNeutral = 1 - clamp(Math.abs(controls.roll) / 0.15, 0, 1)
      const pHat = p * bSpan / (2 * vRef)
      // Scaled with the ailerons left: a missing wing took its aileron with it.
      aileron -= clamp(ROLL_DAMPER_GAIN * pHat, -0.6 * maxRollRad, 0.6 * maxRollRad) * rollNeutral * rollAuth
    }
    rollDamped = clamp(aileron, -maxRollRad, maxRollRad)

    let elevator = pitchRadCmd + clamp(couplingElevator, -0.5 * maxPitchRad, 0.5 * maxPitchRad)
    if (laws.pitchDamper) {
      // Alpha rate: pitch rate minus the rate at which the velocity vector is
      // already turning (from ẇ = a_z + q·u − p·v = 0). Damping only this part
      // removes the short-period overshoot without reducing steady pull G.
      const CLnoCtl = (aeroCoeffs.CL + flapCL) * liftMult
      const alphaR = alphaDeg * DEG2RAD
      const FzLift = (-aeroCoeffs.CD * Math.sin(alphaR) - CLnoCtl * Math.cos(alphaR)) * atm.dynamicPressurePa * spec.mass.wingAreaM2
      const qSteady = (-(FzLift / massKg + gBody_z) + p * kin.v_b) / uBody
      const qErrHat = (qr - qSteady) * cMac / (2 * vRef)
      elevator += clamp(PITCH_DAMPER_GAIN * qErrHat, -0.4 * maxPitchRad, 0.4 * maxPitchRad)
    }
    pitchDamped = clamp(elevator, -maxPitchRad, maxPitchRad)
  } else {
    // Legacy beta stabilization (raw stepRK4 callers): wings-level only.
    const lateralInput = Math.max(Math.abs(controls.roll), Math.abs(controls.yaw))
    const bankRad = Math.atan2(2*(qw*qx + qy*qz), 1 - 2*(qx*qx + qy*qy))
    const bankFrac = clamp(Math.abs(bankRad) / (25 * DEG2RAD), 0, 1)
    const stabilityAssist = (1 - clamp(lateralInput / 0.55, 0, 1)) * (1 - bankFrac)
    pitchDamped = clamp(pitchRadCmd, -maxPitchRad, maxPitchRad)
    rollDamped = clamp(rollRadCmd - (0.05 * betaRad * stabilityAssist), -maxRollRad, maxRollRad)
    yawDamped = clamp(yawRadCmd - (0.26 * betaRad * stabilityAssist), -maxYawRad, maxYawRad)
  }
  // Separated flow progressively reduces surface authority. Leave the
  // aircraft's own post-stall tables and vectoring model in control of recovery.
  const separation = separatedFlow(alphaDeg, spec.maxAoADeg)
  const ctrlDeltas = computeControlDeltas(spec.controlEffectiveness, mach,
    pitchDamped * (1 - 0.15 * separation), rollDamped * (1 - 0.45 * separation),
    yawDamped * yawAuth * (1 - 0.3 * separation))

  // Ground effect: within a span of the runway the ground blocks the downwash,
  // cutting induced drag and adding lift — the cushion a jet floats on in the flare.
  const clWing = aeroCoeffs.CL + flapCL
  const clFree = clWing * liftMult + ctrlDeltas.dCL
  const ge = groundEffectDeltas((-sv[2]!) - minAltM, spec.mass.wingspanM, spec.mass.wingAreaM2, clFree, alphaDeg)
  const CL = clFree + ge.dCL
  const flapCDi = flapInducedDragCD(aeroCoeffs.CL, flapCL, spec.mass.wingspanM, spec.mass.wingAreaM2)
  const CD = Math.max(0, aeroCoeffs.CD + storeDragCD + flapCD + flapCDi + ge.dCD)
  const Cm = aeroCoeffs.Cm + ctrlDeltas.dCm + flapCm - 0.012 * Math.sign(alphaDeg) * separation
  const CY = aeroCoeffs.CY
  let Cl = aeroCoeffs.Cl + ctrlDeltas.dCl - 0.025 * separation * clamp(betaRad, -0.35, 0.35)
  let Cn = aeroCoeffs.Cn + ctrlDeltas.dCn

  // ─── Lost / damaged parts ───────────────────────────────────────────────────
  // One wing short: the other one's lift rolls the jet toward the stump, in
  // proportion to the lift being asked for — so it can be held level fast and
  // lightly loaded, and rolls off as the speed bleeds or the pilot pulls.
  const asymLiftCl = penalties.asymmetricLiftCl ?? 0
  if (asymLiftCl !== 0) Cl += asymLiftCl * clWing
  const rollDampMult = penalties.rollDampingMultiplier ?? 1
  const dirStabMult = penalties.directionalStabilityMultiplier ?? 1
  if (rollDampMult !== 1 || dirStabMult !== 1) {
    const vHat = 2 * Math.max(vt, 1)
    const pHatA = p * bSpan / vHat
    const rHatA = r * bSpan / vHat
    Cl += (rollDampMult - 1) * spec.aero.Clp * CLLP_DAMP_GAIN * pHatA
    Cn += (dirStabMult - 1) * (spec.aero.Cnbeta * CNBETA_STAB_GAIN * betaRad + spec.aero.Cnr * CNR_DAMP_GAIN * rHatA)
  }

  const S    = spec.mass.wingAreaM2
  const b    = spec.mass.wingspanM
  const c    = spec.mass.macM
  const qBar = atm.dynamicPressurePa

  // Aero forces in body frame
  const alphaRad = alphaDeg * DEG2RAD
  const cosA = Math.cos(alphaRad), sinA = Math.sin(alphaRad)
  const Fx_aero = (-CD * cosA + CL * sinA) * qBar * S
  const Fy_aero = CY * qBar * S
  const Fz_aero = (-CD * sinA - CL * cosA) * qBar * S

  // Thrust — lagged engine output; zero when fuel exhausted (flame-out)
  const thrustAllN = fuelKg <= 0 ? 0 :
    actualThrustN * thrustLapse(spec, atm.densityKgM3, mach, actualThrustN)
  const thrustN = thrustAllN * penalties.thrustMultiplier

  const Fx_total = Fx_aero + thrustN

  // Total body forces → body accelerations
  const ax_b = (Fx_total + massKg * gBody_x) / massKg
  const ay_b = (Fy_aero  + massKg * gBody_y) / massKg
  const az_b = (Fz_aero  + massKg * gBody_z) / massKg

  // Rotate body acceleration to NED — inline quatRotateVec (no Vec3 allocation)
  const acTx = 2 * (qy * az_b - qz * ay_b)
  const acTy = 2 * (qz * ax_b - qx * az_b)
  const acTz = 2 * (qx * ay_b - qy * ax_b)
  const dvdt_x = ax_b + qw * acTx + qy * acTz - qz * acTy
  const dvdt_y = ay_b + qw * acTy + qz * acTx - qx * acTz
  const dvdt_z = az_b + qw * acTz + qx * acTy - qy * acTx

  // Moments in body frame
  let L = Cl * qBar * S * b
  let M = Cm * qBar * S * c
  let N = Cn * qBar * S * b

  // CG offset pitch moment — stores/fuel shift the effective pitching moment.
  // Scaled by dynamic pressure so it fades out at low speed / on the ground: this
  // models an in-flight trim shift, not a static gravity moment, and left
  // unscaled it would slowly wind the nose up while parked.
  const cgPitch = massKg * G0 * (cgBodyM[2] * Math.cos(alphaRad) - cgBodyM[0] * Math.sin(alphaRad))
  M += cgPitch * c * 0.015 * clamp(qBar / 3000, 0, 1)

  // Asymmetric thrust: one engine out (or down on power) on a twin yaws the
  // nose toward the dead engine — what the pilot holds off with rudder.
  const thrustYawArmM = penalties.thrustYawArmM ?? 0
  if (thrustYawArmM !== 0) N += thrustAllN * thrustYawArmM

  // ─── Landing-gear ground reaction ───────────────────────────────────────────
  // Near the ground the gear behaves as a spring-damper that holds a level rest
  // attitude. It is weighted by weight-on-wheels (how much load the wheels still
  // carry), so as lift builds during the takeoff roll the gear stops fighting the
  // elevator and the nose rotates naturally. Without this the airframe is a free
  // rigid body in pitch on the runway and any residual moment tips it over.
  const nearGround = (-sv[2]!) - minAltM <= 0.6
  const wow = nearGround ? clamp(1 - (-Fz_aero) / (0.9 * massKg * G0), 0, 1) : 0
  if (nearGround) {
    const att = eulerFromQuat(qw, qx, qy, qz)
    const pitchErrRad = (att.pitch - (spec.groundRestPitchDeg ?? 0)) * DEG2RAD
    const rollErrRad = att.roll * DEG2RAD
    M += wow * (-inertia.Iyy * 6.0 * pitchErrRad - inertia.Iyy * 5.0 * qr)
    L += wow * (-inertia.Ixx * 6.0 * rollErrRad - inertia.Ixx * 5.0 * p)
    N += -wow * inertia.Izz * 2.5 * r
  }

  // ─── Low-speed pitch assist (carefree FBW) ─────────────────────────────────
  // Models an AoA-command flight control law: a firm nose-up pull adds authority
  // that bare aerodynamic surface power would lack at low q-bar, so a deliberate
  // yank actually reaches the high-alpha regime the FCS soft-limiter now allows
  // (cobra, high-AoA snap). Gated on a firm pull (>0.55 command) so ordinary
  // maneuvering is untouched, faded out by ~250 kt so the sustained-turn /
  // structural-G regime is untouched, and suppressed while on the wheels —
  // fully, so a parked jet can't lever its nosewheel off the ground. As lift
  // unloads the gear during the takeoff roll wow drops and the assist returns.
  const cmdFrac = Math.abs(pitchStickFrac)
  const pitchAssistEnv =
    clamp(1 - qBar / 11000, 0, 1) *
    clamp((cmdFrac - 0.55) / 0.35, 0, 1) *
    (1 - wow) *
    (laws?.landingGains ? 0 : 1)
  if (pitchAssistEnv > 0) {
    M += (-pitchStickFrac) * inertia.Iyy * 2.4 * pitchAssistEnv
  }

  // ─── Thrust vectoring ───────────────────────────────────────────────────────
  // Adds a control moment independent of airspeed, so vectored jets keep pitch
  // (and, for 3D nozzles, yaw) authority at very low dynamic pressure — post-stall
  // nose-pointing and cobra recovery. Faded out by weight-on-wheels: the nozzle
  // moment can't out-lever the nosewheel load, so at a standstill full stick
  // and thrust must not rotate the jet.
  if (spec.thrustVectoring && thrustN > 0) {
    const tvcAuth = clamp(1 - qBar / 8000, 0, 1) * (1 - wow)
    const armM = spec.mass.macM * 1.6
    const maxDeflRad = 17 * DEG2RAD
    const pitchDefl = clamp(pitchStickFrac, -1, 1) * maxDeflRad
    M += -Math.sin(pitchDefl) * thrustN * armM * tvcAuth * 0.55
    if (spec.thrustVectoring === '3d') {
      // Positive N = nose right; the nozzle follows the (augmented) rudder.
      const yawDefl = clamp(-yawDamped / maxYawRad, -1, 1) * maxDeflRad
      N += Math.sin(yawDefl) * thrustN * armM * tvcAuth * 0.4
    }
  }

  // Angular acceleration from Euler equations (uses pre-computed inertia)
  const { Ixx, Iyy, Izz, Ixz } = inertia
  const det  = Ixx * Izz - Ixz * Ixz
  const pdot = (Izz * (L + Ixz * p * qr - (Izz - Iyy) * qr * r) + Ixz * (N + (Ixx - Iyy) * p * qr - Ixz * qr * r)) / det
  const qdot = (M - (Ixx - Izz) * p * r - Ixz * (p * p - r * r)) / Iyy
  const rdot = (Ixx * (N + (Ixx - Iyy) * p * qr - Ixz * qr * r) + Ixz * (L + Ixz * p * qr - (Izz - Iyy) * qr * r)) / det

  // Quaternion derivative: dq/dt = 0.5 * q ⊗ [0, p, qr, r]
  const dqw = 0.5 * (-qx * p  - qy * qr - qz * r )
  const dqx = 0.5 * ( qw * p  + qy * r  - qz * qr)
  const dqy = 0.5 * ( qw * qr - qx * r  + qz * p )
  const dqz = 0.5 * ( qw * r  + qx * qr - qy * p )

  // Write into output buffer (no makeStateVec allocation)
  out[0] = vx;    out[1] = vy;    out[2] = vz     // dpos/dt = vel
  out[3] = dvdt_x; out[4] = dvdt_y; out[5] = dvdt_z  // dvel/dt
  out[6] = dqw;  out[7] = dqx;  out[8] = dqy;  out[9] = dqz  // dq/dt
  out[10] = pdot; out[11] = qdot; out[12] = rdot              // domega/dt
}

// ─── RK4 integration ─────────────────────────────────────────────────────────

export function stepRK4(
  sv: StateVec,
  spec: AircraftSpec,
  controls: ControlInputs,
  massKg: number,
  penalties: FlightPenalties,
  storeDragCD: number,
  dt: number,
  flapCL = 0,
  flapCD = 0,
  minAltM = 0,
  fuelKg = 0,
  massProps?: MassProperties,
  actualThrustN?: number,
  flapCm = 0,
  laws?: ControlLaws,
): StateVec {
  const mp = massProps ?? computeMassProperties(spec, fuelKg, [])
  const thrustN = actualThrustN ?? computeCommandedThrustN(spec, controls.throttle)

  computeDerivativeInto(sv, spec, controls, massKg, penalties, storeDragCD, flapCL, flapCD, flapCm, mp, mp.cgBodyM, thrustN, fuelKg, minAltM, _k1, laws)
  addScaledSVInto(sv, _k1, dt * 0.5, _svT)

  computeDerivativeInto(_svT, spec, controls, massKg, penalties, storeDragCD, flapCL, flapCD, flapCm, mp, mp.cgBodyM, thrustN, fuelKg, minAltM, _k2, laws)
  addScaledSVInto(sv, _k2, dt * 0.5, _svT)

  computeDerivativeInto(_svT, spec, controls, massKg, penalties, storeDragCD, flapCL, flapCD, flapCm, mp, mp.cgBodyM, thrustN, fuelKg, minAltM, _k3, laws)
  addScaledSVInto(sv, _k3, dt, _svT)

  computeDerivativeInto(_svT, spec, controls, massKg, penalties, storeDragCD, flapCL, flapCD, flapCm, mp, mp.cgBodyM, thrustN, fuelKg, minAltM, _k4, laws)

  // Allocate exactly one new array for the result that callers store in state.sv
  const result = new Array(13) as StateVec
  weightedRK4SumInto(sv, _k1, _k2, _k3, _k4, dt / 6, result)

  // Renormalize quaternion
  const qLen = Math.sqrt(result[6]**2 + result[7]**2 + result[8]**2 + result[9]**2)
  if (qLen > 1e-6) {
    result[6] /= qLen; result[7] /= qLen; result[8] /= qLen; result[9] /= qLen
  }

  // Ground clamp
  if (-result[2] < minAltM) {
    result[2] = -minAltM
    if (result[5] > 0) result[5] = 0
  }

  // Ground attitude backstop — the gear spring-damper in the derivative does the
  // real work; this is a hard limit so a large-dt frame spike can't tumble the
  // jet past a physically impossible attitude while it sits on the runway.
  if ((-result[2]) - minAltM <= 0.6) {
    const gAtt = eulerFromQuat(result[6], result[7], result[8], result[9])
    const clampedPitch = clamp(gAtt.pitch, -6, 20)
    if (clampedPitch !== gAtt.pitch) {
      const gq = quatFromEulerZYX(gAtt.yaw * DEG2RAD, clampedPitch * DEG2RAD, gAtt.roll * DEG2RAD)
      result[6] = gq[0]; result[7] = gq[1]; result[8] = gq[2]; result[9] = gq[3]
      result[11] = 0
    }
  }

  return result
}

// ─── Engine helpers ──────────────────────────────────────────────────────────

/**
 * Installed-thrust lapse vs. sea-level static: density lapse × ram recovery ×
 * inlet recovery.
 *
 * - Density: ~σ^0.78 (see {@link thrustLapseFromDensity}).
 * - Ram: forward speed packs air into the inlet. An afterburning engine gains
 *   far more from it than a dry one (≈ +50 %·M² wet vs +6 %·M² dry), which is
 *   why fighters accelerate harder at M1.5 than at M0.9 high up. Low down the
 *   engine hits its temperature/pressure limits first, so most of the gain is
 *   lost at sea level (that, not drag alone, caps low-level dash speed).
 * - Inlet: past the inlet's design Mach, shock losses collapse pressure recovery
 *   and thrust drops off steeply. This sets each jet's real top speed.
 * - High-bypass turbofans ({@link AircraftSpec.engineClass}) have no ram gain to
 *   speak of: most of their thrust is fan flow, which loses thrust as the
 *   aircraft speed approaches the fan jet velocity. Net thrust falls roughly
 *   F/F0 = 1 - 0.70 M + 0.20 M^2 (about 0.66 at M0.55) instead of rising.
 */
export function thrustLapse(spec: AircraftSpec, densityKgM3: number, mach: number, thrustN: number): number {
  const sigma = Math.min(densityKgM3 / 1.225, 1)
  const { maxThrustDryN: dry, maxThrustWetN: wet } = spec.engine
  if (spec.engineClass === 'HIGH_BYPASS_TURBOFAN') {
    const m = Math.min(Math.max(mach, 0), 0.95)
    const bypass = 1 - 0.70 * m + 0.20 * m * m
    const inletMaxBp = spec.engine.inletMaxMach ?? 0.9
    const inletLossBp = Math.max(0.2, 1 - 3.5 * Math.max(0, mach - inletMaxBp))
    return thrustLapseFromDensity(densityKgM3) * bypass * inletLossBp
  }
  const abFrac = clamp((thrustN - dry) / Math.max(wet - dry, 1), 0, 1)
  const inletMax = spec.engine.inletMaxMach ?? 2.0
  const mRam = Math.min(Math.max(mach, 0), inletMax)
  const kRam = 0.06 + (0.50 - 0.06) * abFrac
  const ram = 1 + kRam * mRam * mRam * (1 - 0.8 * sigma)
  const inletLoss = Math.max(0.2, 1 - 3.5 * Math.max(0, mach - inletMax))
  return thrustLapseFromDensity(densityKgM3) * ram * inletLoss
}

/**
 * Instantaneous commanded thrust (N) at sea level, before spool lag or altitude lapse.
 *
 * Two linear segments so both endpoints are reachable:
 *  - throttle 0 … abMin   → idle … full military (dry) thrust
 *  - throttle abMin … 1    → full military … full wet (afterburner) thrust
 * The old single ramp maxed dry thrust at only `abMin` of its rated value, so
 * military power (and therefore supercruise) was unreachable.
 */
export function computeCommandedThrustN(spec: AircraftSpec, throttle: number): number {
  const t = clamp(throttle, 0, 1)
  const { idleThrustN: idle, maxThrustDryN: dry, maxThrustWetN: wet, afterburnerThrottleMin: abMin } = spec.engine
  if (t <= abMin) {
    return idle + (dry - idle) * (t / Math.max(abMin, 1e-3))
  }
  return dry + (wet - dry) * ((t - abMin) / Math.max(1 - abMin, 1e-3))
}

export interface EngineDynamicsState {
  thrustN: number
  abLightOffSec: number
}

/**
 * First-order thrust spool with afterburner light-off delay.
 * Returns the thrust (N) to feed the integrator (before altitude lapse).
 */
export function updateEngineDynamics(
  spec: AircraftSpec,
  throttle: number,
  engine: EngineDynamicsState,
  dt: number,
): number {
  const t = clamp(throttle, 0, 1)
  const wantAB = t >= spec.engine.afterburnerThrottleMin
  const idle = spec.engine.idleThrustN
  const dryMax = spec.engine.maxThrustDryN
  const wetMax = spec.engine.maxThrustWetN

  let commanded = computeCommandedThrustN(spec, t)

  const wasWet = engine.thrustN > dryMax * 1.05
  if (!wantAB && wasWet && engine.abLightOffSec <= 0) {
    engine.abLightOffSec = 0.35
  }
  if (engine.abLightOffSec > 0) {
    engine.abLightOffSec = Math.max(0, engine.abLightOffSec - dt)
    const wetHold = idle + (wetMax - idle) * spec.engine.afterburnerThrottleMin
    commanded = Math.max(commanded, wetHold * (engine.abLightOffSec / 0.35))
  }

  // spoolTimeSec is the idle → full-military time; a first-order lag reaches
  // ~95 % of a step in 3τ. Spooling up from low RPM is slower (compressor
  // acceleration is limited near idle), spool-down is quicker.
  const spooling = commanded > engine.thrustN
  const lowRpm = engine.thrustN < dryMax * 0.5
  const tau = Math.max(0.05, spec.engine.spoolTimeSec / 3) * (spooling ? (lowRpm ? 1.6 : 1.0) : 0.8)
  const alpha = 1 - Math.exp(-dt / tau)
  engine.thrustN += (commanded - engine.thrustN) * alpha
  return engine.thrustN
}

/**
 * Net engine thrust (N) at the given throttle and altitude, accounting for AB
 * step, idle floor, ISA thrust lapse, and damage penalty.
 */
export function computeActualThrustN(
  spec: AircraftSpec,
  throttle: number,
  altM: number,
  thrustMultiplier = 1,
  fuelKg = 1,
  engineThrustN?: number,
  mach = 0,
): number {
  if (fuelKg <= 0) return 0
  const base = engineThrustN ?? computeCommandedThrustN(spec, throttle)
  const rho = computeAtmosphere(altM, 0).densityKgM3
  return base * thrustLapse(spec, rho, mach, base) * thrustMultiplier
}

// ─── Derived flight state (HUD / instruments) ────────────────────────────────

/**
 * Compute derived flight state for HUD/instruments.
 *
 * Pass `controls` (the shaped+FCS-limited inputs that were fed to the integrator)
 * and `flapCL` so that G-load includes elevator and flap lift contributions,
 * matching what the integrator actually applied.  Both are optional for callers
 * that only need aero angles / attitude.
 */
export function computeDerivedState(
  sv: StateVec,
  spec: AircraftSpec,
  massKg: number,
  controls?: ControlInputs,
  flapCL = 0,
  liftMultiplier = 1,
) {
  const kin = computeFlightKinematics(sv)
  const { altM, vz, qw, qx, qy, qz, pRate, qRate, rRate, speedMS, atm, mach, alphaDeg, betaDeg, vt } = kin

  // IAS approximation
  const iasMS = speedMS * Math.sqrt(atm.densityKgM3 / 1.225)
  const iasKts = iasMS * 1.94384

  const qBar = atm.dynamicPressurePa
  const S    = spec.mass.wingAreaM2

  // Base aero coefficients (CL, CD from alpha/Mach tables).
  const aeroCoeffs = computeAeroCoeffs(
    spec.aero, alphaDeg, betaDeg, mach,
    pRate, qRate, rRate, spec.mass.wingspanM, spec.mass.macM, vt,
  )

  // Total CL: match what the integrator used (base + elevator delta + flap).
  // When controls are not supplied fall back to table-only (used by non-physics callers).
  let totalCL = aeroCoeffs.CL * liftMultiplier
  if (controls) {
    const maxPitchRad = 28 * DEG2RAD
    const pitchRad = clamp(-pitchStickToElevator(spec, controls.pitch) * maxPitchRad, -maxPitchRad, maxPitchRad)
    const ctrlDeltas = computeControlDeltas(spec.controlEffectiveness, mach,
      pitchRad * (1 - 0.15 * separatedFlow(alphaDeg, spec.maxAoADeg)), 0, 0)
    totalCL += ctrlDeltas.dCL + flapCL * liftMultiplier
  }

  // Body-frame aerodynamic z-force (negative = lift, per wind-axis → body rotation).
  // G = accelerometer reading perpendicular to velocity: -Fz_aero / (m·g₀)
  const alphaRad = alphaDeg * DEG2RAD
  const Fz_aero  = (-aeroCoeffs.CD * Math.sin(alphaRad) - totalCL * Math.cos(alphaRad)) * qBar * S
  const gCurrent = -Fz_aero / (massKg * G0)

  const attitude = eulerFromQuat(qw, qx, qy, qz)

  return {
    alphaDeg, betaDeg, mach, iasKts, altitudeM: altM,
    gCurrent, yaw: attitude.yaw, pitch: attitude.pitch, roll: attitude.roll, speedMS,
    vviMps: -vz,  // NED: negative z = upward
    headingDeg: attitude.headingDeg,
  }
}

