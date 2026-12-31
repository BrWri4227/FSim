import type { Vec3, Quat } from './common'
import type { WeaponCategory } from './aircraft'

export interface LoadedStore {
  hardpointId: string
  weaponId: string
  category: WeaponCategory
  massKg: number
  dragPenalty: number    // additive CD increment
  remainingRounds: number
  /** Game rack or launcher retained on the station after the rounds are spent. */
  mount?: StoreMount
  /** The empty mount is removed only by jettison or loss of its station. */
  jettisoned?: boolean
  /** Drop tanks only: fuel left in the tank, kg. Included in `massKg`. */
  fuelKg?: number
  /** Drop tanks only: fuel when full, kg. */
  fuelCapacityKg?: number
}

export interface StoreMount {
  readonly capacity: number
  readonly emptyMassKg: number
  readonly emptyDrag: number
  readonly roundMassKg: number
  readonly roundDrag: number
}

export interface IRSeekerSpec {
  gimbalLimitDeg: number
  trackingRateRadS: number
  minHeatSignatureKW: number
  flareRejectionCapability: number  // 0..1
  fovDeg: number
  hmsCapable: boolean
}

export interface ActiveRadarSeekerSpec {
  peakPowerW: number
  antennaGainDB: number
  frequencyGHz: number
  terminalActivationRangeM: number
  /** Seeker field-of-view half-angle (deg). Defaults to 45. */
  fovDeg?: number
  /** Minimum linear SNR for a valid lock. Defaults to 8. */
  snrThreshold?: number
  /** Coherent pulse-integration gain, dB. Defaults to DEFAULT_INTEGRATION_GAIN_DB (30). */
  integrationGainDB?: number
}

export interface MissileSpec {
  id: string
  displayName: string
  category: 'IR_MISSILE' | 'ARH_MISSILE' | 'AGM_MISSILE'
  nation: 'USA' | 'RUS'
  massKg: number
  dragCd: number
  /**
   * In-flight drag relative to `dragCd`, which also sets the drag of the carried
   * store. Tunes how far the missile flies without changing aircraft handling.
   */
  flightDragFactor?: number
  bodyDiameterM: number
  maxThrustN: number
  burnTimeSec: number
  maxGOverload: number
  maxSpeedMach: number
  proxFuseRadiusM: number
  lethalRadiusM: number
  maxRangeM: number
  batteryLifeSec: number
  navigationConstant: number
  irSeeker?: IRSeekerSpec
  arSeeker?: ActiveRadarSeekerSpec
  dataLinkUpdateHz: number
  /**
   * Radar ECCM quality: 0 = naive seeker easily deceived by chaff,
   * 1 = fully resistant. Multiplied against chaff seduction probability.
   * Defaults to 0 (fully susceptible) when omitted.
   */
  eccmResistance?: number
}

export type MissileGuidanceMode = 'INERTIAL' | 'DATALINK' | 'ACTIVE' | 'IR_TRACK' | 'COAST'

export interface MissileState {
  id: string
  spec: MissileSpec
  positionNED: Vec3
  velocityNED: Vec3
  attitudeQuat: Quat
  ageSec: number
  /** False once the motor has burnt out; still true while it waits to light. */
  burnActive: boolean
  /** How it left the jet; unset for surface launches, whose motor lights at once. */
  launch?: { igniteSec: number; guideSec: number }
  targetEntityId: string
  guidanceMode: MissileGuidanceMode
  seekerAzDeg: number
  seekerElDeg: number
  locked: boolean
  prevLOSUnit: Vec3
  prevTargetVel: Vec3        // for APN target-acceleration feedforward
  lastKnownTargetPos: Vec3   // coast guidance when target lost
  lastKnownTargetVel: Vec3
  active: boolean
  shooterEntityId: string
  /**
   * A decoy the seeker has committed to, and how long it stays committed.
   *
   * Seduction used to be re-rolled every tick and only redirected guidance for
   * that single frame, so a "successful" flare or chaff break steered the
   * missile for 1/60 s and it snapped straight back onto the real target. The
   * net effect on the trajectory was indistinguishable from noise. Breaking lock
   * has to *stick* for the decoy to be worth carrying.
   *
   * The decoy is a private copy stepped with the same physics as the real one
   * (`advanceFlare` / `advanceChaff`), so a seduced missile follows a flare that
   * decelerates and falls away behind the aircraft. It used to be extrapolated
   * at its release velocity — roughly the aircraft's own — so the missile chased
   * a point flying in formation with its target.
   */
  decoy?: MissileDecoy
  decoyRemainSec?: number
  /**
   * Flares this seeker has already rolled against, so each one gets a single
   * chance. Keyed by object identity: a remote player's flares are re-created
   * on each countermeasure snapshot, so they can earn a fresh roll then.
   */
  rolledFlares?: WeakSet<object>
}

export interface MissileDecoy {
  kind: 'FLARE' | 'CHAFF'
  positionNED: Vec3
  velocityNED: Vec3
  ageSec: number
  heatSignatureKW: number
  burnSec?: number
  rcsM2: number
}

export interface GunRoundState {
  positionNED: Vec3
  velocityNED: Vec3
  ageSec: number
  active: boolean
  shooterEntityId: string
  spec: import('./aircraft').GunSpec
  /** Armour-piercing (API) or high-explosive (HEI) round; HEI when unset. */
  kind?: 'API' | 'HEI'
  /** Drawn brighter than the rounds around it. */
  tracer?: boolean
}
