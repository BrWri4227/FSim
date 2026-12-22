import { plan } from '../mission/Excursion'
import * as THREE from 'three'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import type { EntityManager } from '../entities/EntityManager'
import type { Aircraft } from '../entities/Aircraft'
import type { AircraftState } from '../types/aircraft'
import { mToFt } from '../utils/Units'
import { getAGLM, getTerrainHeightAtNED } from '../scene/Terrain'
import type { GroundTarget } from '../entities/GroundTarget'
import { drawHeadingTape } from '../ui/HUDElements/HeadingTape'
import { drawAttitudeIndicator } from '../ui/HUDElements/AttitudeIndicator'
import { computeAttackCues } from '../ui/HUDElements/AttackCues'
import { aimingGeometry, drawAimingGeometry, refusalText } from '../ui/HUDElements/AimingAids'
import { boresightAngles, HudProjection } from '../ui/HUDElements/angleProject'
import type { HudTrackSlots } from '../ui/hudSlots'
import {
  computeRelativeKinematics,
  resolveShootCue,
  formatAspect,
  isShootCue,
  type ShootCue,
} from '../ui/HUDElements/TargetGeometry'
import {
  computeLARInfo,
  computeMissileLeadSolution,
  getMissileSeekerLimitDeg,
  collectWeaponTTI,
  selectedAAMissileSpec,
  recommendedLoftDeg,
} from '../ui/HUDElements/TargetingComputer'

/**
 * Layout units across the glass. Fewer units = larger symbology: at 512 the
 * text came out ~7 px tall on a 1600 × 900 screen.
 */
const HUD_W = 440
/** Square symbology pixels: HUD_H / HUD_W = FOV_V / FOV_H. */
const HUD_H = 204
/**
 * Backing-store multiplier. Symbology is laid out in HUD_W × HUD_H units but
 * rasterised at twice that so 13 px text stays legible on the combiner.
 */
const HUD_DPR = 3
/**
 * Angular half-extent of the combiner glass (0.64 × 0.30 m at ~1.37 m from
 * the eye). Taller than the glass and the lower symbology fell behind the
 * glareshield.
 */
const FOV_H_DEG = 13
const FOV_V_DEG = 6
/** Eye → combiner-plane distance. Only needs to be nearer than the HUD frame. */
const HUD_PLANE_DIST_M = 0.6

let GREEN = '#00ff44'
const AMBER = '#ffb000'
const RED = '#ff2020'
const PITBULL = '#ffe66d'

export class GlassHUD {
  private canvas: HTMLCanvasElement
  private ctx2d: CanvasRenderingContext2D
  private texture: THREE.CanvasTexture
  private proj = new HudProjection(HUD_W, HUD_H, FOV_H_DEG, FOV_V_DEG)
  /** STT id currently locked, for the acquisition animation. */
  private sttLockId: string | null = null
  private sttLockStartMs = 0
  /** Track-owned HUD state shared with the 2-D HUD; set via CockpitController. */
  private trackSlots: HudTrackSlots = {}
  readonly mesh: THREE.Mesh

  constructor() {
    GREEN = plan.tint === 'Cyan' ? '#5ffaff' : plan.tint === 'Amber' ? '#ffc052' : '#00ff44'
    this.canvas = document.createElement('canvas')
    this.canvas.width  = HUD_W * HUD_DPR
    this.canvas.height = HUD_H * HUD_DPR
    this.ctx2d = this.canvas.getContext('2d')!
    this.texture = new THREE.CanvasTexture(this.canvas)

    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      // Normal blending plus a dark halo on every stroke: additive green
      // washed out to pale yellow over sunlit terrain and sky.
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    })
    // Conformal placement: centred on the boresight (the eye is the cockpit
    // group's origin) and sized so the glass subtends exactly ±FOV_H × ±FOV_V.
    // Symbology drawn at a given az/el then overlays that direction in the
    // world. The plane sits closer than any cockpit hardware so it is never
    // depth-occluded by the HUD frame.
    const d = HUD_PLANE_DIST_M
    const planeW = 2 * d * Math.tan(THREE.MathUtils.degToRad(FOV_H_DEG))
    const planeH = 2 * d * Math.tan(THREE.MathUtils.degToRad(FOV_V_DEG))
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), mat)
    this.mesh.name = 'glass_hud'
    this.mesh.position.set(0, 0, -d)
  }

  /**
   * The session's shared track slots (see ui/hudSlots). The 2-D HUD holds
   * the same object. Not drawn yet: each track renders its own slot later.
   */
  setTrackSlots(slots: HudTrackSlots): void {
    this.trackSlots = slots
  }

  getTrackSlots(): Readonly<HudTrackSlots> {
    return this.trackSlots
  }

  update(player: PlayerAircraft, entityManager: EntityManager): void {
    const c = this.ctx2d
    const s = player.state
    const radar = player.radar.state
    const rwr = player.rwr.state
    const P = this.proj

    c.setTransform(HUD_DPR, 0, 0, HUD_DPR, 0, 0)
    c.clearRect(0, 0, HUD_W, HUD_H)
    c.strokeStyle = GREEN
    c.fillStyle = GREEN
    c.lineWidth = 1.5
    c.shadowColor = 'rgba(0, 0, 0, 0.8)'
    c.shadowBlur = 4
    c.font = 'bold 15px monospace'
    c.textAlign = 'left'

    // ── Airspeed / altitude / Mach / G boxes ────────────────────────────────
    const boxY = P.cy
    c.strokeRect(10, boxY - 13, 64, 25)
    const metric = plan.units === 'Metric'
    c.globalAlpha = Math.min(1, plan.brightness / 100)
    c.fillText(`${Math.round(s.iasKts * (metric ? 1.852 : 1))}${metric ? ' km/h' : ''}`, 16, boxY + 5)
    c.fillText(`M ${s.mach.toFixed(2)}`, 12, boxY + 32)
    c.fillText(`${s.gCurrent.toFixed(1)}G`, 12, boxY + 50)
    c.fillText(`T/W ${player.thrustToWeight().toFixed(2)}`, 12, boxY + 68)
    if (s.gLimiterOff) c.fillText('G-LIM OFF', 12, boxY + 86)

    // Radar altitude (height above terrain, less ~5 ft gear height) while in
    // range, else barometric.
    const baroFt = Math.round(mToFt(-s.positionNED[2]))
    const aglFt = mToFt(getAGLM(s.positionNED)) - 5
    const radarFt = Math.max(0, Math.round(aglFt))
    const onRadar = aglFt <= 5000 && getAGLM(s.positionNED) > -3
    c.strokeRect(HUD_W - 90, boxY - 13, 80, 25)
    c.textAlign = 'right'
    c.fillText(`${onRadar ? 'R' : 'B'}${metric ? Math.round((onRadar ? radarFt : baroFt) * 0.3048) + 'm' : onRadar ? radarFt : baroFt}`, HUD_W - 16, boxY + 5)
    const vsFpm = Math.round(s.vviMps * 196.85)
    c.fillText(metric ? s.vviMps.toFixed(1) + ' m/s' : `${vsFpm >= 0 ? '+' : ''}${vsFpm}`, HUD_W - 16, boxY + 32)
    c.textAlign = 'left'

    // ── Heading tape (top) ─────────────────────────────────────────────────
    drawHeadingTape(c, P.cx, 6, s.headingDeg)

    // ── Pitch ladder + horizon (world-referenced) ──────────────────────────
    c.save()
    c.beginPath()
    c.rect(70, 34, HUD_W - 140, HUD_H - 68)
    c.clip()
    drawAttitudeIndicator(c, P.cx, P.cy, s.pitchDeg, s.rollDeg, P.pxPerDegV)
    c.restore()

    // ── Flight path marker ─────────────────────────────────────────────────
    this.drawFpm(c, s)

    // Fixed gun cross on the boresight — rounds leave along the nose.
    const gcY = P.cy
    c.beginPath()
    c.moveTo(P.cx - 8, gcY); c.lineTo(P.cx - 2, gcY)
    c.moveTo(P.cx + 2, gcY); c.lineTo(P.cx + 8, gcY)
    c.moveTo(P.cx, gcY - 6); c.lineTo(P.cx, gcY - 1)
    c.stroke()

    // ── STT target designator ──────────────────────────────────────────────
    const target = radar.mode === 'STT' && radar.sttTargetId
      ? entityManager.getHostiles().find(e => e.entityId === radar.sttTargetId) ?? null
      : null
    if (radar.sttTargetId !== this.sttLockId) {
      this.sttLockId = radar.sttTargetId
      this.sttLockStartMs = performance.now()
    }
    if (target) this.drawTargetDesignator(c, player, target)
    this.drawGunSight(c, player, target?.entityId)
    const refusal = refusalText(this.trackSlots, player.weaponInhibitRemainSec)
    if (refusal) {
      c.save()
      c.fillStyle = AMBER
      c.font = 'bold 12px monospace'
      c.textAlign = 'center'
      c.fillText(refusal, P.cx, P.cy - 32)
      c.restore()
    }

    // ── DLZ column (right inner edge) ──────────────────────────────────────
    this.drawDLZ(c, player, entityManager)

    // ── Own-weapon time-to-impact (lower-right): missiles and bombs ─────────
    const ground = entityManager.getGroundTargets()
    const tti = collectWeaponTTI(
      player.missiles.getMissiles(),
      player.bombs.getBombs().map(b => ({
        positionNED: b.positionNED, velocityNED: b.velocityNED, guided: b.spec.laserGuided === true, gps: b.spec.gpsGuided === true,
      })),
      id => entityManager.getHostiles().find(e => e.entityId === id)?.state
        ?? ground.find(g => g.entityId === id)?.state ?? null,
      (n, e) => getTerrainHeightAtNED([n, e, 0]),
    ).slice(0, 4)
    c.font = 'bold 12px monospace'
    for (let i = 0; i < tti.length; i++) {
      const e = tti[i]!
      const t = e.timeToImpactSec === null ? '--.-' : Math.min(99.9, Math.max(0, e.timeToImpactSec)).toFixed(1)
      c.fillStyle = e.pitbull ? PITBULL : GREEN
      // Right column under the vertical speed; the left column holds Mach / G.
      c.textAlign = 'right'
      c.fillText(`${e.symbol}${i + 1} ${t}s`, HUD_W - 16, P.cy + 50 + i * 14)
      c.textAlign = 'left'
    }

    // ── Targeting pod line of sight ────────────────────────────────────────
    this.drawTGPMarker(c, player, ground)

    // ── Air-to-ground cues ─────────────────────────────────────────────────
    this.drawAttackCues(c, player)

    // ── RWR missile-launch banner ──────────────────────────────────────────
    if (rwr.threats.some(t => t.type === 'MISSILE') && (Math.floor(performance.now() / 250) & 1) === 0) {
      c.fillStyle = RED
      c.font = 'bold 13px monospace'
      c.textAlign = 'center'
      c.fillText('MSL', P.cx, 34)
      c.textAlign = 'left'
    }

    // ── Selected weapon (bottom centre) ────────────────────────────────────
    c.fillStyle = GREEN
    c.font = 'bold 13px monospace'
    c.textAlign = 'center'
    c.fillText(this.weaponLabel(player), P.cx, HUD_H - 8)
    c.textAlign = 'left'

    this.texture.needsUpdate = true
  }

  private drawFpm(c: CanvasRenderingContext2D, s: AircraftState): void {
    const spd = Math.hypot(s.velocityNED[0], s.velocityNED[1], s.velocityNED[2])
    if (spd < 5) return
    const ahead: [number, number, number] = [
      s.positionNED[0] + (s.velocityNED[0] / spd) * 1000,
      s.positionNED[1] + (s.velocityNED[1] / spd) * 1000,
      s.positionNED[2] + (s.velocityNED[2] / spd) * 1000,
    ]
    const a = boresightAngles(s.positionNED, s.attitudeQuat, ahead)
    const P = this.proj
    c.save()
    c.strokeStyle = GREEN
    c.lineWidth = 1.5
    if (a.ahead && P.inFov(a.azDeg, a.elDeg, 0.5)) {
      const { x, y } = P.toPx(a.azDeg, a.elDeg)
      c.beginPath()
      c.arc(x, y, 5, 0, Math.PI * 2)
      c.moveTo(x - 13, y); c.lineTo(x - 5, y)
      c.moveTo(x + 5, y);  c.lineTo(x + 13, y)
      c.moveTo(x, y - 5);  c.lineTo(x, y - 11)
      c.stroke()
    } else {
      // Ghost at the glass edge, flashing.
      if ((Math.floor(performance.now() / 200) & 1) === 0) {
        const e = P.clampToEdge(a.ahead ? a.azDeg : a.azDeg * 6, a.elDeg)
        c.beginPath()
        c.arc(e.x, e.y, 4, 0, Math.PI * 2)
        c.stroke()
      }
    }
    c.restore()
  }

  private drawGunSight(c: CanvasRenderingContext2D, player: PlayerAircraft, sttId?: string): void {
    const projection = this.proj
    const geometry = aimingGeometry(player.aimingPicture, point => {
      const angles = boresightAngles(player.state.positionNED, player.state.attitudeQuat, point)
      const visible = angles.ahead && projection.inFov(angles.azDeg, angles.elDeg, 0.5)
      const position = visible
        ? projection.toPx(angles.azDeg, angles.elDeg)
        : projection.clampToEdge(angles.azDeg, angles.elDeg)
      return visible ? { ...position, visible } : {
        x: projection.cx + (position.x - projection.cx) * 0.9,
        y: projection.cy + (position.y - projection.cy) * 0.9,
        visible,
      }
    }, projection.pxPerDegH * 180 / Math.PI, player.gun.getRoundsRemaining() > 0)
    drawAimingGeometry(c, geometry, player.aimingPicture.target?.entityId !== sttId, projection.cx, projection.cy)
  }

  /**
   * Air-to-ground cues on the glass (A10-04, D-13), from the same solutions as
   * the external HUD: CCIP pippers, the CCRP steering line with its release
   * countdown, the TD box and the status lines. A point off the combiner is
   * held at its edge, joined to the centre by a dashed line.
   */
  private drawAttackCues(c: CanvasRenderingContext2D, player: PlayerAircraft): void {
    if (player.spec.id !== 'a10c' && !player.getSelectedGroundStore() && !player.laserBombsInFlight) return
    const cues = computeAttackCues(player, getTerrainHeightAtNED)
    const s = player.state
    const P = this.proj
    const place = (point: [number, number, number]) => {
      const a = boresightAngles(s.positionNED, s.attitudeQuat, point)
      const onGlass = a.ahead && P.inFov(a.azDeg, a.elDeg, 0.5)
      const at = onGlass ? P.toPx(a.azDeg, a.elDeg) : P.clampToEdge(a.ahead ? a.azDeg : a.azDeg * 6, a.elDeg)
      return { x: at.x, y: at.y, onGlass }
    }
    const pipper = (point: [number, number, number], label: string): void => {
      const p = place(point)
      if (!p.onGlass) {
        c.setLineDash([4, 4])
        c.beginPath(); c.moveTo(P.cx, P.cy); c.lineTo(p.x, p.y); c.stroke()
        c.setLineDash([])
      }
      c.beginPath(); c.arc(p.x, p.y, 7, 0, Math.PI * 2); c.stroke()
      c.beginPath(); c.arc(p.x, p.y, 1.5, 0, Math.PI * 2); c.fill()
      c.fillText(label, Math.min(HUD_W - 62, p.x + 10), Math.max(30, Math.min(HUD_H - 44, p.y - 4)))
    }

    c.save()
    c.strokeStyle = GREEN
    c.fillStyle = GREEN
    c.lineWidth = 1.5
    c.font = 'bold 11px monospace'
    c.textAlign = 'left'

    if (cues.gunImpact) pipper(cues.gunImpact.impactNED, (cues.gunImpact.rangeM / 1000).toFixed(1))
    if (cues.rocketImpact) pipper(cues.rocketImpact.impactNED, `RKT ${(cues.rocketImpact.rangeM / 1000).toFixed(1)}`)
    if (cues.bombImpact && !cues.ccrp) {
      pipper(cues.bombImpact.impactNED, `CCIP ${cues.bombImpact.timeOfFallSec.toFixed(1)}s`)
    }
    if (cues.designatedNED) {
      const t = place(cues.designatedNED)
      c.strokeRect(t.x - 7, t.y - 7, 14, 14)
      c.fillText('TD', Math.min(HUD_W - 20, t.x + 9), Math.max(30, t.y - 8))
    }

    const lines = [...cues.status]
    if (cues.ccrp) {
      // Steering line at the azimuth to fly; the release bar falls to the centre.
      const brg = cues.ccrp.steerBearingRad
      const x = place([s.positionNED[0] + Math.cos(brg) * 3000, s.positionNED[1] + Math.sin(brg) * 3000, s.positionNED[2]]).x
      const tRel = cues.ccrp.timeToReleaseSec
      const y = P.cy - Math.min(1, tRel / 10) * 50
      c.beginPath()
      c.moveTo(x, 40); c.lineTo(x, HUD_H - 48)
      c.moveTo(x - 12, y); c.lineTo(x + 12, y)
      c.stroke()
      lines.unshift({ text: `${cues.ccrp.consented ? 'REL' : 'CCRP'} ${tRel.toFixed(1)}s`, amber: false })
    }
    if (cues.bombImpact && !cues.bombImpact.armed) lines.push({ text: 'UNARMED', amber: true })

    // Green lines just above the weapon label, amber ones above those.
    c.textAlign = 'center'
    c.font = 'bold 12px monospace'
    for (const amber of [false, true]) {
      const text = lines.filter(l => l.amber === amber).map(l => l.text).join('  ')
      if (!text) continue
      c.fillStyle = amber ? AMBER : GREEN
      c.fillText(text, P.cx, HUD_H - (amber ? 36 : 22))
    }
    c.restore()
  }

  /** Diamond where the targeting pod is looking; filled when it holds a lock. */
  private drawTGPMarker(c: CanvasRenderingContext2D, player: PlayerAircraft, ground: readonly GroundTarget[]): void {
    const s = player.state
    const look = player.targetingPod.lookPointNED(s.positionNED, s.attitudeQuat, ground)
    if (!look) return
    const P = this.proj
    const a = boresightAngles(s.positionNED, s.attitudeQuat, look)
    const locked = player.targetingPod.state.lockedEntityId !== null
    const onGlass = a.ahead && P.inFov(a.azDeg, a.elDeg, 0.5)
    const pt = onGlass ? P.toPx(a.azDeg, a.elDeg) : P.clampToEdge(a.ahead ? a.azDeg : a.azDeg * 6, a.elDeg)
    const r = 7
    c.save()
    c.strokeStyle = GREEN
    c.fillStyle = GREEN
    c.lineWidth = 1.6
    c.beginPath()
    c.moveTo(pt.x, pt.y - r); c.lineTo(pt.x + r, pt.y); c.lineTo(pt.x, pt.y + r); c.lineTo(pt.x - r, pt.y); c.closePath()
    c.stroke()
    if (locked) {
      c.beginPath()
      c.arc(pt.x, pt.y, 2, 0, Math.PI * 2)
      c.fill()
    }
    c.font = 'bold 10px monospace'
    c.textAlign = 'center'
    c.fillText('TGP', pt.x, pt.y + r + 11)
    c.restore()
  }

  private drawTargetDesignator(
    c: CanvasRenderingContext2D,
    player: PlayerAircraft,
    target: Aircraft,
  ): void {
    const s = player.state
    const P = this.proj
    const a = boresightAngles(s.positionNED, s.attitudeQuat, target.state.positionNED)
    const k = computeRelativeKinematics(
      s.positionNED, s.velocityNED, target.state.positionNED, target.state.velocityNED,
    )
    const cue = this.shootCue(player, target)

    if (!a.ahead || !P.inFov(a.azDeg, a.elDeg, 0.5)) {
      // Off-combiner locator caret + bearing.
      const e = P.clampToEdge(a.ahead ? a.azDeg : a.azDeg * 6, a.elDeg)
      c.save()
      c.strokeStyle = RED
      c.fillStyle = RED
      c.lineWidth = 2
      c.beginPath()
      c.arc(e.x, e.y, 5, 0, Math.PI * 2)
      c.moveTo(P.cx + Math.cos(e.angleRad) * 20, P.cy + Math.sin(e.angleRad) * 20)
      c.lineTo(e.x - Math.cos(e.angleRad) * 8, e.y - Math.sin(e.angleRad) * 8)
      c.stroke()
      c.font = 'bold 12px monospace'
      c.fillText(`${(k.rangeM / 1852).toFixed(0)}NM`, e.x - 14, e.y + (Math.sin(e.angleRad) > 0 ? 16 : -8))
      c.restore()
      return
    }

    const { x: sx, y: sy } = P.toPx(a.azDeg, a.elDeg)
    const wingspanM = Math.max(4, target.spec.mass.wingspanM)
    const halfBox = THREE.MathUtils.clamp(
      Math.atan2(wingspanM, Math.max(60, k.rangeM)) * (180 / Math.PI) * P.pxPerDegH, 7, 34,
    )
    const acqT = THREE.MathUtils.clamp((performance.now() - this.sttLockStartMs) / 450, 0, 1)
    const b = halfBox + (1 - acqT) * 60
    const corner = Math.max(4, b * 0.4)

    c.save()
    c.strokeStyle = RED
    c.lineWidth = 2
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      c.beginPath()
      c.moveTo(sx + dx * b, sy + dy * (b - corner))
      c.lineTo(sx + dx * b, sy + dy * b)
      c.lineTo(sx + dx * (b - corner), sy + dy * b)
      c.stroke()
    }
    if (acqT >= 1) {
      c.fillStyle = RED
      c.beginPath(); c.arc(sx, sy, 2, 0, Math.PI * 2); c.fill()
    }

    // Data block.
    const vcKts = Math.round(k.closureMps * 1.94384)
    const dAltK = (k.altDeltaM * 3.28084) / 1000
    const lines = [
      `${(k.rangeM / 1852).toFixed(1)}NM`,
      `VC${vcKts >= 0 ? '+' : ''}${vcKts}`,
      `A${formatAspect(k)}`,
      `${dAltK >= 0 ? '+' : ''}${dAltK.toFixed(1)}K`,
    ]
    c.font = 'bold 12px monospace'
    c.fillStyle = GREEN
    c.textAlign = 'left'
    let ly = sy - 14
    for (const l of lines) { c.fillText(l, sx + b + 6, ly); ly += 11 }

    // Staged shoot cue.
    if (cue !== 'NONE') {
      const spec = CUE_STYLE[cue]
      if (!spec.flash || (Math.floor(performance.now() / 125) & 1) === 0) {
        c.font = 'bold 13px monospace'
        c.fillStyle = spec.color
        c.textAlign = 'center'
        c.fillText(spec.text, sx, sy + b + 14)
      }
    }
    c.restore()
  }

  private drawDLZ(c: CanvasRenderingContext2D, player: PlayerAircraft, entityManager: EntityManager): void {
    const spec = selectedAAMissileSpec(player.state.loadedStores, player.getSelectedWeaponName())
    if (!spec) return
    const target = this.currentTarget(player, entityManager)
    if (!target) return
    const lar = computeLARInfo(spec, player.state, target.state)
    if (!lar) return

    // Inboard of the altitude box, which it used to print over.
    const x = HUD_W - 112
    const y0 = this.proj.cy - 40
    const h = 80
    const rTop = lar.rMaxM * 1.05
    const yFor = (r: number) => y0 + h - THREE.MathUtils.clamp(r / rTop, 0, 1) * h

    c.save()
    c.strokeStyle = GREEN
    c.lineWidth = 1
    const yMax = yFor(lar.rMaxM), yMin = yFor(lar.rMinM), yNe = yFor(lar.rNeM)
    c.beginPath()
    c.moveTo(x, yMax); c.lineTo(x, yMin)
    c.moveTo(x - 3, yMax); c.lineTo(x + 1, yMax)
    c.moveTo(x - 3, yMin); c.lineTo(x + 1, yMin)
    c.stroke()
    c.lineWidth = 3
    c.beginPath(); c.moveTo(x, yMin); c.lineTo(x, yNe); c.stroke()
    const yr = yFor(lar.rangeM)
    c.fillStyle = lar.inRange ? GREEN : AMBER
    c.beginPath()
    c.moveTo(x + 2, yr); c.lineTo(x + 8, yr - 3); c.lineTo(x + 8, yr + 3)
    c.closePath(); c.fill()
    const loftDeg = recommendedLoftDeg(spec, lar.rangeM, lar.rMaxM)
    if (loftDeg > 0) {
      c.font = 'bold 12px monospace'
      c.textAlign = 'center'
      c.fillStyle = GREEN
      c.fillText(`LOFT ${loftDeg}`, x, y0 + h + 12)
    }
    c.restore()
  }

  private shootCue(player: PlayerAircraft, target: Aircraft): ShootCue {
    const spec = selectedAAMissileSpec(player.state.loadedStores, player.getSelectedWeaponName())
    if (!spec) return 'NONE'
    const lar = computeLARInfo(spec, player.state, target.state)
    const sol = computeMissileLeadSolution(spec, player.state, target.state)
    return resolveShootCue({
      hasMissileSelected: true,
      lar: lar
        ? { rangeM: lar.rangeM, rMinM: lar.rMinM, rMaxM: lar.rMaxM, inRange: lar.inRange, inNoEscapeZone: lar.inNoEscapeZone }
        : null,
      offBoresightDeg: sol ? sol.offBoresightDeg : null,
      seekerLimitDeg: getMissileSeekerLimitDeg(spec),
    })
  }

  /** True while a valid launch solution exists (for an external SHOOT audio hook). */
  hasShootSolution(player: PlayerAircraft, entityManager: EntityManager): boolean {
    const t = this.currentTarget(player, entityManager)
    return t ? isShootCue(this.shootCue(player, t)) : false
  }

  private currentTarget(player: PlayerAircraft, entityManager: EntityManager): Aircraft | null {
    const id = player.radar.state.sttTargetId ?? player.hms.state.lockedEntityId
    if (!id) return null
    return entityManager.getHostiles().find(e => e.entityId === id) ?? null
  }

  private weaponLabel(player: PlayerAircraft): string {
    const sel = player.getSelectedWeaponName()
    const key = sel.toLowerCase()
    if (key === 'gun' || key === 'm61a1' || key === 'gsh301') {
      return `GUN ${player.gun.getRoundsRemaining()}`
    }
    const rounds = player.state.loadedStores
      .filter(s => s.weaponId === key)
      .reduce((n, s) => n + s.remainingRounds, 0)
    return `${sel.toUpperCase()}  x${rounds}`
  }

  dispose(): void {
    this.texture.dispose()
  }
}

const CUE_STYLE: Record<Exclude<ShootCue, 'NONE'>, { text: string; color: string; flash: boolean }> = {
  TOO_CLOSE: { text: 'TOO CLOSE', color: AMBER, flash: false },
  IN_RNG:    { text: 'IN RNG',    color: GREEN, flash: false },
  SHOOT:     { text: 'SHOOT',     color: GREEN, flash: false },
  SHOOT_NEZ: { text: 'SHOOT',     color: GREEN, flash: true  },
}
