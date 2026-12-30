import { F16C } from './f16c'
import { F15C } from './f15c'
import { FA18C } from './fa18c'
import { FA18E } from './fa18e'
import { F22 } from './f22'
import { F35A } from './f35a'
import { MIG29 } from './mig29'
import { SU27 } from './su27'
import { SU35 } from './su35'
import { SU57 } from './su57'
import { A10C } from './a10c'
import { B738 } from './b738'
import type { AircraftSpec } from '../../types/aircraft'

export { sustainedTurnRateRefDegS } from './turnPerformance'

export const AIRCRAFT_ROSTER: AircraftSpec[] = [
  F22, F35A, F16C, F15C, FA18C, FA18E, MIG29, SU57, SU27, SU35, A10C, B738,
]

/** The lobby offers the same aircraft in the same order as the solo picker. */
export const MULTIPLAYER_ROSTER = AIRCRAFT_ROSTER

/** The aircraft that can fly a mission. */
export function missionRoster(scenario: { aircraftIds?: readonly string[] }): readonly AircraftSpec[] {
  const ids = scenario.aircraftIds
  return ids ? AIRCRAFT_ROSTER.filter(spec => ids.includes(spec.id)) : AIRCRAFT_ROSTER
}

export function getAircraftById(id: string): AircraftSpec | null {
  return AIRCRAFT_ROSTER.find(spec => spec.id === id) ?? null
}
