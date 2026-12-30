import type { AircraftSpec, AircraftState } from '../types/aircraft'

/** The state the cameras need: a pose. The rest is there for a jet being flown, and missing in a replay. */
export type ViewedState = Pick<AircraftState, 'positionNED' | 'attitudeQuat'> & Partial<AircraftState>

/** What a camera looks from or at: the player's jet, or one played back from a recording. */
export interface ViewedJet {
  readonly spec: Pick<AircraftSpec, 'pilotEyePointM' | 'cockpitFovDeg'> & Partial<Pick<AircraftSpec, 'mass'>>
  readonly state: ViewedState
}
