import type { HitVolume } from '../combat/HitVolume'
import type { Vec3, StateVec } from './common'
import type { LoadedStore } from './weapons'
import type { DeckGear } from '../physics/CarrierOps'

export interface AeroTable {
  alphaBreakpointsDeg: number[]
  machBreakpoints: number[]
  // 2D tables indexed [alpha_idx][mach_idx]
  CL: number[][]
  CD: number[][]
  Cm: number[][]
  // Lateral-directional: handled analytically with derivatives
  CYbeta: number  // side force per rad sideslip
  Clbeta: number  // roll moment per rad sideslip (dihedral)
  Cnbeta: number  // yaw moment per rad sideslip (weathercock)
  Clp: number     // roll damping (per rad/s)
  Cmq: number     // pitch damping (per rad/s)
  Cnr: number     // yaw damping (per rad/s)
  /**
   * Linear share of the pitch stick → elevator gearing (rest is cubic). Jets
   * with relaxed static stability get a softer stick centre so small inputs
   * give the same response as a stable airframe while full stick still reaches
   * the AoA limit. 1 (default) = linear.
   */
  pitchGearingLinear?: number
}

export interface ControlEffectivenessTable {
  machBreakpoints: number[]
  CLde: number[]   // dCL/d(elevator_rad)
  CMde: number[]   // dCm/d(elevator_rad)
  CLda: number[]   // dCl/d(aileron_rad)
  CNdr: number[]   // dCn/d(rudder_rad)
}

export interface EngineSpec {
  maxThrustDryN: number
  maxThrustWetN: number   // with afterburner
  idleThrustN: number
  spoolTimeSec: number    // time to spool up
  sfcDry: number          // specific fuel consumption kg/(N·s)
  sfcWet: number
  /**
   * Throttle position where the afterburner lights (0-1). A value of 1 or more
   * means the engine has no afterburner: full throttle is military power, and
   * the burner flame, AB indicator and wet fuel flow never engage.
   */
  afterburnerThrottleMin: number
  /**
   * Mach the inlet is designed for. Past it pressure recovery collapses and net
   * thrust falls away quickly, which is what sets each jet's published top speed
   * (fixed-geometry inlets like the F-35's DSI stop well short of variable-ramp
   * ones). Default 2.0.
   */
  inletMaxMach?: number
}

export interface MassSpec {
  emptyMassKg: number
  fuelCapacityKg: number
  wingAreaM2: number
  wingspanM: number
  macM: number            // mean aerodynamic chord
  IxxKgM2: number         // roll inertia
  IyyKgM2: number         // pitch inertia
  IzzKgM2: number         // yaw inertia
  IxzKgM2: number         // cross-product inertia
}

export type WeaponCategory =
  | 'IR_MISSILE'
  | 'ARH_MISSILE'
  | 'AGM_MISSILE'   // air-to-ground IR/optically guided (e.g. AGM-65)
  | 'LGB'           // laser-guided bomb (e.g. GBU-12)
  | 'BOMB'          // unguided bomb (e.g. Mk-82)
  | 'ROCKET_POD'    // unguided rocket launcher (e.g. LAU-131 with Hydra-70)
  | 'TGP_POD'
  | 'GUN_POD'
  | 'FUEL_TANK'
  | 'EMPTY'

export interface HardpointDef {
  id: string
  /**
   * Store centre relative to the CG in the body frame (forward, right, down),
   * measured from the aircraft's exterior model: wing stations sit under the
   * wing, tip stations on the launch rail, bay stations inside the fuselage.
   */
  posBodyM: Vec3
  compatibleTypes: WeaponCategory[]
  maxStoreKg: number
  /**
   * Distance from the store centre up to the structure it hangs from. When set,
   * a pylon is drawn bridging the gap; omitted for tip rails and internal bays.
   */
  pylonM?: number
}

export interface GunSpec {
  id: string
  muzzleVelocityMS: number
  roundMassKg: number
  roundDiameterM: number
  ballisticCd: number
  rateOfFireRPM: number
  totalRounds: number
  maxRangeM: number
  /** Seconds from trigger to full rate (the barrels spin up); fires slower until then. */
  spinUpSec?: number
  /** Round-to-round dispersion (mrad, 1 sigma). Default 0 (perfectly concentric). */
  dispersionMrad?: number
  /** Recoil force on the airframe at the full rate (N), along body -x. */
  recoilN?: number
  /** Armour-piercing rounds per high-explosive round in the belt (combat mix). 0 = all HE. */
  apiPerHei?: number
  /** Damage-model severity one round does to an aircraft zone. Default by calibre. */
  airSeverity?: number
  /** Shells that hit nothing burst this long after firing (s, earliest and latest). Default: never. */
  selfDestructSec?: readonly [number, number]
}

export interface AircraftSensorSuite {
  radar?: boolean
  rwr?: boolean
  targetingPod?: boolean
  helmetSight?: boolean
}

export type FlightControlKind = 'FLY_BY_WIRE' | 'HYDRO_MECHANICAL'
export type EngineClass = 'AFTERBURNING_TURBOFAN' | 'HIGH_BYPASS_TURBOFAN'

export interface AircraftSpec {
  /** Track 2, phase 6 equipment. */
  sensors?: AircraftSensorSuite
  /** Track 2, phase 6 flight control model. */
  fbw?: { kind: FlightControlKind }
  /** Track 2, phase 6 propulsion class. */
  engineClass?: EngineClass
  /** Shared collision geometry, with a default for existing aircraft. */
  hitVolume?: HitVolume
  /** Track 2 resilience multiplier for Track 1 damage tuning (1 = baseline). */
  damageResilience?: number
  /** Engines in separate nacelles: one engine's blast barely touches the other. */
  separatedEngines?: boolean
  /** Just for fun: left out of the scale the roster's comparison bars are drawn on. */
  novelty?: boolean
  id: string
  displayName: string
  nation: 'USA' | 'RUS'
  aero: AeroTable
  controlEffectiveness: ControlEffectivenessTable
  engine: EngineSpec
  /**
   * Engines fitted (default 1). `engine` thrust figures are for the whole jet;
   * on a twin each engine makes half, and losing one leaves asymmetric thrust.
   */
  engineCount?: 1 | 2
  /** Twin engines: lateral distance (m) from the centreline to each nozzle. */
  engineLateralArmM?: number
  mass: MassSpec
  hardpoints: HardpointDef[]
  maxAoADeg: number
  /**
   * On-speed approach AoA (deg) for the HUD AoA indexer, gear and landing flaps
   * down. Defaults to {@link DEFAULT_APPROACH_AOA_DEG}.
   */
  approachAoADeg?: number
  /**
   * Half-width (deg) of the indexer's on-speed band around that AoA.
   * Defaults to {@link DEFAULT_ONSPEED_BAND_DEG}.
   */
  onSpeedBandDeg?: number
  /**
   * Takeoff/landing control laws, for jets whose flight control computer
   * switches to gentler gains in the landing configuration. Absent means the
   * jet has no such mode (mechanical controls with stability augmentation) and
   * the gear and flaps leave stick response unchanged.
   */
  landingLaws?: LandingLaws
  maxGPositive: number
  maxGNegative: number
  /**
   * Positive load-factor limit by gross mass, for airframes whose placard falls
   * as stores and fuel are added (the A-10C). Breakpoints ascend by mass; the
   * limit is interpolated between them and held at the end values outside them.
   * `maxGPositive` is the lightest-weight limit and must equal the first entry.
   * Absent means the limit is `maxGPositive` at any weight (the whole fighter fleet).
   */
  loadFactorLimits?: ReadonlyArray<{ massKg: number; positiveG: number }>
  gunSpec: GunSpec | null
  /**
   * Gun muzzle location relative to CG in body frame (+x fwd, +y right, +z down),
   * same convention as {@link HardpointDef.posBodyM} and {@link pilotEyePointM}.
   * Cannon rounds spawn here and the muzzle flash is drawn here. Defaults to
   * 4 m directly ahead of the CG on the centreline when omitted.
   */
  gunMuzzleBodyM?: Vec3
  heatSignatureBaseKW: number
  rcsTableM2: number[]   // 8-point: 0°/45°/90°/135°/180°/225°/270°/315°
  /**
   * Range at which this jet's radar picks up a 5 m² (conventional fighter, head-on) target.
   * Other target sizes scale from it. Absent means a basic 65 km set.
   */
  radarRangeM?: number
  pilotEyePointM: Vec3
  cockpitFovDeg: number
  /** Maximum flares carried. Defaults to 120 when omitted. */
  cmdsFlareCount?: number
  /** Maximum chaff bundles carried. Defaults to 120 when omitted. */
  cmdsChaffCount?: number
  /**
   * Fastest airborne start speed (m/s true) a scenario may give this aircraft.
   * Scenarios spawn the player at fighter speeds (250 m/s at 5 000 m is Mach
   * 0.78), which is past a subsonic attacker's placard; a start faster than this
   * is scaled down to it, keeping the heading. Absent means no limit.
   */
  airStartSpeedMS?: number
  /** Static pitch attitude (deg) sitting on the gear. Defaults to 0 when omitted. */
  groundRestPitchDeg?: number
  /**
   * Thrust-vectoring nozzles: adds airspeed-independent control authority so the
   * jet can point its nose at very low dynamic pressure (post-stall).
   * 'pitch' = 2D (pitch only, e.g. F-22); '3d' = pitch + yaw (e.g. Su-35/Su-57).
   */
  thrustVectoring?: 'pitch' | '3d'
}

export interface ControlInputs {
  pitch: number    // -1 (push) to +1 (pull)
  roll: number     // -1 (left) to +1 (right)
  yaw: number      // -1 (left) to +1 (right)
  throttle: number // 0 to 1
  fireGun: boolean
  fireMissile: boolean
  cycleMissile: boolean
  cyclePrevWeapon: boolean
  dispenseFlare: boolean
  dispenseChaff: boolean
  /** Step to the next countermeasure program (one-shot edge). */
  cmdsCycleProgram: boolean
  /** Toggle countermeasures between MAN and SEMI (one-shot edge). */
  cmdsCycleMode: boolean
  toggleGear: boolean
  cycleFlaps: boolean
  brakeHeld: boolean
  /** Set or release the parking brake (one-shot edge). */
  parkingBrakeToggle: boolean
  /** Edge-triggered: lower or raise the tailhook. */
  tailhookToggle: boolean
  /** Edge-triggered: launch bar down, then fire the catapult at full throttle or unhook below it. */
  catapultAction: boolean
  speedBrakeToggle: boolean
  /** Swap the radar between air search and ground search (one-shot edge). */
  radarAirGroundToggle: boolean
  radarSelectNext: boolean
  radarLockTarget: boolean
  radarUnlock: boolean
  ejectRequested: boolean
  /** Start / stop dumping internal fuel (one-shot edge). */
  fuelDumpToggle: boolean
  /** Flip the FCS G-limiter override switch (one-shot edge). */
  gLimiterToggle?: boolean
  /** Emergency jettison of every remaining external store (one-shot, fires after a guarded hold). */
  jettisonStores: boolean
  /** Selective jettison of drop tanks only (one-shot, a tap of the jettison key). */
  jettisonTanks?: boolean
  /** TGP / FLIR pod power toggle (one-shot edge). */
  tgpToggle: boolean
  /** TGP auto-lock closest ground target (one-shot edge). */
  tgpLock: boolean
  /** TGP release lock (one-shot edge). */
  tgpUnlock: boolean
  /** Snap the pod to the 9-line or the next visible target (one-shot edge). */
  tgpSnap?: boolean
  /** Enter or leave TGP control mode (one-shot edge). */
  podControlToggle?: boolean
  /** Right-stick slew in TGP control mode: -1..1, + looks right. */
  podSlewX?: number
  /** Right-stick slew in TGP control mode: -1..1, + looks down. */
  podSlewY?: number
  /** TGP zoom steps this tick, + zooms in. */
  podZoomStep?: number
  /** Face the pod forward again (one-shot edge). */
  podRecenter?: boolean
  /** Show or hide the TGP control hints (one-shot edge). */
  podHelpToggle?: boolean
  /** Targeting pod laser on / off (one-shot edge). */
  laserToggle?: boolean
  /** Wingman radio commands (one-shot edges). */
  wingmanEngage: boolean
  wingmanCover: boolean
  wingmanRTB: boolean
  wingmanRejoin: boolean
  /** Hold to snap the view over your shoulder; releases back to boresight. */
  lookBack: boolean
  /** Keep the designated bandit framed while the aircraft still flies to your stick (one-shot edge). */
  padlockToggle: boolean
  /** Radio: repeat the JTAC brief from line 1. One frame per press. */
  sayAgain?: boolean
  /** Open or close the 9-line kneeboard. One frame per press. */
  kneeboardToggle?: boolean
  /** Autopilot master: engage HDG + ALT, or disconnect all modes (one-shot edge). */
  apMaster: boolean
  /** Autopilot mode toggles (one-shot edges). */
  apHdg: boolean
  /** Steer to the active waypoint on the map route. */
  apNav: boolean
  apAlt: boolean
  apVs: boolean
  /** Flight-level change: climb or descend to the selected altitude at the selected speed. */
  apFlc: boolean
  apSpd: boolean
  /** Autopilot bug steps this tick: heading (+ right), altitude or VS (+ up), speed (+ faster). */
  apHdgBug: number
  apAltBug: number
  apSpdBug: number
}

export interface AircraftState {
  // Physics (matches StateVec layout)
  positionNED: Vec3       // North-East-Down meters
  velocityNED: Vec3       // m/s
  attitudeQuat: [number, number, number, number]  // w,x,y,z
  angularRateBody: Vec3   // p,q,r rad/s

  // Derived each tick
  alphaDeg: number
  betaDeg: number
  mach: number
  iasKts: number
  altitudeM: number
  gCurrent: number
  gMax: number
  headingDeg: number
  /** Horizontal flight-path turn rate (deg/s), + = clockwise from above (NED). */
  headingRateDegPerSec: number
  pitchDeg: number
  rollDeg: number
  vviMps: number         // vertical velocity m/s (+up)

  // Systems
  throttle: number
  fuelKg: number
  loadedStores: LoadedStore[]
  totalMassKg: number
  onGround: boolean
  /** Gear handle: true = commanded down. */
  gearDown: boolean
  /** Where the gear actually is: 0 = stowed, 1 = down and locked. Travels over GEAR_TRAVEL_SEC. */
  gearPosition: number
  /** True if the gear collapsed from a hard touchdown — disables takeoff and applies belly-friction. */
  gearCollapsed: boolean
  /** Sink rate (m/s, +down) recorded at the most recent airborne→ground transition. Null until first touchdown. */
  lastTouchdownSinkMS: number | null
  flaps: 0 | 1 | 2   // 0=up, 1=takeoff (~20°), 2=landing (~40°)
  speedBrake: boolean
  brakeHeld: boolean
  /** Holds the wheel brakes on until released. Only sets on the ground. */
  parkingBrake: boolean
  /** Tailhook, launch bar, catapult and wire. Only on jets that can use the carrier. */
  deck?: DeckGear
  /** Fuel dump valves open: fuel streams overboard until the dump floor. */
  fuelDumping: boolean
  /**
   * G-limiter override engaged: the FCS no longer caps load factor at the
   * placard G (the AoA limiter still runs). Unset / false = limiter on.
   */
  gLimiterOff?: boolean
  ejected: boolean
  invincible: boolean

  // Raw state vector for RK4
  sv: StateVec
}

export interface LandingLaws {
  /**
   * What selects the mode: the gear handle (F-16 and most fly-by-wire
   * fighters) or the flaps leaving AUTO/UP (the Hornet's powered-approach mode).
   */
  trigger: 'gear' | 'flaps'
  /**
   * Share of normal roll command available at full stick (0–1). A gameplay
   * tuning value for a softer landing response, not a published figure.
   */
  rollScale: number
}

/** On-speed approach AoA (deg) for jets that don't specify their own. */
export const DEFAULT_APPROACH_AOA_DEG = 11
/** On-speed half-width (deg) for jets that don't specify their own. */
export const DEFAULT_ONSPEED_BAND_DEG = 1.5
