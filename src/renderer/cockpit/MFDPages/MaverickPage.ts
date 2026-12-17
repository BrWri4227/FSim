import type { LoadedStore } from '../../types/weapons'
import type { TargetingPodState } from '../../avionics/TargetingPod'

/** Weapon id of the Maverick in the store catalog. */
export const MAVERICK_WEAPON_ID = 'agm65'

/** Rounds of Maverick still on the rails. */
export function maverickRounds(stores: readonly LoadedStore[]): number {
  let rounds = 0
  for (const s of stores) if (s.weaponId === MAVERICK_WEAPON_ID) rounds += s.remainingRounds
  return rounds
}

/**
 * Maverick page: rounds remaining, whether the missile is the selected weapon,
 * and whether the pod is holding a ground target. Drawn only when at least one
 * Maverick is loaded (the renderer shows NO MAVERICK LOADED otherwise).
 */
export function drawMaverickPage(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stores: readonly LoadedStore[],
  selectedWeapon: string,
  pod: TargetingPodState | null,
): void {
  const rounds = maverickRounds(stores)
  const selected = selectedWeapon.toLowerCase() === MAVERICK_WEAPON_ID
  ctx.fillStyle = '#001108'
  ctx.fillRect(0, 0, w, h)
  ctx.font = '11px monospace'
  ctx.fillStyle = '#44ff88'
  ctx.textAlign = 'left'
  ctx.fillText('AGM-65 MAVERICK', 4, 14)

  ctx.font = 'bold 28px monospace'
  ctx.textAlign = 'center'
  ctx.fillText(`RDY ${rounds}`, w / 2, h / 2 - 8)

  ctx.font = '12px monospace'
  ctx.fillStyle = selected ? '#ffffff' : '#44ff88'
  ctx.fillText(selected ? 'SELECTED' : 'NOT SELECTED', w / 2, h / 2 + 14)

  const tracking = pod !== null && pod.active && pod.lockedEntityId !== null
  ctx.fillStyle = tracking ? '#00ff44' : '#ffb000'
  ctx.fillText(tracking ? 'TGT LOCKED' : 'NO TARGET', w / 2, h / 2 + 32)
  ctx.textAlign = 'left'
}
