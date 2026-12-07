import type { Vec3 } from '../types/common'

/**
 * One countermeasure program: how many releases each key press buys, and how
 * far apart they go. Flares release in pairs (one per side), chaff singly.
 *
 * Real dispensers are driven this way — the pilot picks a program before the
 * fight and one press runs the whole sequence — so a defence is a decision
 * (which program, when) rather than how fast a key can be mashed.
 */
export interface CMDSProgram {
  /** Short label for the HUD and EW page. */
  name: string
  flarePairs: number
  flareIntervalSec: number
  chaff: number
  chaffIntervalSec: number
}

export const CMDS_PROGRAMS: readonly CMDSProgram[] = [
  // P1 matches the old hold-to-dispense behaviour: one pair every half second.
  { name: 'P1 SGL',  flarePairs: 1, flareIntervalSec: 0.5,  chaff: 1, chaffIntervalSec: 0.25 },
  // Short, dense burst for a missile already close — spends stock fast.
  { name: 'P2 BRST', flarePairs: 4, flareIntervalSec: 0.25, chaff: 4, chaffIntervalSec: 0.2 },
  // Spread-out release to cover a long defensive turn.
  { name: 'P3 LONG', flarePairs: 6, flareIntervalSec: 0.6,  chaff: 6, chaffIntervalSec: 0.5 },
]

/**
 * MAN: only the pilot's keys run a program.
 * SEMI: the missile warning system also starts the selected program when it
 * first sees an inbound missile inside {@link MWS_TRIGGER_RANGE_M}.
 */
export type CMDSMode = 'MAN' | 'SEMI'

/** Range at which a newly seen inbound missile triggers a SEMI-mode release. */
export const MWS_TRIGGER_RANGE_M = 10_000

export interface MwsThreat {
  id: string
  positionNED: Vec3
  /** Seeker type when known (local missiles); remote missiles arrive without it. */
  guidance?: 'IR' | 'RADAR'
}

export interface CMDSRelease {
  flare: boolean
  chaff: boolean
}

/**
 * Sequencer between the pilot (or the MWS) and the dispenser.
 *
 * It decides *when* a flare pair or chaff bundle goes; {@link CMDS} still owns
 * the stock and the decoys themselves. Flare and chaff halves of a program run
 * independently, so an IR and a radar shot can be defended at the same time.
 */
export class CMDSProgrammer {
  programIndex = 0
  mode: CMDSMode = 'MAN'

  private flareLeft = 0
  private flareTimer = 0
  private chaffLeft = 0
  private chaffTimer = 0
  /** Missiles the MWS has already reacted to, so each one triggers once. */
  private seenThreats = new Set<string>()

  get program(): CMDSProgram {
    return CMDS_PROGRAMS[this.programIndex]!
  }

  /** True while either half of a program is still releasing. */
  get running(): boolean {
    return this.flareLeft > 0 || this.chaffLeft > 0
  }

  cycleProgram(): void {
    this.programIndex = (this.programIndex + 1) % CMDS_PROGRAMS.length
  }

  cycleMode(): void {
    this.mode = this.mode === 'MAN' ? 'SEMI' : 'MAN'
  }

  /** Start the flare half of the selected program, unless one is already running. */
  startFlares(): void {
    if (this.flareLeft > 0) return
    this.flareLeft = this.program.flarePairs
    this.flareTimer = Math.min(this.flareTimer, 0)
  }

  /** Start the chaff half of the selected program, unless one is already running. */
  startChaff(): void {
    if (this.chaffLeft > 0) return
    this.chaffLeft = this.program.chaff
    this.chaffTimer = Math.min(this.chaffTimer, 0)
  }

  /**
   * Feed the MWS picture. In SEMI mode a missile seen for the first time inside
   * trigger range starts the program half that defeats it: flares for an IR
   * shot, chaff for a radar shot, both when the seeker type is unknown.
   */
  notifyThreats(threats: readonly MwsThreat[], ownPositionNED: Vec3): void {
    const present = new Set<string>()
    for (const t of threats) {
      present.add(t.id)
      if (this.seenThreats.has(t.id)) continue
      const dx = t.positionNED[0] - ownPositionNED[0]
      const dy = t.positionNED[1] - ownPositionNED[1]
      const dz = t.positionNED[2] - ownPositionNED[2]
      if (dx * dx + dy * dy + dz * dz > MWS_TRIGGER_RANGE_M * MWS_TRIGGER_RANGE_M) continue
      this.seenThreats.add(t.id)
      if (this.mode !== 'SEMI') continue
      if (t.guidance !== 'RADAR') this.startFlares()
      if (t.guidance !== 'IR') this.startChaff()
    }
    // Forget missiles that are gone so the set cannot grow for a whole sortie.
    for (const id of this.seenThreats) if (!present.has(id)) this.seenThreats.delete(id)
  }

  /**
   * Advance the sequencer. A held key restarts its program as soon as the
   * previous one finishes and its interval has elapsed, so holding the key in
   * P1 behaves exactly like the old hold-to-dispense.
   */
  update(dt: number, held: CMDSRelease): CMDSRelease {
    if (held.flare && this.flareLeft === 0 && this.flareTimer <= 0) this.startFlares()
    if (held.chaff && this.chaffLeft === 0 && this.chaffTimer <= 0) this.startChaff()

    const out: CMDSRelease = { flare: false, chaff: false }
    this.flareTimer -= dt
    this.chaffTimer -= dt
    if (this.flareLeft > 0 && this.flareTimer <= 0) {
      out.flare = true
      this.flareLeft--
      this.flareTimer = this.program.flareIntervalSec
    }
    if (this.chaffLeft > 0 && this.chaffTimer <= 0) {
      out.chaff = true
      this.chaffLeft--
      this.chaffTimer = this.program.chaffIntervalSec
    }
    return out
  }

  /** Abort a running program: the dispenser is empty or the aircraft was rearmed. */
  stopFlares(): void { this.flareLeft = 0 }
  stopChaff(): void { this.chaffLeft = 0 }

  reset(): void {
    this.flareLeft = this.chaffLeft = 0
    this.flareTimer = this.chaffTimer = 0
    this.seenThreats.clear()
  }
}
