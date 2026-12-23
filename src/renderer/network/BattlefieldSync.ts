import type { EntityManager } from '../entities/EntityManager'
import type { GroundDelta } from './MultiplayerTypes'

export class BattlefieldSync {
  constructor(_world: EntityManager, _localSourceId: string) {}

  sync(_changes: readonly GroundDelta[], _localPlayerId: string | null): void {}
}
