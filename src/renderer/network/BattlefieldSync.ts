/**
 * Applies the ground changes the server confirmed to the local world. Plain
 * inputs only: nothing from three or the client class.
 */
import type { GroundDelta } from './MultiplayerTypes'

export interface GroundWorld {
  /** False when the unit is not in this world. */
  applyServerGroundState(change: GroundDelta): boolean
}

export class BattlefieldSync {
  constructor(private readonly world: GroundWorld, private readonly localSourceId: string) {}

  sync(changes: readonly GroundDelta[], localPlayerId: string | null): void {
    for (const change of changes) {
      // Weapons and kill credit know the local pilot by his source id.
      const own = change.killerId !== null && change.killerId === localPlayerId
      this.world.applyServerGroundState(own ? { ...change, killerId: this.localSourceId } : change)
    }
  }
}
