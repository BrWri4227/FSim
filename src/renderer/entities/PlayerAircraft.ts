import { keyLabel, preferences } from '../input/PilotPreferences'
import { clamp, quatRotateVec, v3len, v3sub } from '../utils/MathUtils'
import * as THREE from 'three'
import { Aircraft } from './Aircraft'
import { PLAYER_EXTERNAL_LAYER } from '../camera/CameraLayers'
import type { AircraftSpec, ControlInputs } from '../types/aircraft'
import type { LoadedStore, MissileState, MissileSpec } from '../types/weapons'
import { GunSystem } from '../weapons/GunSystem'
import type { CombatEventBus } from '../combat/CombatEventBus'
import { LAUNCH_REFUSAL, type CombatEventDraft, type CombatEventSink, type LaunchRefusal } from '../combat/CombatEvents'
import { AimingPicture } from '../weapons/AimingPicture'
import { GunSight } from '../weapons/GunSight'
import { irSeekerTarget } from '../weapons/SeekerCue'
import { MissileSystem } from '../weapons/MissileSystem'
import { BombSystem } from '../weapons/BombSystem'
import { acquireBoresightGroundTarget, nearestGroundTarget, releaseAirToGround as releaseGroundStore } from '../weapons/AirToGroundRelease'
import { MAVERICK_POINT_RADIUS_M, resolveMaverickSeeker, type MaverickSeeker } from '../weapons/MaverickSeeker'
import { maverickMode } from '../data/weapons/agm65'
import { RocketSystem } from '../weapons/RocketSystem'
import { ROCKET_SPECS } from '../data/weapons/rockets'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { ccrpSolution } from '../weapons/BombBallistics'
import { seekSpot } from '../weapons/laserGuidance'
import type { Vec3 } from '../types/common'
import type { GroundTarget } from './GroundTarget'
import { Radar } from '../avionics/Radar'
import { RWR } from '../avionics/RWR'
import { CMDS, chaffSpawn, flarePairSpawns } from '../avionics/CMDS'
import { CMDSProgrammer } from '../avionics/CMDSProgrammer'
import { HMS } from '../avionics/HMS'
import { GPWS } from '../avionics/GPWS'
import { TargetingPod, type PodSight } from '../avionics/TargetingPod'
import { podMountFor, type PodMount } from '../battlefield/podMask'
import { Marks, POD_LASER_SOURCE } from '../battlefield/Marks'
import { hasOnboardRadar } from '../data/aircraft/capabilities'
import { hasTargetingPod } from '../data/weapons/groundStores'
import { isStoreAttached, reloadStore, restoreMountedRounds, spendStoreRound } from '../data/weapons/racks'
import { stationStore } from '../data/weapons/stationLoadout'
import { newDeckGear, flyawayPitch, stepDeckGear, type DeckEvent, type DeckInUse } from '../physics/CarrierOps'
import { GLOCModel } from '../physics/GLOCModel'
import { Autopilot } from '../avionics/Autopilot'
import type { PoseVisitor } from '../scene/DrawPoses'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { RWRState } from '../types/radar'
import type { HMSState } from '../types/ir'
import { defaultDamageState } from '../types/damage'
import { getMissileSpec, getStoreDragPenalty, LAUNCHER_DATALINK_MISSILES } from '../data/weapons/catalog'
import { nedToThree, nedQuatToThree, MESH_BIAS_QUAT } from '../utils/MathUtils'
import { neutralControls } from '../input/neutralControls'
import { externalCapacityKg, fillExternalTanks, refillExternalTanks } from '../data/weapons/fuelTanks'
import { applyOverG, createOverGMemory } from '../systems/OverGModel'
import { DEFAULT_PREFLIGHT, splitCountermeasures, type PreflightConfig } from '../data/preflight'

/** Terrain elevation (m MSL, sea as the floor) for the autopilot's terrain protection. */
function terrainElevation(north: number, east: number): number {
  return getTerrainHeightAtNED([north, east, 0])
}

/** How long a CCRP release consent stays armed (s). */
export const CCRP_CONSENT_SEC = 45
/** The release is abandoned once the target is this far behind the impact point (m). */
const CCRP_OVERFLY_M = 150
/** Largest cross-track miss the automatic release accepts (m). */
const CCRP_MAX_CROSS_TRACK_M = 40

/** Where the point a bomb is aimed at came from (D-13). */
export type AttackSource = 'POD' | '9-LINE'

export interface AttackPoint {
  pointNED: Vec3
  source: AttackSource
}

export class PlayerAircraft extends Aircraft {

  readonly gun: GunSystem
  readonly gunSight = new GunSight()
  readonly aimingPicture = new AimingPicture(this.gunSight)
  readonly missiles: MissileSystem
  readonly bombs: BombSystem
  /** Unguided rockets in flight and their WP marks. */
  readonly rockets: RocketSystem
  /**
   * CCRP release consent: the pilot pressed release on a designated target
   * with a bomb selected; the bomb comes off automatically when the
   * solution says so. Cancelled by pressing again, by overflying the target or
   * after `CCRP_CONSENT_SEC`.
   */
  ccrpPending: { hardpointId: string; untilSec: number } | null = null
  private simTimeSec = 0
  readonly radar: Radar
  readonly rwr: RWR
  readonly cmds: CMDS
  /** Program sequencing and MAN/SEMI mode in front of the dispenser. */
  readonly cmdsProgrammer = new CMDSProgrammer()
  readonly hms: HMS
  readonly gpws: GPWS
  readonly targetingPod: TargetingPod
  /** Where the pod hangs, for its view and what of the airframe blocks it. */
  readonly podMount: PodMount
  /** The briefed 9-line target on the ground, for the pod's snap key. */
  podCueNED: Vec3 | null = null
  /** Laser spots in the world. The session shares its own; the pod writes here. */
  marks = new Marks()
  private lastRadarLockId: string | null = null
  private lastRadarSelectedId: string | null = null
  /** Physiological G-LOC model — time-dose oxygen debt, AGSM, incapacitation. */
  readonly gloc = new GLOCModel()
  /** HDG / ALT / VS hold and autothrottle. */
  readonly autopilot = new Autopilot()
  /** Terrain the autopilot's protection looks ahead over (m MSL). Tests swap in their own. */
  autopilotTerrain: (north: number, east: number) => number = terrainElevation
  /** Airframe over-G fatigue state (see OverGModel). */
  private overG = createOverGMemory()
  /** The airframe took over-G fatigue this tick — drives the OVER G caution. */
  overGStressed = false
  /**
   * Total fuel (internal + tanks), as a fraction of internal capacity, at which
   * the HUD and voice call bingo. Set on the loadout screen.
   */
  readonly bingoFuelFraction: number
  /** Internal fuel loaded on the ground; respawns refuel to this, not to full. */
  private readonly startFuelKg: number

  /** Selected weapon id, `'gun'`, or null before the first resolve. */
  private selectedWeaponId: string | null = null
  maverickNight = false
  private maverickMarkers: readonly GroundTarget[] = []
  /**
   * Seconds remaining on the "launch refused" advisory. Set when the trigger is
   * pulled but the weapon cannot be released, so the HUD can say why instead of
   * the shot silently doing nothing.
   */
  weaponInhibitRemainSec = 0
  /**
   * Master arm off: no gun, missile or bomb release. Set when a multiplayer
   * match ends. This used to be done by setting `weaponInhibitRemainSec` to
   * infinity, but that is only the HUD's "NO LOCK" message timer — the
   * weapons still fired, and the HUD said NO LOCK forever.
   */
  weaponsSafe = false
  private ejectKeyPrev = false
  /** True when the player initiated ejection (survived bailout); false for forced eject. */
  voluntaryEject = false
  /**
   * After a voluntary ejection the empty jet flies on, trimmed nose-down and
   * rolling off, until it hits the ground. False once it has crashed (or after
   * a forced ejection, when the airframe is already gone).
   */
  pilotless = false
  /** Where the empty jet hit the ground, waiting for the session to blow it up. */
  private pendingImpactNED: [number, number, number] | null = null
  /** The canopy taken off the airframe at ejection; restored on respawn. */
  /** Canopy, and the pilot and seat, once they have left the jet. */
  private ejectedParts: THREE.Object3D[] = []
  /** Throttle the jet was left at when the pilot went out. */
  private pilotlessThrottle = 0
  private onMissileRadarStateChange: ((missileId: string, mode: MissileState['guidanceMode']) => void) | null = null
  /** Hook, launch bar, catapult and wire events, for the HUD and sounds. */
  onDeckEvent: ((event: DeckEvent) => void) | null = null
  /** Catapults and wires other pilots hold, in a session. */
  deckInUse: DeckInUse | null = null
  private onGPWSEvent: ((event: 'PULL_UP' | 'PULL_UP_URGENT') => void) | null = null
  private missileRadarModes = new Map<string, MissileState['guidanceMode']>()
  /** The session bus sink wired by setCombatEventBus; null when disconnected. */
  private combatEventSink: CombatEventSink | null = null
  /** The id this jet's own events (launch refusals, gun hits, bomb drops) carry. */
  private combatShooterId = 'player'

  constructor(
    spec: AircraftSpec,
    stores: LoadedStore[],
    scene: THREE.Scene,
    autoRudder = true,
    glocEnabled = true,
    preflight: PreflightConfig = DEFAULT_PREFLIGHT,
  ) {
    super(spec, stores, scene, 'player')
    this.startFuelKg = spec.mass.fuelCapacityKg * preflight.fuelFraction
    this.state.fuelKg = this.startFuelKg
    this.bingoFuelFraction = preflight.bingoFraction
    this.controlLaws = { yawDamper: true, turnCoordination: autoRudder ? 1 : 0, pitchDamper: true, rollDamper: true }
    this.autoTrimEnabled = true
    this.gloc.setEnabled(glocEnabled)
    // The exterior has its own layer; in first person it is drawn with the cockpit tub cut out.
    this.setExternalMeshLayer(PLAYER_EXTERNAL_LAYER)

    this.gun = new GunSystem(spec.gunSpec, scene, this.mesh)
    this.missiles = new MissileSystem(scene)
    this.bombs = new BombSystem(scene)
    this.rockets = new RocketSystem(scene)
    const radarSys = new Radar(spec)
    this.radar = radarSys
    this.rwr = new RWR()
    const cm = splitCountermeasures(spec, preflight.flareShare)
    this.cmds = new CMDS(cm.flares, cm.chaff)
    this.cmdsProgrammer.programIndex = preflight.cmdsProgram
    this.cmdsProgrammer.mode = preflight.cmdsMode
    this.hms = new HMS()
    this.gpws = new GPWS()
    this.targetingPod = new TargetingPod()
    this.podMount = podMountFor(spec.id)

    // A clean A-10 or airliner is a valid user loadout. Preserve the legacy fighter fallback.
    if (stores.length === 0 && spec.id !== 'a10c' && !spec.novelty) this.applyDefaultLoadout()
    this.enableFirstPersonAirframe()
  }

  /**
   * Auto rudder (turn coordinator): sideslip → rudder, run inside the
   * integrator (see ControlLaws in FlightModel) so it has no frame lag. It fades
   * out under pedal input so deliberate slips and knife-edge are never fought.
   * The yaw damper stays on either way; turning this off only removes the
   * sideslip feedback, leaving coordination to the pilot.
   */
  get autoRudderEnabled(): boolean {
    return this.controlLaws.turnCoordination > 0
  }

  set autoRudderEnabled(on: boolean) {
    this.controlLaws = { ...this.controlLaws, turnCoordination: on ? 1 : 0 }
  }

  /**
   * Scale the pilot's inputs by remaining control authority. Under greyout the
   * pilot is fine (authority 1); during absolute G-LOC incapacitation the stick
   * goes neutral and the trigger / eject handle are unreachable; through the
   * relative-incapacitation recovery, authority ramps back from ~0.2 to 1.
   */
  private applyGLOC(controls: ControlInputs): ControlInputs {
    const g = this.gloc.state
    if (g.controlAuthority >= 1) return controls

    if (g.incapacitated) {
      return {
        ...controls,
        pitch: 0, roll: 0, yaw: 0,
        fireGun: false, fireMissile: false, cycleMissile: false, cyclePrevWeapon: false,
        dispenseFlare: false, dispenseChaff: false,
        cmdsCycleProgram: false, cmdsCycleMode: false,
        ejectRequested: false,
        fuelDumpToggle: false,
        gLimiterToggle: false,
        jettisonStores: false,
        podControlToggle: false,
        podSlewX: 0,
        podSlewY: 0,
        podZoomStep: 0,
        podRecenter: false,
        tgpSnap: false,
        laserToggle: false,
      }
    }

    const a = g.controlAuthority
    return { ...controls, pitch: controls.pitch * a, roll: controls.roll * a, yaw: controls.yaw * a }
  }

  /**
   * Run the autopilot panel and engaged modes, and blend their commands into
   * the controls. Runs after the G-LOC gate on purpose: a blacked-out pilot
   * cannot override it, so an engaged autopilot keeps flying the jet.
   */
  private applyAutopilot(controls: ControlInputs, dt: number): ControlInputs {
    const ap = this.autopilot
    ap.handlePanel({
      master: controls.apMaster,
      hdg: controls.apHdg,
      nav: controls.apNav,
      alt: controls.apAlt,
      vs: controls.apVs,
      flc: controls.apFlc,
      spd: controls.apSpd,
      hdgBug: controls.apHdgBug,
      altBug: controls.apAltBug,
      spdBug: controls.apSpdBug,
    }, this.state, controls.throttle)
    const abMin = this.spec.engine.afterburnerThrottleMin
    const maxThrottle = abMin >= 1 ? 1 : Math.max(0, abMin - 0.01)
    const cmd = ap.update(this.state, controls, {
      maxThrottle,
      // Well short of the stall, with margin for gusts and the pitch loop's overshoot.
      protectAlphaDeg: Math.min(15, this.spec.maxAoADeg * 0.55),
      terrainM: this.autopilotTerrain,
    }, dt)
    this.autopilotPitchRateCmd = cmd.pitchRateCmd ?? 0
    if (preferences.rollArrest && !ap.engaged && controls.roll === 0 &&
        !this.state.onGround && !this.state.ejected && this.state.iasKts > 70) {
      controls = { ...controls, roll: clamp(-0.45 * this.state.angularRateBody[0], -0.45, 0.45) }
    }
    if (cmd.roll === null && cmd.pitchRateCmd === null && cmd.throttle === null) return controls
    return {
      ...controls,
      // Vertical modes fly through the neutral-stick attitude-hold law, so the stick stays centred.
      pitch: cmd.pitchRateCmd !== null ? 0 : controls.pitch,
      roll: cmd.roll ?? controls.roll,
      throttle: cmd.throttle ?? controls.throttle,
    }
  }

  private applyDefaultLoadout(): void {
    // Give 2 IR missiles and 4 ARH missiles as defaults
    const irId  = this.spec.nation === 'USA' ? 'aim9x'   : 'r73'
    const arhId = this.spec.nation === 'USA' ? 'aim120b' : 'r77'
    const irSpec = getMissileSpec(irId)
    const arhSpec = getMissileSpec(arhId)
    if (!irSpec || !arhSpec) return
    const irHps  = this.spec.hardpoints.filter(h => h.compatibleTypes.includes('IR_MISSILE')).slice(0,2)
    const arhHps = this.spec.hardpoints.filter(h => h.compatibleTypes.includes('ARH_MISSILE')).slice(0,4)

    for (const hp of irHps) {
      this.state.loadedStores.push({
        hardpointId: hp.id,
        weaponId: irId,
        category: irSpec.category,
        massKg: irSpec.massKg,
        dragPenalty: getStoreDragPenalty(irSpec),
        remainingRounds: 1,
      })
    }
    for (const hp of arhHps) {
      this.state.loadedStores.push({
        hardpointId: hp.id,
        weaponId: arhId,
        category: arhSpec.category,
        massKg: arhSpec.massKg,
        dragPenalty: getStoreDragPenalty(arhSpec),
        remainingRounds: 1,
      })
    }
  }

  private updateBombs(dt: number, groundTargets: import('./GroundTarget').GroundTarget[]): void {
    this.bombs.update(dt, groundTargets, (p, v) =>
      seekSpot(this.marks, this.targetingPod.state.laserCode, p, v, getTerrainHeightAtNED))
  }

  update(dt: number, controls: ControlInputs, enemies: Aircraft[], ownNetId?: string, groundTargets: import('./GroundTarget').GroundTarget[] = []): void {
    if (this.state.ejected) {
      if (this.pilotless) this.flyPilotless(dt)
      // Bombs already away do not need the pilot.
      this.updateBombs(dt, groundTargets)
      return
    }

    if (this.damage.structuralFailure || this.damage.zones['COCKPIT'] >= 1.0) {
      this.eject(false)
      return
    }

    // G-LOC: integrate the oxygen-debt / AGSM model on last tick's G, then gate
    // the pilot's inputs by how much authority they still have.
    this.gloc.update(this.state.gCurrent, dt)
    controls = this.applyGLOC(controls)

    // Eject check — an unconscious pilot can't reach the handle.
    if (controls.ejectRequested && !this.ejectKeyPrev) this.eject(true)
    this.ejectKeyPrev = controls.ejectRequested

    // Fuel dump and emergency jettison work with the master arm safe, as the
    // real switches do — they are for getting light, not for attacking.
    if (controls.fuelDumpToggle) this.toggleFuelDump()
    if (controls.gLimiterToggle) this.state.gLimiterOff = !this.state.gLimiterOff
    if (controls.jettisonStores) this.jettisonStores()
    else if (controls.jettisonTanks) this.jettisonFuelTanks()

    controls = this.applyAutopilot(controls, dt)
    // The parking brake latches the wheel brakes. It releases on leaving the
    // ground, so the jet can never touch down with the wheels locked.
    if (!this.state.onGround) this.state.parkingBrake = false
    else if (controls.parkingBrakeToggle) this.state.parkingBrake = !this.state.parkingBrake
    if (this.state.parkingBrake) controls = { ...controls, brakeHeld: true }
    if (this.state.deck?.flyawaySec) controls = { ...controls, pitch: flyawayPitch(this.state, controls.pitch, dt) }
    const before = { positionNED: [...this.state.positionNED] as Vec3, attitudeQuat: this.state.attitudeQuat }
    this.integrate(controls, dt)
    for (const event of stepDeckGear(this.state, this.spec, controls, before, dt, this.deckInUse)) this.onDeckEvent?.(event)
    this.overGStressed = applyOverG(
      this.damage, this.state.gCurrent, this.spec, this.overG, dt, this.state.invincible, this.state.angularRateBody[0],
      this.state.totalMassKg,
    )

    if (this.weaponInhibitRemainSec > 0)
      this.weaponInhibitRemainSec = Math.max(0, this.weaponInhibitRemainSec - dt)

    if (controls.fireGun && !this.weaponsSafe) this.gun.fire(this.state, this.spec)
    this.gun.update(dt, enemies, groundTargets)
    this.applyGunRecoil(dt)

    // Before any weapon looks: the pod's designation and laser spot are this tick's.
    this.updateTargetingPod(dt, controls, groundTargets)
    this.maverickMarkers = groundTargets

    // Midcourse support for every missile whose target the radar still holds:
    // the STT lock, or each firm TWS track.
    this.missiles.update(dt, this.state, enemies, undefined, id => this.radar.getDatalinkTrack(id), groundTargets)
    // After the missiles have moved, or a new one would get a tick's flight ahead of the jet.
    if (controls.fireMissile) this.fireMissile(enemies, groundTargets)
    this.bayDoors.step(dt)
    this.updateBombs(dt, groundTargets)
    this.rockets.update(dt, groundTargets)
    this.simTimeSec += dt
    this.stepCcrp()

    this.emitMissileRadarModeTransitions()

    // Cycle missile
    if (controls.cycleMissile) this.cycleWeapon()
    if (controls.cyclePrevWeapon) this.cycleWeapon(-1)

    // Countermeasures — keys and the MWS go through the programmer, which
    // decides when each release happens; CMDS owns the stock and the decoys.
    if (controls.cmdsCycleProgram) this.cmdsProgrammer.cycleProgram()
    if (controls.cmdsCycleMode) this.cmdsProgrammer.cycleMode()
    const release = this.cmdsProgrammer.update(dt, { flare: controls.dispenseFlare, chaff: controls.dispenseChaff })
    if (release.flare && !this.cmds.releaseFlarePair(flarePairSpawns(this.state))) this.cmdsProgrammer.stopFlares()
    if (release.chaff) {
      const bundle = chaffSpawn(this.state)
      if (!this.cmds.releaseChaff(bundle.positionNED, bundle.velocityNED)) this.cmdsProgrammer.stopChaff()
    }
    this.cmds.update(dt)

    // Landing gear toggle. Weight on wheels locks the handle, as on the real
    // jets: raising it on the runway dropped the jet onto its belly, and
    // lowering it while sliding on the belly lifted it back onto its wheels.
    if (controls.toggleGear && !this.state.onGround) this.state.gearDown = !this.state.gearDown

    // Flap cycle: UP → TAKEOFF → LANDING → UP
    if (controls.cycleFlaps) this.state.flaps = ((this.state.flaps + 1) % 3) as 0 | 1 | 2

    // Speed brakes toggle
    if (controls.speedBrakeToggle) this.state.speedBrake = !this.state.speedBrake
    // Flaps are not speed-locked. Past their placard speed they lose effectiveness
    // via aerodynamic blow-back (see computeFlapAero) rather than snapping back a
    // detent, so the selected position is left exactly where the pilot put it.

    // Avionics. The mode toggle runs before the scan so the new mode's tracks
    // are built this tick rather than the next one. A jet with no radar never
    // scans, so it never builds tracks or a lock for the gunsight, HUD or MFDs.
    if (hasOnboardRadar(this.spec)) {
      if (controls.radarAirGroundToggle) this.radar.toggleAirGround()
      this.radar.update(dt, this.state, enemies, false, groundTargets)
      if (controls.radarSelectNext) this.radar.selectNextTrack()
      if (controls.radarLockTarget) this.radar.lockSelectedTarget()
      if (controls.radarUnlock)     this.radar.unlockSTT()
    }
    this.aimingPicture.update(dt, this.state, enemies, this.spec.gunSpec)
    this.rwr.update(enemies, this.state, ownNetId ?? 'player')
    this.hms.update(this.state, enemies)
    this.gpws.update(this.state, dt, event => {
      this.onGPWSEvent?.(event)
    })
  }

  /**
   * Send this jet's weapon events to the session's combat bus. Gun hits, bomb
   * drops and launch refusals are credited to `shooterId`; missiles carry the
   * id they were launched under. Null disconnects.
   */
  setCombatEventBus(bus: CombatEventBus | null, shooterId: string): void {
    const sink = bus ? (e: CombatEventDraft): void => bus.emit(e) : null
    this.combatEventSink = sink
    this.combatShooterId = shooterId
    this.gun.setCombatEventSink(sink, shooterId)
    this.missiles.setCombatEventSink(sink)
    this.bombs.setCombatEventSink(sink, shooterId)
    this.rockets.setCombatEventSink(sink, shooterId)
  }

  setOnMissileRadarStateChange(cb: ((missileId: string, mode: MissileState['guidanceMode']) => void) | null): void {
    this.onMissileRadarStateChange = cb
  }

  setOnGPWSEvent(cb: ((event: 'PULL_UP' | 'PULL_UP_URGENT') => void) | null): void {
    this.onGPWSEvent = cb
  }

  /**
   * Gun recoil on the airframe (A10-07): the momentum the rounds carry away,
   * as a deceleration along the nose. The GAU-8's ~45 kN is over half the
   * A-10's thrust, so a long burst bleeds airspeed.
   */
  private applyGunRecoil(dt: number): void {
    const f = this.gun.recoilForceN
    if (f <= 0 || this.state.onGround) return
    const mass = Math.max(1, this.state.totalMassKg)
    const fwd = quatRotateVec(this.state.attitudeQuat, [1, 0, 0])
    const dv = (f / mass) * dt
    const v = this.state.velocityNED
    this.state.velocityNED = [v[0] - fwd[0] * dv, v[1] - fwd[1] * dv, v[2] - fwd[2] * dv]
    // The integrator's state vector carries NED velocity in slots 3-5.
    const sv = this.state.sv
    if (sv && sv.length >= 6) {
      sv[3] = this.state.velocityNED[0]
      sv[4] = this.state.velocityNED[1]
      sv[5] = this.state.velocityNED[2]
    }
  }

  /** The selected air-to-ground store, if any (for the HUD's CCIP/CCRP cues). */
  getSelectedGroundStore(): LoadedStore | null {
    const store = this.getSelectedMissileStore()
    if (!store) return null
    const c = store.category
    return c === 'BOMB' || c === 'LGB' || c === 'AGM_MISSILE' || c === 'ROCKET_POD' ? store : null
  }

  /** Body-frame position of a store's station (for release-point predictions). */
  stationBodyM(store: LoadedStore): [number, number, number] | undefined {
    return this.hardpointBody(store)
  }

  /**
   * What a bomb (the selected store by default) is aimed at: the targeting pod's
   * designation, or for a GPS bomb the briefed 9-line target when the pod has
   * none (D-13). Null when there is neither.
   */
  attackPoint(store: LoadedStore | null = this.getSelectedGroundStore()): AttackPoint | null {
    const pod = this.targetingPod.state
    if (pod.active && pod.designatedNED) return { pointNED: pod.designatedNED, source: 'POD' }
    if (store && BOMB_SPECS[store.weaponId]?.gpsGuided && this.podCueNED) {
      return { pointNED: this.podCueNED, source: '9-LINE' }
    }
    return null
  }

  /** A laser bomb of ours is still falling: the laser and its code still matter. */
  get laserBombsInFlight(): boolean {
    return this.bombs.getBombs().some(b => b.spec.laserGuided)
  }

  /** The point a CCRP release aims at. */
  ccrpTarget(store?: LoadedStore | null): Vec3 | null {
    return this.attackPoint(store)?.pointNED ?? null
  }

  /** Fire one rocket from a pod: the pod stays on the pylon, a round lighter. */
  private fireRocket(store: LoadedStore): LaunchRefusal | null {
    const spec = ROCKET_SPECS[store.weaponId]
    if (!spec) return LAUNCH_REFUSAL.WRONG_MODE
    const hp = this.hardpointBody(store) ?? [0, 0, 0]
    const off = quatRotateVec(this.state.attitudeQuat, hp)
    const p = this.state.positionNED
    const nose = quatRotateVec(this.state.attitudeQuat, [1, 0, 0])
    this.rockets.fire(spec, [p[0] + off[0], p[1] + off[1], p[2] + off[2]], this.state.velocityNED, nose)
    spendStoreRound(store)
    return null
  }

  /**
   * CCRP: pressing release on a designated target arms the automatic release
   * (or cancels it if already armed). The bomb comes off in stepCcrp.
   */
  private consentCcrp(store: LoadedStore): LaunchRefusal | null {
    if (this.ccrpPending) {
      this.ccrpPending = null
      return null
    }
    this.ccrpPending = { hardpointId: store.hardpointId, untilSec: this.simTimeSec + CCRP_CONSENT_SEC }
    return null
  }

  /** Release the consented CCRP bomb when the predicted impact reaches the target. */
  private stepCcrp(): void {
    const pending = this.ccrpPending
    if (!pending) return
    const store = this.state.loadedStores.find(s => s.hardpointId === pending.hardpointId && s.remainingRounds > 0)
    const target = store ? this.ccrpTarget(store) : null
    const spec = store ? BOMB_SPECS[store.weaponId] : undefined
    if (!store || !target || !spec || this.simTimeSec > pending.untilSec || this.weaponsSafe) {
      this.ccrpPending = null
      return
    }
    const off = quatRotateVec(this.state.attitudeQuat, this.hardpointBody(store) ?? [0, 0, 0])
    const p = this.state.positionNED
    const sol = ccrpSolution(spec, [p[0] + off[0], p[1] + off[1], p[2] + off[2]], this.state.velocityNED, target, getTerrainHeightAtNED)
    if (!sol) return
    // Overflown: the target is already well behind the impact point.
    if (sol.alongTrackM < -CCRP_OVERFLY_M) {
      this.ccrpPending = null
      return
    }
    if (sol.alongTrackM <= 0 && Math.abs(sol.crossTrackM) <= CCRP_MAX_CROSS_TRACK_M) {
      this.ccrpPending = null
      this.releaseAirToGround(store, [])
    }
  }

  /** Resolve one release edge and publish one advisory if it is refused. */
  private fireMissile(enemies: Aircraft[], groundTargets: GroundTarget[] = []): void {
    const store = this.getSelectedMissileStore()
    const available = this.getSelectableWeaponIds().some(id => id !== 'gun')
    let refusal: LaunchRefusal | null
    if (this.weaponsSafe) refusal = LAUNCH_REFUSAL.WRONG_MODE
    else if (!store) refusal = available ? LAUNCH_REFUSAL.WRONG_MODE : LAUNCH_REFUSAL.NO_STORES
    else if (store.category === 'ROCKET_POD') {
      refusal = this.fireRocket(store)
    } else if ((store.category === 'BOMB' || store.category === 'LGB') && this.ccrpTarget(store)) {
      refusal = this.consentCcrp(store)
    } else if (store.category === 'BOMB' || store.category === 'LGB' || store.category === 'AGM_MISSILE') {
      refusal = this.releaseAirToGround(store, groundTargets)
    } else {
      refusal = this.launchAirToAir(store, enemies)
    }

    if (refusal) {
      this.weaponInhibitRemainSec = 1.6
      this.emitLaunchRefused(store?.weaponId ?? this.selectedWeaponId ?? 'none', refusal)
    }
  }

  /**
   * Air-to-ground path (Track 2): target selection and release live in
   * weapons/AirToGroundRelease. A release spends the store; an unknown store
   * does nothing. Returns the refusal reason, or null.
   */
  private releaseAirToGround(store: LoadedStore, groundTargets: readonly GroundTarget[]): LaunchRefusal | null {
    const result = releaseGroundStore({
      store,
      state: this.state,
      hardpointBodyM: this.hardpointBody(store),
      groundTargets,
      bombs: this.bombs,
      missiles: this.missiles,
      shooterId: 'player',
      aimPointNED: this.attackPoint(store)?.pointNED ?? null,
      maverick: store.category === 'AGM_MISSILE' ? this.getMaverickSeeker() : null,
    })
    if (result.kind === 'REFUSED') {
      // A missile with nothing in its cone still reads NO LOCK.
      return result.reason === LAUNCH_REFUSAL.NO_GROUND_TARGET ? LAUNCH_REFUSAL.NO_LOCK : result.reason
    }
    if (result.kind !== 'RELEASED') return LAUNCH_REFUSAL.WRONG_MODE
    spendStoreRound(store)
    return null
  }

  /**
   * Air-to-air path (Track 1): pick the missile's target and launch it.
   * Radar missiles need a launch track, heat-seekers a seeker target.
   * Returns the refusal reason, or null after a launch.
   */
  private launchAirToAir(store: LoadedStore, enemies: Aircraft[]): LaunchRefusal | null {
    const spec = getMissileSpec(store.weaponId)
    if (!spec) return LAUNCH_REFUSAL.WRONG_MODE
    const datalink = LAUNCHER_DATALINK_MISSILES.has(store.weaponId)
    const eligible = enemies.filter(enemy => !enemy.state.ejected && !enemy.damage.structuralFailure)
    const launchId = datalink ? this.radar.getLaunchTrackId() : null
    const target = datalink
      ? eligible.find(enemy => enemy.entityId === launchId) ?? null
      : this.seekerTarget(spec, eligible)
    const known = target ?? (!datalink
      ? eligible.find(enemy => enemy.entityId === (this.radar.getSttTargetId() ?? this.radar.state.selectedTrackId))
      : undefined)
    if (known && v3len(v3sub(known.state.positionNED, this.state.positionNED)) > spec.maxRangeM) {
      return LAUNCH_REFUSAL.OUT_OF_RANGE
    }
    if (!target) return LAUNCH_REFUSAL.NO_LOCK

    // The launch publishes a RELEASE event; combatFeedback plays the IR or
    // radar launch sound and counts it for the sortie stats.
    this.fireFromStation(store, (bodyM, mode) => {
      const tgtPos = [...target.state.positionNED] as [number,number,number]
      const tgtVel = [...target.state.velocityNED] as [number,number,number]
      this.missiles.launch(store.weaponId, this.state, target.entityId, 'player', tgtPos, tgtVel, bodyM, mode)
    })
    return null
  }

  /** Body-frame launch offset of the store's hardpoint, if the airframe defines one. */
  private hardpointBody(store: LoadedStore): [number, number, number] | undefined {
    const hpDef = this.spec.hardpoints.find(h => h.id === store.hardpointId)
    return hpDef?.posBodyM as [number, number, number] | undefined
  }

  /** Publish one refused launch on the session bus, under this jet's shooter id. */
  private emitLaunchRefused(weaponId: string, reason: LaunchRefusal): void {
    this.combatEventSink?.({
      kind: 'LAUNCH_REFUSED',
      shooterId: this.combatShooterId,
      weaponId,
      reason,
    })
  }

  /** What a heat-seeker fired now would guide on. Also drives the seeker tone. */
  seekerTarget(spec: MissileSpec, enemies: Aircraft[]): Aircraft | null {
    return irSeekerTarget(this.state, spec, enemies, {
      lockedId: this.radar.getSttTargetId(),
      helmetId: this.hms.state.lockedEntityId,
      selectedId: this.radar.state.selectedTrackId,
    })
  }

  /**
   * Weapons offered by the current radar mode: air-to-air missiles and the gun
   * in air search, ground stores in ground search.
   */
  private getSelectableWeaponIds(): string[] {
    const air = new Set<string>()
    const ground = new Set<string>()
    for (const store of this.state.loadedStores) {
      if (!this.canFire(store)) continue
      if (store.category === 'IR_MISSILE' || store.category === 'ARH_MISSILE') air.add(store.weaponId)
      else if (store.category === 'AGM_MISSILE' || store.category === 'BOMB' || store.category === 'LGB' ||
        store.category === 'ROCKET_POD') ground.add(store.weaponId)
    }
    const gun = this.spec.gunSpec ? ['gun'] : []
    // No radar, so no air-to-ground mode to switch to: everything is offered.
    if (!hasOnboardRadar(this.spec)) return [...air, ...gun, ...ground]
    if (this.radar.state.mode === 'GMTI' && ground.size > 0) return [...ground]
    // With no air-to-air missiles left there is nothing to keep separate.
    if (air.size === 0) return [...gun, ...ground]
    return [...air, ...gun]
  }

  private resolveSelectedWeaponId(): string | null {
    const ids = this.getSelectableWeaponIds()
    if (!this.selectedWeaponId || !ids.includes(this.selectedWeaponId)) {
      this.selectedWeaponId = ids[0] ?? null
    }
    return this.selectedWeaponId
  }

  private getSelectedMissileStore(): LoadedStore | null {
    const selectedWeaponId = this.resolveSelectedWeaponId()
    if (!selectedWeaponId) return null
    return this.state.loadedStores.find(s => s.weaponId === selectedWeaponId && this.canFire(s)) ?? null
  }

  private emitMissileRadarModeTransitions(): void {
    const activeMissiles = this.missiles.getMissiles().filter(m => m.active && m.spec.category === 'ARH_MISSILE')
    const seen = new Set<string>()

    for (const missile of activeMissiles) {
      seen.add(missile.id)
      const prevMode = this.missileRadarModes.get(missile.id)
      const nextMode = missile.guidanceMode
      if (prevMode !== undefined && prevMode !== nextMode) {
        this.onMissileRadarStateChange?.(missile.id, nextMode)
      }
      this.missileRadarModes.set(missile.id, nextMode)
    }

    for (const id of this.missileRadarModes.keys()) {
      if (!seen.has(id)) this.missileRadarModes.delete(id)
    }
  }

  getSelectedWeaponName(): string {
    return this.resolveSelectedWeaponId()?.toUpperCase() ?? 'NONE'
  }

  /**
   * What the selected Maverick would launch at. A pod track cues it on every
   * jet, and a held ground point counts as the vehicle standing at it; with no
   * track it looks along the nose.
   */
  getMaverickSeeker(): MaverickSeeker | null {
    if (this.state.ejected) return null
    const weaponId = this.resolveSelectedWeaponId()
    if (!weaponId || !maverickMode(weaponId)) return null
    const { active, track, masked, laserCode } = this.targetingPod.state
    const liveTrack = !active || !track || masked ? null
      : track.kind === 'VEHICLE'
        ? this.maverickMarkers.find(g => g.entityId === track.entityId && !g.state.destroyed) ?? null
        : nearestGroundTarget(track.pointNED, this.maverickMarkers, MAVERICK_POINT_RADIUS_M)
    const usePodView = active && track !== null
    const boresight = usePodView
      ? null
      : acquireBoresightGroundTarget(this.state, this.maverickMarkers)
    return resolveMaverickSeeker({
      weaponId, night: this.maverickNight, boresight, podTrack: liveTrack, usePodView, code: laserCode,
      matchesMark: target => this.marks.hasCodeNear(laserCode, target.state.positionNED, MAVERICK_POINT_RADIUS_M),
    })
  }

  cycleWeapon(step: 1 | -1 = 1): void {
    const ids = this.getSelectableWeaponIds()
    const current = this.resolveSelectedWeaponId()
    if (!current) return
    this.selectedWeaponId = ids[(ids.indexOf(current) + step + ids.length) % ids.length]!
  }

  eject(voluntary = false): void {
    if (this.state.ejected) return
    this.state.ejected = true
    this.damage.ejected = true
    this.voluntaryEject = voluntary
    // A forced ejection means the airframe is already lost (broken up, flown
    // into the ground, cockpit destroyed): there is nothing left to fly on.
    this.pilotless = voluntary && !this.damage.structuralFailure
    this.pilotlessThrottle = this.state.onGround ? 0 : Math.min(this.state.throttle, 0.6)
    this.autopilot.disconnect()
    this.autoTrimEnabled = false
    this.state.fuelDumping = false
    this.targetingPod.setControlMode(false)
    this.withdrawLaser()
  }

  /** The empty jet after the pilot has gone: hands off, drifting into a descending roll. */
  private flyPilotless(dt: number): void {
    const airborne = !this.state.onGround
    this.integrate(neutralControls({
      throttle: this.pilotlessThrottle,
      pitch: airborne ? -0.12 : 0,
      roll: airborne ? 0.06 : 0,
      brakeHeld: !airborne,
    }), dt)
    // Left on the runway it just rolls to a stop; it is only lost if it crashes.
    if (this.damage.structuralFailure) {
      this.pilotless = false
      this.pendingImpactNED = [...this.state.positionNED] as [number, number, number]
    }
  }

  /** Where the empty jet crashed since the last call, if it did. */
  consumePilotlessImpact(): [number, number, number] | null {
    const p = this.pendingImpactNED
    this.pendingImpactNED = null
    return p
  }

  /**
   * Take the canopy off the airframe for the ejection sequence: hides it on the
   * jet and returns it with its current world transform. The transform comes
   * from the flight state, since the exterior mesh is not moved in cockpit view.
   */
  takeCanopy(): { source: THREE.Object3D; position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 } | null {
    const canopy = this.mesh.getObjectByName('Canopy')
    if (!canopy) return null
    const rel = new THREE.Matrix4()
    for (let o: THREE.Object3D | null = canopy; o && o !== this.mesh; o = o.parent) {
      o.updateMatrix()
      rel.premultiply(o.matrix)
    }
    const root = new THREE.Matrix4().compose(
      nedToThree(this.state.positionNED),
      nedQuatToThree(this.state.attitudeQuat).multiply(MESH_BIAS_QUAT),
      this.mesh.scale,
    )
    const world = root.multiply(rel)
    const position = new THREE.Vector3()
    const quaternion = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    world.decompose(position, quaternion, scale)
    const occupant = this.mesh.getObjectByName('CockpitOccupant')
    this.ejectedParts = occupant ? [canopy, occupant] : [canopy]
    for (const o of this.ejectedParts) o.visible = false
    return { source: canopy, position, quaternion, scale }
  }

  reloadWeapons(): void {
    for (const store of this.state.loadedStores) reloadStore(store)
    refillExternalTanks(this.state.loadedStores)
    this.gun.refill()
    this.restoreCountermeasures()
  }

  restoreCountermeasures(): void {
    this.cmds.reloadCountermeasures()
    this.cmdsProgrammer.reset()
  }

  /** What a full service brings the jet to: the fuel it launched with, and every tank now hung full. */
  get launchFuelKg(): number {
    return this.startFuelKg + externalCapacityKg(this.state.loadedStores)
  }

  /** Pump fuel in, internal first. True once the jet has all it launched with. */
  refuel(kg: number): boolean {
    this.state.fuelDumping = false
    const internal = Math.min(kg, Math.max(0, this.startFuelKg - this.state.fuelKg))
    this.state.fuelKg += internal
    fillExternalTanks(this.state.loadedStores, kg - internal)
    if (this.state.fuelKg > 0) this.relightDryEngines()
    return this.totalFuelKg >= this.launchFuelKg - 1e-6
  }

  /** A deep copy of what hangs on the stations now, for a later {@link restoreLoadout}. */
  snapshotLoadout(): LoadedStore[] {
    return structuredClone(this.state.loadedStores)
  }

  /**
   * Hang a snapshot back on the stations and fill the gun. Every store goes back
   * through the loadout validator, and all of it is checked before any of it is
   * applied: false leaves the jet as it was. Damage, fuel and countermeasures stay.
   */
  restoreLoadout(snapshot: readonly LoadedStore[]): boolean {
    const held = this.state.loadedStores
    // In flight a store is only emptied or thrown off, so any other list is stale.
    if (snapshot.length !== held.length) return false
    const next: LoadedStore[] = []
    for (const [i, was] of snapshot.entries()) {
      const now = held[i]!
      if (was.hardpointId !== now.hardpointId || was.weaponId !== now.weaponId || was.category !== now.category) {
        return false
      }
      // A rocket pod's tubes are not a rack: it is ordered as one store.
      const count = was.category === 'ROCKET_POD' ? 1 : was.mount?.capacity ?? 1
      const { store } = stationStore(this.spec, was.hardpointId, { weaponId: was.weaponId, count })
      if (!store || store.category !== was.category) return false
      const rounds = was.remainingRounds
      if (store.mount) {
        if (!restoreMountedRounds(store, rounds)) return false
      } else if (rounds === 0 || rounds === 1) store.remainingRounds = rounds
      else return false
      if (store.fuelCapacityKg !== undefined) {
        // Rearming is not refuelling: a hung tank keeps its fuel, a jettisoned one comes back dry.
        const fuelKg = now.remainingRounds > 0 ? now.fuelKg ?? 0 : 0
        store.massKg -= store.fuelCapacityKg - fuelKg
        store.fuelKg = fuelKg
      }
      next.push(store)
    }
    // Same stations and stores, so the meshes already on the jet are reused.
    this.replaceStores(next, true)
    this.gun.refill()
    this.ccrpPending = null
    // Back to the selection a fresh jet makes.
    this.selectedWeaponId = null
    return true
  }

  /** Debug helper: append AGM-65 ×2 and Mk-82 ×4 to the loadout on A/G-capable hardpoints. */
  loadAirToGroundStores(): void {
    const stores = new Map(this.state.loadedStores.map(store => [store.hardpointId, store]))
    for (const [weaponId, maximum] of [['agm65', 2], ['mk82', 4]] as const) {
      let count = 0
      for (const hp of this.spec.hardpoints) {
        if (count >= maximum) break
        const current = stores.get(hp.id)
        if (current && isStoreAttached(current)) continue
        const { store } = stationStore(this.spec, hp.id, weaponId)
        if (!store) continue
        stores.set(hp.id, store)
        count++
      }
    }
    this.replaceStores([...stores.values()])
  }

  /** The world as the targeting pod sees it from this aircraft. */
  podSight(groundTargets: readonly GroundTarget[]): PodSight {
    return {
      ownNED: this.state.positionNED, attitude: this.state.attitudeQuat, targets: groundTargets,
      mount: this.podMount, cueNED: this.podCueNED,
    }
  }

  /** This tick's targeting pod controls, then its tracking. */
  private updateTargetingPod(dt: number, controls: ControlInputs, groundTargets: GroundTarget[]): void {
    const sight = () => this.podSight(groundTargets)
    const pod = this.targetingPod
    if (this.spec.id === 'a10c' && !hasTargetingPod(this.spec, this.state.loadedStores)) {
      if (pod.state.active) pod.toggle()
      this.withdrawLaser()
      if (controls.tgpToggle || controls.podControlToggle || controls.tgpLock || controls.tgpSnap || controls.laserToggle) {
        pod.say('NO POD FITTED')
      }
      return
    }
    if (controls.tgpToggle) pod.toggle()
    if (controls.podControlToggle && !pod.setControlMode(!pod.state.controlMode)) {
      pod.say(`TGP OFF · ${keyLabel(preferences.keys.tgpToggle)} POWERS IT`)
    }
    if (controls.podHelpToggle) pod.toggleHelp()
    if (controls.podRecenter) pod.recenter()
    if (controls.podZoomStep) pod.zoom(controls.podZoomStep)
    const slewX = controls.podSlewX ?? 0, slewY = controls.podSlewY ?? 0
    if (pod.state.controlMode && (slewX || slewY)) pod.slew(slewX, slewY, dt, this.state.attitudeQuat)
    if (controls.tgpSnap) pod.snap(sight())
    if (controls.tgpLock) pod.toggleLock(sight())
    if (controls.tgpUnlock) pod.unlock()
    if (controls.laserToggle) {
      if (!pod.toggleLaser()) pod.say(`TGP OFF · ${keyLabel(preferences.keys.tgpToggle)} POWERS IT`)
      else pod.say(pod.state.laserOn ? `LASER ON · ${pod.state.laserCode}` : 'LASER OFF')
    }
    this.slavePodToRadar(groundTargets)
    // A laser bomb near the ground lases through the pod though the switch is off.
    pod.state.autoLase = pod.state.active && this.bombs.needsLaser()
    pod.update(this.state.positionNED, this.state.attitudeQuat, groundTargets, { dt, mount: this.podMount })
    this.publishLaser()
    pod.matchSpots(this.marks, sight())
  }

  /** Put the pod's spot in the world, or take it away when it is not emitting. */
  private publishLaser(): void {
    const spot = this.targetingPod.laserSpotNED
    this.marks.set(POD_LASER_SOURCE, spot ? { code: this.targetingPod.state.laserCode, positionNED: spot } : null)
  }

  /** The laser is off and its spot gone: ejection, reset and disposal. */
  private withdrawLaser(): void {
    this.targetingPod.laserOff()
    this.publishLaser()
  }

  /**
   * Follow the radar's ground selection. A hard GMTI lock always pulls the pod
   * onto that target; merely stepping the radar cursor retargets the pod only
   * when it already holds a lock, so the radar auto-picking its first track never
   * turns the pod on a target the pilot did not ask for. Edge-triggered, so a
   * manual TGP unlock or cycle is not undone on the next tick.
   */
  private slavePodToRadar(groundTargets: import('./GroundTarget').GroundTarget[]): void {
    const pod = this.targetingPod
    if (!pod.state.active || this.radar.state.mode !== 'GMTI') {
      this.lastRadarLockId = null
      this.lastRadarSelectedId = null
      return
    }
    const lockId = this.radar.state.sttTargetId
    const selId = this.radar.state.selectedTrackId
    if (lockId && lockId !== this.lastRadarLockId) {
      pod.lockEntity(lockId, groundTargets)
    } else if (selId && selId !== this.lastRadarSelectedId && pod.state.lockedEntityId) {
      pod.lockEntity(selId, groundTargets)
    }
    this.lastRadarLockId = lockId
    this.lastRadarSelectedId = selId
  }

  resetPosition(): void {
    const q = [1, 0, 0, 0] as [number,number,number,number]
    this.state.sv = [0, 0, -5000, 250, 0, 0, 1, 0, 0, 0, 0, 0, 0]
    this.state.positionNED = [0, 0, -5000]
    this.state.velocityNED = [250, 0, 0]
    this.state.attitudeQuat = q
    this.state.angularRateBody = [0, 0, 0]
    this.state.ejected = false
    this.pilotless = false
    this.pendingImpactNED = null
    this.autoTrimEnabled = true
    // Back on the airframe, hidden again if we are sitting under it in first person.
    for (const o of this.ejectedParts) o.visible = !(this.firstPersonAirframe?.isActive() ?? false)
    this.ejectedParts = []
    this.state.fuelKg = this.startFuelKg
    this.state.fuelDumping = false
    this.state.gLimiterOff = false
    this.overG = createOverGMemory()
    this.overGStressed = false
    this.gloc.reset()
    this.autopilot.disconnect()
    this.autopilotPitchRateCmd = 0
    this.withdrawLaser()
    // A fresh jet holds no track, so no aim point carries over.
    this.targetingPod.unlock()
    this.state.gearCollapsed = false
    this.state.parkingBrake = false
    if (this.state.deck) this.state.deck = newDeckGear()
    this.state.lastTouchdownSinkMS = null
    this.mesh.visible = true
  }

  /**
   * Put the pilot back in a fresh jet in the current session. Single-player
   * never calls this — death there still ends the sortie.
   * A session keeps the bombs already falling, which still count.
   */
  respawn({ keepBombs = false } = {}): void {
    this.resetPosition()
    this.damage = defaultDamageState(this.spec.engineCount ?? 1)
    this.reloadWeapons()
    this.voluntaryEject = false
    this.weaponInhibitRemainSec = 0
    this.aimingPicture.clear()
    this.weaponsSafe = false
    this.resetFlightControlShaping()
    this.radar.unlockSTT()
    this.missiles.clear()
    this.bayDoors.reset()
    if (!keepBombs) this.bombs.clear()
    this.rockets.clear()
    this.ccrpPending = null
    this.selectedWeaponId = null
    this.maverickMarkers = []
    this.state.onGround = false
    this.state.gearDown = false
    this.state.gearPosition = 0
    this.state.speedBrake = false
    this.state.flaps = 0
    this.state.invincible = false
  }

  protected override gunFiring(): boolean { return this.gun.firing }

  override visitMovers(v: PoseVisitor): void {
    super.visitMovers(v)
    for (const r of this.gun.getRounds()) v.body(r)
    for (const m of this.missiles.getMissiles()) v.body(m)
    for (const b of this.bombs.getBombs()) v.body(b)
    for (const r of this.rockets.getRockets()) v.body(r)
    for (const f of this.cmds.getActiveFlares()) v.body(f)
    for (const c of this.cmds.getActiveChaffClouds()) v.body(c)
    v.cue(this.gunSight, this.gunSight.solution)
  }

  updateMesh(dt = 0.016): void {
    this.gun.updateMeshes()
    this.missiles.updateMeshes(dt)
    this.bombs.updateMeshes()
    this.rockets.updateMeshes()
    super.updateMesh(dt)
    // Leaving first person shows the canopy again; once it is gone, it stays gone.
    for (const o of this.ejectedParts) o.visible = false
  }

  /** The empty jet stays in the world until it crashes. */
  protected drawnAfterEjection(): boolean {
    return this.pilotless
  }

  getRWRState(): RWRState { return this.rwr.state }
  getHMSState(): HMSState { return this.hms.state }

  dispose(): void {
    this.withdrawLaser()
    this.gun.dispose()
    this.missiles.dispose()
    this.bombs.dispose()
    this.rockets.dispose()
    super.dispose()
  }
}
