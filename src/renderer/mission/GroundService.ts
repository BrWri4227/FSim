/**
 * Rearming and refuelling between flights: a jet that has flown, landed safely
 * on an airfield or the carrier and stopped gets back the load it launched with,
 * then fuel. One service per landing, on sim time, with nothing else about the
 * sortie touched. Battle damage stays.
 */
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import { buildAirbaseLayout, RWY_HALF_W, type Pavement } from '../scene/airbase/AirbaseLayout'
import { overDeck } from '../scene/Carrier'
import { HOME, nearestField } from '../scene/Fields'
import type { AircraftState } from '../types/aircraft'
import type { LoadedStore } from '../types/weapons'
import type { Touchdown } from './Practice'

export interface ServiceTimes {
  rearmSec: number
  /** From empty to the launch load, drop tanks included. */
  refuelSec: number
}
export const SOLO_SERVICE: ServiceTimes = { rearmSec: 10, refuelSec: 30 }
/** Quicker in a session, where a respawn hands out a full jet after five seconds. */
export const SESSION_SERVICE: ServiceTimes = { rearmSec: 5, refuelSec: 15 }

/** Ground speed that still counts as stopped (m/s). */
export const SERVICE_STOP_MS = 1
/** Height above the ground that counts as having flown (m). */
const FLOWN_AGL_M = 30
/** Float slack so ten seconds of fixed ticks is ten seconds. */
const EPS = 1e-9

export interface ServiceSample {
  jet: Pick<AircraftState, 'positionNED' | 'velocityNED' | 'onGround' | 'ejected'>
  aglM: number
  /** `safeLanding`'s or `safeTrap`'s verdict; it is not given off the runway. */
  safe: boolean
  touchdown: Touchdown | undefined
  /** False while the mission is being decided or left: there is nothing to go back to. */
  open: boolean
}

export interface Expended {
  gunRoundsFired: number
  flaresUsed: number
  chaffUsed: number
}

type ServicedJet = Pick<PlayerAircraft,
  'snapshotLoadout' | 'restoreLoadout' | 'restoreCountermeasures' | 'refuel' | 'launchFuelKg' | 'totalFuelKg' | 'gun' | 'cmds'>

/** The apron FieldScenery draws beside each satellite runway, from its centre. */
const SATELLITE_APRON = { e0: 67.5, e1: 242.5, halfN: 255 }

let homePavement: Pavement[] | null = null

/** Is this spot somewhere the ground crew works: an airfield's pavement or the ship's deck? */
export function atServicePoint(north: number, east: number): boolean {
  if (overDeck(north, east)) return true
  const field = nearestField(north, east)
  if (field !== HOME) {
    const n = Math.abs(north - field.north), e = east - field.east
    return (Math.abs(e) <= RWY_HALF_W && n <= field.half) ||
      (e >= SATELLITE_APRON.e0 && e <= SATELLITE_APRON.e1 && n <= SATELLITE_APRON.halfN)
  }
  homePavement ??= buildAirbaseLayout().pavements
  return homePavement.some(p => north >= p.n0 && north <= p.n1 && east >= p.e0 && east <= p.e1)
}

export class GroundService {
  /** The load as launched, taken before anything was spent from it. */
  private readonly manifest: LoadedStore[]
  private readonly launch: { gun: number; flares: number; chaff: number }
  /** Used from loads that have since been replaced. */
  private readonly banked: Expended = { gunRoundsFired: 0, flaresUsed: 0, chaffUsed: 0 }
  /** Airborne since launch or since the last landing that earned a service. */
  private flown = false
  /** The landing being served; the landing record makes a new one per landing. */
  private landing: Touchdown | null = null
  /** On the ground after that landing: taxiing off the runway keeps it. */
  private down = false
  private stage: 'rearm' | 'refuel' | 'done' = 'done'
  private elapsedSec = 0
  private status: string | null = null

  constructor(private readonly player: ServicedJet, private readonly times: ServiceTimes = SOLO_SERVICE) {
    this.manifest = player.snapshotLoadout()
    this.launch = this.aboard()
  }

  /** The HUD line while a service is offered or running. */
  get line(): string | null {
    return this.status
  }

  /** Everything fired and dropped since launch, over every load. */
  expended(): Expended {
    const now = this.aboard()
    return {
      gunRoundsFired: this.banked.gunRoundsFired + this.launch.gun - now.gun,
      flaresUsed: this.banked.flaresUsed + this.launch.flares - now.flares,
      chaffUsed: this.banked.chaffUsed + this.launch.chaff - now.chaff,
    }
  }

  /** Call just before the pilot is given a fresh jet: its landing and its spent load are gone. */
  newJet(): void {
    this.bank()
    this.flown = false
    this.down = false
    this.stage = 'done'
    this.cancel()
  }

  /** One tick of sim time. Returns a caption on the tick a stage ends. */
  update(dtSec: number, { jet, aglM, safe, touchdown, open }: ServiceSample): string | null {
    if (!jet.onGround) {
      this.down = false
      if (aglM > FLOWN_AGL_M) this.flown = true
    } else if (safe && touchdown) {
      if (this.flown && touchdown !== this.landing) {
        this.landing = touchdown
        this.stage = 'rearm'
        this.flown = false
      }
      this.down = touchdown === this.landing
    }
    if (!open || jet.ejected || !this.down || this.stage === 'done' ||
        !atServicePoint(jet.positionNED[0], jet.positionNED[1])) {
      this.cancel()
      return null
    }
    if (Math.hypot(jet.velocityNED[0], jet.velocityNED[1]) > SERVICE_STOP_MS) {
      this.cancel()
      if (this.stage === 'rearm') this.status = 'REARM AND REFUEL   STOP TO BEGIN'
      return null
    }
    return this.stage === 'rearm' ? this.rearm(dtSec) : this.refuel(dtSec)
  }

  private rearm(dtSec: number): string | null {
    this.elapsedSec += dtSec
    const leftSec = this.times.rearmSec - this.elapsedSec
    if (leftSec > EPS) {
      this.status = `REARMING ${Math.ceil(leftSec - EPS)} S   HOLD STILL`
      return null
    }
    this.bank()
    const restored = this.player.restoreLoadout(this.manifest)
    // The gun is only filled with the stores. What was not replaced is still counted as aboard.
    if (!restored) this.banked.gunRoundsFired -= this.launch.gun - this.aboard().gun
    this.player.restoreCountermeasures()
    this.cancel()
    this.stage = this.player.totalFuelKg < this.player.launchFuelKg ? 'refuel' : 'done'
    return restored ? 'REARMED' : 'REARM REFUSED'
  }

  private refuel(dtSec: number): string | null {
    const target = this.player.launchFuelKg
    if (this.player.refuel(target / this.times.refuelSec * dtSec)) {
      this.stage = 'done'
      this.cancel()
      return 'REFUELED'
    }
    this.status = `REFUELING ${Math.floor(this.player.totalFuelKg / target * 100)}%   TAXI WHEN READY`
    return null
  }

  private cancel(): void {
    this.elapsedSec = 0
    this.status = null
  }

  private aboard(): { gun: number; flares: number; chaff: number } {
    const { gun, cmds } = this.player
    return { gun: gun.getRoundsRemaining(), flares: cmds.flareCount, chaff: cmds.chaffCount }
  }

  private bank(): void {
    Object.assign(this.banked, this.expended())
  }
}
