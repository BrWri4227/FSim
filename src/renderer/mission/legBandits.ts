import type { ScenarioEnemySpawn } from '../types/mission'

/** How much further out each round of copies starts. */
const ROUND_STEP_M = 2000

/**
 * The bandits of an air fight with `count` of them: the solo ones, then copies
 * of them in turn, so a bigger team meets the same types from the same side.
 */
export function legBandits(enemies: readonly ScenarioEnemySpawn[], count: number): ScenarioEnemySpawn[] {
  if (enemies.length === 0) return []
  return Array.from({ length: count }, (_, i) => {
    const solo = enemies[i % enemies.length]!
    const round = Math.floor(i / enemies.length)
    return { ...solo, offsetM: { ...solo.offsetM, forward: solo.offsetM.forward + round * ROUND_STEP_M } }
  })
}
