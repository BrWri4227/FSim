/**
 * The single hand-off point for track-owned HUD state.
 *
 * FlightSession creates one `HudTrackSlots` object per session and hands the
 * same object to the 2-D HUD, the cockpit GlassHUD and combatFeedback. Writers
 * fill a slot; both HUDs hold the same reference, so whatever one track writes
 * is visible to both displays with no further wiring.
 *
 * - `combat` belongs to Track 1 (weapons and hits). combatFeedback writes
 *   `lastHitDealt` on the local pilot's air hits and `lastRefusal` on
 *   their refused launches.
 * - `comms` belongs to Track 2 (radio and controller calls).
 *
 * Drawing from the slots is each track's own work. In Phase 1 neither HUD
 * reads them, so nothing on screen changes; the slots only fix where the
 * state arrives.
 */
import type { LaunchRefusal, WeaponClass } from '../combat/CombatEvents'

/** Track 1: the local pilot's most recent weapon outcomes. */
export interface CombatHudSlot {
  /** The latest local air hit: weapon class, target id and sim time. */
  lastHitDealt?: { weaponClass: WeaponClass; targetId: string; t: number }
  /** The latest refused launch or release, and why. */
  lastRefusal?: { reason: LaunchRefusal; weaponId: string; t: number }
}

/** Track 2: radio lines to show on the HUD. */
export interface CommsHudSlot {
  lines: readonly string[]
}

/** Every track-owned HUD slot. A slot is absent until its track writes it. */
export interface HudTrackSlots {
  combat?: CombatHudSlot
  comms?: CommsHudSlot
}

/** A fresh, empty slot object; FlightSession makes one per session. */
export function createHudTrackSlots(): HudTrackSlots {
  return {}
}
