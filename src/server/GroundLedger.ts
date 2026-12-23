/**
 * The only authoritative ground health in a session. Plain state, driven by
 * GameServer. Health and armour come from the server's own table, never from a
 * message. Imports nothing outside src/shared.
 */
import { armouredDamage, GROUND_UNIT_RULES, type GroundUnitRule } from '../shared/combat/groundRules'
import type { GroundDelta, GroundHit, GroundManifestUnit, Team } from '../shared/network/MultiplayerTypes'
import type { GroundTargetId } from '../shared/registry/ids'

/** Health left by rounding alone counts as none. */
const DESTROYED_HP = 1e-6

export interface LedgerUnit {
  readonly rule: Readonly<GroundUnitRule>
  readonly team: Team
  readonly positionNED: [number, number, number]
  hp: number
  destroyed: boolean
  killerId: string | null
}

export class GroundLedger {
  private readonly units = new Map<string, LedgerUnit>()

  /** A match takes one unit list. */
  get loaded(): boolean {
    return this.units.size > 0
  }

  /** The list must have passed isValidGroundManifest. */
  load(units: readonly GroundManifestUnit[]): void {
    this.reset()
    for (const { id, unitType, team, positionNED } of units) {
      const rule = GROUND_UNIT_RULES[unitType as GroundTargetId]
      this.units.set(id, { rule, team, positionNED, hp: rule.hpMax, destroyed: false, killerId: null })
    }
  }

  /** What changed, or null when the hit did nothing. */
  applyHit({ targetId, kind, raw }: GroundHit, sender: string): GroundDelta | null {
    const unit = this.units.get(targetId)
    if (!unit || unit.destroyed) return null
    const dealt = armouredDamage(raw, kind, unit.rule.armour)
    if (!(dealt > 0)) return null
    unit.hp -= dealt
    if (unit.hp <= DESTROYED_HP) {
      unit.hp = 0
      unit.destroyed = true
      unit.killerId = sender
    }
    return { id: targetId, hp: unit.hp, destroyed: unit.destroyed, killerId: unit.killerId, kind }
  }

  get(id: string): Readonly<LedgerUnit> | undefined {
    return this.units.get(id)
  }

  reset(): void {
    this.units.clear()
  }
}
