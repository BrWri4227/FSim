import type { HudTrackSlots } from '../hudSlots'
import type { Vec3 } from '../../types/common'
import type { AimingPicture } from '../../weapons/AimingPicture'
import type { GunTier } from '../../weapons/GunSight'

export interface AimingPoint {
  x: number
  y: number
  visible: boolean
}

const tiers = {
  FAR: { color: '#ffb000', dash: [4, 3], rings: [9], label: 'FAR' },
  IN: { color: '#39ff78', dash: [], rings: [9], label: 'IN' },
  PK: { color: '#39ff78', dash: [], rings: [8, 12], label: 'SHOOT' },
} satisfies Record<GunTier, { color: string; dash: number[]; rings: number[]; label: string }>

export function aimingGeometry(
  picture: AimingPicture,
  project: (point: Vec3) => AimingPoint | null,
  pixelsPerRadian: number,
  showLead = true,
) {
  const solution = showLead ? picture.solution : null
  const lead = solution ? project(solution.aimPointNED) : null
  const target = picture.target ? project(picture.target.state.positionNED) : null
  const railOffsets = lead?.visible && picture.mode === 'COMBINED'
    ? [1200, 900, 600, 400, 250].map(range => Math.atan2(picture.wingspanM / 2, range) * pixelsPerRadian)
    : []
  return { target, lead, railOffsets, style: solution ? tiers[solution.tier] : null, rangeM: solution?.slantRangeM, noTrack: picture.noTrack }
}

export function drawAimingGeometry(c: CanvasRenderingContext2D, geometry: ReturnType<typeof aimingGeometry>, drawTarget: boolean, centerX: number, centerY: number): void {
  const { target, lead, style, railOffsets, rangeM } = geometry
  c.save()
  c.strokeStyle = c.fillStyle = '#39ff78'
  c.lineWidth = 1.5
  if (drawTarget && target?.visible) c.strokeRect(target.x - 11, target.y - 11, 22, 22)
  if (drawTarget && target && !target.visible) {
    c.save()
    c.translate(target.x, target.y)
    c.rotate(Math.atan2(target.y - centerY, target.x - centerX))
    c.beginPath()
    c.moveTo(-11, -6)
    c.lineTo(0, 0)
    c.lineTo(-11, 6)
    c.stroke()
    c.restore()
    c.font = 'bold 11px monospace'
    c.textAlign = 'center'
    c.fillText('TGT', target.x, target.y + 14)
  }
  if (lead && style && !lead.visible) {
    const { x, y } = lead
    c.strokeStyle = c.fillStyle = style.color
    c.setLineDash([3, 2])
    c.beginPath()
    c.moveTo(x, y - 7)
    c.lineTo(x + 7, y)
    c.lineTo(x, y + 7)
    c.lineTo(x - 7, y)
    c.closePath()
    c.stroke()
    c.font = 'bold 11px monospace'
    c.textAlign = 'center'
    c.fillText('LEAD', x, y + 16)
  }
  if (lead?.visible && style) {
    const { x, y } = lead
    c.strokeStyle = c.fillStyle = style.color
    c.setLineDash(style.dash)
    for (const radius of style.rings) {
      c.beginPath()
      c.arc(x, y, radius, 0, Math.PI * 2)
      c.stroke()
    }
    for (const side of [-1, 1]) {
      c.beginPath()
      railOffsets.forEach((offset, index) => {
        if (index === 0) c.moveTo(x + side * offset, y + 12)
        else c.lineTo(x + side * offset, y + 12 + index * 11)
      })
      c.stroke()
    }
    c.font = 'bold 12px monospace'
    c.textAlign = 'left'
    c.fillText(style.label, x + 14, y - 7)
    if (rangeM !== undefined) c.fillText(String(Math.round(rangeM)), x + 14, y + 7)
  }
  if (geometry.noTrack) {
    c.font = 'bold 12px monospace'
    c.textAlign = 'center'
    c.fillText('NO TRACK', centerX, centerY + 28)
  }
  c.restore()
}

export function refusalText(slots: HudTrackSlots, remainingSec: number): string | null {
  if (!(remainingSec > 0)) return null
  switch (slots.combat?.lastRefusal?.reason) {
    case 'OUT_OF_RANGE': return 'OUT OF RANGE'
    case 'NO_STORES': return 'NO STORES'
    case 'NO_TARGET_POINT': return 'NO TARGET POINT'
    case 'NEEDS_DAYLIGHT': return 'NEEDS DAYLIGHT'
    case 'NO_SPOT': return 'NO SPOT'
    case 'WRONG_MODE': return 'WRONG MODE'
    case 'NO_LOCK':
    case 'NO_RADAR_TRACK':
    case 'NO_SEEKER_TARGET':
    case 'NO_GROUND_TARGET': return 'NO LOCK'
    default: return null
  }
}
