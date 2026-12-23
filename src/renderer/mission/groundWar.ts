import type { ScenarioDescriptor, ScenarioGroundSpawn } from '../types/mission'

const FORCE_CENTER_M = 12000
const UNIT_SPACING_M = 200
const FORCE_COLUMNS = 5
const FORCE_COMPOSITION = [
  ['ural', 4], ['t90', 4], ['bmp2', 2], ['zsu234', 2], ['zu232', 1], ['sa8', 1], ['sa13', 1],
] as const

const unitTypes = FORCE_COMPOSITION.flatMap(([type, count]) => Array.from({ length: count }, () => type))
const forceRows = Math.ceil(unitTypes.length / FORCE_COLUMNS)
const blue: ScenarioGroundSpawn[] = unitTypes.map((targetId, index) => ({
  targetId,
  team: 'BLUE',
  group: 'blue_ground_force',
  headingDeg: 0,
  offsetM: {
    forward: -FORCE_CENTER_M + (Math.floor(index / FORCE_COLUMNS) - (forceRows - 1) / 2) * UNIT_SPACING_M,
    right: (index % FORCE_COLUMNS - (FORCE_COLUMNS - 1) / 2) * UNIT_SPACING_M,
  },
}))
const red: ScenarioGroundSpawn[] = blue.map(unit => ({
  ...unit,
  team: 'RED',
  group: 'red_ground_force',
  headingDeg: 180,
  offsetM: { forward: -unit.offsetM.forward, right: -unit.offsetM.right },
}))

export const GROUND_WAR: ScenarioDescriptor = {
  id: 'ground_war',
  name: 'Ground War',
  description: 'Two teams fly over a battlefield with equal ground forces.',
  briefing: 'Your ground force is ahead of your start line. The opposing team has the same units on the far side.',
  multiplayer: 'versus',
  multiplayerOnly: true,
  playerSpawn: { positionNED: [0, 0, -5000], velocityNED: [250, 0, 0] },
  enemies: [],
  wingmen: [],
  groundTargets: [...blue, ...red],
  objectives: [],
  winConditions: [],
  loseConditions: ['player_killed', 'player_ejected'],
  timeOfDay: 'DAY',
  weather: 'CLEAR',
}
