import type { LoadedStore } from '../../types/weapons'

const GUN_NAMES = new Set(['gun', 'm61a1', 'gsh301'])

/**
 * One line of stores along the bottom edge. The selected weapon is drawn as an
 * inverted (filled) chip so it reads without a second "SEL:" line underneath,
 * which used to fall off the bottom of the screen.
 */
export function drawWeaponsStatus(ctx: CanvasRenderingContext2D, x: number, y: number, stores: LoadedStore[], selectedWeapon: string, gunRounds: number): void {
  ctx.save()
  ctx.font = '12px monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const normalizedSelected = selectedWeapon.toLowerCase()
  const stackedByWeapon = new Map<string, number>()
  for (const store of stores) {
    if (!store.remainingRounds) continue
    const current = stackedByWeapon.get(store.weaponId) ?? 0
    stackedByWeapon.set(store.weaponId, current + store.remainingRounds)
  }

  const entries: { label: string; selected: boolean }[] = []
  for (const [weaponId, rounds] of stackedByWeapon) {
    entries.push({ label: `${weaponId.toUpperCase()} ×${rounds}`, selected: weaponId.toLowerCase() === normalizedSelected })
  }
  entries.push({ label: `GUN ${gunRounds}`, selected: GUN_NAMES.has(normalizedSelected) })

  let cx = x
  for (const e of entries) {
    const w = ctx.measureText(e.label).width
    if (e.selected) {
      ctx.font = 'bold 12px monospace'
      const bw = ctx.measureText(e.label).width
      ctx.fillStyle = '#00ff44'
      ctx.fillRect(cx - 4, y - 12, bw + 8, 16)
      ctx.fillStyle = '#000'
      ctx.fillText(e.label, cx, y)
      ctx.font = '12px monospace'
      cx += bw + 20
    } else {
      ctx.fillStyle = '#00ff44'
      ctx.fillText(e.label, cx, y)
      cx += w + 16
    }
  }
  ctx.restore()
}
