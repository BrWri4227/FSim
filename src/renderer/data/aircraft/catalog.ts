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
import type { AircraftSpec } from '../../types/aircraft'

export { sustainedTurnRateRefDegS } from './turnPerformance'

export const AIRCRAFT_ROSTER: AircraftSpec[] = [
  F22, F35A, F16C, F15C, FA18C, FA18E, MIG29, SU57, SU27, SU35, A10C,
]

/**
 * Aircraft the multiplayer lobby offers. The A-10C is single-player only until
 * the multiplayer integration phase (MP-01): the lobby, the server's per-match
 * state and the wire protocol have not been taught about it, so the lobby
 * picker must not list it even though the shared id registry knows the id.
 */
export const MULTIPLAYER_ROSTER: AircraftSpec[] = AIRCRAFT_ROSTER.filter(spec => spec.id !== 'a10c')

export function getAircraftById(id: string): AircraftSpec | null {
  return AIRCRAFT_ROSTER.find(spec => spec.id === id) ?? null
}
