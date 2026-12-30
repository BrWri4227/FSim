/**
 * The grade of a CAS team: every pilot's passes, without a word of whose they
 * are, scored together by the solo rules. Each game works it out for itself, and
 * the order the passes come in decides nothing.
 */
import type { NetCasPass, NetCasResultPass } from '../../../shared/network/MultiplayerTypes'
import type { MissionOutcome } from '../../types/mission'
import type { TargetTally } from './CasCalls'
import type { CasTask } from './CasCatalog'
import type { CasAttacks, PassRecord } from './casDebrief'
import { scoreSortie, type CasScore } from './CasScore'

/** What the server is told of a pass. */
export function toNetPass({ passId, taskId, weapons, deviations, wrongIds, friendlyIds }: PassRecord): NetCasPass {
  return {
    passId,
    taskId,
    weapons: weapons.map(({ weaponId, family, count, onThreat, exemptWp }) =>
      ({ weaponId: family === 'gun' ? 'gun' : weaponId, family, count, onThreat, exemptWp })),
    deviations: deviations.map(deviation => deviation.kind),
    wrongIds: [...wrongIds],
    friendlyIds: [...friendlyIds],
  }
}

/** `parUnits` is the mission's own, however many fly it. */
export function scoreTeam(passes: readonly NetCasResultPass[], parUnits: number, outcome: MissionOutcome): CasScore {
  return scoreSortie(passes.map(pass => ({ ...pass, deviations: pass.deviations.map(kind => ({ kind })) })), parUnits, outcome)
}

/** The required targets of these taskings, by type. `gone`: every unit lost, by whomever. */
export function teamTargets(tasks: readonly CasTask[], gone: readonly string[]): Pick<CasAttacks, 'destroyed' | 'remaining'> {
  const tally = (lost: boolean): TargetTally[] => {
    const counts = new Map<string, number>()
    for (const { targetIds, roster } of tasks) for (const { id, targetId } of roster) {
      if (targetIds.includes(id) && gone.includes(id) === lost) counts.set(targetId, (counts.get(targetId) ?? 0) + 1)
    }
    return [...counts].map(([targetId, count]) => ({ targetId, count }))
  }
  return { destroyed: tally(true), remaining: tally(false) }
}
