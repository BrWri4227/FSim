/**
 * Turns the local pilot's combat events into what the pilot sees and hears:
 * the HUD hit cue, the hit-dealt sound, the sortie stat and the replay mark.
 *
 * It only reacts to the local shooter's hits on aircraft with a gun or a
 * missile, which is exactly when the old FlightSession hit callback fired.
 * AI hits and ground hits produce no feedback here.
 *
 * Kill credit and multiplayer replication stay in FlightSession.
 */
import type { CombatEventBus } from '../combat/CombatEventBus'
import type { HUD } from './HUD'
import type { AudioManager } from '../audio/AudioManager'
import type { SortieStats } from '../mission/SortieStats'
import type { Replay } from '../mission/Replay'

export interface CombatFeedbackDeps {
  hud: Pick<HUD, 'notifyHitDealt'>
  audio: Pick<AudioManager, 'play'>
  stats: Pick<SortieStats, 'onWeaponHit'>
  replay: Pick<Replay, 'mark'>
  /** Shooter id of the local pilot; other shooters get no feedback. */
  localShooterId: string
}

export function createCombatFeedback(bus: CombatEventBus, deps: CombatFeedbackDeps): { dispose(): void } {
  const off = bus.on('HIT', e => {
    if (e.shooterId !== deps.localShooterId || e.targetKind !== 'AIR') return
    const w = e.weaponClass
    if (w !== 'GUN' && w !== 'MISSILE') return
    deps.stats.onWeaponHit(w)
    deps.hud.notifyHitDealt(w)
    deps.audio.play(w === 'GUN' ? 'HIT_DEALT_GUN' : 'HIT_DEALT_MISSILE')
    deps.replay.mark(e.t, 'hit-dealt', w === 'GUN' ? 'Gun hit' : 'Missile hit')
  })
  return { dispose: off }
}
