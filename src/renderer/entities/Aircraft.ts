import { LandingGear } from '../physics/LandingGear'
import { isRaining } from '../physics/WeatherState'
import { disturbAirframe } from '../physics/TurbulenceNoise'
import * as THREE from 'three'
import type { PoseVisitor } from '../scene/DrawPoses'
import { LOST_PART_NAMES, engineSmokeAmount, foldWingtipsIntoWings, type LostPart } from '../scene/DamageVisuals'
import type { AircraftSpec, AircraftState, ControlInputs } from '../types/aircraft'
import type { LoadedStore } from '../types/weapons'
import type { DamageState, DamageZone } from '../types/damage'
import type { Radar } from '../avionics/Radar'
import { defaultDamageState } from '../types/damage'
import { stepRK4, computeDerivedState, computeActualThrustN, updateEngineDynamics, type EngineDynamicsState, type ControlLaws } from '../physics/FlightModel'
import { computeFlapAero } from '../physics/FlapModel'
import { computeMassProperties, computeTotalMass, computeStoreDrag } from '../physics/MassProperties'
import { getTerrainHeightAtNED } from '../scene/Terrain'
import { firstContact, solidsNear, type Solid } from '../scene/StructureColliders'
import { GunDoor } from '../scene/GunPorts'
import { WeaponBayRig } from '../scene/WeaponBays'
import { WeaponBayDoors } from '../weapons/WeaponBayDoors'
import type { LaunchMode } from '../weapons/MissileKinematics'
import { weaponBaysOf } from '../data/weaponBays'
import { createPlaceholderAircraftMesh, buildDistantAircraftMesh, buildStoreMesh, disposeStoreMesh, createNozzlePoints, applyDamageTint, setGearAnimT, setFlapsVisible, setStoreMeshRounds } from '../scene/PlaceholderMeshes'
import { detachStore, isStoreAttached, spendStoreRound } from '../data/weapons/racks'
import { getContactHull, groundContact, type ContactHull } from '../scene/ContactHull'
import { NOSEWHEEL_MAX_RAD, nosewheelSteering, stepSteering } from '../physics/NosewheelSteering'
import { createControlSurfaceRig, updateControlSurfaceRig, type ControlSurfaceCommand, type ControlSurfaceRig } from '../scene/ControlSurfaces'
import { createDeckGearRig, updateDeckGearRig, type DeckGearRig } from '../scene/DeckGearRig'
import type { Vec3 } from '../types/common'
import { nedToThree, nedQuatToThree, quatRotateVec, makeStateVec, quatFromEulerZYX, clamp, MESH_BIAS_QUAT, RAD2DEG, DEG2RAD } from '../utils/MathUtils'
import { applyHit, computeFlightPenalties, flameOutAllEngines, overallDamage, relightEngines, updateDamage } from '../systems/DamageModel'
import { AfterburnerEffect } from '../scene/AfterburnerEffect'
import { getWeather } from '../physics/WeatherState'
import { airHumidity, VaporConeEffect } from '../scene/VaporConeEffect'
import { getAfterburnerProfile } from '../data/afterburnerProfiles'
import { getTrailFields, PathEmitter, layContrail, layDamageSmoke, layFuelDump, layWingtipVapor, spawnRidingVapor, type TrailFields } from '../scene/TrailSmoke'
import { JettisonedStores } from '../scene/JettisonedStores'
import { drawExternalFuel, externalFuelKg as sumExternalFuel } from '../data/weapons/fuelTanks'
import { applyFCSLimits, createFCSMemory, landingLawsActive } from '../avionics/FCS'
import { heldPullOverrideFraction } from '../systems/OverGModel'
import { FirstPersonAirframe } from './FirstPersonAirframe'
import { deckHeightAt } from '../scene/Carrier'
import { isCarrierJet, newDeckGear } from '../physics/CarrierOps'
import { terrainGradient, terrainImpactSpeedMS, isLethalGroundContact } from '../physics/GroundImpact'

/** Water-clamped surface elevation by north/east, for the contact gradient. */
/** Hitting a building faster than this (m/s) destroys the jet; slower is a taxi bump. */
const STRUCTURE_CRASH_SPEED_MS = 10
/** Wheels meeting the edge of the carrier deck this far below its top (m) hit the ship. */
const RAMP_STRIKE_M = 0.6
/** Sink rate (m/s) a carrier jet's gear takes; the others fold above 5. */
const CARRIER_GEAR_LIMIT_MS = 7.5

const surfaceHeightAt = (northM: number, eastM: number): number =>
  getTerrainHeightAtNED([northM, eastM, 0])

/** Set this from FlightSession after camera is ready so all aircraft can LOD against it. */
export let _lodCamera: THREE.Camera | null = null
export function setLODCamera(cam: THREE.Camera): void { _lodCamera = cam }

let _entityCounter = 0

/** Stations further out than this share of the span are wingtip rails. */
const TIP_RAIL_SPAN_FRACTION = 0.44

// Scratch for trail emission — no per-frame allocation.
const _fwd = new THREE.Vector3()
const _right = new THREE.Vector3()
const _up = new THREE.Vector3()
const _p = new THREE.Vector3()
const _meshQ = new THREE.Quaternion()
const _storeQ = new THREE.Quaternion()
const _vel = new THREE.Vector3()
const _down = new THREE.Vector3()
const _partPos = new THREE.Vector3()
const _partQuat = new THREE.Quaternion()
const _partScale = new THREE.Vector3()
const _kick = new THREE.Vector3()
const _axis = new THREE.Vector3()

/** How long a torn wing root streams fuel (s). */
const WING_FUEL_STREAM_SEC = 12
/**
 * Stores hang from the wing outboard of this fraction of the span from the
 * centreline; inboard of it they are on the fuselage or a nacelle and stay.
 */
const WING_STORE_SPAN_FRACTION = 0.15

function smoothstep(lo: number, hi: number, x: number): number {
  const t = clamp((x - lo) / (hi - lo), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Pitch-hold integral gain: stick units per radian of pitch-attitude error (at ~19.5 kPa q̄). */
const AUTO_TRIM_RATE = 2.5
/** Pitch-hold rate gain: stick units per rad/s of pitch-rate error (at ~19.5 kPa q̄). */
const AUTO_TRIM_PGAIN = 1.5
/** Below this IAS the neutral-stick pitch hold winds out (taxi / deep stall). */
const AUTO_TRIM_MIN_IAS_KTS = 70
/** Landing mode: pitch rate (rad/s) commanded by full stick (~8°/s). */
const LANDING_PITCH_RATE_MAX = 8 * DEG2RAD
/** Landing mode: AoA protection starts this far below the placard AoA. */
const LANDING_AOA_MARGIN_DEG = 3
/** Landing mode: pitch-rate allowance (1/s) per rad of AoA left to the protection limit. */
const LANDING_AOA_PROTECT_GAIN = 1.5
/** Landing mode: cap on the low-q̄ gain boost (the clean-mode cap is 3). */
const LANDING_GAIN_SCALE_MAX = 6
/** Fuel dump flow (kg/s) — about 900 kg/min, the order of a fighter's dump system. */
export const FUEL_DUMP_RATE_KG_S = 15
/**
 * The dump stops by itself at this fraction of internal capacity, as the real
 * system does (the dump standpipes sit above the feed tanks), so a forgotten
 * switch can never empty the jet.
 */
export const FUEL_DUMP_FLOOR_FRACTION = 0.2

/** Engine-blast share reaching the other engine when the nacelles are far apart. */
const SEPARATED_ENGINE_BLAST = 0.05

const boundsByType = new Map<string, THREE.Box3>()

/**
 * How far a type reaches from its origin. Measuring reads every corner of the
 * model, half the cost of putting a jet in the air, so each type is done once.
 */
function airframeBounds(id: string, mesh: THREE.Object3D): THREE.Box3 {
  let box = boundsByType.get(id)
  if (!box) boundsByType.set(id, box = new THREE.Box3().setFromObject(mesh, true).translate(mesh.position.clone().negate()))
  return box
}

export class Aircraft {
  readonly type = 'AIRCRAFT' as const
  readonly entityId: string
  readonly spec: AircraftSpec
  state: AircraftState
  damage: DamageState
  radar: Radar | null = null

  /**
   * Fired on the *receiving* side of a hit, whoever inflicted it and whatever
   * weapon did it. The session uses this on the player to drive the hit flash,
   * the hit sound and (in multiplayer) kill attribution.
   */
  onHitTaken: ((zone: DamageZone, severity: number) => void) | null = null

  mesh: THREE.Group
  protected lodMesh: THREE.Group
  private usingLOD = false
  protected scene: THREE.Scene
  /** When true the external mesh is hidden (first-person cockpit view). */
  private hideForCockpitView = false
  /**
   * Set for the player: in the cockpit view the exterior stays drawn with the
   * tub cut out of it, so the pilot sees their own wings, nose and stores.
   */
  protected firstPersonAirframe: FirstPersonAirframe | null = null
  private thrusterEffects: AfterburnerEffect[] = []
  /** Shared scene trail particles (contrails, vapour, damage smoke). */
  private readonly trails: TrailFields
  /** Engine nozzle positions in the external mesh's local frame. */
  private readonly nozzleLocal: THREE.Vector3[] = []
  private readonly contrailEmitters: PathEmitter[] = []
  private readonly damageSmokeEmitters: PathEmitter[] = []
  private readonly wingtipEmitters = [new PathEmitter(), new PathEmitter()]
  private readonly fuelDumpEmitters = [new PathEmitter(), new PathEmitter()]
  /** Stores thrown off by emergency jettison, still falling. */
  protected readonly jettisoned: JettisonedStores
  /** Pieces of the exterior that can be lost: in the full model, and in the distant one. */
  private readonly partObjects: Record<LostPart, THREE.Object3D[]> = { wingLeft: [], wingRight: [], tail: [] }
  private readonly partLodObjects: Record<LostPart, THREE.Object3D[]> = { wingLeft: [], wingRight: [], tail: [] }
  /** Which parts the meshes currently show as gone. */
  private readonly partShownLost: Record<LostPart, boolean> = { wingLeft: false, wingRight: false, tail: false }
  /** Seconds of fuel still to stream from each torn wing root [left, right]. */
  private readonly wingStreamSec = [0, 0]
  private readonly wingStreamEmitters = [new PathEmitter(), new PathEmitter()]
  /** Fractional riding-vapour puffs carried between frames. */
  private wingFogDebt = 0
  private readonly vaporCone: VaporConeEffect
  /** Hinged stabilators, rudders, ailerons, flaps and LE flaps on the external mesh. */
  private controlSurfaceRig: ControlSurfaceRig
  private readonly deckGearRig: DeckGearRig
  /** Standing on its wheels, so a lowered hook trails along the ground. */
  protected hookOnDeck(): boolean { return this.state.onGround }
  private readonly gunDoor: GunDoor
  /** Weapon bay doors, and the shots waiting for them. */
  readonly bayDoors: WeaponBayDoors
  private readonly bayRig: WeaponBayRig
  private storeMeshes = new Map<string, THREE.Group>()  // hardpointId → store mesh
  /** Where the airframe and gear can touch the ground (built once per type). */
  private contactHullCache: ContactHull | null = null
  /** Wheels took the current ground contact when it began (see GroundImpact). */
  private contactOnWheels = false
  private shapedAxes = { pitch: 0, roll: 0, yaw: 0 }
  /** Surface command after the FCS limits: what the stabilators and ailerons actually do. */
  private fcsAxes = { pitch: 0, roll: 0, yaw: 0 }
  /** G-limiter integrator state (see FCSMemory). */
  private readonly fcsMemory = createFCSMemory()
  /** How long the pilot has held the current pull (or push) without letting go (s). */
  private pitchHeldSec = 0
  private pitchHeldSign = 0
  /**
   * Stability augmentation run inside the integrator. Every jet gets the yaw
   * damper and turn coordinator (the AI never uses the rudder, so this is what
   * keeps it coordinated); the player also gets the pitch damper.
   */
  protected controlLaws: ControlLaws = { yawDamper: true, turnCoordination: 1, pitchDamper: false }
  /** Neutral-stick auto-trim (FBW 1 G hold). Off for AI, whose autopilot trims itself. */
  protected autoTrimEnabled = false
  /** Auto-trim, in stick units (+ = nose up). */
  private trimLoading: number | null = null
  private pitchTrim = 0
  /**
   * Extra pitch rate (rad/s) for the neutral-stick attitude-hold law to fly:
   * zero holds attitude, non-zero rotates the nose at that rate. The autopilot's
   * vertical modes steer through this so they reuse the FBW's tuned pitch loop.
   */
  protected autopilotPitchRateCmd = 0
  /** How long the pitch stick has been neutral (s); trim engages after a short delay. */
  private trimNeutralSec = 0
  /** Gear-down pitch law engaged last tick (for bumpless mode changes). */
  private landingMode = false
  enginesStarted = true
  /** Engines that were good until the fuel ran out. */
  private dryEngines: DamageState['engines'][number][] = []
  private engine: EngineDynamicsState = { thrustN: 5000, abLightOffSec: 0 }

  /** Maximum available thrust last tick (N): full afterburner, with altitude/Mach lapse and damage included. */
  private lastMaxThrustN = 0

  /** Thrust-to-weight ratio: maximum available thrust (full AB) over current total weight, independent of throttle. */
  thrustToWeight(): number {
    const weightN = this.state.totalMassKg * 9.80665
    return weightN > 0 ? this.lastMaxThrustN / weightN : 0
  }

  /** Spooled engine thrust (N, before altitude lapse) — what the engine is actually doing, for audio. */
  getEngineThrustN(): number {
    return this.engine.thrustN
  }

  constructor(spec: AircraftSpec, stores: LoadedStore[], scene: THREE.Scene, entityId?: string) {
    this.entityId = entityId ?? `aircraft_${++_entityCounter}`
    this.spec = spec
    this.scene = scene
    this.engine.thrustN = spec.engine.idleThrustN

    // Initial state
    const q = quatFromEulerZYX(0, 0, 0) // level, north
    const sv = makeStateVec([0,0,-5000], [250,0,0], q, [0,0,0])

    this.state = {
      positionNED: [0,0,-5000],
      velocityNED: [250,0,0],
      attitudeQuat: q,
      angularRateBody: [0,0,0],
      alphaDeg: 2, betaDeg: 0, mach: 0.75,
      iasKts: 485, altitudeM: 5000, gCurrent: 1, gMax: 1,
      headingDeg: 0, headingRateDegPerSec: 0, pitchDeg: 2, rollDeg: 0, vviMps: 0,
      throttle: 0.3, fuelKg: spec.mass.fuelCapacityKg,
      // Own copies: firing and tank burn mutate stores, and the caller's array
      // is replayed by Restart Mission.
      loadedStores: stores.map(s => ({ ...s })),
      totalMassKg: spec.mass.emptyMassKg + spec.mass.fuelCapacityKg,
      onGround: false, ejected: false, invincible: false,
      gearDown: false, gearPosition: 0, gearCollapsed: false, lastTouchdownSinkMS: null,
      flaps: 0, speedBrake: false, brakeHeld: false, parkingBrake: false, fuelDumping: false,
      ...(isCarrierJet(spec.id) ? { deck: newDeckGear() } : {}),
      sv,
    }

    this.damage = defaultDamageState(spec.engineCount ?? 1)
    this.mesh = createPlaceholderAircraftMesh(spec.id, spec.nation)
    scene.add(this.mesh)
    this.controlSurfaceRig = createControlSurfaceRig(this.mesh)
    this.deckGearRig = createDeckGearRig(this.mesh)
    this.gunDoor = new GunDoor(this.mesh)
    this.bayDoors = new WeaponBayDoors(weaponBaysOf(spec.id))
    this.bayRig = new WeaponBayRig(this.mesh)

    this.lodMesh = buildDistantAircraftMesh(spec.id, spec.nation)
    // LOD mesh starts hidden; swapped in at distance
    this.lodMesh.visible = false
    scene.add(this.lodMesh)

    // Attach store meshes at hardpoint positions
    this.attachStoreMeshes(stores)

    // One thruster effect per engine nozzle (single- or twin-engine)
    const nozzles = createNozzlePoints(this.mesh)
    const abProfile = getAfterburnerProfile(spec.id)
    for (let i = 0; i < nozzles.length; i++) {
      // Only the player's jet carries a real light: other jets come, go and swap
      // to their distant model, and a changing light count recompiles every shader.
      const lit = i === 0 && this.entityId === 'player'
      this.thrusterEffects.push(new AfterburnerEffect(nozzles[i]!, abProfile, i * 1.7, lit ? scene : null))
    }
    this.mesh.updateMatrixWorld(true)
    for (const nozzle of nozzles) {
      const local = nozzle === this.mesh ? new THREE.Vector3() : this.mesh.worldToLocal(nozzle.getWorldPosition(new THREE.Vector3()))
      this.nozzleLocal.push(local)
      this.contrailEmitters.push(new PathEmitter())
      this.damageSmokeEmitters.push(new PathEmitter())
    }
    this.trails = getTrailFields(scene)
    // Fit the vapour cone to the airframe: nose and tail stations along body +X.
    const box = airframeBounds(spec.id, this.mesh)
    this.vaporCone = new VaporConeEffect(scene, {
      noseX: box.max.x,
      tailX: box.min.x,
      spanM: spec.mass.wingspanM,
    })
    this.jettisoned = new JettisonedStores(scene)

    for (const [root, into] of [[this.mesh, this.partObjects], [this.lodMesh, this.partLodObjects]] as const) {
      foldWingtipsIntoWings(root)
      root.traverse(obj => {
        for (const part of Object.keys(LOST_PART_NAMES) as LostPart[]) {
          if (LOST_PART_NAMES[part].test(obj.name)) into[part].push(obj)
        }
      })
    }
  }

  /**
   * Swap the whole loadout and its rail meshes. Used for peers, whose stores
   * arrive over the network after the aircraft already exists.
   */
  protected replaceStores(stores: LoadedStore[], disposeRemoved = false): void {
    const previous = new Map(this.state.loadedStores.map(store => [store.hardpointId, store]))
    const next = new Map(stores.map(store => [store.hardpointId, store]))
    for (const [station, mesh] of this.storeMeshes) {
      const before = previous.get(station)
      const after = next.get(station)
      if (before && after && before.weaponId === after.weaponId && before.category === after.category &&
          before.mount?.capacity === after.mount?.capacity) continue
      this.mesh.remove(mesh)
      if (disposeRemoved) disposeStoreMesh(mesh)
      this.storeMeshes.delete(station)
    }
    this.state.loadedStores = stores
    this.attachStoreMeshes(stores)
  }

  private attachStoreMeshes(stores: LoadedStore[]): void {
    for (const store of stores) {
      if (store.category === 'EMPTY') continue
      const existing = this.storeMeshes.get(store.hardpointId)
      if (existing) {
        existing.visible = isStoreAttached(store)
        setStoreMeshRounds(existing, store.remainingRounds)
        continue
      }
      const hp = this.spec.hardpoints.find(h => h.id === store.hardpointId)
      if (!hp) continue
      const storeMesh = buildStoreMesh(store.category, hp.pylonM, store.weaponId, store.mount?.capacity)
      if (!storeMesh) continue
      storeMesh.visible = isStoreAttached(store)
      setStoreMeshRounds(storeMesh, store.remainingRounds)
      // Convert NED body frame (forward, right, down) to group local (x=fwd, y=up, z=right)
      const [nx, ny, nz] = hp.posBodyM
      storeMesh.position.set(nx, -nz, ny)
      this.mesh.add(storeMesh)
      this.storeMeshes.set(store.hardpointId, storeMesh)
    }
  }

  /** Full gear travel, either way, seconds. */
  static readonly GEAR_TRAVEL_SEC = 3

  private get contactHull(): ContactHull {
    return this.contactHullCache ??= getContactHull(this.spec.id)
  }

  /** Move the gear toward the handle. Physics and the animation both read gearPosition. */
  protected advanceGear(dt: number): void {
    const target = this.state.gearDown ? 1 : 0
    const step = dt / Aircraft.GEAR_TRAVEL_SEC
    const pos = this.state.gearPosition
    this.state.gearPosition = target > pos ? Math.min(target, pos + step) : Math.max(target, pos - step)
  }

  /** Gear down, locked and intact. */
  private gearLocked(): boolean {
    return this.state.gearDown && this.state.gearPosition >= 1 && !this.state.gearCollapsed
  }

  private readonly suspension = new LandingGear()
  private steeringTravel = 0
  private steeringRad = 0
  private groundContactNow() {
    const contact = groundContact(this.contactHull, this.state.attitudeQuat, this.state.gearPosition, this.state.gearCollapsed)
    if (contact.onWheels) contact.clearanceM -= this.suspension.travel
    return contact
  }

  /**
   * Longest physics step (s). A slow frame is split into equal substeps no
   * longer than this. With one step per frame, a 1/30 s frame let the AoA and
   * G limiters overcorrect and the next short frame swing back, so the pitch
   * command (and the tailerons) chattered through every hard turn.
   */
  static readonly MAX_PHYSICS_STEP_SEC = 1 / 60
  gust = 0

  protected integrate(controls: ControlInputs, dt: number): void {
    const n = Math.min(8, Math.max(1, Math.ceil(dt / Aircraft.MAX_PHYSICS_STEP_SEC - 1e-6)))
    const h = dt / n
    for (let i = 0; i < n; i++) {
      const s = this.state
      const before = {
        sv: [...s.sv] as typeof s.sv,
        altitudeM: s.altitudeM, headingDeg: s.headingDeg, pitchDeg: s.pitchDeg, rollDeg: s.rollDeg,
      }
      this.integrateStep(controls, h)
      this.collideWithStructures(before)
    }
  }

  /** Standing enemy buildings, on top of the world's own structures. Set by EntityManager. */
  structureTargets: readonly Solid[] = []

  /**
   * Any edge of the airframe meeting a building destroys the jet, except at
   * taxi speed, where it stops against the wall in the pose it had before.
   */
  private collideWithStructures(
    before: Pick<AircraftState, 'sv' | 'altitudeM' | 'headingDeg' | 'pitchDeg' | 'rollDeg'>,
  ): void {
    if (this.damage.structuralFailure) return
    const s = this.state, from = before.sv
    const p0: Vec3 = [from[0]!, from[1]!, from[2]!], p1 = s.positionNED
    const movedM = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
    const solids = solidsNear(p1, this.contactHull.reachM + movedM, this.structureTargets)
    if (solids.length === 0) return

    const q0: [number, number, number, number] = [from[6]!, from[7]!, from[8]!, from[9]!]
    const touching = this.contactHull.outline.some(p => {
      const a = quatRotateVec(q0, [p[0], p[1], p[2]]), b = quatRotateVec(s.attitudeQuat, [p[0], p[1], p[2]])
      return firstContact(
        [p0[0] + a[0], p0[1] + a[1], p0[2] + a[2]], [p1[0] + b[0], p1[1] + b[1], p1[2] + b[2]], solids) !== null
    })
    if (!touching) return

    const speedMS = Math.hypot(from[3]!, from[4]!, from[5]!)
    if (speedMS > STRUCTURE_CRASH_SPEED_MS) {
      this.damage.structuralFailure = true
      return
    }
    // Pushing against the wall from a standstill does no more harm.
    if (speedMS > 1) this.damage.zones.FUSELAGE = Math.min(1, this.damage.zones.FUSELAGE + speedMS * 0.02)
    Object.assign(s, before)
    for (const i of [3, 4, 5, 10, 11, 12]) s.sv[i] = 0
    s.positionNED = p0
    s.velocityNED = [0, 0, 0]
    s.attitudeQuat = q0
    s.angularRateBody = [0, 0, 0]
  }

  private integrateStep(controls: ControlInputs, dt: number): void {
    this.advanceGear(dt)
    const penalties = computeFlightPenalties(this.damage, this.spec.engineLateralArmM ?? 0)
    const storeDrag = computeStoreDrag(this.state.loadedStores)
    const massKg    = computeTotalMass(this.spec, this.state.fuelKg, this.state.loadedStores)

    const prevVN = this.state.velocityNED[0]
    const prevVE = this.state.velocityNED[1]
    // Vertical speed captured BEFORE the integrator's ground clamp zeros vz on
    // contact. NED: +z = down, so positive vz means descending.
    const prevVD = this.state.velocityNED[2]

    const gearDrag = this.state.gearDown ? 0.05 : 0
    const speedBrakeDrag = this.state.speedBrake ? 0.12 : 0
    // Flap lift / drag / pitching-moment increments, with airspeed blow-back.
    const { flapCL, flapCD, flapCm } = computeFlapAero(this.state.flaps, this.state.iasKts)
    const trim = this.updateAutoTrim(controls.pitch, dt, flapCm)
    const trimmed = trim !== 0 ? { ...controls, pitch: clamp(controls.pitch + trim, -1, 1) } : controls
    // Shape the pilot's stick first, then limit. The other way round the
    // keyboard slew sat inside the G/AoA limiter loop: every cut reached the
    // surfaces ~0.2 s late, so a hard pull at high q-bar hunted 7 ↔ 10 G with
    // the stabilators swinging full travel — a bumpy, porpoising turn.
    const shaped = this.shapeFlightControls(trimmed, dt, controls)
    // Limiter override feeds in over a held pull, judged on the pilot's raw
    // stick: a released or reversed key starts again from placard.
    const pitchSign = Math.abs(controls.pitch) > 0.05 ? Math.sign(controls.pitch) : 0
    this.pitchHeldSec = pitchSign !== 0 && pitchSign === this.pitchHeldSign ? this.pitchHeldSec + dt : 0
    this.pitchHeldSign = pitchSign
    this.fcsMemory.overrideFraction = heldPullOverrideFraction(this.pitchHeldSec)
    const fcsControls = applyFCSLimits(shaped, this.state, this.spec, this.fcsMemory, dt)
    this.fcsAxes = { pitch: fcsControls.pitch, roll: fcsControls.roll, yaw: fcsControls.yaw }
    this.suspension.step(dt, this.state.onGround && this.gearLocked(), controls.brakeHeld)
    const groundClearM = this.groundContactNow().clearanceM
    const terrainElevM = getTerrainHeightAtNED(this.state.positionNED)
    const minAltM = terrainElevM + groundClearM
    const massProps = computeMassProperties(this.spec, this.state.fuelKg, this.state.loadedStores)
    const commandedThrust = this.enginesStarted && this.state.fuelKg > 0
      ? updateEngineDynamics(this.spec, fcsControls.throttle, this.engine, dt)
      : 0
    this.controlLaws.landingGains = this.state.gearDown && !this.state.onGround
    const newSV = stepRK4(
      this.state.sv, this.spec, fcsControls, massKg, penalties,
      storeDrag + gearDrag + speedBrakeDrag + penalties.asymmetricDragCD, dt, flapCL, flapCD, minAltM,
      this.state.fuelKg, massProps, commandedThrust, flapCm, this.controlLaws,
    )

    const refMass = this.spec.mass.emptyMassKg + 0.5 * this.spec.mass.fuelCapacityKg
    this.gust = this.state.onGround ? 0 : disturbAirframe(newSV, dt, terrainElevM, surfaceHeightAt, refMass / massKg)
    // Update state from SV
    this.state.sv = newSV
    this.state.positionNED    = [newSV[0], newSV[1], newSV[2]]
    this.state.velocityNED    = [newSV[3], newSV[4], newSV[5]]
    this.state.attitudeQuat   = [newSV[6], newSV[7], newSV[8], newSV[9]]
    this.state.angularRateBody = [newSV[10], newSV[11], newSV[12]]

    // Derived — pass the same shaped controls and flapCL the integrator used so
    // gCurrent includes elevator and flap lift (not just table CL).
    const d = computeDerivedState(newSV, this.spec, massKg, fcsControls, flapCL, penalties.liftMultiplier)
    this.state.alphaDeg   = d.alphaDeg
    this.state.betaDeg    = d.betaDeg
    this.state.mach       = d.mach
    this.state.iasKts     = d.iasKts
    this.state.altitudeM  = d.altitudeM
    this.state.gCurrent   = d.gCurrent
    this.state.gMax       = Math.max(this.state.gMax, Math.abs(d.gCurrent))
    this.state.headingDeg = d.headingDeg
    this.state.pitchDeg   = d.pitch
    this.state.rollDeg    = d.roll
    this.state.vviMps     = d.vviMps
    this.state.throttle   = controls.throttle
    this.state.totalMassKg = massKg

    const vN = newSV[3]!, vE = newSV[4]!
    const vH = Math.hypot(vN, vE)
    const prevH = Math.hypot(prevVN, prevVE)
    if (vH > 8 && prevH > 8 && dt > 1e-6) {
      const psi0 = Math.atan2(prevVE, prevVN)
      const psi1 = Math.atan2(vE, vN)
      let dPsi = psi1 - psi0
      if (dPsi > Math.PI) dPsi -= 2 * Math.PI
      if (dPsi < -Math.PI) dPsi += 2 * Math.PI
      this.state.headingRateDegPerSec = (dPsi / dt) * RAD2DEG
    } else {
      this.state.headingRateDegPerSec = 0
    }

    // Ground state — AGL relative to terrain heightfield, against the lowest
    // point of the airframe or gear at the attitude the step ended on.
    const wasOnGround = this.state.onGround
    const contact = this.groundContactNow()
    const terrainNowM = getTerrainHeightAtNED(this.state.positionNED)
    let aglM = this.state.altitudeM - terrainNowM
    if (aglM < contact.clearanceM) {
      // The step tilted a lower point (tail, wingtip) into the ground: lift the
      // jet onto it rather than let it sink through.
      const lift = contact.clearanceM - aglM
      // Wheels below the edge of the carrier deck: that is the stern, not a landing.
      if (lift > RAMP_STRIKE_M && deckHeightAt(this.state.positionNED) !== null && vH > STRUCTURE_CRASH_SPEED_MS) {
        this.damage.structuralFailure = true
      }
      this.state.sv[2] -= lift
      this.state.positionNED[2] = this.state.sv[2]!
      this.state.altitudeM += lift
      if (this.state.sv[5]! > 0) { this.state.sv[5] = 0; this.state.velocityNED[2] = 0 }
      aglM = contact.clearanceM
    }
    this.state.onGround = aglM <= contact.clearanceM + 0.1
    this.state.brakeHeld = controls.brakeHeld
    const wheelsOk = this.gearLocked() && contact.onWheels

    if (this.state.onGround) {
      // Impact speed along the terrain normal, from the pre-step velocity (the
      // integrator's clamp has already zeroed a descending vz). On flat ground
      // this is the plain sink rate; on a slope, speed toward rising ground
      // counts — which is what makes flying into a hillside fatal.
      const { dhdN, dhdE } = terrainGradient(surfaceHeightAt, this.state.positionNED[0], this.state.positionNED[1])
      const impactMS = terrainImpactSpeedMS([prevVN, prevVE, prevVD], dhdN, dhdE)
      if (!wasOnGround) {
        this.state.lastTouchdownSinkMS = impactMS
        // Judged on how the jet met the ground, for the whole contact: a gear
        // that collapses here is a gear-down arrival, not a belly-in next tick.
        this.contactOnWheels = wheelsOk
        if (wheelsOk) {
          const rebound = this.suspension.impact(impactMS)
          if (rebound > 0) this.state.velocityNED[2] = this.state.sv[5] = -rebound
        }

        // Gear collapse on hard landing: carrier jets are built to be flown onto the deck.
        if (wheelsOk && impactMS > (this.state.deck ? CARRIER_GEAR_LIMIT_MS : 5)) {
          this.state.gearCollapsed = true
          // The gear folds as it absorbs the hit: the jet settles onto its
          // belly in the same contact. Left to fall the gear's height, it
          // touched down a second time and was graded again as a belly-in.
          const bellyM = this.groundContactNow().clearanceM
          const drop = aglM - bellyM
          if (drop > 0) {
            this.state.sv[2] += drop
            this.state.positionNED[2] = this.state.sv[2]!
            this.state.altitudeM -= drop
            aglM = bellyM
          }
          const wear = Math.min(0.6, (impactMS - 5) * 0.15 + 0.2)
          this.damage.zones.FUSELAGE = Math.min(1, this.damage.zones.FUSELAGE + wear)
        } else if (!wheelsOk && impactMS > 3) {
          // Belly, tail or half-extended gear first — much less forgiving
          this.damage.zones.FUSELAGE = Math.min(1, this.damage.zones.FUSELAGE + 0.5)
        }
      }

      // Checked every tick on the ground, not just at touchdown: an aircraft
      // already sliding can still run into a slope or catch a wingtip.
      if (isLethalGroundContact({
        impactSpeedMS: impactMS,
        groundSpeedMS: Math.hypot(prevVN, prevVE),
        rollDeg: this.state.rollDeg,
        gearOk: wheelsOk,
        gearOkAtTouchdown: this.contactOnWheels,
      })) {
        this.damage.structuralFailure = true
      }
    }

    // Ground roll: rolling + lateral tire friction whenever on ground.
    // Decompose velocity into longitudinal (along nose) and lateral (perpendicular)
    // and decay each separately — much higher coefficient laterally so tires grip.
    this.steeringTravel = this.state.onGround && wheelsOk && !this.state.gearCollapsed
      ? stepSteering(this.steeringTravel, controls.yaw, dt)
      : 0
    this.steeringRad = this.steeringTravel * NOSEWHEEL_MAX_RAD
    if (this.state.onGround) {
      const vN = this.state.velocityNED[0]
      const vE = this.state.velocityNED[1]
      const speedH = Math.hypot(vN, vE)
      if (speedH > 1e-3) {
        const hdgRad = this.state.headingDeg * (Math.PI / 180)
        const fwdN = Math.cos(hdgRad)
        const fwdE = Math.sin(hdgRad)
        const vFwd = vN * fwdN + vE * fwdE
        const vLat = -vN * fwdE + vE * fwdN

        const gearOk = wheelsOk && !this.state.gearCollapsed
        const wet = isRaining(terrainNowM)
        const [newVFwd, newVLat] = this.suspension.friction(
          vFwd, vLat, dt, wet, gearOk,
        )

        const newVN = newVFwd * fwdN - newVLat * fwdE
        const newVE = newVFwd * fwdE + newVLat * fwdN
        this.state.velocityNED[0] = newVN
        this.state.velocityNED[1] = newVE
        this.state.sv[3] = newVN
        this.state.sv[4] = newVE

        // Relax the integrated yaw rate toward the rolling constraint. As
        // the nose rises off the runway, leave yaw to the rudder and mains.
        if (gearOk) {
          const pitchAboveRest = this.state.pitchDeg - (this.spec.groundRestPitchDeg ?? 0)
          const load = Math.max(0, Math.min(1, 1 - pitchAboveRest / 2))
          const grip = (wet ? 0.7 : 1) * Math.sqrt(1 - 0.5 * this.suspension.pressure ** 2)
          const steering = nosewheelSteering(this.steeringTravel, newVFwd, this.contactHull.wheelbaseM, grip)
          this.steeringRad = steering.angle
          const current = this.state.sv[12]!
          const r = newVFwd === 0 ? 0 : current + (steering.yawRate - current) * (1 - Math.exp(-12 * load * dt))
          this.state.sv[12] = r
          this.state.angularRateBody[2] = r
        }
      } else {
        if (wheelsOk) this.state.angularRateBody[2] = this.state.sv[12] = 0
        this.state.velocityNED[0] = 0
        this.state.velocityNED[1] = 0
        this.state.sv[3] = 0
        this.state.sv[4] = 0
      }
    }

    // Fuel burn — use the same thrust the integrator applied (throttle-modulated +
    // altitude lapse + damage), not the spec maximum, so partial-throttle and
    // high-altitude cruise burn realistically less.
    const isAB = this.spec.engine.afterburnerThrottleMin < 1 && controls.throttle >= this.spec.engine.afterburnerThrottleMin
    const sfc  = isAB ? this.spec.engine.sfcWet : this.spec.engine.sfcDry
    const actualThrustN = computeActualThrustN(
      this.spec, controls.throttle, this.state.altitudeM, penalties.thrustMultiplier,
      this.state.fuelKg, commandedThrust, this.state.mach,
    )
    this.lastMaxThrustN = computeActualThrustN(
      this.spec, 1, this.state.altitudeM, penalties.thrustMultiplier,
      this.state.fuelKg, this.spec.engine.maxThrustWetN, this.state.mach,
    )
    const burn = sfc * actualThrustN * dt
    // Drop tanks feed first; internal fuel only goes down once they are dry.
    const fromTanks = drawExternalFuel(this.state.loadedStores, burn)
    this.state.fuelKg = Math.max(0, this.state.fuelKg - (burn - fromTanks) - (penalties.fuelLeakMultiplier - 1) * dt)
    if (this.state.fuelKg <= 0 && !this.damage.engineFailed) {
      this.dryEngines = this.damage.engines.filter(e => !e.failed)
      flameOutAllEngines(this.damage)
    }

    // Fires, failing engines winding down, and stores that went with a wing.
    updateDamage(this.damage, dt, this.state.invincible)
    this.dropStoresFromLostWings()

    // Fuel dump: drains overboard until the dump floor, then closes itself.
    if (this.state.fuelDumping) {
      const floor = this.fuelDumpFloorKg
      this.state.fuelKg = Math.max(Math.min(this.state.fuelKg, floor), this.state.fuelKg - FUEL_DUMP_RATE_KG_S * dt)
      if (this.state.fuelKg <= floor) this.state.fuelDumping = false
    }
  }

  /** Fuel is aboard again: start what running dry stopped, but nothing that was shot out. */
  protected relightDryEngines(): void {
    // A replaced damage state has engines of its own, so old ones change nothing.
    relightEngines(this.damage, this.dryEngines)
    this.dryEngines = []
  }

  /** Fuel in drop tanks still on the jet, kg. */
  get externalFuelKg(): number {
    return sumExternalFuel(this.state.loadedStores)
  }

  /** Internal plus external fuel, kg — what a bingo call is measured against. */
  get totalFuelKg(): number {
    return this.state.fuelKg + this.externalFuelKg
  }

  /** Fuel level (kg) at which the dump stops on its own. */
  get fuelDumpFloorKg(): number {
    return this.spec.mass.fuelCapacityKg * FUEL_DUMP_FLOOR_FRACTION
  }

  /**
   * Open or close the dump valves. Opening is refused (returns false) at or
   * below the dump floor, or once the pilot has ejected.
   */
  setFuelDump(on: boolean): boolean {
    if (on && (this.state.ejected || this.state.fuelKg <= this.fuelDumpFloorKg)) return false
    this.state.fuelDumping = on
    return true
  }

  toggleFuelDump(): boolean {
    return this.setFuelDump(!this.state.fuelDumping)
  }

  /**
   * Emergency jettison: every store still on a rack leaves the jet unarmed.
   * Its mass and drag go with it (both are keyed on remainingRounds), and the
   * store mesh is handed to the falling-body sim. Inhibited with weight on
   * wheels, like the real interlock. Returns how many stores were released.
   */
  jettisonStores(only?: (store: LoadedStore) => boolean): number {
    if (this.state.ejected || this.state.onGround) return 0
    return this.releaseStores(only)
  }

  /** Let the matching stores go, interlocks aside (see {@link jettisonStores}). */
  private releaseStores(only?: (store: LoadedStore) => boolean): number {
    const live = this.state.loadedStores.filter(s => isStoreAttached(s) && (!only || only(s)))
    if (live.length === 0) return 0

    const pos = nedToThree(this.state.positionNED)
    const quat = nedQuatToThree(this.state.attitudeQuat)
    _meshQ.copy(quat).multiply(MESH_BIAS_QUAT)
    const v = this.state.velocityNED
    _vel.set(v[1], -v[2], -v[0])
    _down.set(0, -1, 0).applyQuaternion(quat)
    _right.set(1, 0, 0).applyQuaternion(quat)
    for (const store of live) {
      const storeMesh = this.storeMeshes.get(store.hardpointId)
      if (storeMesh) setStoreMeshRounds(storeMesh, store.remainingRounds)
      detachStore(store)
      this.bayDoors.hold(store.hardpointId)
      if (!storeMesh) continue
      _p.copy(storeMesh.position).multiply(this.mesh.scale).applyQuaternion(_meshQ).add(pos)
      _storeQ.copy(_meshQ).multiply(storeMesh.quaternion)
      this.jettisoned.release(storeMesh, _p, _storeQ, _vel, _down, _right)
      storeMesh.visible = false
    }
    return live.length
  }

  /** Live and not already waiting for its bay doors: a store the trigger can still use. */
  protected canFire(store: LoadedStore): boolean {
    return store.remainingRounds > 0 && !this.bayDoors.isPending(store.hardpointId)
  }

  /**
   * Fire a missile from its station: at once from a rail or pylon, or once the
   * doors are open from a bay. `launch` gets where the missile is by then and
   * how it leaves. A store lost in the meantime is not fired.
   */
  protected fireFromStation(store: LoadedStore, launch: (bodyM: Vec3 | undefined, mode: LaunchMode) => void): void {
    this.bayDoors.request(store.hardpointId, () => {
      if (store.remainingRounds <= 0 || !this.state.loadedStores.includes(store)) return
      const hp = this.spec.hardpoints.find(h => h.id === store.hardpointId)
      const swing = this.bayDoors.swing(store.hardpointId)
      const at = hp?.posBodyM
      const onTipRail = hp !== undefined && Math.abs(hp.posBodyM[1]) > this.spec.mass.wingspanM * TIP_RAIL_SPAN_FRACTION
      launch(
        at && swing ? [at[0] + swing[0], at[1] + swing[1], at[2] + swing[2]] : at,
        store.category === 'ARH_MISSILE' && !onTipRail ? 'EJECT' : 'RAIL',
      )
      spendStoreRound(store)
    })
  }

  /** Selective jettison: drop tanks only, missiles stay on the rails. */
  jettisonFuelTanks(): number {
    return this.jettisonStores(s => s.category === 'FUEL_TANK')
  }

  /**
   * A wing that comes off takes its pylons with it: those stores leave the jet
   * (mass, drag and the weapons page follow remainingRounds) and fall away.
   */
  private dropStoresFromLostWings(): void {
    const { wingLeftLost, wingRightLost } = this.damage
    if (!wingLeftLost && !wingRightLost) return
    const minY = this.spec.mass.wingspanM * WING_STORE_SPAN_FRACTION
    const onLostWing = (s: LoadedStore): boolean => {
      const hp = this.spec.hardpoints.find(h => h.id === s.hardpointId)
      if (!hp) return false
      const y = hp.posBodyM[1]
      return (wingLeftLost && y < -minY) || (wingRightLost && y > minY)
    }
    if (!this.state.loadedStores.some(s => isStoreAttached(s) && onLostWing(s))) return
    this.releaseStores(onLostWing)
  }

  /**
   * Neutral-stick pitch hold (rate-command / attitude-hold FBW law). With the
   * stick centred the FCS stops the nose rotating and holds pitch attitude —
   * with bank compensation, so a moderate bank doesn't drop the nose — instead
   * of letting the jet sag toward whatever AoA zero elevator gives. Releasing a
   * hard pull therefore stops the nose where it is and G bleeds back smoothly.
   * Feedback is on pitch-attitude rate, which leads G, so unlike a G loop it
   * doesn't chase the lag and overshoot. Returns the stick to add to the pilot's.
   */
  private updateAutoTrim(pilotPitch: number, dt: number, flapCm: number): number {
    if (!this.autoTrimEnabled) return 0
    const s = this.state
    // Stays engaged down to approach and flare speeds: cutting out at 110 kt
    // used to dump the aft trim mid-flare and drop the nose onto the runway.
    // The AoA check below hands the jet back to the pilot near the stall.
    const airborne = !s.onGround && s.iasKts >= AUTO_TRIM_MIN_IAS_KTS
    // Only jets with takeoff/landing control laws switch to the rate-command
    // law, on whatever selects them (gear for most, flaps for the Hornet).
    const landing = airborne && landingLawsActive(this.spec, s) && Math.abs(s.rollDeg) <= 75
    // Bumpless transfer: in landing mode the trim integrator carries the whole
    // command, so fold the pilot's stick into it on entry and back out on exit.
    if (landing !== this.landingMode) {
      this.pitchTrim = clamp(this.pitchTrim + (landing ? pilotPitch : -pilotPitch), -1, 1)
      this.landingMode = landing
    }
    // Anticipate changes in required elevator as dynamic pressure and flap
    // pitching moment change. Feedback still removes the steady error.
    const loading = 0.06 * this.pitchGainScale(4) - 2 * flapCm
    if (airborne && this.trimLoading !== null && Math.abs(pilotPitch) <= 0.02) {
      this.pitchTrim = clamp(this.pitchTrim + loading - this.trimLoading, -0.6, 1)
    }
    this.trimLoading = airborne ? loading : null
    if (!airborne) {
      this.pitchTrim *= Math.exp(-dt / 0.5)
      this.trimNeutralSec = 0
      return this.pitchTrim
    }
    if (landing) return this.landingPitchLaw(pilotPitch, dt)
    // Stick out of neutral (or inverted / near the AoA limit): the pilot flies
    // the jet; hold the trim where it was.
    const nearLimit = Math.abs(s.alphaDeg) > 0.8 * this.spec.maxAoADeg
    if (Math.abs(pilotPitch) > 0.02 || Math.abs(s.rollDeg) > 75 || nearLimit) {
      this.trimNeutralSec = 0
      return this.pitchTrim
    }
    this.trimNeutralSec += dt

    // Body pitch rate that holds pitch attitude in a coordinated bank:
    // θ̇ = q·cosφ − r·sinφ = 0 with r = g·sinφ·cosθ/V → q = g·cosθ·(1/cosφ − cosφ)/V.
    const qErr = s.angularRateBody[1] - this.attitudeHoldRate()
    const qScale = this.pitchGainScale(3)
    this.pitchTrim = clamp(this.pitchTrim - AUTO_TRIM_RATE * qErr * qScale * dt, -0.35, 0.6)
    // Rate feedback fades in so a released key doesn't snap to a push.
    const fadeIn = clamp(this.trimNeutralSec / 0.15, 0, 1)
    return clamp(this.pitchTrim - AUTO_TRIM_PGAIN * qErr * qScale * fadeIn, -0.6, 0.7)
  }

  /**
   * Landing pitch law (jets with landing control laws only): the stick commands pitch rate and a centred
   * stick holds pitch attitude, as real FBW jets do in the landing mode. The
   * flare is then "raise the nose, let go": the attitude stays put while the
   * speed bleeds, so AoA and drag build gradually and the jet settles onto the
   * runway. With the stick driving the elevator directly, any held pull kept
   * the AoA climbing — a balloon, then a stall and a drop onto the gear.
   * Pitch-up commands fade out approaching the placard AoA (AoA protection).
   * Returns the stick to add to the pilot's, so the sum is the law's output.
   */
  private landingPitchLaw(pilotPitch: number, dt: number): number {
    const s = this.state
    let qCmd = this.attitudeHoldRate() + pilotPitch * LANDING_PITCH_RATE_MAX
    const aoaRoomRad = (this.spec.maxAoADeg - LANDING_AOA_MARGIN_DEG - s.alphaDeg) * DEG2RAD
    qCmd = Math.min(qCmd, this.attitudeHoldRate() + LANDING_AOA_PROTECT_GAIN * aoaRoomRad)
    const qErr = s.angularRateBody[1] - qCmd
    const qScale = this.pitchGainScale(LANDING_GAIN_SCALE_MAX)
    this.pitchTrim = clamp(this.pitchTrim - AUTO_TRIM_RATE * qErr * qScale * dt, -0.6, 1)
    this.trimNeutralSec = 0
    return clamp(this.pitchTrim - AUTO_TRIM_PGAIN * qErr * qScale, -1, 1) - pilotPitch
  }

  /**
   * Body pitch rate that holds pitch attitude in a coordinated bank:
   * θ̇ = q·cosφ − r·sinφ = 0 with r = g·sinφ·cosθ/V → q = g·cosθ·(1/cosφ − cosφ)/V.
   */
  private attitudeHoldRate(): number {
    const s = this.state
    const [vn, ve, vd] = s.velocityNED
    const speed = Math.max(Math.hypot(vn, ve, vd), 30)
    const phi = clamp(s.rollDeg, -60, 60) * DEG2RAD
    const cosTheta = Math.cos(s.pitchDeg * DEG2RAD)
    return 9.80665 * cosTheta * (1 / Math.cos(phi) - Math.cos(phi)) / speed + this.autopilotPitchRateCmd
  }

  /** Pitch-loop gain scale: elevator per unit response goes as 1/q̄. */
  private pitchGainScale(max: number): number {
    const iasMS = this.state.iasKts / 1.94384
    const qBar = 0.5 * 1.225 * iasMS * iasMS
    return clamp(19500 / Math.max(qBar, 1), 0.3, max)
  }

  private shapeFlightControls(controls: ControlInputs, dt: number, raw: ControlInputs): ControlInputs {
    const dtSafe = Math.max(dt, 1 / 240)
    const aoaFrac = clamp(Math.abs(this.state.alphaDeg) / Math.max(this.spec.maxAoADeg, 1), 0, 1)
    const dampingBoost = 1 + 0.15 * aoaFrac

    // Keyboard produces binary ±1/0 signals (judged on the raw input, before
    // trim and FCS scaling make them fractional). Slew those at a fixed rate:
    // fast enough that a held key is at full deflection in ~0.1–0.2 s, slow
    // enough that a tap gives a partial input rather than a full-stick yank —
    // which is what made keyboard pitch corrections porpoise. Analog axes keep
    // a light low-pass to remove jitter.
    const isBinary = (v: number) => v === 0 || Math.abs(v) === 1
    const kbPitch = isBinary(raw.pitch), kbRoll = isBinary(raw.roll), kbYaw = isBinary(raw.yaw)
    const pitchTau = kbPitch ? 0.02 : 0.05 * dampingBoost
    const rollTau  = kbRoll  ? 0.02 : 0.035 * dampingBoost
    const yawTau   = kbYaw   ? 0.02 : 0.04 * dampingBoost
    const pitchRate = kbPitch ? 5.0 : 9.0
    const rollRate  = kbRoll  ? 8.0 : 12.0
    const yawRate   = kbYaw   ? 5.0 : 10.0

    this.shapedAxes.pitch = this.rateLimitedAxis(this.shapedAxes.pitch, controls.pitch, dtSafe, pitchTau, pitchRate)
    this.shapedAxes.roll = this.rateLimitedAxis(this.shapedAxes.roll, controls.roll, dtSafe, rollTau, rollRate)
    this.shapedAxes.yaw = this.rateLimitedAxis(this.shapedAxes.yaw, controls.yaw, dtSafe, yawTau, yawRate)

    return {
      ...controls,
      pitch: this.shapedAxes.pitch,
      roll: this.shapedAxes.roll,
      yaw: this.shapedAxes.yaw,
    }
  }

  private rateLimitedAxis(current: number, target: number, dt: number, timeConstantSec: number, maxRatePerSec: number): number {
    const alpha = 1 - Math.exp(-dt / Math.max(timeConstantSec, 1e-3))
    const desired = current + (target - current) * alpha
    const maxDelta = maxRatePerSec * dt
    return current + clamp(desired - current, -maxDelta, maxDelta)
  }

  protected resetFlightControlShaping(): void {
    this.shapedAxes.pitch = 0
    this.shapedAxes.roll = 0
    this.shapedAxes.yaw = 0
    this.fcsAxes = { pitch: 0, roll: 0, yaw: 0 }
    this.trimLoading = null
    this.pitchTrim = 0
    this.trimNeutralSec = 0
    this.landingMode = false
  }

  /**
   * Single entry point for damage arriving from anywhere — guns, missiles,
   * fragmentation, or a replicated multiplayer hit. Returns true if the hit
   * destroyed the aircraft. Prefer this over calling `applyHit` directly so
   * that `onHitTaken` observers see every hit.
   *
   * `notify` exists for the secondary fragmentation zones of a single missile
   * detonation: they are one event to the pilot, so only the primary zone
   * should raise feedback or four sounds stack on one impact.
   */
  applyIncomingHit(zone: DamageZone, severity: number, notify = true): boolean {
    // A tougher airframe (the A-10's armour and redundancy) takes less from each hit.
    const taken = severity / Math.max(0.1, this.spec?.damageResilience ?? 1)
    const destroyed = applyHit(
      this.damage, zone, taken, this.state.invincible, undefined,
      this.spec?.separatedEngines ? SEPARATED_ENGINE_BLAST : undefined,
    )
    this.dropStoresFromLostWings()
    // No feedback while invincible — applyHit was a no-op, so reporting a hit
    // would tell the player about damage they did not take.
    if (notify && !this.state.invincible) this.onHitTaken?.(zone, taken)
    return destroyed
  }

  /**
   * Smoothed flight-control command axes (−1..1) after rate-limiting/shaping.
   * Consumed by the detailed cockpit to animate the stick and rudder pedals so
   * the visible controls track what the pilot (or FCS) is actually commanding.
   */
  get controlAxes(): { pitch: number; roll: number; yaw: number } {
    return { pitch: this.shapedAxes.pitch, roll: this.shapedAxes.roll, yaw: this.shapedAxes.yaw }
  }

  /** Whether this jet's gun is firing now, for its gun door. */
  protected gunFiring(): boolean { return false }

  /** What the external control surfaces follow: the shaped FCS command axes. */
  protected surfaceCommand(_dt: number): ControlSurfaceCommand {
    // Visual load relief at high dynamic pressure. Keep full travel at rest.
    const relief = clamp((this.state.iasKts - 300) / 400, 0, 1)
    return { pitch: this.fcsAxes.pitch * (1 - relief * 0.22), roll: this.fcsAxes.roll * (1 - relief * 0.35),
      yaw: this.fcsAxes.yaw * (1 - relief * 0.28), flaps: this.state.flaps, alphaDeg: this.state.alphaDeg,
      speedBrake: this.state.speedBrake, gearDown: this.state.gearDown }
  }

  setCockpitViewActive(active: boolean): void {
    this.hideForCockpitView = active
  }

  setCockpitViewHidden(hidden: boolean): void {
    this.hideForCockpitView = hidden
  }

  setMeshesVisible(visible: boolean): void {
    this.setExternalMeshesVisible(visible)
  }

  /** Hide/show the external placeholder mesh (children follow parent visibility in Three.js). */
  protected setExternalMeshesVisible(visible: boolean): void {
    this.mesh.visible = visible
    this.lodMesh.visible = visible
    if (!visible) for (const t of this.thrusterEffects) t.lightOff()
  }

  /** Draw this jet's own airframe around the cockpit in first person. */
  protected enableFirstPersonAirframe(): void {
    const stores = new Set<THREE.Object3D>(this.storeMeshes.values())
    this.firstPersonAirframe = new FirstPersonAirframe(this.mesh, this.spec.pilotEyePointM, o => stores.has(o))
  }

  protected setExternalMeshLayer(layer: number): void {
    this.mesh.traverse(obj => { obj.layers.set(layer) })
    this.lodMesh.traverse(obj => { obj.layers.set(layer) })
  }

  /**
   * Step the stores thrown off by jettison. Called once per fixed physics tick,
   * the same clock the jet moves on: the jet's mesh only changes on a tick, so
   * stepping stores per rendered frame makes them drift against it on displays
   * faster than the tick rate (ghosting / doubled images). They keep falling
   * whatever happens to the jet, so this runs even after the pilot ejects.
   */
  /** Give stores and debris still falling to another owner, so they outlive this aircraft. */
  handOffFalling(to: JettisonedStores): void {
    this.jettisoned.transferTo(to)
  }

  stepJettisoned(dt: number): void {
    this.jettisoned.update(this.trails.frozen ? 0 : dt)
  }

  /** Everything of this jet's that the simulation moves, for drawing between steps. */
  visitMovers(v: PoseVisitor): void {
    v.body(this.state)
    this.jettisoned.visitMovers(v)
  }

  /** Whether the airframe is still drawn after the pilot has ejected. */
  protected drawnAfterEjection(): boolean {
    return false
  }

  updateMesh(dt = 0.016): void {
    if (this.state.ejected && !this.drawnAfterEjection()) {
      this.setExternalMeshesVisible(false)
      this.resetTrailEmitters()
      this.vaporCone.hide()
      return
    }

    const pos  = nedToThree(this.state.positionNED)
    const quat = nedQuatToThree(this.state.attitudeQuat)

    // Wings and fins that have come off since the last frame break away (and
    // come back on a respawn, which resets the damage).
    this.syncLostParts(pos, quat)

    // Trails are laid even from the cockpit, so the player can see their own
    // contrail and vapour when looking back or out at the wings.
    this.emitTrails(pos, quat, dt)

    const firstPerson = this.hideForCockpitView && this.firstPersonAirframe !== null
    this.firstPersonAirframe?.setActive(firstPerson)
    if (this.hideForCockpitView && !firstPerson) {
      this.setExternalMeshesVisible(false)
      return
    }
    this.firstPersonAirframe?.update(pos, quat)

    // LOD: switch to simplified mesh beyond 5 km from camera
    const LOD_DIST = 5000
    let useLOD = false
    if (_lodCamera && !firstPerson) {
      useLOD = pos.distanceTo(_lodCamera.position) > LOD_DIST
    }
    // Always sync visibility — early-return from cockpit view leaves both meshes hidden
    // even when useLOD === usingLOD, so we cannot gate this on a LOD transition.
    this.mesh.visible    = !useLOD
    this.lodMesh.visible =  useLOD
    this.usingLOD = useLOD

    // PlaceholderMesh fuselage runs along local +X; we need it to face Three.js -Z (NED North).
    // nedQuatToThree(identity) = identity, so add a +90° Y-bias to rotate +X → -Z.
    // MESH_BIAS_QUAT is a module-level constant — quat.multiply() modifies quat in-place,
    // so MESH_BIAS_QUAT itself is never mutated.
    this.mesh.position.copy(pos)
    this.mesh.quaternion.copy(quat.multiply(MESH_BIAS_QUAT))

    if (useLOD) {
      this.lodMesh.position.copy(pos)
      this.lodMesh.quaternion.copy(this.mesh.quaternion)
    }

    // Engine glow: each nozzle goes dark with its own engine.
    for (let i = 0; i < this.thrusterEffects.length; i++) {
      const out = this.nozzleEngineFailed(i)
      this.thrusterEffects[i]!.update(out ? 0 : this.state.throttle, this.spec.engine.afterburnerThrottleMin, dt)
    }

    // Visual damage: tint mesh based on accumulated damage
    applyDamageTint(this.mesh, overallDamage(this.damage), this.damage.onFire)

    // Gear travel is physics state (it sets ride height), so the model shows
    // exactly what the ground contact uses.
    setGearAnimT(this.mesh, this.state.gearPosition, this.steeringRad)

    // Flap visibility (generic fallback mesh only; roster jets hinge real panels)
    setFlapsVisible(this.mesh, this.state.flaps > 0)

    if (!useLOD) updateControlSurfaceRig(this.controlSurfaceRig, this.surfaceCommand(dt), dt)
    if (!useLOD && this.state.deck) updateDeckGearRig(this.deckGearRig, this.state.deck, this.hookOnDeck())
    this.gunDoor.update(this.gunFiring() && !this.state.ejected, dt)
    this.bayRig.pose(this.bayDoors.openFractions)

    // Keep attached adapters and empty pods, and hide each fired round.
    for (const store of this.state.loadedStores) {
      const mesh = this.storeMeshes.get(store.hardpointId)
      if (!mesh) continue
      mesh.visible = isStoreAttached(store)
      setStoreMeshRounds(mesh, store.remainingRounds)
      const swing = this.bayDoors.swing(store.hardpointId)
      const at = swing && this.spec.hardpoints.find(h => h.id === store.hardpointId)?.posBodyM
      if (swing && at) mesh.position.set(at[0] + swing[0], -(at[2] + swing[2]), at[1] + swing[1])
    }
  }

  /**
   * Engine behind nozzle `i`. Twins draw one nozzle per engine, left first
   * (createNozzlePoints sorts them); anything else shares the jet's state.
   */
  private nozzleEngine(i: number): import('../types/damage').EngineDamage | null {
    if (this.damage.engineCount < 2 || this.nozzleLocal.length < 2) return null
    return this.damage.engines[Math.min(i, 1)]!
  }

  private nozzleEngineFailed(i: number): boolean {
    const e = this.nozzleEngine(i)
    return this.damage.engineFailed || (e !== null && e.failed)
  }

  /** Hide what has come off, release it as tumbling debris, and restore it after a reset. */
  private syncLostParts(pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const lost: Record<LostPart, boolean> = {
      wingLeft: this.damage.wingLeftLost,
      wingRight: this.damage.wingRightLost,
      tail: this.damage.tailLost,
    }
    for (const part of Object.keys(lost) as LostPart[]) {
      if (lost[part] === this.partShownLost[part]) continue
      this.partShownLost[part] = lost[part]
      const side = part === 'wingLeft' ? 0 : part === 'wingRight' ? 1 : -1
      if (!lost[part]) {
        for (const o of this.partObjects[part]) o.visible = true
        for (const o of this.partLodObjects[part]) o.visible = true
        if (side >= 0) this.wingStreamSec[side] = 0
        continue
      }
      for (const o of this.partLodObjects[part]) o.visible = false
      if (side >= 0) this.wingStreamSec[side] = WING_FUEL_STREAM_SEC
      if (this.partObjects[part].length === 0) continue

      // Pose the exterior where the jet is now (in cockpit view it may not
      // have been moved), so the debris starts exactly where the part was.
      _meshQ.copy(quat).multiply(MESH_BIAS_QUAT)
      this.mesh.position.copy(pos)
      this.mesh.quaternion.copy(_meshQ)
      this.mesh.updateMatrixWorld(true)
      const v = this.state.velocityNED
      _vel.set(v[1], -v[2], -v[0])
      _right.set(1, 0, 0).applyQuaternion(quat)
      _up.set(0, 1, 0).applyQuaternion(quat)
      _fwd.set(0, 0, -1).applyQuaternion(quat)
      if (side >= 0) {
        // Torn off outboard and up, rolling over about the jet's long axis.
        const out = side === 0 ? -1 : 1
        _kick.copy(_right).multiplyScalar(out * 6).addScaledVector(_up, 4)
        _axis.copy(_fwd).multiplyScalar(out).addScaledVector(_right, 0.4 * (Math.random() - 0.5))
      } else {
        _kick.copy(_up).multiplyScalar(5).addScaledVector(_fwd, -3)
        _axis.copy(_right).addScaledVector(_up, 0.5 * (Math.random() - 0.5))
      }
      for (const o of this.partObjects[part]) {
        o.matrixWorld.decompose(_partPos, _partQuat, _partScale)
        this.jettisoned.releaseDebris(o, _partPos, _partQuat, _partScale, _vel, _kick, _axis, 3 + Math.random() * 3)
        o.visible = false
      }
    }
  }

  private resetTrailEmitters(): void {
    for (const e of this.wingStreamEmitters) e.reset()
    for (const e of this.contrailEmitters) e.reset()
    for (const e of this.damageSmokeEmitters) e.reset()
    for (const e of this.wingtipEmitters) e.reset()
    for (const e of this.fuelDumpEmitters) e.reset()
  }

  /**
   * Lay this frame's trails: engine contrails in the cold upper air, smoke
   * from a damaged or burning engine, wingtip vortices and wing fog under
   * load, and the transonic vapour cone.
   */
  private emitTrails(pos: THREE.Vector3, quat: THREE.Quaternion, dt: number): void {
    const f = this.trails
    const st = this.state
    if (f.frozen) return
    if (st.onGround && st.iasKts < 40) {
      this.resetTrailEmitters()
      this.vaporCone.hide()
      return
    }

    // Three.js body axes: at identity attitude the jet faces -Z with +X to its right.
    _fwd.set(0, 0, -1).applyQuaternion(quat)
    _right.set(1, 0, 0).applyQuaternion(quat)
    _up.set(0, 1, 0).applyQuaternion(quat)
    _meshQ.copy(quat).multiply(MESH_BIAS_QUAT)
    const v = st.velocityNED
    const vx = v[1], vy = -v[2], vz = -v[0]
    const alt = st.altitudeM

    // ── Engine: contrails and damage smoke ──────────────────────────────────
    const dmg = this.damage
    // Persistent contrails need the cold (below about -40 °C) air of the upper troposphere.
    const coldAir = smoothstep(7800, 8800, alt)
    for (let i = 0; i < this.nozzleLocal.length; i++) {
      // Per engine on a twin: one nozzle can burn or trail smoke while the other runs clean.
      const eng = this.nozzleEngine(i)
      const engineOut = this.nozzleEngineFailed(i) || st.fuelKg <= 0
      const contrail = engineOut ? 0 : coldAir
      const burning = dmg.structuralFailure || (eng ? eng.onFire : dmg.onFire)
      const engDmg = eng ? eng.damage : dmg.zones.ENGINE
      const smokeLevel = engineSmokeAmount(engDmg, engineOut, burning)
      _p.copy(this.nozzleLocal[i]!).applyQuaternion(_meshQ).add(pos)
      if (contrail > 0.01) layContrail(f, this.contrailEmitters[i]!, _p.x, _p.y, _p.z, contrail)
      else this.contrailEmitters[i]!.reset()
      if (smokeLevel > 0) layDamageSmoke(f, this.damageSmokeEmitters[i]!, _p.x, _p.y, _p.z, vx, vy, vz, smokeLevel, burning)
      else this.damageSmokeEmitters[i]!.reset()
    }

    // ── Torn wing root: fuel streaming from the ruptured wing tanks ─────────
    for (let side = 0; side < 2; side++) {
      if (this.wingStreamSec[side]! <= 0) { this.wingStreamEmitters[side]!.reset(); continue }
      this.wingStreamSec[side] = Math.max(0, this.wingStreamSec[side]! - dt)
      const s = side === 0 ? -1 : 1
      _p.copy(pos).addScaledVector(_right, s * this.spec.mass.wingspanM * 0.14).addScaledVector(_fwd, -1.5)
      layFuelDump(f, this.wingStreamEmitters[side]!, _p.x, _p.y, _p.z)
    }

    const span = this.spec.mass.wingspanM

    // ── Fuel dump: mist from an outlet near each wing trailing edge ─────────
    if (st.fuelDumping || (st.fuelKg > 0 && this.damage.zones.ENGINE > 0.3)) {
      for (let side = 0; side < 2; side++) {
        const s = side === 0 ? -1 : 1
        _p.copy(pos).addScaledVector(_right, s * span * 0.3).addScaledVector(_fwd, -span * 0.2)
        layFuelDump(f, this.fuelDumpEmitters[side]!, _p.x, _p.y, _p.z)
      }
    } else {
      for (const e of this.fuelDumpEmitters) e.reset()
    }

    // ── Condensation under load: wingtip vortices and wing fog ──────────────
    // Humid low air condenses readily; the dry upper air much less.
    const humid = 1 - 0.75 * smoothstep(3000, 9000, alt)
    const load = Math.max(
      clamp((Math.abs(st.gCurrent) - 4) / 3.5, 0, 1),
      clamp((st.alphaDeg - 12) / 10, 0, 1),
    )
    const vapor = st.iasKts < 150 ? 0 : load * humid
    if (vapor > 0.05) {
      const half = span * 0.48
      const aft = span * 0.15
      for (let side = 0; side < 2; side++) {
        const s = side === 0 ? -1 : 1
        _p.copy(pos).addScaledVector(_right, s * half).addScaledVector(_fwd, -aft)
        layWingtipVapor(f, this.wingtipEmitters[side]!, _p.x, _p.y, _p.z, vapor)
      }
    } else {
      for (const e of this.wingtipEmitters) e.reset()
    }

    // Fog sheet over the wings, sliding aft along the airframe.
    if (vapor > 0.3) {
      this.wingFogDebt += 90 * (vapor - 0.2) * dt
      while (this.wingFogDebt >= 1) {
        this.wingFogDebt -= 1
        _p.copy(pos)
          .addScaledVector(_right, (Math.random() - 0.5) * 0.85 * span)
          .addScaledVector(_up, 0.5 + Math.random() * 0.6)
          .addScaledVector(_fwd, -2.5 + Math.random() * 3.5)
        spawnRidingVapor(f, _p.x, _p.y, _p.z, vx * 0.9, vy * 0.9, vz * 0.9,
          0.15 + Math.random() * 0.15, 1.2 + Math.random() * 0.8, 3.5, 0.22 * vapor)
      }
    } else {
      this.wingFogDebt = 0
    }

    // ── Transonic vapour clouds (Prandtl–Glauert condensation), low and humid ─
    _vel.set(vx, vy, vz)
    this.vaporCone.update(f, pos, _meshQ, _fwd, _right, _up, _vel,
      st.mach, airHumidity(getWeather().cloudCover, alt), load, dt)
  }

  /** Returns the minimal radar info the RWR needs. Overridden by NetworkAircraft. */
  getRadarInfo(): { mode: string; sttTargetId: string | null; tracksPlayer: (id: string) => boolean } | null {
    const rs = this.radar?.state
    if (!rs || rs.mode === 'OFF') return null
    return {
      mode: rs.mode,
      sttTargetId: rs.sttTargetId,
      tracksPlayer: (id) => rs.tracks.some(t => t.entityId === id),
    }
  }

  dispose(): void {
    for (const thruster of this.thrusterEffects) thruster.dispose()
    this.vaporCone.dispose()
    this.jettisoned.dispose()
    for (const mesh of this.storeMeshes.values()) disposeStoreMesh(mesh)
    this.storeMeshes.clear()
    // Trails live in the shared scene fields and fade out on their own.
    this.scene.remove(this.mesh)
    this.scene.remove(this.lodMesh)
  }
}
