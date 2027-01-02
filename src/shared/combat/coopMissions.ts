/**
 * The co-op missions as the server knows them: legs in order, and what each one
 * asks for. A test keeps this equal to the scenarios. Imports nothing, because
 * the server builds only src/shared.
 */

/** Objectives only the pilot's own game can see; he reports them. */
export type PersonalKind = 'takeoff' | 'reach_waypoint' | 'land' | 'intercept' | 'hail' | 'wing_rock' | 'signal_flares'

export interface CoopObjective {
  id: string
  /** `air` is every bandit of the leg. */
  kind: PersonalKind | 'air' | 'ground'
  /** Ground units to destroy; only for `ground`. */
  count?: number
}

export interface CoopLeg {
  /** The scenario phase, or null for a mission without phases. */
  id: string | null
  /** Breather after the leg before it. */
  delaySec: number
  /** Solo number of bandits. */
  bandits: number
  /** A bigger team meets no more of them. */
  fixed?: true
  objectives: readonly CoopObjective[]
}

/** How long the others have to land once a pilot is down and the rest of the leg is done. */
export const LANDING_WINDOW_MS = 180_000

/** Bandits in an air fight: the solo number for two pilots, and one more for each further pilot. */
export function banditsFor(leg: CoopLeg, pilots: number): number {
  if (leg.fixed) return leg.bandits
  return leg.bandits > 0 ? leg.bandits + Math.max(0, pilots - 2) : 0
}

const leg = (id: string | null, delaySec: number, bandits: number, ...objectives: CoopObjective[]): CoopLeg =>
  ({ id, delaySec, bandits, objectives })
const takeoff = (id: string): CoopObjective => ({ id, kind: 'takeoff' })
const reach = (id: string): CoopObjective => ({ id, kind: 'reach_waypoint' })
const land = (id: string): CoopObjective => ({ id, kind: 'land' })
const air = (id: string): CoopObjective => ({ id, kind: 'air' })
const ground = (id: string, count: number): CoopObjective => ({ id, kind: 'ground', count })

export const COOP_MISSIONS: Readonly<Record<string, readonly CoopLeg[]>> = Object.freeze({
  strike_package: [
    leg(null, 0, 1, ground('strike_ground', 2), air('kill_cap')),
  ],
  op_long_reach: [
    leg('depart', 4, 0, takeoff('lr_takeoff')),
    leg('ingress', 6, 0, reach('lr_ip')),
    leg('strike', 2, 0, ground('lr_depot', 3)),
    leg('egress', 8, 2, air('lr_migs')),
    leg('rtb', 4, 0, reach('lr_rtb'), land('lr_land')),
  ],
  iron_hand: [
    leg('push', 4, 0, reach('ih_push')),
    leg('sead', 2, 0, ground('ih_sams', 2)),
    leg('strike', 5, 0, ground('ih_column', 3)),
    leg('alert', 8, 2, air('ih_migs')),
    leg('egress', 4, 0, reach('ih_rtb')),
  ],
  valley_shield: [
    leg('ingress', 4, 0, reach('vs_ip')),
    leg('attack', 2, 0, ground('vs_column', 5)),
    leg('egress', 4, 0, reach('vs_rtb')),
  ],
  sea_lane: [
    leg('transit', 4, 0, reach('sl_coast')),
    leg('sweep', 3, 2, air('sl_screen')),
    leg('antiship', 4, 0, ground('sl_ships', 2)),
    leg('response', 10, 2, air('sl_su35')),
    leg('home', 4, 0, reach('sl_rtb')),
  ],
  base_defense: [
    leg('scramble', 4, 0, takeoff('bd_takeoff')),
    leg('wave1', 20, 2, air('bd_w1')),
    leg('wave2', 15, 2, air('bd_w2')),
    leg('wave3', 15, 2, air('bd_w3')),
    leg('recover', 4, 0, reach('bd_rtb'), land('bd_land')),
  ],
  barrier_cap: [
    leg('west', 4, 0, reach('bc_west')),
    leg('probe1', 10, 2, air('bc_probe1')),
    leg('east', 4, 0, reach('bc_east')),
    leg('probe2', 12, 3, air('bc_push')),
    leg('recover', 4, 0, reach('bc_rtb'), land('bc_land')),
  ],
  unknown_contact: [
    leg('scramble', 4, 0, takeoff('uc_takeoff')),
    leg('intercept', 6, 0, { id: 'uc_intercept', kind: 'intercept' }),
    leg('hail', 3, 0, { id: 'uc_hail', kind: 'hail' }),
    leg('signal', 8, 0, { id: 'uc_rock', kind: 'wing_rock' }),
    leg('warning', 8, 0, { id: 'uc_flares', kind: 'signal_flares' }),
    { ...leg('engage', 12, 1, air('uc_shoot')), fixed: true },
    leg('recover', 4, 0, reach('uc_rtb'), land('uc_land')),
  ],
})
