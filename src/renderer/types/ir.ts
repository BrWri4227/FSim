import type { Vec3 } from './common'

export interface HeatContact {
  entityId: string
  positionNED: Vec3
  heatSignatureKW: number
  velocityNED: Vec3
}

export interface FlareContact {
  positionNED: Vec3
  velocityNED: Vec3
  heatSignatureKW: number
  ageSec: number
  /** This flare's own burn time; the standard one when unset. */
  burnSec?: number
  /** Ground or deck height under it (m MSL), filled in on its first step. */
  floorM?: number
}

export interface IRSeekerState {
  gimbalAzDeg: number
  gimbalElDeg: number
  locked: boolean
  lockedEntityId: string | null
  scanMode: boolean
}

export interface HMSState {
  cursorAzDeg: number
  cursorElDeg: number
  locked: boolean
  lockedEntityId: string | null
  enabled: boolean
}
