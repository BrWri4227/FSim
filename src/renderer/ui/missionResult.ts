/** What a co-op mission says of itself: the team's count, the wait for the last landings, and the result. */
import type { MissionProgress } from '../../shared/network/MultiplayerTypes'
import type { MissionObjective } from '../types/mission'

export function missionTitle(outcome: 'success' | 'failure'): 'MISSION COMPLETE' | 'MISSION FAILED' {
  return outcome === 'success' ? 'MISSION COMPLETE' : 'MISSION FAILED'
}

/** "2/3" for a kill objective of the leg being flown, else undefined. */
export function killTally({ type, targetCount }: MissionObjective, mission: MissionProgress): string | undefined {
  switch (type) {
    // A bigger team has more bandits to beat than the objective says.
    case 'destroy_enemies':
    case 'all_enemies_destroyed':
      return tally(mission.airKills, mission.bandits)
    case 'destroy_ground':
      return targetCount === undefined ? undefined : tally(mission.groundKills, targetCount)
    default:
      return undefined
  }
}

const tally = (done: number, need: number): string => `${Math.min(done, need)}/${need}`

/** How long the pilots still in the air have to land, or null outside that window. */
export function landingLine(mission: MissionProgress, serverNowMs: number, localId: string | null): string | null {
  if (mission.landByMs === null || serverNowMs >= mission.landByMs) return null
  const seconds = Math.ceil((mission.landByMs - serverNowMs) / 1000)
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return localId !== null && mission.landed.includes(localId) ? `OTHERS HAVE ${clock} TO LAND` : `LAND WITHIN ${clock}`
}
