/** Stable scenario identity across reloads and clients. */
export const MAIN_GROUND_GROUP = 'main'

export function groundUnitId(scenarioId: string, groupKey: string, index: number): string {
  if (!scenarioId || !groupKey || scenarioId.includes(':') || groupKey.includes(':')) {
    throw new Error('Ground unit IDs require nonempty, colon-free scenario and group names')
  }
  if (!Number.isSafeInteger(index) || index < 0) throw new RangeError('Invalid ground spawn index')
  return ['gt', scenarioId, groupKey, index].join(':')
}
