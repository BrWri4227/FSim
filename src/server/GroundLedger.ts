import type { GroundDelta, GroundHit, GroundManifestUnit } from '../shared/network/MultiplayerTypes'

export class GroundLedger {
  load(_units: readonly GroundManifestUnit[]): void {}

  applyHit(_hit: GroundHit, _sender: string): GroundDelta | null {
    return null
  }
}
