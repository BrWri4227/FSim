/**
 * Applies the ground changes the server confirmed to the local world. Plain
 * inputs only: nothing from three or the client class.
 */
import type { GroundTeam } from '../types/groundTarget'
import type { GroundDelta } from './MultiplayerTypes'

/** Changes kept for units this world has yet to spawn. */
const MAX_WAITING = 64

/** One unit the server has just confirmed lost. */
export interface GroundLoss {
  name: string
  team: GroundTeam
  /** The pilot's network id; null when nobody is credited. */
  killerId: string | null
}

export interface GroundWorld {
  /** The unit while it stands in this world. */
  standingGroundUnit(id: string): { name: string; team: GroundTeam } | undefined
  /** False when the unit is not in this world. */
  applyServerGroundState(change: GroundDelta): boolean
}

export class BattlefieldSync {
  private readonly waiting = new Map<string, GroundDelta>()

  constructor(private readonly world: GroundWorld, private readonly localSourceId: string) {}

  /**
   * Call every tick, also with nothing new: a waiting unit may have appeared.
   * Returns the losses that happened in this world now, each one once.
   */
  sync(changes: readonly GroundDelta[], localPlayerId: string | null): GroundLoss[] {
    const losses: GroundLoss[] = []
    for (const [id, change] of this.waiting) {
      if (this.apply(change, localPlayerId, losses)) this.waiting.delete(id)
    }
    for (const change of changes) {
      // Weapons and kill credit know the local pilot by his source id.
      const own = change.killerId !== null && change.killerId === localPlayerId
      const local = own ? { ...change, killerId: this.localSourceId } : change
      if (!this.apply(local, localPlayerId, losses)) this.keep(local)
    }
    return losses
  }

  /** False when the unit is not in this world. */
  private apply(change: GroundDelta, localPlayerId: string | null, losses: GroundLoss[]): boolean {
    // Looked up first: a unit already down or wrecked is no news.
    const unit = change.destroyed ? this.world.standingGroundUnit(change.id) : undefined
    if (!this.world.applyServerGroundState(change)) return false
    if (unit) {
      const killerId = change.killerId === this.localSourceId ? localPlayerId : change.killerId
      losses.push({ ...unit, killerId })
    }
    return true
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
