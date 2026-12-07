import * as THREE from 'three'
import type { AircraftSpec, AircraftState, ControlInputs } from '../types/aircraft'
import type { LoadedStore } from '../types/weapons'
import type { DamageState, DamageZone } from '../types/damage'
import type { Radar } from '../avionics/Radar'
import { defaultDamageState } from '../types/damage'
import { stepRK4, computeDerivedState, computeActualThrustN, updateEngineDynamics, type EngineDynamicsState } from '../physics/FlightModel'
import { computeFlapAero } from '../physics/FlapModel'
import { computeMassProperties, computeTotalMass, computeStoreDrag } from '../physics/MassProperties'
import { getTerrainHeightAtNED } from '../scene/Terrain'
import { createPlaceholderAircraftMesh, buildDistantAircraftMesh, buildStoreMesh, createNozzlePoints, getThrusterScale, applyDamageTint, setGearAnimT, setFlapsVisible, getGroundClearance } from '../scene/PlaceholderMeshes'
import { nedToThree, nedQuatToThree, makeStateVec, quatFromEulerZYX, clamp, MESH_BIAS_QUAT, RAD2DEG } from '../utils/MathUtils'
import { applyHit, computeFlightPenalties, overallDamage } from '../systems/DamageModel'
import { ThrusterEffect } from '../scene/ThrusterEffect'
import { ContrailEffect } from '../scene/ContrailEffect'
import { applyFCSLimits, createFCSMemory } from '../avionics/FCS'
import { terrainGradient, terrainImpactSpeedMS, isLethalGroundContact } from '../physics/GroundImpact'

/** Water-clamped surface elevation by north/east, for the contact gradient. */
const surfaceHeightAt = (northM: number, eastM: number): number =>
  getTerrainHeightAtNED([northM, eastM, 0])

/** Set this from FlightSession after camera is ready so all aircraft can LOD against it. */
export let _lodCamera: THREE.Camera | null = null
export function setLODCamera(cam: THREE.Camera): void { _lodCamera = cam }

let _entityCounter = 0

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
  private thrusterEffects: ThrusterEffect[] = []
  private contrailEffect: ContrailEffect
  private storeMeshes = new Map<string, THREE.Group>()  // hardpointId → store mesh
  private gearAnimT = 0   // 0 = retracted, 1 = deployed
  private shapedAxes = { pitch: 0, roll: 0, yaw: 0 }
  /** G-limiter integrator state (see FCSMemory). */
  private readonly fcsMemory = createFCSMemory()
  private engine: EngineDynamicsState = { thrustN: 5000, abLightOffSec: 0 }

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
      loadedStores: [...stores],
      totalMassKg: spec.mass.emptyMassKg + spec.mass.fuelCapacityKg,
      onGround: false, ejected: false, invincible: false,
      gearDown: false, gearCollapsed: false, lastTouchdownSinkMS: null,
      flaps: 0, speedBrake: false, brakeHeld: false,
      sv,
    }

    this.damage = defaultDamageState()
    this.mesh = createPlaceholderAircraftMesh(spec.id, spec.nation)
    scene.add(this.mesh)

    this.lodMesh = buildDistantAircraftMesh(spec.id, spec.nation)
    // LOD mesh starts hidden; swapped in at distance
    this.lodMesh.visible = false
    scene.add(this.lodMesh)

    // Attach store meshes at hardpoint positions
    this.attachStoreMeshes(stores)

    // One thruster effect per engine nozzle (single- or twin-engine)
    const nozzles = createNozzlePoints(this.mesh)
    const thrusterScale = getThrusterScale(nozzles.length)
    for (let i = 0; i < nozzles.length; i++) {
      this.thrusterEffects.push(new ThrusterEffect(nozzles[i]!, thrusterScale, i * 1.7))
    }
    this.contrailEffect = new ContrailEffect(scene, 80)
  }

  private attachStoreMeshes(stores: LoadedStore[]): void {
    for (const store of stores) {
      if (store.category === 'EMPTY') continue
      const hp = this.spec.hardpoints.find(h => h.id === store.hardpointId)
      if (!hp) continue
      const storeMesh = buildStoreMesh(store.category, hp.pylonM)
      if (!storeMesh) continue
      // Convert NED body frame (forward, right, down) to group local (x=fwd, y=up, z=right)
      const [nx, ny, nz] = hp.posBodyM
      storeMesh.position.set(nx, -nz, ny)
      this.mesh.add(storeMesh)
      this.storeMeshes.set(store.hardpointId, storeMesh)
    }
  }

  protected integrate(controls: ControlInputs, dt: number): void {
    const penalties = computeFlightPenalties(this.damage)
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
    const limitedControls = applyFCSLimits(controls, this.state, this.spec, this.fcsMemory, dt)
    const fcsControls = this.shapeFlightControls(limitedControls, dt)
    const groundClearM = getGroundClearance(this.spec.id, this.state.gearDown)
    const terrainElevM = getTerrainHeightAtNED(this.state.positionNED)
    const minAltM = terrainElevM + groundClearM
    const massProps = computeMassProperties(this.spec, this.state.fuelKg, this.state.loadedStores)
    const commandedThrust = this.state.fuelKg > 0
      ? updateEngineDynamics(this.spec, fcsControls.throttle, this.engine, dt)
      : 0
    const newSV = stepRK4(
      this.state.sv, this.spec, fcsControls, massKg, penalties,
      storeDrag + gearDrag + speedBrakeDrag + penalties.asymmetricDragCD, dt, flapCL, flapCD, minAltM,
      this.state.fuelKg, massProps, commandedThrust, flapCm,
    )

    // Update state from SV
    this.state.sv = newSV
    this.state.positionNED    = [newSV[0], newSV[1], newSV[2]]
    this.state.velocityNED    = [newSV[3], newSV[4], newSV[5]]
    this.state.attitudeQuat   = [newSV[6], newSV[7], newSV[8], newSV[9]]
    this.state.angularRateBody = [newSV[10], newSV[11], newSV[12]]

    // Derived — pass the same shaped controls and flapCL the integrator used so
    // gCurrent includes elevator and flap lift (not just table CL).
    const d = computeDerivedState(newSV, this.spec, massKg, fcsControls, flapCL)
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

    // Ground state — AGL relative to terrain heightfield
    const wasOnGround = this.state.onGround
    const aglM = this.state.altitudeM - getTerrainHeightAtNED(this.state.positionNED)
    this.state.onGround = aglM <= groundClearM + 0.1
    this.state.brakeHeld = controls.brakeHeld

    if (this.state.onGround) {
      // Impact speed along the terrain normal, from the pre-step velocity (the
      // integrator's clamp has already zeroed a descending vz). On flat ground
      // this is the plain sink rate; on a slope, speed toward rising ground
      // counts — which is what makes flying into a hillside fatal.
      const { dhdN, dhdE } = terrainGradient(surfaceHeightAt, this.state.positionNED[0], this.state.positionNED[1])
      const impactMS = terrainImpactSpeedMS([prevVN, prevVE, prevVD], dhdN, dhdE)
      // Judged on the gear as it met the ground, so a landing that collapses
      // the gear is graded as the gear-down arrival it was, not as a belly-in.
      const gearOkAtContact = this.state.gearDown && !this.state.gearCollapsed

      if (!wasOnGround) {
        this.state.lastTouchdownSinkMS = impactMS

        // Gear collapse on hard landing (>5 m/s sink with gear down)
        if (this.state.gearDown && impactMS > 5) {
          this.state.gearCollapsed = true
          const wear = Math.min(0.6, (impactMS - 5) * 0.15 + 0.2)
          this.damage.zones.FUSELAGE = Math.min(1, this.damage.zones.FUSELAGE + wear)
        } else if (!this.state.gearDown && impactMS > 3) {
          // Belly landing — much less forgiving
          this.damage.zones.FUSELAGE = Math.min(1, this.damage.zones.FUSELAGE + 0.5)
        }
      }

      // Checked every tick on the ground, not just at touchdown: an aircraft
      // already sliding can still run into a slope or catch a wingtip.
      if (isLethalGroundContact({
        impactSpeedMS: impactMS,
        groundSpeedMS: Math.hypot(prevVN, prevVE),
        rollDeg: this.state.rollDeg,
        gearOk: gearOkAtContact,
      })) {
        this.damage.structuralFailure = true
      }
    }

    // Ground roll: rolling + lateral tire friction whenever on ground.
    // Decompose velocity into longitudinal (along nose) and lateral (perpendicular)
    // and decay each separately — much higher coefficient laterally so tires grip.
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

        const gearOk = this.state.gearDown && !this.state.gearCollapsed
        const muRoll  = gearOk ? 0.025 : 0.45      // belly slide
        const muBrake = (controls.brakeHeld && gearOk) ? 0.35 : 0
        const muLat   = gearOk ? 0.85 : 0.65        // tires resist sliding sideways
        const G = 9.80665

        const decelLong = (muRoll + muBrake) * G * dt
        const decelLat  = muLat * G * dt
        const newVFwd = Math.sign(vFwd) * Math.max(0, Math.abs(vFwd) - decelLong)
        const newVLat = Math.sign(vLat) * Math.max(0, Math.abs(vLat) - decelLat)

        const newVN = newVFwd * fwdN - newVLat * fwdE
        const newVE = newVFwd * fwdE + newVLat * fwdN
        this.state.velocityNED[0] = newVN
        this.state.velocityNED[1] = newVE
        this.state.sv[3] = newVN
        this.state.sv[4] = newVE
      } else {
        this.state.velocityNED[0] = 0
        this.state.velocityNED[1] = 0
        this.state.sv[3] = 0
        this.state.sv[4] = 0
      }
    }

    // Fuel burn — use the same thrust the integrator applied (throttle-modulated +
    // altitude lapse + damage), not the spec maximum, so partial-throttle and
    // high-altitude cruise burn realistically less.
    const isAB = controls.throttle >= this.spec.engine.afterburnerThrottleMin
    const sfc  = isAB ? this.spec.engine.sfcWet : this.spec.engine.sfcDry
    const actualThrustN = computeActualThrustN(
      this.spec, controls.throttle, this.state.altitudeM, penalties.thrustMultiplier,
      this.state.fuelKg, commandedThrust, this.state.mach,
    )
    const burn = sfc * actualThrustN * dt * penalties.fuelLeakMultiplier
    this.state.fuelKg = Math.max(0, this.state.fuelKg - burn)
    if (this.state.fuelKg <= 0) this.damage.engineFailed = true
  }

  private shapeFlightControls(controls: ControlInputs, dt: number): ControlInputs {
    const dtSafe = Math.max(dt, 1 / 240)
    const aoaFrac = clamp(Math.abs(this.state.alphaDeg) / Math.max(this.spec.maxAoADeg, 1), 0, 1)
    const dampingBoost = 1 + 0.15 * aoaFrac

    // Keyboard produces clean binary ±1/0 signals — use a short time constant
    // so turns respond in 2-3 frames rather than 8+.  Gamepad/stick axes are
    // analog and keep the longer smoothing to prevent jitter.
    const isBinary = (v: number) => v === 0 || Math.abs(v) === 1
    const pitchTau = isBinary(controls.pitch) ? 0.008 : 0.05 * dampingBoost
    const rollTau  = isBinary(controls.roll)  ? 0.008 : 0.035 * dampingBoost
    const yawTau   = isBinary(controls.yaw)   ? 0.008 : 0.04 * dampingBoost
    // Rate caps are relaxed for binary inputs (effectively removed) because the
    // short τ already bounds how fast the axis moves per frame.
    const pitchRate = isBinary(controls.pitch) ? 50.0 : 9.0
    const rollRate  = isBinary(controls.roll)  ? 50.0 : 12.0
    const yawRate   = isBinary(controls.yaw)   ? 50.0 : 10.0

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
    const destroyed = applyHit(this.damage, zone, severity, this.state.invincible)
    // No feedback while invincible — applyHit was a no-op, so reporting a hit
    // would tell the player about damage they did not take.
    if (notify && !this.state.invincible) this.onHitTaken?.(zone, severity)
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
  }

  protected setExternalMeshLayer(layer: number): void {
    this.mesh.traverse(obj => { obj.layers.set(layer) })
    this.lodMesh.traverse(obj => { obj.layers.set(layer) })
  }

  updateMesh(dt = 0.016): void {
    if (this.state.ejected) {
      this.mesh.visible = false
      this.lodMesh.visible = false
      return
    }

    if (this.hideForCockpitView) {
      this.setExternalMeshesVisible(false)
      return
    }

    const pos  = nedToThree(this.state.positionNED)
    const quat = nedQuatToThree(this.state.attitudeQuat)

    // LOD: switch to simplified mesh beyond 5 km from camera
    const LOD_DIST = 5000
    let useLOD = false
    if (_lodCamera) {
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

    // Engine glow: extinguished when engine is failed
    const thrThrottle = this.damage.engineFailed ? 0 : this.state.throttle
    const isAfterburner = !this.damage.engineFailed && this.state.throttle >= this.spec.engine.afterburnerThrottleMin
    for (const thruster of this.thrusterEffects) {
      thruster.update(thrThrottle, isAfterburner, dt)
    }

    // Contrails at high altitude (throttle independent — formed by engine heat)
    const isContrailing = !this.state.ejected && this.state.altitudeM > 7500
    this.contrailEffect.update(pos, this.state.altitudeM, isContrailing, dt)

    // Visual damage: tint mesh based on accumulated damage
    applyDamageTint(this.mesh, overallDamage(this.damage), this.damage.onFire)

    // Gear lerp animation — 3 s cycle
    const gearTarget = this.state.gearDown ? 1 : 0
    const GEAR_SPEED = 1 / 3.0
    this.gearAnimT = clamp(
      this.gearAnimT + (gearTarget > this.gearAnimT ? 1 : -1) * GEAR_SPEED * dt,
      0, 1
    )
    setGearAnimT(this.mesh, this.gearAnimT)

    // Flap visibility
    setFlapsVisible(this.mesh, this.state.flaps > 0)

    // Show/hide store meshes as weapons are expended. Fired stores stay in
    // loadedStores with remainingRounds 0 (the weapons page still lists them),
    // so keying purely on hardpoint id left every missile hanging on the rail
    // after launch.
    const activeHardpoints = new Set(
      this.state.loadedStores.filter(s => s.remainingRounds > 0).map(s => s.hardpointId)
    )
    for (const [id, mesh] of this.storeMeshes) {
      mesh.visible = activeHardpoints.has(id)
    }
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
    this.contrailEffect.dispose()
    this.scene.remove(this.mesh)
    this.scene.remove(this.lodMesh)
  }
}
