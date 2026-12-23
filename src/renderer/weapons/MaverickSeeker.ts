import type { GroundTarget } from '../entities/GroundTarget'
import { maverickMode, type MaverickMode } from '../data/weapons/agm65'
import { LAUNCH_REFUSAL, type LaunchRefusal } from '../combat/CombatEvents'

/** A vehicle this close to a held ground point or laser spot is what the pilot means. */
export const MAVERICK_POINT_RADIUS_M = 30

export interface MaverickSeeker {
  weaponId: string
  mode: MaverickMode
  source: 'POD' | 'BORESIGHT'
  target: GroundTarget | null
  text: string
  refusal: LaunchRefusal | null
}

interface GameSeekerInput {
  weaponId: string
  night: boolean
  boresight: GroundTarget | null
  podTrack: GroundTarget | null
  usePodView: boolean
  code: number
  matchesMark: (vehicle: GroundTarget) => boolean
}

/** Readiness from game markers and the scenario's lighting preset. */
export function resolveMaverickSeeker(input: GameSeekerInput): MaverickSeeker | null {
  const { weaponId, night, boresight, podTrack, usePodView, code, matchesMark } = input
  const mode = maverickMode(weaponId)
  if (!mode) return null
  const target = usePodView ? podTrack : boresight
  const source = usePodView ? 'POD' : 'BORESIGHT'
  const result: MaverickSeeker = { weaponId, mode, source, target, text: 'LOCK', refusal: null }
  if (mode === 'TV' && night) {
    return { ...result, text: 'NEEDS DAYLIGHT', refusal: LAUNCH_REFUSAL.NEEDS_DAYLIGHT }
  }
  if (mode === 'LASER' && (!target || !matchesMark(target))) {
    return { ...result, text: `NO SPOT ${code}`, refusal: LAUNCH_REFUSAL.NO_SPOT }
  }
  if (!target) return { ...result, text: 'NO LOCK', refusal: LAUNCH_REFUSAL.NO_LOCK }
  return result
}
