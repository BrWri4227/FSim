import { buildPreset, type LoadoutPreset } from '../data/hardpoints/presets'
import { weaponFamily } from '../mission/cas/attackRules'
import { recommendedPicks } from '../mission/recommendations'
import type { AircraftSpec } from '../types/aircraft'

export interface LobbyLoad {
  spec: AircraftSpec
  preset: LoadoutPreset
}

const sameLoad = (a: LobbyLoad, b: LobbyLoad): boolean => a.spec === b.spec && a.preset === b.preset

const canHitGround = ({ spec, preset }: LobbyLoad): boolean =>
  Object.values(buildPreset(spec, preset)).some(selection => {
    const family = weaponFamily(selection.split('*')[0]!)
    return family !== null && family !== 'aam'
  })

/**
 * Keeps a pilot from starting a ground-attack mission with only air-to-air missiles.
 * Those are the missions whose first recommended load has ground weapons.
 *
 * Acts once each time the host's mission changes, so whatever the pilot picks
 * afterwards stands. His own load comes back when the session leaves such missions.
 */
export class GroundDefaultLoad {
  private scenarioId: string | null = null
  private swap: { own: LobbyLoad; given: LobbyLoad } | null = null

  /** The load to carry into this mission: the current one, unless it has to change. */
  forMission(scenario: { id: string }, current: LobbyLoad): LobbyLoad {
    if (scenario.id === this.scenarioId) return current
    this.scenarioId = scenario.id
    const own = this.swap && sameLoad(current, this.swap.given) ? this.swap.own : current
    this.swap = null
    // The lobby launches whole presets, so a pick with changed stations is no use here.
    const pick = recommendedPicks(scenario).find(p => p.exactPreset)
    if (!pick || !canHitGround(pick) || canHitGround(own)) return own
    const given = { spec: pick.spec, preset: pick.preset }
    this.swap = { own, given }
    return given
  }
}
