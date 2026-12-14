import * as THREE from 'three'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import type { EntityManager } from '../entities/EntityManager'
import type { Aircraft } from '../entities/Aircraft'
import { NetworkAircraft } from '../entities/NetworkAircraft'
import { HMS_CONE_DEG } from '../avionics/HMS'
import { boresightAngles } from './HUDElements/angleProject'
import { computeRelativeKinematics } from './HUDElements/TargetGeometry'
import { selectedAAMissileSpec } from './HUDElements/TargetingComputer'
import { mToFt } from '../utils/Units'
import type { Vec3 } from '../types/common'
import { loadSettings, saveSettings } from '../persistence'

/**
 * Helmet-mounted display (JHMCS / HMDS style) for the first-person view.
 *
 * The camera *is* the pilot's head, so anything drawn at a fixed screen spot is
 * helmet-fixed and anything projected through the camera is world-conformal.
 *
 * Like the real thing, the HMD blanks wherever the glass HUD already covers:
 * the helmet-fixed data block disappears while the pilot looks through the
 * combiner, and conformal cues are skipped for points inside the combiner's
 * field of view so the two displays never draw the same symbol twice.
 */

const HMD_GREEN = '#3dff7a'
const HMD_DIM = 'rgba(61, 255, 122, 0.55)'
const HMD_AMBER = '#ffb000'
const HMD_RED = '#ff3030'
const HMD_FRIENDLY = '#4d9dff'
const HMD_MISSILE = '#ff6aa8'

/** Angular half-extent of the glass HUD combiner (matches GlassHUD). */
const GLASS_FOV_H_DEG = 13
const GLASS_FOV_V_DEG = 9
/** Head look inside this box counts as "looking through the HUD". */
const HUD_BLANK_AZ_DEG = 9
const HUD_BLANK_EL_DEG = 6
/** Contacts further than this get no helmet box. */
const MAX_CONTACT_RANGE_M = 60_000

export interface HelmetDisplayFrame {
  ctx: CanvasRenderingContext2D
  camera: THREE.PerspectiveCamera
  W: number
  H: number
  player: PlayerAircraft
  entityManager: EntityManager
  /** Our network id, so missiles aimed at us are found in multiplayer. */
  localNetworkId: string | null
}

export class HelmetDisplay {
  /** Restored from settings so the choice survives missions and restarts. */
  enabled = loadSettings().hmdEnabled

  private readonly tmpVec = new THREE.Vector3()
  private readonly tmpQuat = new THREE.Quaternion()

  toggle(): void {
    this.enabled = !this.enabled
    saveSettings({ hmdEnabled: this.enabled })
  }

  draw(f: HelmetDisplayFrame): void {
    if (!this.enabled) return
    const { ctx, player } = f
    const hms = player.hms.state
    const throughHud =
      Math.abs(hms.cursorAzDeg) < HUD_BLANK_AZ_DEG && Math.abs(hms.cursorElDeg) < HUD_BLANK_EL_DEG

    ctx.save()
    ctx.lineWidth = 1.5
    ctx.textBaseline = 'alphabetic'
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)'
    ctx.shadowBlur = 2

    this.drawContacts(f)
    this.drawInboundMissiles(f)
    this.drawLockedTarget(f)
    this.drawTGPMarker(f)

    if (!throughHud) {
      this.drawAimingCross(f)
      this.drawDataBlock(f)
    }

    ctx.restore()
  }

  // ── Helmet-fixed symbology ────────────────────────────────────────────────

  /** Aiming cross plus, with an air-to-air missile up, the helmet capture ring. */
  private drawAimingCross(f: HelmetDisplayFrame): void {
    const { ctx, W, H, player, camera } = f
    const cx = W / 2, cy = H / 2
    ctx.strokeStyle = HMD_GREEN
    ctx.beginPath()
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      ctx.moveTo(cx + dx * 4, cy + dy * 4)
      ctx.lineTo(cx + dx * 14, cy + dy * 14)
    }
    ctx.stroke()

    const missile = selectedAAMissileSpec(player.state.loadedStores, player.getSelectedWeaponName())
    const hasLock = player.radar.getSttTargetId() !== null || player.hms.state.locked
    if (missile && !hasLock) {
      // The HMS takes the bandit nearest the line of sight inside this cone.
      ctx.save()
      ctx.strokeStyle = HMD_DIM
      ctx.setLineDash([6, 6])
      ctx.beginPath()
      ctx.arc(cx, cy, this.angleToPx(camera, H, HMS_CONE_DEG), 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
  }

  /**
   * Compact flight data under the aiming cross, plus where the head is
   * pointing relative to the nose — the number a pilot calls out on a visual.
   */
  private drawDataBlock(f: HelmetDisplayFrame): void {
    const { ctx, W, H, player } = f
    const s = player.state
    const hms = player.hms.state
    const cx = W / 2, cy = H / 2
    const dx = Math.round(THREE.MathUtils.clamp(W * 0.11, 110, 220))
    const y = Math.round(cy + THREE.MathUtils.clamp(H * 0.13, 70, 150))

    ctx.font = 'bold 15px monospace'
    ctx.fillStyle = HMD_GREEN
    ctx.strokeStyle = HMD_GREEN

    // Airspeed (left) and altitude (right), boxed like the HUD's.
    const ias = Math.round(s.iasKts).toString()
    const alt = Math.round(mToFt(s.altitudeM)).toString()
    this.boxedValue(ctx, cx - dx, y, ias, 'right')
    this.boxedValue(ctx, cx + dx, y, alt, 'left')

    ctx.font = '12px monospace'
    ctx.textAlign = 'right'
    ctx.fillText(`M ${s.mach.toFixed(2)}`, cx - dx, y + 20)
    ctx.fillText(`${s.gCurrent.toFixed(1)}G`, cx - dx, y + 35)
    ctx.textAlign = 'left'
    const vvi = Math.round(s.vviMps * 196.85)
    ctx.fillText(`${vvi >= 0 ? '+' : ''}${vvi}`, cx + dx, y + 20)
    if (s.alphaDeg > 20) {
      ctx.fillStyle = HMD_AMBER
      ctx.fillText(`AOA ${s.alphaDeg.toFixed(0)}`, cx + dx, y + 35)
      ctx.fillStyle = HMD_GREEN
    }

    // Heading on top, line of sight relative to the nose underneath it.
    ctx.textAlign = 'center'
    ctx.font = 'bold 14px monospace'
    const hdg = Math.round(((s.headingDeg % 360) + 360) % 360).toString().padStart(3, '0')
    ctx.fillText(hdg, cx, y - 2)
    ctx.font = '11px monospace'
    ctx.fillStyle = HMD_DIM
    const az = Math.round(hms.cursorAzDeg)
    const el = Math.round(hms.cursorElDeg)
    const azTxt = `${az >= 0 ? 'R' : 'L'}${Math.abs(az).toString().padStart(3, '0')}`
    const elTxt = `${el >= 0 ? 'U' : 'D'}${Math.abs(el).toString().padStart(2, '0')}`
    ctx.fillText(`${azTxt} ${elTxt}`, cx, y + 14)

    // Selected weapon.
    ctx.fillStyle = HMD_GREEN
    ctx.font = '12px monospace'
    ctx.fillText(this.weaponLabel(player), cx, y + 36)
  }

  private boxedValue(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    align: 'left' | 'right',
  ): void {
    const w = Math.ceil(ctx.measureText(text).width) + 10
    const bx = align === 'right' ? x - w : x
    ctx.strokeRect(bx, y - 15, w, 20)
    ctx.textAlign = 'center'
    ctx.fillText(text, bx + w / 2, y)
  }

  private weaponLabel(player: PlayerAircraft): string {
    const sel = player.getSelectedWeaponName()
    const lower = sel.toLowerCase()
    if (lower === 'gun' || lower === 'm61a1' || lower === 'gsh301') {
      return `GUN ${player.gun.getRoundsRemaining()}`
    }
    const rounds = player.state.loadedStores
      .filter(st => st.weaponId === lower)
      .reduce((n, st) => n + st.remainingRounds, 0)
    return `${sel.toUpperCase()} ${rounds}`
  }

  // ── World-conformal symbology ─────────────────────────────────────────────

  /** Boxes on hostiles, circles on friendlies, both blanked inside the HUD glass. */
  private drawContacts(f: HelmetDisplayFrame): void {
    const { ctx, player, entityManager } = f
    const lockedId = player.radar.getSttTargetId() ?? player.hms.state.lockedEntityId
    ctx.font = '10px monospace'
    ctx.textAlign = 'left'

    for (const enemy of entityManager.getHostiles()) {
      if (enemy.entityId === lockedId) continue // drawn by drawLockedTarget
      const p = this.projectContact(f, enemy)
      if (!p) continue
      const r = THREE.MathUtils.clamp(10 - p.rangeM / 8000, 5, 10)
      ctx.strokeStyle = HMD_AMBER
      ctx.fillStyle = HMD_AMBER
      ctx.strokeRect(p.x - r, p.y - r, r * 2, r * 2)
      ctx.fillText(`${(p.rangeM / 1852).toFixed(1)}`, p.x + r + 3, p.y - r + 2)
      if (enemy instanceof NetworkAircraft) ctx.fillText(enemy.displayName, p.x + r + 3, p.y + r + 6)
    }

    for (const friend of entityManager.getFriendlies()) {
      const p = this.projectContact(f, friend)
      if (!p) continue
      const r = THREE.MathUtils.clamp(9 - p.rangeM / 8000, 4, 9)
      ctx.strokeStyle = HMD_FRIENDLY
      ctx.fillStyle = HMD_FRIENDLY
      ctx.beginPath()
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
      ctx.stroke()
      if (friend instanceof NetworkAircraft) ctx.fillText(friend.displayName, p.x + r + 3, p.y - r + 2)
    }
  }

  /** Missiles aimed at us are never blanked: they matter more than clutter. */
  private drawInboundMissiles(f: HelmetDisplayFrame): void {
    const { ctx, entityManager, localNetworkId } = f
    const ids = localNetworkId ? ['player', localNetworkId] : ['player']
    ctx.strokeStyle = HMD_MISSILE
    ctx.fillStyle = HMD_MISSILE
    ctx.font = 'bold 10px monospace'
    ctx.textAlign = 'center'
    for (const m of entityManager.getInboundMissiles(ids)) {
      const p = this.projectToScreen(f, m.positionNED)
      if (!p) continue
      const r = 9
      ctx.beginPath()
      ctx.moveTo(p.x, p.y - r)
      ctx.lineTo(p.x + r, p.y)
      ctx.lineTo(p.x, p.y + r)
      ctx.lineTo(p.x - r, p.y)
      ctx.closePath()
      ctx.stroke()
      ctx.fillText('MSL', p.x, p.y - r - 3)
    }
  }

  /**
   * Target designator for the radar (STT) or helmet lock. On screen it is a
   * box with range and closure; off screen it becomes an arrow from the aiming
   * cross with the angle to turn the head, so the pilot can find it again.
   */
  /**
   * Targeting-pod line of sight when it falls outside the glass HUD (looking
   * down through the canopy at a ground target, say). Inside the glass the
   * HUD draws it.
   */
  private drawTGPMarker(f: HelmetDisplayFrame): void {
    const { ctx, player, entityManager, W, H } = f
    const s = player.state
    const look = player.targetingPod.lookPointNED(s.positionNED, s.attitudeQuat, entityManager.getGroundTargets())
    if (!look || this.insideGlass(f, look)) return
    const p = this.projectToScreen(f, look)
    const margin = 24
    if (!p || p.x < margin || p.x > W - margin || p.y < margin || p.y > H - margin) return
    const locked = player.targetingPod.state.lockedEntityId !== null
    const r = 9
    ctx.strokeStyle = HMD_GREEN
    ctx.fillStyle = HMD_GREEN
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x + r, p.y); ctx.lineTo(p.x, p.y + r); ctx.lineTo(p.x - r, p.y); ctx.closePath()
    ctx.stroke()
    if (locked) {
      ctx.beginPath()
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.font = 'bold 10px monospace'
    ctx.textAlign = 'center'
    ctx.fillText('TGP', p.x, p.y + r + 11)
    ctx.textAlign = 'left'
  }

  private drawLockedTarget(f: HelmetDisplayFrame): void {
    const { ctx, player, entityManager, W, H } = f
    const sttId = player.radar.getSttTargetId()
    const id = sttId ?? player.hms.state.lockedEntityId
    if (!id) return
    const target = entityManager.getHostiles().find(e => e.entityId === id)
    if (!target) return
    const color = sttId ? HMD_RED : HMD_GREEN
    const label = sttId ? 'STT' : 'HMS'
    const s = player.state
    const k = computeRelativeKinematics(s.positionNED, s.velocityNED, target.state.positionNED, target.state.velocityNED)

    const p = this.projectToScreen(f, target.state.positionNED)
    const margin = 24
    const onScreen = p && p.x > margin && p.x < W - margin && p.y > margin && p.y < H - margin

    ctx.strokeStyle = color
    ctx.fillStyle = color

    if (onScreen && p) {
      if (this.insideGlass(f, target.state.positionNED)) return // the glass HUD owns it
      const r = 14
      ctx.lineWidth = 2
      ctx.strokeRect(p.x - r, p.y - r, r * 2, r * 2)
      ctx.lineWidth = 1.5
      ctx.font = 'bold 10px monospace'
      ctx.textAlign = 'center'
      ctx.fillText(label, p.x, p.y - r - 4)
      ctx.font = '10px monospace'
      ctx.textAlign = 'left'
      ctx.fillText(`${(k.rangeM / 1852).toFixed(1)}NM`, p.x + r + 4, p.y - 2)
      ctx.fillText(`${Math.round(k.closureMps * 1.94384)}Vc`, p.x + r + 4, p.y + 10)
      return
    }

    // Off-screen locator: an arrow from the aiming cross toward the target.
    const dir = this.cameraSpaceDir(f, target.state.positionNED)
    const offDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(-dir.z, -1, 1)))
    const ang = Math.atan2(-dir.y, dir.x)
    const cx = W / 2, cy = H / 2
    const len = Math.min(W, H) * 0.12
    const tipX = cx + Math.cos(ang) * len
    const tipY = cy + Math.sin(ang) * len
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(ang) * 22, cy + Math.sin(ang) * 22)
    ctx.lineTo(tipX, tipY)
    ctx.moveTo(tipX, tipY)
    ctx.lineTo(tipX - Math.cos(ang - 0.45) * 12, tipY - Math.sin(ang - 0.45) * 12)
    ctx.moveTo(tipX, tipY)
    ctx.lineTo(tipX - Math.cos(ang + 0.45) * 12, tipY - Math.sin(ang + 0.45) * 12)
    ctx.stroke()
    ctx.lineWidth = 1.5
    ctx.font = 'bold 11px monospace'
    ctx.textAlign = 'center'
    const lx = cx + Math.cos(ang) * (len + 22)
    const ly = cy + Math.sin(ang) * (len + 22) + 4
    ctx.fillText(`${label} ${Math.round(offDeg)}°`, lx, ly)
  }

  // ── Projection helpers ────────────────────────────────────────────────────

  private projectContact(
    f: HelmetDisplayFrame,
    ac: Aircraft,
  ): { x: number; y: number; rangeM: number } | null {
    const pos = ac.state.positionNED
    const own = f.player.state.positionNED
    const rangeM = Math.hypot(pos[0] - own[0], pos[1] - own[1], pos[2] - own[2])
    if (rangeM > MAX_CONTACT_RANGE_M) return null
    if (this.insideGlass(f, pos)) return null
    const p = this.projectToScreen(f, pos)
    return p ? { ...p, rangeM } : null
  }

  /** True when a world point sits behind the glass HUD combiner. */
  private insideGlass(f: HelmetDisplayFrame, pos: Vec3): boolean {
    const s = f.player.state
    const a = boresightAngles(s.positionNED, s.attitudeQuat, pos)
    return a.ahead && Math.abs(a.azDeg) <= GLASS_FOV_H_DEG && Math.abs(a.elDeg) <= GLASS_FOV_V_DEG
  }

  private projectToScreen(f: HelmetDisplayFrame, posNED: Vec3): { x: number; y: number } | null {
    // NED -> Three.js: x=East, y=Up, z=South.
    const v = this.tmpVec.set(posNED[1], -posNED[2], -posNED[0]).project(f.camera)
    if (v.z < -1 || v.z > 1) return null
    return { x: (v.x + 1) * 0.5 * f.W, y: (1 - v.y) * 0.5 * f.H }
  }

  /** Unit direction to a world point in camera space (x right, y up, -z forward). */
  private cameraSpaceDir(f: HelmetDisplayFrame, posNED: Vec3): THREE.Vector3 {
    const cam = f.camera.position
    return this.tmpVec
      .set(posNED[1] - cam.x, -posNED[2] - cam.y, -posNED[0] - cam.z)
      .applyQuaternion(this.tmpQuat.copy(f.camera.quaternion).invert())
      .normalize()
  }

  /** Screen radius (px) of a cone of `deg` around the view centre. */
  private angleToPx(camera: THREE.PerspectiveCamera, H: number, deg: number): number {
    const focal = (H / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    return focal * Math.tan(THREE.MathUtils.degToRad(deg))
  }
}
