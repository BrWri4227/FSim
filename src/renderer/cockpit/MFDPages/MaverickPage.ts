import type { LoadedStore } from '../../types/weapons'
import { maverickMode } from '../../data/weapons/agm65'
import { getMissileSpec } from '../../data/weapons/catalog'
import type { PodImage } from '../../scene/PodCamera'
import type { MaverickSeeker } from '../../weapons/MaverickSeeker'

/** Rounds of Maverick still on the rails. */
export function maverickRounds(stores: readonly LoadedStore[], weaponId?: string): number {
  let rounds = 0
  for (const s of stores) {
    if (weaponId ? s.weaponId === weaponId : maverickMode(s.weaponId)) rounds += s.remainingRounds
  }
  return rounds
}

/**
 * Game camera and readiness for the selected store, with a symbology-only
 * picture while the asynchronous camera frame is unavailable.
 */
export function drawMaverickPage(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stores: readonly LoadedStore[],
  seeker: MaverickSeeker | null,
  image: PodImage | null,
): void {
  const rounds = maverickRounds(stores, seeker?.weaponId)
  ctx.fillStyle = '#001108'
  ctx.fillRect(0, 0, w, h)
  if (seeker && image && seeker.refusal !== 'NEEDS_DAYLIGHT') ctx.drawImage(image.canvas, 0, 0, w, h)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.75)'
  ctx.fillRect(0, 0, w, 29)
  ctx.fillRect(0, h - 25, w, 25)
  ctx.font = '11px monospace'
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'left'
  ctx.fillText((seeker ? getMissileSpec(seeker.weaponId)?.displayName ?? seeker.weaponId : 'AGM-65 Maverick').toUpperCase(), 4, 12)
  if (seeker) ctx.fillText(`${seeker.mode} · ${seeker.source}`, 4, 25)
  ctx.textAlign = 'right'
  ctx.fillText(`RDY ${rounds}`, w - 5, 25)

  if (seeker) {
    ctx.strokeStyle = seeker.refusal ? '#ffb000' : '#00ff44'
    ctx.strokeRect(w / 2 - 12, h / 2 - 12, 24, 24)
  }
  ctx.textAlign = 'center'
  ctx.fillStyle = seeker && !seeker.refusal ? '#00ff44' : '#ffb000'
  ctx.fillText(seeker?.text ?? 'NOT SELECTED', w / 2, h - 8)
  ctx.textAlign = 'left'
}
