/** Depot Ridge on the same harness as Open Field, with its units by role. */
import { DEPOT_RIDGE } from '../renderer/mission/scenarios'
import { casSortie } from './casOpenField'
import type { SortieOptions } from './casSession'

export async function depotSortie(options: SortieOptions = {}) {
  const s = await casSortie(DEPOT_RIDGE, options)
  const targets = s.units.filter(u => u.role === 'TARGET')
  const shelter = targets.find(u => u.spec.id === 'shelter')!
  const trucks = targets.filter(u => u.spec.id === 'ural')
  const friends = s.units.filter(u => u.role === 'FRIENDLY')
  const threats = s.units.filter(u => u.role === 'THREAT')
  return { ...s, targets, shelter, trucks, friends, threats }
}
