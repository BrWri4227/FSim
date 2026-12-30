/**
 * The only authoritative ground health in a session. Plain state, driven by
 * GameServer. Health and armour come from the server's own table, never from a
 * message. Imports nothing outside src/shared.
 */
import {
  armouredDamage, GROUND_UNIT_RULES, MAX_GROUND_RANGE_M, MAX_RAW_DAMAGE, type GroundUnitRule,
} from '../shared/combat/groundRules'
import type {
  CasTally, GroundDelta, GroundHit, GroundManifestUnit, GroundSnapshotUnit, GroundSpawnRole, NetGroundAmmo, Team,
} from '../shared/network/MultiplayerTypes'
import { HIT_RANGE_SLACK_M } from '../shared/network/validation'
import type { GroundTargetId } from '../shared/registry/ids'

/** Health left by rounding alone counts as none. */
const DESTROYED_HP = 1e-6

export interface LedgerUnit {
  readonly unitType: string
  readonly rule: Readonly<GroundUnitRule>
  readonly team: Team
  readonly positionNED: [number, number, number]
  /** The mission phase it belongs to, if any. */
  readonly phaseId: string | null
  /** Only in a CAS mission. */
  readonly role: GroundSpawnRole | null
  hp: number
  destroyed: boolean
  killerId: string | null
  /** SAM rounds left; undefined for a unit that carries no limited number. */
  sam?: number
  /** Gun rounds left; undefined until reported, which means full. */
  gun?: number
}

/** Who claims a hit, as the server knows him. */
export interface GroundShooter {
  id: string
  team: Team
  /** Last reported position, dead or alive; null when he has none. */
  positionNED: readonly [number, number, number] | null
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
    for (const { id, unitType, team, positionNED, phaseId, role = null } of units) {
      const rule = GROUND_UNIT_RULES[unitType as GroundTargetId]
      const sam = rule.samRounds
      this.units.set(id, {
        unitType, rule, team, positionNED, phaseId, role, hp: rule.hpMax, destroyed: false, killerId: null, sam,
      })
    }
  }

  /** What changed, or null when the hit did nothing. A claim above what the weapon can do is cut. */
  applyHit({ targetId, kind, raw, rounds }: GroundHit, shooter: GroundShooter, friendlyHits: boolean): GroundDelta | null {
    const unit = this.units.get(targetId)
    if (!unit || unit.destroyed) return null
    const from = shooter.positionNED
    if (!from || (!friendlyHits && unit.team === shooter.team)) return null
    const distanceM = Math.hypot(from[0] - unit.positionNED[0], from[1] - unit.positionNED[1])
    if (distanceM > MAX_GROUND_RANGE_M[kind] + HIT_RANGE_SLACK_M) return null
    const dealt = armouredDamage(Math.min(raw, rounds * MAX_RAW_DAMAGE[kind]), kind, unit.rule.armour)
    if (!(dealt > 0)) return null
    unit.hp -= dealt
    if (unit.hp <= DESTROYED_HP) {
      unit.hp = 0
      unit.destroyed = true
      unit.killerId = shooter.id
    }
    return { id: targetId, hp: unit.hp, destroyed: unit.destroyed, killerId: unit.killerId, kind }
  }

  /**
   * What the battlefield's owner says its units have left. A count only ever goes
   * down during a match. The list must have passed isValidGroundFire.
   */
  reportAmmo(ammo: readonly NetGroundAmmo[]): void {
    for (const { unitId, sam, gun } of ammo) {
      const unit = this.units.get(unitId)
      if (!unit) continue
      if (sam !== undefined && unit.sam !== undefined) unit.sam = Math.min(unit.sam, sam)
      if (gun !== undefined) unit.gun = Math.min(unit.gun ?? gun, gun)
    }
  }

  /** Every unit that is not full, for the next owner. */
  ammo(): NetGroundAmmo[] {
    const out: NetGroundAmmo[] = []
    for (const [unitId, { rule, sam, gun }] of this.units) {
      const spent = sam !== rule.samRounds
      if (spent || gun !== undefined) out.push({ unitId, ...(spent && { sam }), ...(gun !== undefined && { gun }) })
    }
    return out
  }

  get(id: string): Readonly<LedgerUnit> | undefined {
    return this.units.get(id)
  }

  /** Every unit that is not at full health. */
  snapshot(): GroundSnapshotUnit[] {
    const units: GroundSnapshotUnit[] = []
    for (const [id, { hp, destroyed, rule }] of this.units) if (hp < rule.hpMax) units.push([id, hp, destroyed])
    return units
  }

  /** A task's targets that pass the test, by type, in the unit list's order. */
  targetTally(phaseId: string, counts: (unit: Readonly<LedgerUnit>) => boolean): CasTally[] {
    const tally = new Map<string, number>()
    for (const unit of this.units.values()) {
      if (unit.role !== 'TARGET' || unit.phaseId !== phaseId || !counts(unit)) continue
      tally.set(unit.unitType, (tally.get(unit.unitType) ?? 0) + 1)
    }
    return [...tally].map(([targetId, count]) => ({ targetId, count }))
  }

  /** Units of a side still standing. */
  aliveCount(side: Team): number {
    let count = 0
    for (const unit of this.units.values()) if (unit.team === side && !unit.destroyed) count++
    return count
  }

  /** Whether the unit list gave this side anything to lose. */
  hadUnits(side: Team): boolean {
    for (const unit of this.units.values()) if (unit.team === side) return true
    return false
  }

  reset(): void {
    this.units.clear()
  }
}
