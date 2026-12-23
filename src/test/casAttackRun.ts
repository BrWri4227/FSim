/**
 * A CAS sortie (Open Field unless told otherwise) set up to attack, with every
 * combat event kept in order. It is the casOpenField harness: the real spawner,
 * weapon systems, event bus and sim clock, and a radio that records each
 * request. `drop`, `maverick` and `strafe` press the jet's own buttons. Files
 * using it mock the explosion pools and the kneeboard, as for casOpenField.
 */
import type { CombatEvent } from '../renderer/combat/CombatEvents'
import { OPEN_FIELD } from '../renderer/mission/scenarios'
import type { ScenarioDescriptor } from '../renderer/types/mission'
import { attacker } from './casAttack'
import { casSortie } from './casOpenField'
import type { SortieOptions } from './casSession'

export async function createAttackRun(scenario: ScenarioDescriptor = OPEN_FIELD, options: SortieOptions = {}) {
  const s = await casSortie(scenario, options)
  const events: CombatEvent[] = []
  s.bus.onAny(e => events.push(e))
  /** The events of one kind so far, oldest first. */
  const of = <K extends CombatEvent['kind']>(kind: K) =>
    events.filter((e): e is Extract<CombatEvent, { kind: K }> => e.kind === kind)

  const tanksOf = () => s.units.filter(u => u.spec.id === 't90')

  return { ...s, ...attacker(s), events, of, tanksOf }
}
