import * as THREE from 'three'
import type { MissileState } from '../types/weapons'
import type { AircraftState } from '../types/aircraft'
import type { DamageZone } from '../types/damage'
import type { Aircraft } from '../entities/Aircraft'
import type { GroundTarget } from '../entities/GroundTarget'
import { guideMissile, guideMissileCoast, checkIRSeekerLock } from './MissileGuidance'
import { updateAGMGuidance } from './AGMGuidance'
import { checkARHLock, targetRadialSpeedMS, targetRcsM2 } from './ActiveRadarSeeker'
import { evaluateFlareSeduction, selectBestFlare, computeHeatSignatureKW, irradiance, flareAspectEffectiveness } from './IRSeeker'
import { advanceFlare, advanceChaff } from '../avionics/CMDS'
import { computeLethality, hitZoneFromMissileApproach } from './Warhead'
import { v3add, v3scale, v3norm, v3sub, v3dist, nedToThree, nedQuatToThree, v3len, v3dot, quatRotateVec } from '../utils/MathUtils'
import type { MissileSpec } from '../types/weapons'
import { MISSILE_SPECS, LAUNCHER_DATALINK_MISSILES } from '../data/weapons/catalog'
import { SAM_MISSILE_SPECS } from '../data/weapons/samMissiles'
import { missileGroundDamageKind } from '../combat/DamageTable'
import { ExplosionManager, impactSurface } from '../scene/ExplosionEffect'
import { MissileMotor } from '../scene/MissileMotor'
import { getTrailFields, layDetonationCloud, type TrailFields } from '../scene/TrailSmoke'
import { missileDragAccel, BOOST_SEC, EJECT_SPEED_MS, LAUNCH_IMPULSE_MS, LAUNCH_TIMING, MIN_CONTROL_SPEED_MS, INDUCED_DRAG_FRACTION, type LaunchMode } from './MissileKinematics'
import { getTerrainHeightAtNED } from '../scene/Terrain'
import { structureHit } from '../scene/StructureColliders'
import { reportNearMiss } from './NearMiss'
import { defaultRng, type Rng } from '../combat/rng'
import type { CombatEventSink, ExtraHit, WeaponClass } from '../combat/CombatEvents'
import { blastTargets, proximityFuse } from '../combat/HitResolver'
import { hittableFromAircraft, hittableFromGround, type Hittable } from '../combat/Hittable'
import { buildMissileModel, missileModelIds } from './MissileModels'
import { getFlyingMunitionMaterials } from './munitions/Munitions'

// Reusable temporaries for mesh orientation — avoids per-frame Vector3 allocations
const _missileDir    = new THREE.Vector3()
const _missileLookAt = new THREE.Vector3()
const _missileFlight = new THREE.Quaternion()
/** Missile models point along +Z, jets along −Z. */
const NOSE_FLIP = new THREE.Quaternion(0, 1, 0, 0)
/** How long a missile takes to swing from the jet's attitude to its own flight path. */
const WEATHERCOCK_SEC = 0.6

/** Zones that fragments of a close detonation reach, in the order they are applied. */
const FRAGMENT_ZONES: readonly DamageZone[] = ['FUSELAGE', 'ENGINE', 'WING_LEFT', 'WING_RIGHT']

const G0 = 9.80665

/**
 * How long a seeker stays committed to a decoy once seduced.
 *
 * Long enough to matter: at terminal closure a couple of seconds chasing a
 * flare or a chaff cloud is the difference between a hit and a clean miss.
 * Chaff holds slightly longer because the cloud persists and keeps returning
 * energy, where a flare burns down fast.
 */
const FLARE_SEDUCTION_HOLD_SEC = 1.8
const CHAFF_SEDUCTION_HOLD_SEC = 2.5

/**
 * How close a chaff cloud must be to the target for a radar seeker to confuse
 * the two — roughly one range/angle resolution cell at terminal range. A bundle
 * stops almost at once, so a fast jet outruns this in ~1.5 s, which is why chaff
 * has to be dispensed in rhythm.
 */
export const CHAFF_RESOLUTION_CELL_M = 350

interface CountermeasureProvider {
  cmds?: {
    getActiveFlares?: () => ReadonlyArray<{ positionNED: [number, number, number]; velocityNED?: [number, number, number]; heatSignatureKW: number; ageSec: number; burnSec?: number }>
    getActiveChaffClouds?: () => ReadonlyArray<{ positionNED: [number, number, number]; velocityNED: [number, number, number]; rcsM2: number; ageSec: number }>
  }
}

/**
 * Flying-missile mesh for `weaponId` (nose at +Z). `paintMat` is the shared
 * munition paint and `glassMat` the seeker dome — see
 * getSharedMissileMaterials. `userData.tailZ` is the nozzle exit plane.
 */
export function buildMissileMesh(paintMat: THREE.Material, glassMat: THREE.Material, weaponId = 'aim120b'): THREE.Group {
  return buildMissileModel(weaponId, { paint: paintMat, glass: glassMat })
}

/** Every missile model with its thruster, for the shader warm-up at session start. */
export function missileWarmupModels(paintMat: THREE.Material, glassMat: THREE.Material): THREE.Object3D {
  const root = new THREE.Group()
  // Building every model here also front-loads its geometry, not just the shaders.
  for (const id of missileModelIds()) root.add(buildMissileMesh(paintMat, glassMat, id))
  new MissileMotor(root.children[0] as THREE.Group, null, 1)
  return root
}

/** [paint, seeker glass] shared by every flying missile. */
export function getSharedMissileMaterials(): [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] {
  const m = getFlyingMunitionMaterials()
  return [m.paint, m.glass]
}

/** Launcher radar track supporting a missile on `entityId`, or undefined when there is none. */
export type DatalinkTrackLookup = (entityId: string) => {
  positionNED: readonly number[]
  velocityNED: readonly number[]
} | undefined

export class MissileSystem {
  private missiles: MissileState[] = []
  private meshes: THREE.Group[] = []
  private motors: MissileMotor[] = []
  private readonly trailFields: TrailFields
  private scene: THREE.Scene
  private explosions: ExplosionManager
  /** Missiles already reported passing the pilot, so each is reported once. */
  private readonly nearMissed = new WeakSet<MissileState>()
  private onTargetHit: ((target: Aircraft, zone: DamageZone, severity: number) => void) | null = null
  private onDecoySuccess: ((type: 'FLARE' | 'CHAFF', defendedEntityId: string) => void) | null = null
  private rng: Rng = defaultRng
  /** Where this system's RELEASE, HIT and IMPACT drafts go; null emits nothing. */
  private eventSink: CombatEventSink | null = null
  /** Weapon class stamped on every draft: MISSILE, or SAM for the air-defence system. */
  private eventWeaponClass: WeaponClass = 'MISSILE'

  private bodyMat: THREE.MeshStandardMaterial
  private finMat: THREE.MeshStandardMaterial

  constructor(scene: THREE.Scene) {
    this.scene = scene
    this.explosions = new ExplosionManager(scene)
    this.trailFields = getTrailFields(scene)
    ;[this.bodyMat, this.finMat] = getSharedMissileMaterials()
  }

  /** Materials used by missile meshes — pass to missileWarmupModels at session start. */
  getWarmupMaterials(): [THREE.Material, THREE.Material] {
    return [this.bodyMat, this.finMat]
  }

  setOnTargetHit(cb: ((target: Aircraft, zone: DamageZone, severity: number) => void) | null): void {
    this.onTargetHit = cb
  }

  /** Fires when a missile from this system commits to a decoy; `defendedEntityId` is its target. */
  setOnDecoySuccess(cb: ((type: 'FLARE' | 'CHAFF', defendedEntityId: string) => void) | null): void {
    this.onDecoySuccess = cb
  }

  /**
   * Source for this system's decision rolls: flare and chaff seduction and the
   * beam-aspect wing pick. Defaults to the platform random; pass a seeded Rng
   * to make the rolls reproducible. Missile ids stay on the platform source.
   */
  setRng(rng: Rng): void {
    this.rng = rng
  }

  /**
   * Publish this system's launches, hits and terrain impacts as combat events.
   * Each draft's shooterId is the missile's own `shooterEntityId`, so one
   * system can serve several launchers (the SAM sites share one). `weaponClass`
   * defaults to MISSILE. Null disconnects.
   */
  setCombatEventSink(sink: CombatEventSink | null, opts?: { weaponClass?: WeaponClass }): void {
    this.eventSink = sink
    this.eventWeaponClass = opts?.weaponClass ?? 'MISSILE'
  }

  /**
   * Latch the seeker onto a decoy for a fixed hold.
   *
   * A seeker already chasing a decoy stays on *that* decoy. Re-aiming at each
   * newer flare or chaff cloud would defeat the whole mechanism: decoys are
   * dispensed from the aircraft, so a missile that keeps re-committing to the
   * freshest one is being walked back onto the target every half second. The
   * separation that makes a decoy work only accumulates if the seeker commits
   * and stays committed while the aircraft flies away from it.
   */
  private commitToDecoy(
    m: MissileState,
    kind: 'FLARE' | 'CHAFF',
    source: {
      positionNED: readonly [number, number, number]
      velocityNED?: readonly [number, number, number]
      ageSec: number
      burnSec?: number
      heatSignatureKW?: number
      rcsM2?: number
    },
    holdSec: number,
  ): void {
    if ((m.decoyRemainSec ?? 0) > 0) return
    const vel = source.velocityNED ?? [0, 0, 0]
    m.decoy = {
      kind,
      positionNED: [source.positionNED[0], source.positionNED[1], source.positionNED[2]],
      velocityNED: [vel[0], vel[1], vel[2]],
      ageSec: source.ageSec,
      ...(source.burnSec !== undefined ? { burnSec: source.burnSec } : {}),
      heatSignatureKW: source.heatSignatureKW ?? 0,
      rcsM2: source.rcsM2 ?? 0,
    }
    m.decoyRemainSec = holdSec
    // Only report a decoy against a missile aimed at someone: the callback says
    // which entity was defended, so the listener can tell "my flare worked"
    // from "my shot got spoofed".
    this.onDecoySuccess?.(kind, m.targetEntityId)
  }

  launch(
    weaponId: string,
    shooterState: AircraftState,
    targetId: string,
    shooterEntityId: string,
    initialTargetPos?: [number,number,number],
    initialTargetVel?: [number,number,number],
    hardpointPosBody?: [number,number,number],
    launchMode?: LaunchMode,
  ): void {
    const spec = (MISSILE_SPECS[weaponId] ?? SAM_MISSILE_SPECS[weaponId]) as MissileSpec | undefined
    if (!spec) return

    const mode = launchMode ?? (!Object.hasOwn(MISSILE_SPECS, weaponId) ? 'SURFACE' : spec.category === 'ARH_MISSILE' ? 'EJECT' : 'RAIL')
    // Off a jet it leaves with the jet's own speed (plus the ejector's push);
    // a surface launcher throws it out at full launch speed.
    const bodyForward: [number,number,number] = [1, 0, 0]
    const forwardNED = quatRotateVec(shooterState.attitudeQuat, bodyForward)
    const initVel = v3add(shooterState.velocityNED,
      mode === 'SURFACE' ? v3scale(forwardNED, LAUNCH_IMPULSE_MS)
        : mode === 'EJECT' ? v3scale(quatRotateVec(shooterState.attitudeQuat, [0, 0, 1]), EJECT_SPEED_MS)
          : [0, 0, 0])

    // Launch position: aircraft centre + hardpoint offset rotated into NED frame.
    // Without this all missiles appear to spawn from the fuselage centreline.
    const hpNED = hardpointPosBody
      ? quatRotateVec(shooterState.attitudeQuat, hardpointPosBody)
      : [0, 0, 0] as [number,number,number]
    const initPos: [number,number,number] = [
      shooterState.positionNED[0] + hpNED[0],
      shooterState.positionNED[1] + hpNED[1],
      shooterState.positionNED[2] + hpNED[2],
    ]

    const knownPos: [number,number,number] = initialTargetPos ?? [0, 0, 0]
    const knownVel: [number,number,number] = initialTargetVel ?? [0, 0, 0]

    // Seed prevLOS with the actual launch-time LOS so there's no first-tick spike.
    const launchLOS: [number,number,number] = knownPos[0] !== 0 || knownPos[1] !== 0 || knownPos[2] !== 0
      ? v3norm(v3sub(knownPos, initPos)) as [number,number,number]
      : v3norm(forwardNED) as [number,number,number]

    const missile: MissileState = {
      id: `missile_${Date.now()}_${Math.random()}`,
      spec,
      positionNED: initPos,
      velocityNED: initVel,
      attitudeQuat: [...shooterState.attitudeQuat] as [number,number,number,number],
      ageSec: 0,
      burnActive: true,
      ...(mode !== 'SURFACE' ? { launch: LAUNCH_TIMING[mode] } : {}),
      targetEntityId: targetId,
      // ARH starts in INERTIAL (switches to ACTIVE at terminal range)
      // IR starts in IR_TRACK
      guidanceMode: spec.category === 'IR_MISSILE' ? 'IR_TRACK' : 'INERTIAL',
      seekerAzDeg: 0,
      seekerElDeg: 0,
      locked: true,
      prevLOSUnit: launchLOS,
      prevTargetVel: knownVel,
      lastKnownTargetPos: knownPos,
      lastKnownTargetVel: knownVel,
      active: true,
      shooterEntityId,
    }
    this.missiles.push(missile)
    this.eventSink?.({
      kind: 'RELEASE',
      releaseId: missile.id,
      aimTargetId: targetId,
      shooterId: shooterEntityId,
      weaponId: spec.id,
      weaponClass: this.eventWeaponClass,
      ...(missile.launch?.igniteSec ? { motorDelaySec: missile.launch.igniteSec } : {}),
      shooterState: {
        positionNED: [shooterState.positionNED[0], shooterState.positionNED[1], shooterState.positionNED[2]],
        velocityNED: [shooterState.velocityNED[0], shooterState.velocityNED[1], shooterState.velocityNED[2]],
      },
    })

    // Visual mesh
    const mesh = buildMissileMesh(this.bodyMat, this.finMat, weaponId)
    this.scene.add(mesh)
    this.meshes.push(mesh)

    // Flame at the nozzle, and smoke laid into the shared scene field, so it
    // hangs in the air after the missile is gone.
    this.motors.push(new MissileMotor(mesh, this.trailFields, spec.burnTimeSec))
  }

  // datalink: the launcher radar's midcourse support, asked per missile by its
  // own target id. A TWS radar answers for every firm track, so several shots
  // at several bandits are all guided at once; a missile never takes updates
  // from a track on some other aircraft.
  update(
    dt: number,
    shooterState: AircraftState,
    enemies: Aircraft[],
    playerAircraft?: Aircraft,
    datalink?: DatalinkTrackLookup,
    groundTargets: GroundTarget[] = [],
  ): void {
    // Explosion particle pool is shared per-scene across every MissileSystem/BombSystem —
    // it is stepped exactly once per tick from FlightSession.tick(), not here (see
    // stepExplosionPool in ExplosionEffect.ts). Stepping it here too would multi-advance
    // the pool once per live weapon system and shrink explosion lifetime accordingly.

    // Build a single O(1) lookup map for this update call — avoids an O(enemies) linear
    // scan inside every missile's loop iteration.
    const enemyById = new Map<string, Aircraft>()
    for (const e of enemies) enemyById.set(e.entityId, e)
    const groundById = new Map<string, GroundTarget>()
    for (const g of groundTargets) groundById.set(g.entityId, g)
    // How the resolver sees the ground units: built once, read live.
    const groundHittables: Hittable[] = this.missiles.length > 0 ? groundTargets.map(hittableFromGround) : []

    missileLoop: for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i]!
      m.ageSec += dt

      // Engine burn
      const litSec = m.ageSec - (m.launch?.igniteSec ?? 0)
      if (m.burnActive && litSec > m.spec.burnTimeSec) m.burnActive = false
      const thrustAccel = m.burnActive && litSec > 0 ? m.spec.maxThrustN / m.spec.massKg : 0
      // Share of this step spent in the boost, so its total never depends on the step.
      const boostSec = m.launch && m.burnActive ? Math.max(0, Math.min(litSec, BOOST_SEC) - Math.max(litSec - dt, 0)) : 0

      // Resolve target aircraft using the pre-built map
      const target: Aircraft | undefined =
        enemyById.get(m.targetEntityId) ??
        (m.targetEntityId === 'player' ? playerAircraft : undefined)
      const targetWithCMDS = target as (Aircraft & CountermeasureProvider) | undefined
      let guidanceTargetPos: [number,number,number] | undefined
      let guidanceTargetVel: [number,number,number] | undefined

      // ── Guidance mode state machine ────────────────────────────────────────

      if (m.spec.category === 'AGM_MISSILE') {
        // Ground-attack rounds steer in weapons/AGMGuidance.
        const agm = updateAGMGuidance(m, groundById.get(m.targetEntityId))
        if (agm) {
          guidanceTargetPos = agm.targetPos
          guidanceTargetVel = agm.targetVel
        }
      } else if (target !== undefined) {
        const tPos = target.state.positionNED
        const tVel = target.state.velocityNED

        if (m.spec.category === 'IR_MISSILE') {
          m.lastKnownTargetPos = [...tPos] as [number,number,number]
          m.lastKnownTargetVel = [...tVel] as [number,number,number]
          guidanceTargetPos = [...tPos] as [number,number,number]
          guidanceTargetVel = [...tVel] as [number,number,number]

          const seeker = m.spec.irSeeker
          const flares = targetWithCMDS?.cmds?.getActiveFlares?.() ?? []
          if (seeker && flares.length > 0) {
            // Score flares by seeker-perceived irradiance (heat / dist²) within the
            // gimbal cone — rewards the player for dragging a flare into the FOV.
            const missileVelUnit = v3norm(m.velocityNED) as [number, number, number]
            const bestFlare = selectBestFlare(m.positionNED, missileVelUnit, seeker.gimbalLimitDeg, flares)
            // One roll per flare per missile, so `flareRejectionCapability`
            // is the chance a single flare fails. It used to be re-rolled about
            // four times a second for as long as any flare was in view, which
            // compounded an AIM-9X's 0.82 into ~55% seduced per second.
            const rolled = (m.rolledFlares ??= new WeakSet<object>())
            const seekerFree = (m.decoyRemainSec ?? 0) <= 0
            if (bestFlare && seekerFree && !rolled.has(bestFlare)) {
              // Use instantaneous aspect-aware heat so tail-on / AB state matters
              const seekerToTarget: [number, number, number] = [
                tPos[0] - m.positionNED[0],
                tPos[1] - m.positionNED[1],
                tPos[2] - m.positionNED[2],
              ]
              const instantHeatKW = computeHeatSignatureKW(target.spec, target.state, seekerToTarget)
              // Compare what the seeker actually sees: radiated power over range².
              const targetIrr = irradiance(Math.max(1, instantHeatKW), m.positionNED, tPos)
              const flareIrr = irradiance(bestFlare.heatSignatureKW, m.positionNED, bestFlare.positionNED)
              const aspectEff = flareAspectEffectiveness(target.state, seekerToTarget)
              // A flare not yet outshining the target is not spent: it may
              // still fall back into a brighter position against a tail chase.
              if (flareIrr >= targetIrr) {
                rolled.add(bestFlare)
                if (evaluateFlareSeduction(seeker, targetIrr, flareIrr, aspectEff, this.rng)) {
                  this.commitToDecoy(m, 'FLARE', bestFlare, FLARE_SEDUCTION_HOLD_SEC)
                }
              }
            }
          }
          // IR seeker: allow 0.8 s for the missile to physically turn toward
          // the target after launch before the gimbal check engages.
          // This simulates the pilot having a seeker-slew lock before firing.
          if (m.guidanceMode === 'IR_TRACK' && m.ageSec > 0.8 + (m.launch?.guideSec ?? 0)) {
            if (!guidanceTargetPos || !checkIRSeekerLock(m, guidanceTargetPos)) {
              m.locked = false
              m.guidanceMode = 'COAST'
            }
          }
        } else {
          const usesLauncherDatalink = LAUNCHER_DATALINK_MISSILES.has(m.spec.id)

          // ARH: INERTIAL / DATALINK ─→ ACTIVE at terminal range.
          // Midcourse updates arrive only while the launcher holds a track on
          // this missile's target; once ACTIVE it no longer depends on launcher radar.
          if (m.guidanceMode !== 'ACTIVE') {
            const dist = v3dist(m.positionNED, tPos)
            const termRange = m.spec.arSeeker?.terminalActivationRangeM ?? 12000
            if (dist < termRange) {
              m.guidanceMode = 'ACTIVE'
              m.locked = true
            }
          }

          // This used to exclude any missile aimed at 'player', so AI and SAM
          // shots at the player never got datalink and flew to the launch-time
          // point until the seeker went active — while the player's own shots
          // were guided all the way. Matching the track's id is the real rule.
          const dlTrack = datalink?.(m.targetEntityId)

          if (m.guidanceMode === 'ACTIVE') {
            const arSeeker = m.spec.arSeeker
            const missileFwd = v3norm(m.velocityNED) as [number, number, number]
            const hasLock = arSeeker && checkARHLock(
              arSeeker, m.positionNED, missileFwd, target.state, target.spec,
            )
            m.locked = Boolean(hasLock)
            if (hasLock) {
              guidanceTargetPos = [...tPos] as [number,number,number]
              guidanceTargetVel = [...tVel] as [number,number,number]
              m.lastKnownTargetPos = [...tPos] as [number,number,number]
              m.lastKnownTargetVel = [...tVel] as [number,number,number]
            } else {
              // Seeker memory only updates on a real lock. It used to be
              // written with the target's true position *before* the lock
              // check, and the mode re-enters ACTIVE every tick inside
              // terminal range — so a notched missile coasted on perfect
              // truth and the beam only ever worked against shots with no
              // datalink.
              m.guidanceMode = 'COAST'
            }
          } else if (usesLauncherDatalink) {
            if (dlTrack) {
              m.guidanceMode = 'DATALINK'
              m.locked = true
              m.lastKnownTargetPos = [...dlTrack.positionNED] as [number,number,number]
              m.lastKnownTargetVel = [...dlTrack.velocityNED] as [number,number,number]
            } else {
              m.guidanceMode = 'INERTIAL'
              m.locked = false
            }
            guidanceTargetPos = [...m.lastKnownTargetPos] as [number,number,number]
            guidanceTargetVel = [...m.lastKnownTargetVel] as [number,number,number]
          } else {
            // Non-AIM-120 ARH behavior remains unchanged.
            guidanceTargetPos = [...tPos] as [number,number,number]
            guidanceTargetVel = [...tVel] as [number,number,number]
            m.lastKnownTargetPos = [...tPos] as [number,number,number]
            m.lastKnownTargetVel = [...tVel] as [number,number,number]
            if (dlTrack) {
              m.lastKnownTargetPos = [...dlTrack.positionNED] as [number,number,number]
              m.lastKnownTargetVel = [...dlTrack.velocityNED] as [number,number,number]
            }
          }

          if (m.guidanceMode === 'ACTIVE') {
            const chaffClouds = targetWithCMDS?.cmds?.getActiveChaffClouds?.() ?? []
            if (chaffClouds.length > 0) {
              // Only a cloud still inside the seeker's resolution cell around
              // the target can be mistaken for it. This used to take the cloud
              // nearest the *missile* at any distance, so a stale cloud a
              // kilometre behind the jet could still pull the shot off.
              let nearestChaff: (typeof chaffClouds[number]) | null = null
              let nearestChaffDist2 = CHAFF_RESOLUTION_CELL_M * CHAFF_RESOLUTION_CELL_M
              for (const chaff of chaffClouds) {
                const dx = tPos[0] - chaff.positionNED[0]
                const dy = tPos[1] - chaff.positionNED[1]
                const dz = tPos[2] - chaff.positionNED[2]
                const d2 = dx*dx + dy*dy + dz*dz
                if (d2 < nearestChaffDist2) { nearestChaffDist2 = d2; nearestChaff = chaff }
              }
              // The cloud has to out-return the target as the seeker sees it,
              // so a fresh bundle beats a fighter but a dispersing one does
              // not, and a large-RCS jet needs fresher chaff than a stealthy one.
              const targetRcs = targetRcsM2(target.spec, m.positionNED, target.state)
              if (nearestChaff && nearestChaff.rcsM2 > targetRcs) {
                // Beam-aspect factor: the notch manoeuvre drives the target's own
                // radial velocity toward zero, at which point its return sits in
                // the same Doppler bin as the chaff and the seeker cannot tell
                // them apart.
                //
                // This used to be computed from missile-minus-target closure,
                // which is ~1000 m/s in any real engagement — the factor was
                // pinned at its 0.25 floor even during a perfect beam, so
                // notching never made chaff any more convincing.
                //
                // There is no floor: a target flying straight at or away from
                // the seeker sits a full closure-speed away from the near-
                // stationary cloud in Doppler, and the seeker separates them
                // cleanly. The old 0.25 floor went unnoticed while seekers only
                // went active in the last ~2 km; once they track from their
                // real activation range it let chaff alone save a straight-
                // flying jet a third of the time.
                const targetRadial = Math.abs(targetRadialSpeedMS(m.positionNED, target.state))
                const beamFactor = 1.0 - Math.min(1, targetRadial / 250)
                const eccmResist = m.spec.eccmResistance ?? 0
                const seductionP = Math.min(1, dt * 3.2) * beamFactor * (1 - eccmResist)
                if (this.rng() < seductionP) {
                  this.commitToDecoy(m, 'CHAFF', nearestChaff, CHAFF_SEDUCTION_HOLD_SEC)
                }
              }
            }
          }
        }
      } else {
        // Target entity gone — enter coast mode if we were still tracking
        if (m.guidanceMode !== 'COAST') {
          m.guidanceMode = 'COAST'
          m.locked = false
        }
      }

      // ── Decoy hold ─────────────────────────────────────────────────────────
      // A committed seeker chases the decoy, not the aircraft, until the hold
      // expires. The decoy is carried forward on its own velocity so the missile
      // follows a falling flare or a drifting chaff cloud away from the target
      // rather than sitting on a fixed point the aircraft is still next to.
      if ((m.decoyRemainSec ?? 0) > 0 && m.decoy) {
        m.decoyRemainSec = Math.max(0, (m.decoyRemainSec ?? 0) - dt)
        const d = m.decoy
        // A flare that burns out mid-hold leaves the seeker nothing to chase.
        const alive = d.kind === 'FLARE' ? advanceFlare(d, dt) : advanceChaff(d, dt)
        guidanceTargetPos = [...d.positionNED] as [number, number, number]
        guidanceTargetVel = [...d.velocityNED] as [number, number, number]
        if (!alive) m.decoyRemainSec = 0
        if (m.decoyRemainSec === 0) m.decoy = undefined
      }

      // ── Compute guidance acceleration ──────────────────────────────────────
      let guidanceAccel: [number,number,number] = [0, 0, 0]

      if (m.guidanceMode === 'COAST') {
        guidanceAccel = guideMissileCoast(m, dt)
      } else if (guidanceTargetPos && guidanceTargetVel) {
        guidanceAccel = guideMissile(m, guidanceTargetPos, guidanceTargetVel, dt)
      }
      // Fins locked until it is clear of the jet. Guidance still runs, so its line of sight stays current.
      if (m.launch && m.ageSec < m.launch.guideSec) guidanceAccel = [0, 0, 0]

      // ── Physics integration (Euler) ────────────────────────────────────────
      const speed = v3len(m.velocityNED)
      const altM = Math.max(0, -m.positionNED[2])
      // Turning costs energy: the sideways part of the guidance command adds drag.
      const velUnit = speed > 0.1 ? v3norm(m.velocityNED) : [0, 0, 0] as [number,number,number]
      const along = v3dot(guidanceAccel, velUnit)
      const lateral = Math.sqrt(Math.max(0, v3dot(guidanceAccel, guidanceAccel) - along * along))
      const dragAccel = missileDragAccel(m.spec, altM, speed) + lateral * INDUCED_DRAG_FRACTION
      const dragDir: [number,number,number] = speed > 0.1
        ? v3scale(v3norm(m.velocityNED), -dragAccel) as [number,number,number]
        : [0, 0, 0]

      const gravity: [number,number,number] = [0, 0, G0]
      let thrustVec = v3scale(v3norm(m.velocityNED) as [number,number,number], thrustAccel) as [number,number,number]
      // The boost pushes along the way it was pointed on the jet.
      if (boostSec > 0) thrustVec = v3add(thrustVec, v3scale(quatRotateVec(m.attitudeQuat, [1, 0, 0]), LAUNCH_IMPULSE_MS / BOOST_SEC * boostSec / dt))

      const totalAccel = v3add(v3add(v3add(thrustVec, dragDir), gravity), guidanceAccel)
      m.velocityNED = v3add(m.velocityNED, v3scale(totalAccel, dt)) as [number,number,number]
      const prevPos = m.positionNED
      m.positionNED = v3add(m.positionNED, v3scale(m.velocityNED, dt)) as [number,number,number]
      // A building stops the missile, so the fuzes below only look as far as the wall.
      const wall = structureHit(prevPos, m.positionNED)
      if (wall) m.positionNED = wall.pointNED
      const flownSec = wall ? wall.fraction * dt : dt
      // Physical contact is independent of guidance lock.
      const airCandidates = target ? [target] : enemies
      for (const target of airCandidates) {
        if (target.entityId === m.shooterEntityId) continue
        const hittable = hittableFromAircraft(target)
        const velocity = hittable.velocityNED
        const position = hittable.positionNED
        const start: [number, number, number] = [position[0] - velocity[0] * dt, position[1] - velocity[1] * dt, position[2] - velocity[2] * dt]
        const fuse = proximityFuse(prevPos, m.velocityNED, { ...hittable, positionNED: start }, flownSec, m.spec.proxFuseRadiusM)
        if (!hittable.isDestroyed() && fuse.detonate) {
          m.positionNED = fuse.impactNED
          const lethality = computeLethality(fuse.missDistanceM, m.spec.lethalRadiusM)
          if (lethality <= 0.3 && !this.nearMissed.has(m)) {
            // Fused, but too far out to hurt: the pilot still hears and feels it.
            reportNearMiss('missile', m.positionNED, m.positionNED, m.ageSec)
          }
          if (lethality > 0.3) {
            const zone = hitZoneFromMissileApproach(m.velocityNED, target.state.attitudeQuat, this.rng)
            // A dead-centre hit (lethality 1.0) is a kill; falloff is steep so a
            // near-miss stays a scratch rather than a guaranteed mission kill.
            const directHit = fuse.missDistanceM <= m.spec.lethalRadiusM * 0.5
            const coreFalloff = m.spec.lethalRadiusM / Math.max(m.spec.lethalRadiusM, fuse.missDistanceM * 2)
            const severity = (lethality * coreFalloff) ** 2 * 1.15
            // The rest of the blast: a direct hit carries into the fuselage, and
            // up close fragments reach the other zones. Decided before any damage
            // lands, because a remote jet takes none here and is sent the list.
            const extraHits: ExtraHit[] = []
            if (directHit && zone !== 'FUSELAGE') extraHits.push(['FUSELAGE', severity])
            if (lethality > 0.7) {
              for (const sz of FRAGMENT_ZONES) if (sz !== zone) extraHits.push([sz, lethality * 0.15])
            }
            target.applyIncomingHit(zone, severity)
            // Silent: the primary zone already reported the detonation.
            for (const [extraZone, extraSeverity] of extraHits) {
              if (hittable.isDestroyed()) break
              target.applyIncomingHit(extraZone, extraSeverity, false)
            }
            this.onTargetHit?.(target, zone, severity)
            this.eventSink?.({
              kind: 'HIT',
              shooterId: m.shooterEntityId,
              targetId: target.entityId,
              targetKind: 'AIR',
              weaponId: m.spec.id,
              weaponClass: this.eventWeaponClass,
              zone,
              damage: severity,
              ...(extraHits.length > 0 ? { extraHits } : {}),
              impactNED: [m.positionNED[0], m.positionNED[1], m.positionNED[2]],
              releaseId: m.id,
            })
          }
          this.emitImpact(m)
          this.explode(i, m, true)
          continue missileLoop
        }
      }

      if (!this.nearMissed.has(m) && reportNearMiss('missile', prevPos, m.positionNED, m.ageSec)) {
        this.nearMissed.add(m)
      }

      // Ground-target proximity hit — independent of guidance target so any missile
      // that gets close enough to a ground entity (e.g. an AGM, or a stray AAM that
      // overflies a SAM site) will detonate against it. Skipped during the first 0.6s
      // of flight (arming delay) and against the missile's own shooter so a SAM doesn't
      // self-destruct on its own launcher. Effective ground fuse = max(prox, lethal)
      // because diving warheads have an impact-fused mode that's more permissive than
      // the small air-to-air proximity fuse.
      if (groundTargets.length > 0 && m.ageSec > 0.6) {
        let hitGT: GroundTarget | null = null
        let missDistanceM = 0
        const groundFuse = Math.max(m.spec.proxFuseRadiusM, m.spec.lethalRadiusM * 0.6)
        for (let g = 0; g < groundTargets.length; g++) {
          const gt = groundTargets[g]!
          if (gt.state.destroyed) continue
          if (gt.entityId === m.shooterEntityId) continue
          const fuse = proximityFuse(prevPos, m.velocityNED, groundHittables[g]!, flownSec, groundFuse)
          if (fuse.missDistanceM >= groundFuse) continue
          hitGT = gt
          missDistanceM = fuse.missDistanceM
          m.positionNED = fuse.impactNED
          break
        }
        if (hitGT) {
          const lethality = computeLethality(missDistanceM, m.spec.lethalRadiusM)
          const damage = (m.spec.lethalRadiusM * 4) * Math.max(0.3, lethality)
          const dealt = hitGT.applyDamage(damage, missileGroundDamageKind(m.spec.category))
          this.emitGroundHit(m, hitGT.entityId, dealt, damage)
          this.emitImpact(m)
          this.explode(i, m)
          continue
        }
      }

      // Ground-impact splash — terrain-aware collision
      const terrainZ = getTerrainHeightAtNED(m.positionNED)
      if ((wall || -m.positionNED[2] <= terrainZ + 0.5) && m.ageSec > 0.6) {
        const splash = blastTargets(m.positionNED, m.spec.lethalRadiusM, groundHittables, { horizontal: true })
        for (const { target: h, distanceM: dHoriz } of splash) {
          if (h.entityId === m.shooterEntityId) continue
          const gt = groundById.get(h.entityId)
          if (!gt) continue
          const falloff = 1 - dHoriz / m.spec.lethalRadiusM
          const damage = m.spec.lethalRadiusM * 4 * falloff
          const dealt = gt.applyDamage(damage, missileGroundDamageKind(m.spec.category))
          this.emitGroundHit(m, gt.entityId, dealt, damage)
        }
        this.emitImpact(m)
        this.explode(i, m, wall !== null)
        continue
      }

      // Expire when the battery is depleted, the energy is spent, or on terrain impact.
      const terrainElev = getTerrainHeightAtNED(m.positionNED)
      const outOfEnergy = m.spec.category !== 'AGM_MISSILE' && !m.burnActive &&
        v3len(m.velocityNED) < MIN_CONTROL_SPEED_MS
      const onTerrain = wall !== null || -m.positionNED[2] < terrainElev + 1
      if (outOfEnergy || m.ageSec > m.spec.batteryLifeSec || onTerrain) {
        // Into the ground without the splash above (inside the arming delay,
        // or just over the splash band): still a terrain impact.
        if (onTerrain) this.emitImpact(m)
        this.explode(i, m, wall !== null)
        continue
      }

    }
  }

  /** Place the models and lay motor smoke behind them. Call once per rendered frame. */
  updateMeshes(dt: number): void {
    for (let i = 0; i < this.missiles.length; i++) {
      const m = this.missiles[i]!
      const speed = v3len(m.velocityNED)
      const mesh = this.meshes[i]!
      const worldPos = nedToThree(m.positionNED)
      mesh.position.copy(worldPos)
      if (speed > 1) {
        // Reuse module-level vectors — avoids two Vector3 allocations per active missile per frame
        _missileDir.set(m.velocityNED[1], -m.velocityNED[2], -m.velocityNED[0]).normalize()
        _missileLookAt.addVectors(mesh.position, _missileDir)
        mesh.lookAt(_missileLookAt)
      }
      if (m.launch) {
        // It keeps the attitude it had on the jet until it may steer, then turns into the airflow.
        const t = THREE.MathUtils.smoothstep(m.ageSec, m.launch.guideSec, m.launch.guideSec + WEATHERCOCK_SEC)
        if (t < 1) {
          _missileFlight.copy(mesh.quaternion)
          mesh.quaternion.copy(nedQuatToThree(m.attitudeQuat)).multiply(NOSE_FLIP).slerp(_missileFlight, t)
        }
      }
      this.motors[i]!.update(m.ageSec - (m.launch?.igniteSec ?? 0), m.velocityNED, dt)
    }
  }

  /** A ground unit damaged by this missile: one HIT, no zone, at the missile. */
  private emitGroundHit(m: MissileState, targetId: string, damage: number, rawDamage: number): void {
    this.eventSink?.({
      kind: 'HIT',
      shooterId: m.shooterEntityId,
      targetId,
      targetKind: 'GROUND',
      weaponId: m.spec.id,
      weaponClass: this.eventWeaponClass,
      damage,
      rawDamage,
      damageKind: missileGroundDamageKind(m.spec.category),
      impactNED: [m.positionNED[0], m.positionNED[1], m.positionNED[2]],
      releaseId: m.id,
    })
  }

  /** The missile went into the terrain here. */
  private emitImpact(m: MissileState): void {
    this.eventSink?.({
      kind: 'IMPACT',
      releaseId: m.id,
      shooterId: m.shooterEntityId,
      weaponId: m.spec.id,
      weaponClass: this.eventWeaponClass,
      impactNED: [m.positionNED[0], m.positionNED[1], m.positionNED[2]],
    })
  }

  private explode(i: number, m: MissileState, solidHit = false): void {
    const pos = nedToThree(m.positionNED)
    const height = getTerrainHeightAtNED(m.positionNED)
    const atSurface = pos.y <= height + 1
    pos.y = Math.max(height, pos.y)
    this.explosions.spawn(pos, 'missile', atSurface ? impactSurface(m.positionNED[0], m.positionNED[1]) : solidHit ? 'skin' : 'air')
    layDetonationCloud(this.trailFields, pos.x, pos.y, pos.z)
    this.scene.remove(this.meshes[i]!)
    this.missiles.splice(i, 1)
    this.meshes.splice(i, 1)
    this.motors.splice(i, 1)
  }

  getMissiles(): MissileState[] { return this.missiles }

  /**
   * Drop every in-flight missile without tearing down the system. Used on
   * respawn: `dispose()` is for session teardown and does not empty the arrays,
   * so calling it and then launching again would leak the old meshes.
   */
  clear(): void {
    for (const m of this.meshes) this.scene.remove(m)
    this.missiles.length = 0
    this.meshes.length = 0
    this.motors.length = 0
  }

  dispose(): void {
    this.clear()
    this.explosions.dispose()
  }
}
