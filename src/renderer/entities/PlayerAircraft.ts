import * as THREE from 'three'
import { Aircraft } from './Aircraft'
import { PLAYER_EXTERNAL_LAYER } from '../camera/CameraLayers'
import type { AircraftSpec, ControlInputs } from '../types/aircraft'
import type { LoadedStore, MissileState, MissileSpec } from '../types/weapons'
import { GunSystem } from '../weapons/GunSystem'
import { GunSight } from '../weapons/GunSight'
import { irSeekerTarget } from '../weapons/SeekerCue'
import { MissileSystem } from '../weapons/MissileSystem'
import { BombSystem, BOMB_SPECS } from '../weapons/BombSystem'
import { Radar } from '../avionics/Radar'
import { RWR } from '../avionics/RWR'
import { CMDS } from '../avionics/CMDS'
import { HMS } from '../avionics/HMS'
import { GPWS } from '../avionics/GPWS'
import { TargetingPod } from '../avionics/TargetingPod'
import { GLOCModel } from '../physics/GLOCModel'
import type { RWRState } from '../types/radar'
import type { HMSState } from '../types/ir'
import { defaultDamageState, type DamageZone } from '../types/damage'
import { getMissileSpec, getStoreDragPenalty, LAUNCHER_DATALINK_MISSILES } from '../data/weapons/catalog'
import { quatRotateVec, clamp } from '../utils/MathUtils'

export class PlayerAircraft extends Aircraft {
  private static readonly FLARE_DISPENSER_BODY_X_M = -2.8
  private static readonly FLARE_DISPENSER_BODY_Z_M = 0.85
  private static readonly FLARE_PAIR_SPACING_M = 0.7
  private static readonly FLARE_EJECTION_SPEED_MPS = 35

  readonly gun: GunSystem
  readonly gunSight = new GunSight()
  readonly missiles: MissileSystem
  readonly bombs: BombSystem
  readonly radar: Radar
  readonly rwr: RWR
  readonly cmds: CMDS
  readonly hms: HMS
  readonly gpws: GPWS
  readonly targetingPod: TargetingPod
  /** Physiological G-LOC model — time-dose oxygen debt, AGSM, incapacitation. */
  readonly gloc = new GLOCModel()

  /** Selected weapon id, `'gun'`, or null before the first resolve. */
  private selectedWeaponId: string | null = null
  autoRudderEnabled: boolean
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
  private onMissileLaunch: ((category: 'IR_MISSILE' | 'ARH_MISSILE') => void) | null = null
  private onMissileRadarStateChange: ((missileId: string, mode: MissileState['guidanceMode']) => void) | null = null
  private onGPWSEvent: ((event: 'PULL_UP' | 'PULL_UP_URGENT') => void) | null = null
  private missileRadarModes = new Map<string, MissileState['guidanceMode']>()

  constructor(spec: AircraftSpec, stores: LoadedStore[], scene: THREE.Scene, autoRudder = true, glocEnabled = true) {
    super(spec, stores, scene, 'player')
    this.autoRudderEnabled = autoRudder
    this.gloc.setEnabled(glocEnabled)
    // Keep the external placeholder on a dedicated layer so the cockpit camera never renders it.
    this.setExternalMeshLayer(PLAYER_EXTERNAL_LAYER)

    this.gun = new GunSystem(spec.gunSpec, scene)
    this.missiles = new MissileSystem(scene)
    this.bombs = new BombSystem(scene)
    const radarSys = new Radar(spec)
    this.radar = radarSys
    this.rwr = new RWR()
    this.cmds = new CMDS(spec.cmdsFlareCount, spec.cmdsChaffCount)
    this.hms = new HMS()
    this.gpws = new GPWS()
    this.targetingPod = new TargetingPod()

    // Auto-load default loadout if stores empty
    if (stores.length === 0) this.applyDefaultLoadout()
  }

  /**
   * Turn coordinator: add a yaw command proportional to sideslip angle so the
   * aircraft stays coordinated without the pilot having to use the rudder keys.
   * Fades out gracefully when the pilot applies manual yaw so it never fights
   * deliberate rudder inputs (e.g. snap rolls, slips, knife-edge).
   */
  private applyAutoRudder(controls: ControlInputs): ControlInputs {
    const betaDeg = this.state.betaDeg
    // Proportional rudder to zero sideslip.  0.04 per degree → 40% rudder at 10° beta.
    const autoYaw = clamp(betaDeg * 0.04, -1, 1)
    // Blend to zero as pilot applies manual yaw (full override at |yaw| ≥ 0.3).
    const manualFrac = clamp(Math.abs(controls.yaw) / 0.3, 0, 1)
    const blendedYaw = clamp(controls.yaw + autoYaw * (1 - manualFrac), -1, 1)
    return { ...controls, yaw: blendedYaw }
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
        ejectRequested: false,
      }
    }

    const a = g.controlAuthority
    return { ...controls, pitch: controls.pitch * a, roll: controls.roll * a, yaw: controls.yaw * a }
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

  update(dt: number, controls: ControlInputs, enemies: Aircraft[], ownNetId?: string, groundTargets: import('./GroundTarget').GroundTarget[] = []): void {
    if (this.state.ejected) return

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

    this.integrate(this.autoRudderEnabled ? this.applyAutoRudder(controls) : controls, dt)

    if (this.weaponInhibitRemainSec > 0)
      this.weaponInhibitRemainSec = Math.max(0, this.weaponInhibitRemainSec - dt)

    if (controls.fireGun && !this.weaponsSafe) this.gun.fire(this.state, this.spec)
    this.gun.update(dt, enemies)

    if (controls.fireMissile && !this.weaponsSafe) this.fireMissile(enemies, groundTargets)

    // AMRAAM midcourse support should come only from an active STT lock.
    const sttId = this.radar.getSttTargetId()
    const sttTrack = sttId ? this.radar.getTrack(sttId) : null
    const radarTgtPos = sttTrack?.positionNED as [number,number,number] | undefined
    const radarTgtVel = sttTrack?.velocityNED as [number,number,number] | undefined
    this.missiles.update(dt, this.state, enemies, undefined, radarTgtPos, radarTgtVel, groundTargets, sttId ?? undefined)
    this.bombs.update(dt, groundTargets)

    // Targeting pod controls
    if (controls.tgpToggle) this.targetingPod.toggle()
    if (controls.tgpLock) {
      // Wide cone for keyboard ergonomics — pilot doesn't need pixel-perfect aim
      this.targetingPod.lockClosest(this.state.positionNED, this.state.attitudeQuat, groundTargets, 90)
    }
    if (controls.tgpUnlock) this.targetingPod.unlock()
    this.targetingPod.update(this.state.positionNED, this.state.attitudeQuat, groundTargets)
    this.emitMissileRadarModeTransitions()

    // Cycle missile
    if (controls.cycleMissile) this.cycleWeapon()
    if (controls.cyclePrevWeapon) this.cycleWeapon(-1)

    // Countermeasures
    if (controls.dispenseFlare) {
      const halfSpacing = PlayerAircraft.FLARE_PAIR_SPACING_M * 0.5
      const leftBody: [number, number, number] = [
        PlayerAircraft.FLARE_DISPENSER_BODY_X_M,
        -halfSpacing,
        PlayerAircraft.FLARE_DISPENSER_BODY_Z_M,
      ]
      const rightBody: [number, number, number] = [
        PlayerAircraft.FLARE_DISPENSER_BODY_X_M,
        halfSpacing,
        PlayerAircraft.FLARE_DISPENSER_BODY_Z_M,
      ]
      const leftOffsetNED = quatRotateVec(this.state.attitudeQuat, leftBody)
      const rightOffsetNED = quatRotateVec(this.state.attitudeQuat, rightBody)
      const leftSpawnNED: [number, number, number] = [
        this.state.positionNED[0] + leftOffsetNED[0],
        this.state.positionNED[1] + leftOffsetNED[1],
        this.state.positionNED[2] + leftOffsetNED[2],
      ]
      const rightSpawnNED: [number, number, number] = [
        this.state.positionNED[0] + rightOffsetNED[0],
        this.state.positionNED[1] + rightOffsetNED[1],
        this.state.positionNED[2] + rightOffsetNED[2],
      ]

      // Left/right flare vectors are symmetric and 120 degrees apart.
      const leftEjectDirBody: [number, number, number] = [-0.5, -0.8660254, 0]
      const rightEjectDirBody: [number, number, number] = [-0.5, 0.8660254, 0]
      const leftEjectDirNED = quatRotateVec(this.state.attitudeQuat, leftEjectDirBody)
      const rightEjectDirNED = quatRotateVec(this.state.attitudeQuat, rightEjectDirBody)
      const leftVelocityNED: [number, number, number] = [
        this.state.velocityNED[0] + leftEjectDirNED[0] * PlayerAircraft.FLARE_EJECTION_SPEED_MPS,
        this.state.velocityNED[1] + leftEjectDirNED[1] * PlayerAircraft.FLARE_EJECTION_SPEED_MPS,
        this.state.velocityNED[2] + leftEjectDirNED[2] * PlayerAircraft.FLARE_EJECTION_SPEED_MPS,
      ]
      const rightVelocityNED: [number, number, number] = [
        this.state.velocityNED[0] + rightEjectDirNED[0] * PlayerAircraft.FLARE_EJECTION_SPEED_MPS,
        this.state.velocityNED[1] + rightEjectDirNED[1] * PlayerAircraft.FLARE_EJECTION_SPEED_MPS,
        this.state.velocityNED[2] + rightEjectDirNED[2] * PlayerAircraft.FLARE_EJECTION_SPEED_MPS,
      ]
      this.cmds.dispenseFlarePair([
        { positionNED: leftSpawnNED, velocityNED: leftVelocityNED },
        { positionNED: rightSpawnNED, velocityNED: rightVelocityNED },
      ])
    }
    if (controls.dispenseChaff) this.cmds.dispenseChaff(this.state.positionNED, this.state.velocityNED)
    this.cmds.update(dt)

    // Landing gear toggle
    if (controls.toggleGear) this.state.gearDown = !this.state.gearDown

    // Flap cycle: UP → TAKEOFF → LANDING → UP
    if (controls.cycleFlaps) this.state.flaps = ((this.state.flaps + 1) % 3) as 0 | 1 | 2

    // Speed brakes toggle
    if (controls.speedBrakeToggle) this.state.speedBrake = !this.state.speedBrake
    // Flaps are not speed-locked. Past their placard speed they lose effectiveness
    // via aerodynamic blow-back (see computeFlapAero) rather than snapping back a
    // detent, so the selected position is left exactly where the pilot put it.

    // Avionics. The mode toggle runs before the scan so the new mode's tracks
    // are built this tick rather than the next one.
    if (controls.radarAirGroundToggle) this.radar.toggleAirGround()
    this.radar.update(dt, this.state, enemies, false, groundTargets)
    if (controls.radarSelectNext) this.radar.selectNextTrack()
    if (controls.radarLockTarget) this.radar.lockSelectedTarget()
    if (controls.radarUnlock)     this.radar.unlockSTT()
    this.gunSight.update(dt, this.state, enemies, this.spec.gunSpec, this.radar.getSttTargetId(), this.radar.state.selectedTrackId)
    this.rwr.update(enemies, this.state, ownNetId ?? 'player')
    this.hms.update(this.state, enemies)
    this.gpws.update(this.state, dt, event => {
      this.onGPWSEvent?.(event)
    })
  }

  setOnTargetHit(cb: ((targetId: string, zone: DamageZone, severity: number, weapon: 'GUN' | 'MISSILE') => void) | null): void {
    this.gun.setOnTargetHit(cb ? (target, zone, severity) => cb(target.entityId, zone, severity, 'GUN') : null)
    this.missiles.setOnTargetHit(cb ? (target, zone, severity) => cb(target.entityId, zone, severity, 'MISSILE') : null)
  }

  setOnMissileLaunch(cb: ((category: 'IR_MISSILE' | 'ARH_MISSILE') => void) | null): void {
    this.onMissileLaunch = cb
  }

  setOnMissileRadarStateChange(cb: ((missileId: string, mode: MissileState['guidanceMode']) => void) | null): void {
    this.onMissileRadarStateChange = cb
  }

  setOnGPWSEvent(cb: ((event: 'PULL_UP' | 'PULL_UP_URGENT') => void) | null): void {
    this.onGPWSEvent = cb
  }

  private fireMissile(enemies: Aircraft[], groundTargets: import('./GroundTarget').GroundTarget[] = []): void {
    const store = this.getSelectedMissileStore()
    if (!store || store.remainingRounds <= 0) return

    // Bomb drop branch — dispatched from the same fire button.
    if (store.category === 'BOMB' || store.category === 'LGB') {
      const bombSpec = BOMB_SPECS[store.weaponId]
      if (!bombSpec) return
      const hpDef = this.spec.hardpoints.find(h => h.id === store.hardpointId)
      const hpBody = hpDef?.posBodyM as [number,number,number] | undefined
      // LGB uses STT-locked ground target as designation if available
      let designated: [number, number, number] | null = null
      if (store.category === 'LGB' && groundTargets.length > 0) {
        // Use closest ground target inside forward 45° cone as auto-designation
        const ps = this.state.positionNED
        const fwd = quatRotateVec(this.state.attitudeQuat, [1, 0, 0])
        let best: import('./GroundTarget').GroundTarget | null = null
        let bestDist2 = Infinity
        for (const gt of groundTargets) {
          if (gt.state.destroyed) continue
          const dx = gt.state.positionNED[0] - ps[0]
          const dy = gt.state.positionNED[1] - ps[1]
          const dz = gt.state.positionNED[2] - ps[2]
          const d2 = dx*dx + dy*dy + dz*dz
          const d = Math.sqrt(d2)
          const dot = (dx*fwd[0] + dy*fwd[1] + dz*fwd[2]) / Math.max(d, 1)
          if (dot < 0.7071) continue   // ~45° cone
          if (d2 < bestDist2) { bestDist2 = d2; best = gt }
        }
        if (best) designated = [...best.state.positionNED] as [number, number, number]
      }
      this.bombs.drop(bombSpec, this.state.positionNED, this.state.velocityNED, this.state.attitudeQuat, hpBody, designated)
      store.remainingRounds = 0
      return
    }

    let targetId: string | null = null
    let tgtPos: [number,number,number] | undefined
    let tgtVel: [number,number,number] | undefined

    if (store.category === 'AGM_MISSILE') {
      // Find closest ground target inside a 30° forward cone, max 12 km
      const ps = this.state.positionNED
      const fwd = quatRotateVec(this.state.attitudeQuat, [1, 0, 0])
      let best: import('./GroundTarget').GroundTarget | null = null
      let bestDist2 = Infinity
      for (const gt of groundTargets) {
        if (gt.state.destroyed) continue
        const dx = gt.state.positionNED[0] - ps[0]
        const dy = gt.state.positionNED[1] - ps[1]
        const dz = gt.state.positionNED[2] - ps[2]
        const d2 = dx*dx + dy*dy + dz*dz
        if (d2 > 12000 * 12000) continue
        const d = Math.sqrt(d2)
        const dot = (dx*fwd[0] + dy*fwd[1] + dz*fwd[2]) / Math.max(d, 1)
        if (dot < 0.866) continue   // ~30° cone
        if (d2 < bestDist2) { bestDist2 = d2; best = gt }
      }
      if (!best) {
        this.weaponInhibitRemainSec = 1.6
        return
      }
      targetId = best.entityId
      tgtPos = [...best.state.positionNED] as [number,number,number]
      tgtVel = [...best.state.velocityNED] as [number,number,number]
    } else {
      const sttTargetId = this.radar.getSttTargetId()
      let target: Aircraft | null = null
      if (LAUNCHER_DATALINK_MISSILES.has(store.weaponId)) {
        // Radar missiles require a hard (STT) lock for midcourse support.
        target = enemies.find(e => e.entityId === sttTargetId) ?? null
      } else {
        const spec = getMissileSpec(store.weaponId)
        if (spec) target = this.seekerTarget(spec, enemies)
      }
      // Silently swallowing the trigger reads as a broken game, so flag it
      // for the HUD and audio to explain why nothing came off the rail.
      if (!target) {
        this.weaponInhibitRemainSec = 1.6
        return
      }
      targetId = target.entityId
      tgtPos = target.state.positionNED as [number,number,number]
      tgtVel = target.state.velocityNED as [number,number,number]
    }

    // Find the hardpoint definition to get the body-frame launch offset
    const hpDef = this.spec.hardpoints.find(h => h.id === store.hardpointId)
    const hpBody = hpDef?.posBodyM as [number,number,number] | undefined

    this.missiles.launch(store.weaponId, this.state, targetId, 'player', tgtPos, tgtVel, hpBody)
    store.remainingRounds = 0
    if (store.category === 'IR_MISSILE' || store.category === 'ARH_MISSILE') {
      this.onMissileLaunch?.(store.category)
    }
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
      if (store.remainingRounds <= 0) continue
      if (store.category === 'IR_MISSILE' || store.category === 'ARH_MISSILE') air.add(store.weaponId)
      else if (store.category === 'AGM_MISSILE' || store.category === 'BOMB' || store.category === 'LGB') ground.add(store.weaponId)
    }
    const gun = this.spec.gunSpec ? ['gun'] : []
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
    return this.state.loadedStores.find(s => s.weaponId === selectedWeaponId && s.remainingRounds > 0) ?? null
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
    console.log('EJECT EJECT EJECT')
  }

  reloadWeapons(): void {
    for (const store of this.state.loadedStores) store.remainingRounds = 1
    this.gun.refill()
    this.cmds.reloadCountermeasures()
  }

  /** Debug helper: append AGM-65 ×2 and Mk-82 ×4 to the loadout on A/G-capable hardpoints. */
  loadAirToGroundStores(): void {
    const agmSpec = getMissileSpec('agm65')
    const agmHps = this.spec.hardpoints.filter(h => h.compatibleTypes.includes('AGM_MISSILE'))
    let agmCount = 0
    for (const hp of agmHps) {
      if (agmCount >= 2 || !agmSpec) break
      if (this.state.loadedStores.some(s => s.hardpointId === hp.id && s.remainingRounds > 0)) continue
      this.state.loadedStores.push({
        hardpointId: hp.id,
        weaponId: 'agm65',
        category: 'AGM_MISSILE',
        massKg: agmSpec.massKg,
        dragPenalty: getStoreDragPenalty(agmSpec),
        remainingRounds: 1,
      })
      agmCount++
    }
    const bombHps = this.spec.hardpoints.filter(h => h.compatibleTypes.includes('BOMB'))
    let bombCount = 0
    for (const hp of bombHps) {
      if (bombCount >= 4) break
      if (this.state.loadedStores.some(s => s.hardpointId === hp.id && s.remainingRounds > 0)) continue
      this.state.loadedStores.push({
        hardpointId: hp.id,
        weaponId: 'mk82',
        category: 'BOMB',
        massKg: 227,
        dragPenalty: 0.0025,
        remainingRounds: 1,
      })
      bombCount++
    }
  }

  resetPosition(): void {
    const q = [1, 0, 0, 0] as [number,number,number,number]
    this.state.sv = [0, 0, -5000, 250, 0, 0, 1, 0, 0, 0, 0, 0, 0]
    this.state.positionNED = [0, 0, -5000]
    this.state.velocityNED = [250, 0, 0]
    this.state.attitudeQuat = q
    this.state.angularRateBody = [0, 0, 0]
    this.state.ejected = false
    this.state.fuelKg = this.spec.mass.fuelCapacityKg
    this.gloc.reset()
    this.state.gearCollapsed = false
    this.state.lastTouchdownSinkMS = null
    this.mesh.visible = true
  }

  /**
   * Put the pilot back in a fresh jet in the current session. Single-player
   * never calls this — death there still ends the sortie.
   */
  respawn(): void {
    this.resetPosition()
    this.damage = defaultDamageState()
    this.reloadWeapons()
    this.voluntaryEject = false
    this.weaponInhibitRemainSec = 0
    this.weaponsSafe = false
    this.resetFlightControlShaping()
    this.radar.unlockSTT()
    this.missiles.clear()
    this.bombs.clear()
    this.selectedWeaponId = null
    this.state.onGround = false
    this.state.gearDown = false
    this.state.speedBrake = false
    this.state.flaps = 0
    this.state.invincible = false
  }

  getRWRState(): RWRState { return this.rwr.state }
  getHMSState(): HMSState { return this.hms.state }

  dispose(): void {
    this.gun.dispose()
    this.missiles.dispose()
    this.bombs.dispose()
    super.dispose()
  }
}
