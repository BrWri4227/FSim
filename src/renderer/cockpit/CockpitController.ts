import { plan } from '../mission/Excursion'
import { preferences } from '../input/PilotPreferences'
import { PilotBody } from './PilotBody'
import { Canopy } from './Canopy'
import { CockpitLighting } from './CockpitLighting'
import type { TimeOfDayPreset } from '../scene/TimeOfDay'
import * as THREE from 'three'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import type { EntityManager } from '../entities/EntityManager'
import type { AircraftSpec } from '../types/aircraft'
import type { DataLinkContact } from '../types/radar'
import type { LoadedStore } from '../types/weapons'
import { hasTargetingPod } from '../data/weapons/groundStores'
import { createPlaceholderCockpit } from './PlaceholderCockpits'
import { GlassHUD } from './GlassHUD'
import type { HudTrackSlots } from '../ui/hudSlots'
import { MFDRenderer, DEFAULT_MFD_PAGES, PAGE_LABEL, nextPage, type MFDPage, type MFDEquipment } from './MFDRenderer'
import { maverickRounds } from './MFDPages/MaverickPage'
import type { MaverickSeeker } from '../weapons/MaverickSeeker'
import { FLIR_CODE_KEYS } from './MFDPages/FLIRPage'
import { RWRDisplay, RWR_COUNTS_MESH, RWR_SCOPE_MESH } from './RWRDisplay'
import type { PodImage } from '../scene/PodCamera'
import type { TargetingPod } from '../avionics/TargetingPod'
import { nedToThree, nedQuatToThree } from '../utils/MathUtils'
import { COCKPIT_VIEW_LAYER } from '../camera/CameraLayers'
import { F15CCockpit } from '../aircraftmodels/f15c/F15CCockpit'
import { F16CCockpit } from '../aircraftmodels/f16c/F16CCockpit'
import { HornetCockpit } from '../aircraftmodels/fa18/HornetCockpit'
import { F22ARaptorCockpit } from '../aircraftmodels/f22a-raptor/F22ARaptorCockpit'
import { F35ACockpit } from '../aircraftmodels/f35a/F35ACockpit'
import { MiG29ACockpit } from '../aircraftmodels/mig29a/MiG29ACockpit'
import { Su27Cockpit } from '../aircraftmodels/su27/Su27Cockpit'
import { Su35SCockpit } from '../aircraftmodels/su35s/Su35SCockpit'
import { Su57Cockpit } from '../aircraftmodels/su57/Su57Cockpit'
import { B738Cockpit } from '../aircraftmodels/b738/B738Cockpit'
import { A10CCockpit } from '../aircraftmodels/a10c/A10CCockpit'
import { DetailedCockpit } from '../aircraftmodels/core/DetailedCockpit'
import { mToFt } from '../utils/Units'
import { prepareCockpitForSim, type AnimatedCockpit } from '../aircraftmodels/core/CockpitSimAdapter'

/** Roster id → detailed animated cockpit factory. Ids not listed fall back to the placeholder. */
const DETAILED_COCKPIT_FACTORIES: Record<string, () => AnimatedCockpit> = {
  fa18c: () => prepareCockpitForSim('fa18c', new HornetCockpit()),
  fa18e: () => prepareCockpitForSim('fa18e', new HornetCockpit('E')),
  f15c: () => prepareCockpitForSim('f15c', new F15CCockpit()),
  f16c: () => prepareCockpitForSim('f16c', new F16CCockpit()),
  f22: () => prepareCockpitForSim('f22', new F22ARaptorCockpit()),
  f35a: () => prepareCockpitForSim('f35a', new F35ACockpit()),
  mig29: () => prepareCockpitForSim('mig29', new MiG29ACockpit()),
  su27: () => prepareCockpitForSim('su27', new Su27Cockpit()),
  su35: () => prepareCockpitForSim('su35', new Su35SCockpit()),
  su57: () => prepareCockpitForSim('su57', new Su57Cockpit()),
  a10c: () => prepareCockpitForSim('a10c', new A10CCockpit()),
  b738: () => prepareCockpitForSim('b738', new B738Cockpit()),
}

/**
 * How an aircraft's two MFDs share pages. Aircraft not listed here keep the
 * original behaviour: the whole fleet page list, RADAR left and EW right, each
 * face cycling on its own (so both can show the same page).
 */
interface MFDPolicy {
  pages: readonly MFDPage[]
  left: MFDPage
  right: MFDPage
  /** Cycling passes over the page open on the other face, and a face cannot be set to it. */
  exclusive: boolean
  /** Page tabs along the top edge, lined up with the top bezel keys. */
  tabs: boolean
  /** Flare and chaff counts on the stores page, amber when a supply is empty. */
  countermeasureCounts?: boolean
  /** Availability of the equipment behind the FLIR and Maverick pages. Absent: every page is available. */
  equipment?: (spec: AircraftSpec, stores: readonly LoadedStore[]) => MFDEquipment
}

const DEFAULT_MFD_POLICY: MFDPolicy = { pages: DEFAULT_MFD_PAGES, left: 'RADAR', right: 'EW', exclusive: false, tabs: false }

const MFD_POLICIES: Record<string, MFDPolicy> = {
  // No onboard radar, so no RADAR page. Stores and status on the left, RWR on the
  // right, in every scenario. The two faces never show the same page.
  a10c: {
    pages: ['STORES', 'EW', 'FLIR', 'MAVERICK', 'DATALINK'],
    left: 'STORES',
    right: 'EW',
    exclusive: true,
    tabs: true,
    countermeasureCounts: true,
    equipment: (spec, stores) => ({ pod: hasTargetingPod(spec, stores), maverick: maverickRounds(stores) > 0 }),
  },
}

export type MFDSide = 'left' | 'right'

/** What a bezel click did: which face and key, and whether the page changed. */
export interface BezelPress {
  mfd: MFDSide
  key: string
  changed: boolean
}

/** Ids with a detailed animated cockpit; exists for rosterCompleteness.test.ts. */
export function detailedCockpitIds(): readonly string[] {
  return Object.keys(DETAILED_COCKPIT_FACTORIES)
}

/**
 * Wires in-cockpit 3D visuals: interior shell, glass HUD combiner, and MFD pages.
 * Cockpit is scene-rooted and synced to the player each frame so it stays visible
 * when the external aircraft mesh is hidden in first-person view.
 */
export class CockpitController {
  private readonly pilot?: PilotBody
  private readonly canopy: Canopy
  private cockpitGroup: THREE.Group
  /** Set when a bespoke animated interior is used (stick + throttle driven each frame). */
  private detailedCockpit: AnimatedCockpit | null = null
  private glassHUD: GlassHUD
  /** Null when the cockpit layout exposes no bindable MFD face (guarded everywhere). */
  private mfdLeft: MFDRenderer | null = null
  private mfdRight: MFDRenderer | null = null
  private maverickPreviousPage: MFDPage | null = null
  private mfdFaces: Partial<Record<MFDSide, THREE.Mesh>> = {}
  /** The pod whose picture the FLIR pages show, for the Help key. */
  private pod: TargetingPod | null = null
  /** The always-on RWR scope and counts; null when the cockpit has no such faces. */
  private rwrDisplay: RWRDisplay | null = null
  private readonly mfdPolicy: MFDPolicy
  private readonly spec: AircraftSpec
  /** Click pads over the bezel keys; empty for layouts without them. */
  private bezelPads: THREE.Object3D[] = []
  private scene: THREE.Scene
  private _pilotEyeBody: [number, number, number]
  private _eyeOffset = new THREE.Vector3()
  private visible = true
  /**
   * Interior flood lighting. Lives directly in the scene (not under the
   * cockpit group) and is dimmed to zero rather than hidden in the external
   * view: toggling a light's visibility changes the scene's light count and
   * forces every material to recompile, which hitches the Tab key.
   */
  private floodRig = new THREE.Group()
  private floodLights: { light: THREE.PointLight; intensity: number }[] = []
  private readonly lighting: CockpitLighting

  constructor(scene: THREE.Scene, spec: AircraftSpec, timeOfDay: TimeOfDayPreset = 'DAY') {
    this.scene = scene
    this.spec = spec
    this.mfdPolicy = MFD_POLICIES[spec.id] ?? DEFAULT_MFD_POLICY
    this._pilotEyeBody = spec.pilotEyePointM
    const factory = DETAILED_COCKPIT_FACTORIES[spec.id]
    if (factory) {
      this.detailedCockpit = factory()
      this.cockpitGroup = this.detailedCockpit
    } else {
      this.cockpitGroup = createPlaceholderCockpit(spec.id)
    }
    this.cockpitGroup.name = 'cockpit_controller'

    const root = this.cockpitGroup.getObjectByName('cockpit_root')
    if (root) this.pilot = new PilotBody(root)
    this.canopy = new Canopy(this.cockpitGroup)
    this.glassHUD = new GlassHUD()
    this.cockpitGroup.add(this.glassHUD.mesh)

    // MFD faces vary by cockpit layout — only bind a renderer when the mesh exists.
    const lMfd = this.cockpitGroup.getObjectByName('mfd_left') as THREE.Mesh | undefined
    const rMfd = this.cockpitGroup.getObjectByName('mfd_right') as THREE.Mesh | undefined
    const policy = this.mfdPolicy
    const faceOptions = { pages: policy.pages, tabs: policy.tabs, countermeasureCounts: policy.countermeasureCounts }
    if (lMfd) this.mfdLeft = new MFDRenderer(policy.left, lMfd, faceOptions)
    if (rMfd) this.mfdRight = new MFDRenderer(policy.right, rMfd, faceOptions)
    this.mfdFaces = { left: lMfd, right: rMfd }
    this.cockpitGroup.traverse(obj => { if (obj.userData.osb) this.bezelPads.push(obj) })
    // The dedicated RWR is bound by name and is not an MFD page: it never changes with them.
    const rwrScope = this.cockpitGroup.getObjectByName(RWR_SCOPE_MESH) as THREE.Mesh | undefined
    const rwrCounts = this.cockpitGroup.getObjectByName(RWR_COUNTS_MESH) as THREE.Mesh | undefined
    if (rwrScope && rwrCounts) this.rwrDisplay = new RWRDisplay(rwrScope, rwrCounts)

    // Pin the whole interior to the cockpit-view layer so it always renders in
    // first person, and keep it out of frustum culling near the eye.
    this.cockpitGroup.traverse(obj => {
      obj.layers.set(COCKPIT_VIEW_LAYER)
      obj.frustumCulled = false
      if (obj instanceof THREE.Mesh) obj.renderOrder = 20
    })

    scene.add(this.cockpitGroup)
    this.lighting = new CockpitLighting(this.cockpitGroup, spec.id, timeOfDay)
    this.buildFloodLights()
    scene.add(this.floodRig)
  }

  /**
   * Short-range lamps, positioned relative to the pilot's eye (the cockpit
   * group's origin): a warm overhead flood above the head for the consoles and
   * seat, and a pair of cool instrument floods low and outboard for the panel.
   * Their range is clamped to the cockpit so they never light the world.
   * After dark they take on the jet's own lamp colour and dim to `night`.
   */
  private buildFloodLights(): void {
    const { level, lamps } = this.lighting
    const nightColor = new THREE.Color(lamps.flood)
    const add = (color: number, day: number, night: number, distance: number, pos: [number, number, number]) => {
      const light = new THREE.PointLight(color, 0, distance, 2)
      light.color.lerp(nightColor, level)
      const intensity = THREE.MathUtils.lerp(day, night, level)
      light.position.set(...pos)
      light.castShadow = false
      this.floodRig.add(light)
      this.floodLights.push({ light, intensity })
    }
    // Overhead, just above the head: far enough from the headrest that the
    // seat doesn't bloom white when looking aft.
    add(0xffe6c8, 4.5, 1.2, 2.6, [0, 0.5, 0.05])
    // Instrument floods sit low and off-centre so the panel is lit
    // at a glancing angle; a lamp near the line of sight puts a specular
    // hotspot on every glossy face that points back at the eye.
    add(0xd6e8ff, 1.3, 0.4, 1.4, [-0.3, -0.18, -0.6])
    add(0xd6e8ff, 1.3, 0.4, 1.4, [0.3, -0.18, -0.6])
    this.floodRig.name = 'cockpit_flood_lights'
  }

  setCinematic(hidden: boolean): void { this.glassHUD.mesh.visible = !hidden }

  /** Hands the session's shared track slots (ui/hudSlots) to the GlassHUD. */
  setHudTrackSlots(slots: HudTrackSlots): void { this.glassHUD.setTrackSlots(slots) }

  private setFloodLit(lit: boolean): void {
    for (const { light, intensity } of this.floodLights) light.intensity = lit ? intensity * plan.lighting / 100 : 0
  }

  /** Hand the targeting-pod camera frame to both MFDs' FLIR pages. */
  setFlirImage(image: PodImage | null): void {
    this.mfdLeft?.setFlirImage(image)
    this.mfdRight?.setFlirImage(image)
  }

  setMaverickImage(image: PodImage | null): void {
    this.mfdLeft?.setMaverickImage(image)
    this.mfdRight?.setMaverickImage(image)
  }

  /**
   * A selected Maverick borrows the left display. While the pilot is flying the
   * pod that display shows the pod picture instead, unless the right one already
   * does: without it there is nothing to aim the pod by.
   */
  private syncMaverickPage(seeker: MaverickSeeker | null, podControl: boolean): void {
    const left = this.mfdLeft
    if (!left?.pageList.includes('MAVERICK')) return
    if (seeker) {
      if (!this.maverickPreviousPage) this.maverickPreviousPage = left.page
      if (this.mfdRight?.page === 'MAVERICK') {
        const safePage = this.mfdRight.pageList.find(page => page === 'EW' && page !== this.maverickPreviousPage)
          ?? this.mfdRight.pageList.find(page => page !== 'MAVERICK' && page !== this.maverickPreviousPage)
        if (safePage) this.mfdRight.setPage(safePage)
      }
      left.setPage(podControl && this.mfdRight?.page !== 'FLIR' ? 'FLIR' : 'MAVERICK')
    } else if (this.maverickPreviousPage) {
      left.setPage(this.maverickPreviousPage)
      this.maverickPreviousPage = null
    }
  }

  /** F1 / the left face's NEXT key. */
  cycleLeftMFD(): void { this.cycleMFD('left', 1) }
  /** F2 / the right face's NEXT key. */
  cycleRightMFD(): void { this.cycleMFD('right', 1) }

  /** The page on each face, or null where the layout has no such face. */
  getMFDPages(): { left: MFDPage | null; right: MFDPage | null } {
    return { left: this.mfdLeft?.page ?? null, right: this.mfdRight?.page ?? null }
  }

  /** The one-line notice on a face right now (a skipped page, for one), or null. */
  getMFDNotice(side: MFDSide): string | null { return this.face(side)?.notice ?? null }

  private face(side: MFDSide): MFDRenderer | null { return side === 'left' ? this.mfdLeft : this.mfdRight }

  /** Page open on the face that is not `side`, only where the policy keeps the two apart. */
  private oppositePage(side: MFDSide): MFDPage | null {
    return this.mfdPolicy.exclusive ? this.face(side === 'left' ? 'right' : 'left')?.page ?? null : null
  }

  /**
   * Step one face to the next (or previous) page. Where the faces are
   * exclusive the page open on the other face is passed over, with a notice on
   * the cycling face when that happened; the cycle wraps at either end.
   */
  private cycleMFD(side: MFDSide, step: 1 | -1): void {
    const face = this.face(side)
    if (!face) return
    if (side === 'left' && this.maverickPreviousPage) return
    const opposite = this.oppositePage(side)
    if (opposite && nextPage(face.pageList, face.page, step, null) === opposite) {
      face.flash(`${PAGE_LABEL[opposite]} OPEN ON ${side === 'left' ? 'R' : 'L'} MFD`)
    }
    const pages = side === 'right' && this.maverickPreviousPage
      ? face.pageList.filter(page => page !== this.maverickPreviousPage)
      : face.pageList
    face.setPage(nextPage(pages, face.page, step, opposite))
  }

  /** Go straight to a page. Refused (with a notice) when the other face has it open. */
  private selectMFDPage(side: MFDSide, page: MFDPage): boolean {
    const face = this.face(side)
    if (!face || !face.pageList.includes(page)) return false
    if (side === 'left' && this.maverickPreviousPage) return false
    if (side === 'right' && page === this.maverickPreviousPage) return false
    if (page === this.oppositePage(side)) {
      face.flash(`${PAGE_LABEL[page]} OPEN ON ${side === 'left' ? 'R' : 'L'} MFD`)
      return false
    }
    return face.setPage(page)
  }

  /**
   * A click on the cockpit: if the ray passes through a bezel key, press it.
   * Top keys select that tab's page, the bottom-left key steps back and the
   * bottom-right key steps forward (the same path as F1 / F2). Returns what was
   * pressed, or null when the ray hit no key or the cockpit is not showing.
   */
  pickBezel(raycaster: THREE.Raycaster): BezelPress | null {
    if (!this.cockpitGroup.visible || this.bezelPads.length === 0) return null
    this.cockpitGroup.updateMatrixWorld(true)
    const hit = raycaster.intersectObjects(this.bezelPads, false)[0]
    if (!hit) return null
    const { mfd, osb } = hit.object.userData as { mfd: MFDSide; osb: string }
    return { mfd, key: osb, changed: this.pressBezelKey(mfd, osb) }
  }

  /** True when either face is showing the pod picture. */
  showsPodPage(): boolean {
    return Boolean(this.pod) && (this.mfdLeft?.page === 'FLIR' || this.mfdRight?.page === 'FLIR')
  }

  /** Whether either display is on the Maverick page. */
  showsMaverickPage(): boolean {
    return this.mfdLeft?.page === 'MAVERICK' || this.mfdRight?.page === 'MAVERICK'
  }

  /** True when the ray meets a face that is showing the pod picture. */
  pickPodImage(raycaster: THREE.Raycaster): boolean {
    if (!this.cockpitGroup.visible || !this.pod) return false
    this.cockpitGroup.updateMatrixWorld(true)
    return (['left', 'right'] as const).some(side => {
      const mesh = this.mfdFaces[side]
      return mesh !== undefined && this.face(side)?.page === 'FLIR' && raycaster.intersectObject(mesh, false).length > 0
    })
  }

  /** Press key `osb` (T1..T5, B1..B5, L1..L5, R1..R5) on a face. */
  pressBezelKey(side: MFDSide, osb: string): boolean {
    const face = this.face(side)
    if (!face) return false
    const before = face.page
    const n = Number(osb.slice(1))
    if (osb[0] === 'T') {
      const page = face.pageList[n - 1]
      if (page) this.selectMFDPage(side, page)
    } else if (osb === 'B1') this.cycleMFD(side, -1)
    else if (osb === 'B5') this.cycleMFD(side, 1)
    else if (osb === 'R1' && face.page === 'FLIR') this.pod?.toggleHelp()
    else if (face.page === 'FLIR' && FLIR_CODE_KEYS[osb]) this.pod?.stepCodeDigit(FLIR_CODE_KEYS[osb].digit)
    return face.page !== before
  }

  setVisible(v: boolean): void {
    this.visible = v
    this.cockpitGroup.visible = v
  }

  private syncTransform(player: PlayerAircraft): void {
    const pos = nedToThree(player.state.positionNED)
    const aircraftQuat = nedQuatToThree(player.state.attitudeQuat)
    const [ex, ey, ez] = this._pilotEyeBody
    // Eye offset is in NED body frame — same transform as CockpitCamera (no mesh bias).
    this._eyeOffset.set(ey, -ez, -ex).applyQuaternion(aircraftQuat)
    this.cockpitGroup.position.copy(pos).add(this._eyeOffset)
    // Same orientation as CockpitCamera — forward is local −Z, no placeholder mesh bias.
    this.cockpitGroup.quaternion.copy(aircraftQuat)
  }

  update(
    player: PlayerAircraft,
    entityManager: EntityManager,
    dataLink: DataLinkContact[] = [],
    cockpitViewActive = true,
    seconds = 0,
    sun?: THREE.Vector3,
    intensity = 0,
    maverick = player.getMaverickSeeker(),
  ): void {
    this.pod = player.spec.id === 'a10c' && !hasTargetingPod(player.spec, player.state.loadedStores) ? null : player.targetingPod
    this.syncMaverickPage(maverick, this.pod?.state.controlMode ?? false)
    this.cockpitGroup.visible = this.visible && cockpitViewActive
    this.setFloodLit(this.cockpitGroup.visible)
    if (!this.cockpitGroup.visible) return
    this.lighting.setBrightness(plan.lighting)

    this.syncTransform(player)
    this.floodRig.position.copy(this.cockpitGroup.position)
    this.floodRig.quaternion.copy(this.cockpitGroup.quaternion)

    const state = player.state

    // Animate the 3D stick + throttle + rudder pedals from the pilot's smoothed
    // control axes (yaw includes any auto-rudder / FCS contribution).
    if (this.detailedCockpit) {
      const axes = player.controlAxes
      this.detailedCockpit.setControls(axes.pitch, axes.roll, state.throttle, axes.yaw)
    }

    if (this.cockpitGroup instanceof DetailedCockpit || this.cockpitGroup instanceof B738Cockpit) {
      this.updateInstruments(this.cockpitGroup, player)
    }

    const time = preferences.reducedMotion ? 0 : seconds
    this.pilot?.update(time, preferences.pilotBody)
    if (sun) this.canopy.update(preferences.canopy, sun, intensity, time, state.altitudeM, state.iasKts)
    this.glassHUD.update(player, entityManager)

    const gunRounds = player.gun.getRoundsRemaining()
    const selectedWeapon = player.getSelectedWeaponName()

    const cmdsStatus = { program: player.cmdsProgrammer.program.name, mode: player.cmdsProgrammer.mode }
    // Equipment is read every frame so a Maverick fired off the rail empties its page at once.
    const equipment = this.mfdPolicy.equipment?.(this.spec, state.loadedStores) ?? null
    // One clock for every RWR picture this frame, so the MFD page and the dedicated scope flash and strobe together.
    const rwrTime = performance.now() / 1000
    this.rwrDisplay?.update(player.rwr.state, player.cmds.flareCount, player.cmds.chaffCount, rwrTime)
    this.mfdLeft?.setOpposite(this.oppositePage('left'))
    this.mfdRight?.setOpposite(this.oppositePage('right'))
    this.mfdLeft?.update(
      state, player.radar.state, player.rwr.state,
      state.loadedStores, gunRounds, selectedWeapon,
      player.cmds.flareCount, player.cmds.chaffCount,
      dataLink, player.targetingPod.state, entityManager.getGroundTargets(),
      entityManager.getHostiles(),
      cmdsStatus, equipment, rwrTime, maverick,
    )
    this.mfdRight?.update(
      state, player.radar.state, player.rwr.state,
      state.loadedStores, gunRounds, selectedWeapon,
      player.cmds.flareCount, player.cmds.chaffCount,
      dataLink, player.targetingPod.state, entityManager.getGroundTargets(),
      entityManager.getHostiles(),
      cmdsStatus, equipment, rwrTime, maverick,
    )
  }

  /** Drive the cockpit's own dials and secondary screens. */
  private updateInstruments(cockpit: DetailedCockpit | B738Cockpit, player: PlayerAircraft): void {
    if (cockpit instanceof B738Cockpit) cockpit.updateModePanel(player.autopilot)
    const s = player.state
    const { idleThrustN, maxThrustDryN } = player.spec.engine
    const thrustN = player.getEngineThrustN()
    // The sim models thrust, not shaft speed: idle sits near 65 %, full dry thrust at 100 %.
    const running = player.enginesStarted && s.fuelKg > 0
    const spool = Math.max(0, (thrustN - idleThrustN) / Math.max(1, maxThrustDryN - idleThrustN))
    cockpit.updateInstruments({
      iasKts: s.iasKts, mach: s.mach, altitudeFt: mToFt(s.altitudeM), vviFpm: s.vviMps * 196.85,
      g: s.gCurrent, alphaDeg: s.alphaDeg,
      headingDeg: s.headingDeg, pitchDeg: s.pitchDeg, rollDeg: s.rollDeg,
      rpmPct: running ? 65 + 35 * Math.min(1, Math.sqrt(spool)) : 0,
      afterburner: running && spool > 1.02,
      fuelKg: s.fuelKg, fuelCapacityKg: player.spec.mass.fuelCapacityKg,
      gearPosition: s.gearPosition, flaps: s.flaps, speedBrake: s.speedBrake,
      weapon: player.getSelectedWeaponName(), gunRounds: player.gun.getRoundsRemaining(),
      flares: player.cmds.flareCount, chaff: player.cmds.chaffCount,
    })
  }

  dispose(): void {
    this.pilot?.dispose()
    this.canopy.dispose()
    this.lighting.dispose()
    this.glassHUD.dispose()
    this.mfdLeft?.dispose()
    this.mfdRight?.dispose()
    this.rwrDisplay?.dispose()
    this.scene.remove(this.cockpitGroup)
    this.cockpitGroup.traverse(obj => {
      if (!(obj instanceof THREE.Mesh)) return
      obj.geometry.dispose()
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if ('map' in mat) (mat.map as THREE.Texture | null)?.dispose()
        mat.dispose()
      }
    })
    this.scene.remove(this.floodRig)
    for (const { light } of this.floodLights) light.dispose()
  }
}
