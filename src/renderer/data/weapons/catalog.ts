import type { MissileSpec } from '../../types/weapons'
import { AIM9X } from './aim9x'
import { AIM120B } from './aim120b'
import { AIM260 } from './aim260'
import { R73 } from './r73'
import { R77 } from './r77'
import { AGM65, AGM65D, AGM65E, AGM65H } from './agm65'

export const MISSILE_SPECS: Record<string, MissileSpec> = {
  aim9x: AIM9X,
  aim120b: AIM120B,
  aim260: AIM260,
  r73: R73,
  r77: R77,
  agm65: AGM65,
  agm65d: AGM65D,
  agm65h: AGM65H,
  agm65e: AGM65E,
  // Backward compatibility for stale stores that still reference AIM-9M.
  aim9m: AIM9X,
}

export function getMissileSpec(weaponId: string): MissileSpec | undefined {
  return MISSILE_SPECS[weaponId]
}

export function getStoreDragPenalty(missile: MissileSpec): number {
  return Math.max(0.0018, Math.min(0.0035, missile.dragCd * 0.01))
}

/**
 * ARH missiles that need a launcher STT lock and receive midcourse datalink.
 *
 * Every radar missile in the catalog belongs here. The R-77 used to be left
 * out, which made it fire with no lock at the nearest enemy in any direction
 * and then steer on that enemy's true position all the way in — strictly
 * better than the AMRAAM it is meant to mirror.
 */
export const LAUNCHER_DATALINK_MISSILES: ReadonlySet<string> = new Set(['aim120b', 'aim260', 'r77'])

/**
 * Whether an airframe may carry a weapon. Stores are nation-locked: each side
 * flies its own missiles, so the US and Russian rosters stay distinct.
 */
export function canCarryWeapon(aircraftNation: 'USA' | 'RUS', weaponId: string): boolean {
  const missile = MISSILE_SPECS[weaponId]
  return missile !== undefined && missile.nation === aircraftNation
}
