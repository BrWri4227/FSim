/**
 * Applies the ground changes the server confirmed to the local world. Plain
 * inputs only: nothing from three or the client class.
 */
import type { GroundDelta } from './MultiplayerTypes'

/** Changes kept for units this world has yet to spawn. */
const MAX_WAITING = 64

export interface GroundWorld {
  /** False when the unit is not in this world. */
  applyServerGroundState(change: GroundDelta): boolean
}

export class BattlefieldSync {
  private readonly waiting = new Map<string, GroundDelta>()

  constructor(private readonly world: GroundWorld, private readonly localSourceId: string) {}

  /** Call every tick, also with nothing new: a waiting unit may have appeared. */
  sync(changes: readonly GroundDelta[], localPlayerId: string | null): void {
    for (const [id, change] of this.waiting) {
      if (this.world.applyServerGroundState(change)) this.waiting.delete(id)
    }
    for (const change of changes) {
      // Weapons and kill credit know the local pilot by his source id.
      const own = change.killerId !== null && change.killerId === localPlayerId
      const local = own ? { ...change, killerId: this.localSourceId } : change
      if (!this.world.applyServerGroundState(local)) this.keep(local)
    }
  }

  /** Health is absolute, so the lowest report stands and a loss is never undone. */
  private keep(change: GroundDelta): void {
    const held = this.waiting.get(change.id)
    if (held) {
      if (!held.destroyed && (change.destroyed || change.hp < held.hp)) this.waiting.set(change.id, change)
    } else if (this.waiting.size < MAX_WAITING) {
      this.waiting.set(change.id, change)
    }
  }
}
