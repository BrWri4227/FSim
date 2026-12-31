/**
 * Turns the local pilot's combat events into what the pilot sees and hears.
 *
 * - HIT: the sortie stat, the replay
 *   mark and the shared combat HUD slot (`slots.combat.lastHitDealt`), for
 *   the local shooter's gun or missile hits on aircraft only. AI hits and
 *   ground hits produce no feedback here and leave the slot untouched.
 * - RELEASE: the IR or radar missile launch sound and the sortie launch count,
 *   for the local shooter's air-to-air missiles. Air-to-ground missiles and
 *   bombs leave the rail silently, as they always have.
 * - DESTROYED: solo feed entry for every reported death, with a splash call,
 *   sound and replay mark when credited to the player. A friendly ground unit
 *   the player destroyed gets only a neutral casualty line naming the player:
 *   no kill flash, splash call, sound or replay mark. Multiplayer uses the
 *   server's echo for feed and confirmation.
 * - LAUNCH_REFUSED: the refused-launch sound and the shared combat HUD slot
 *   (`slots.combat.lastRefusal`), for the local shooter only. Both HUDs check the aircraft's inhibit timer when rendering this reason.
 *
 * Apart from the friendly ground guard, each condition is exactly when the old
 * FlightSession callback it replaces fired. Kill credit and multiplayer
 * replication live elsewhere (EntityManager and FlightSession).
 */
import type { CombatEventBus } from '../combat/CombatEventBus'
import type { HUD } from './HUD'
import type { AudioManager } from '../audio/AudioManager'
import type { SortieStats } from '../mission/SortieStats'
import type { Replay } from '../mission/Replay'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import type { HudTrackSlots } from './hudSlots'

export interface CombatFeedbackDeps {
  hud: Pick<HUD, 'notifyKillScored' | 'notifyKill'>
  audio: Pick<AudioManager, 'play'>
  stats: Pick<SortieStats, 'onWeaponHit' | 'onMissileLaunch'>
  replay: Pick<Replay, 'mark'>
  /** Shooter id of the local pilot; other shooters get no feedback. */
  localShooterId: string
  /** What the kill feed calls the local pilot. */
  announceSplash: () => void
  killerName: (id: string) => string
  localDisplayName: () => string
  /** True while a multiplayer session is connected. */
  isMultiplayerLive: () => boolean
  /** The session's shared HUD slots; the local pilot's air hits and refusals land in `combat`. */
  slots: HudTrackSlots
}

export function createCombatFeedback(bus: CombatEventBus, deps: CombatFeedbackDeps): { dispose(): void } {
  const offHit = bus.on('HIT', e => {
    if (e.shooterId !== deps.localShooterId || e.targetKind !== 'AIR') return
    const w = e.weaponClass
    if (w !== 'GUN' && w !== 'MISSILE') return
    deps.stats.onWeaponHit(w)
    deps.replay.mark(e.t, 'hit-dealt', w === 'GUN' ? 'Gun hit' : 'Missile hit')
    deps.slots.combat = { ...deps.slots.combat, lastHitDealt: { weaponClass: w, targetId: e.targetId, t: e.t } }
  })

  const offRelease = bus.on('RELEASE', e => {
    if (e.shooterId !== deps.localShooterId || e.weaponClass !== 'MISSILE') return
    const category = MISSILE_SPECS[e.weaponId]?.category
    if (category !== 'IR_MISSILE' && category !== 'ARH_MISSILE') return
    const sound = category === 'IR_MISSILE' ? 'MISSILE_LAUNCH_IR' : 'MISSILE_LAUNCH_ARH'
    if (e.motorDelaySec) deps.audio.play(sound, e.motorDelaySec)
    else deps.audio.play(sound)
    deps.stats.onMissileLaunch()
  })

  const offRefused = bus.on('LAUNCH_REFUSED', e => {
    if (e.shooterId !== deps.localShooterId) return
    deps.audio.play('LAUNCH_REFUSED')
    deps.slots.combat = { ...deps.slots.combat, lastRefusal: { reason: e.reason, weaponId: e.weaponId, t: e.t } }
  })

  const offDestroyed = bus.on('DESTROYED', e => {
    // In a live session the host reports the death and the server echoes it
    // back to everyone, sender included — announcing it here as well put two
    // kill-feed lines and two kill sounds on the host's screen.
    if (deps.isMultiplayerLive()) return
    if (e.killerId !== deps.localShooterId) {
      deps.hud.notifyKill(e.killerId ? deps.killerName(e.killerId) : null, e.targetDisplayName, false, e.targetId === deps.localShooterId)
      return
    }
    // Destroying a friendly is nothing to celebrate.
    if (e.targetKind === 'GROUND' && e.friendlyToLocal) {
      deps.hud.notifyKill(deps.localDisplayName(), e.targetDisplayName, false, false)
      return
    }
    deps.hud.notifyKillScored()
    deps.hud.notifyKill(deps.localDisplayName(), e.targetDisplayName, true, false)
    deps.announceSplash()
    deps.audio.play('KILL_CONFIRMED')
    deps.replay.mark(e.t, 'kill', `Kill: ${e.targetDisplayName}`)
  })

  return {
    dispose(): void {
      offHit()
      offRelease()
      offRefused()
      offDestroyed()
    },
  }
}
