/**
 * What each store is for and what the pilot needs to use it, in plain words.
 *
 * Limits come from the weapon data, and keys from the pilot's own bindings, so
 * neither goes stale. The rules described are the ones enforced by
 * PlayerAircraft.fireMissile, AirToGroundRelease and MaverickSeeker.
 */
import { hasOnboardRadar } from '../data/aircraft/capabilities'
import { maverickMode } from '../data/weapons/agm65'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import { getFuelTankSpec } from '../data/weapons/fuelTanks'
import { A10_POD_ID, getLoadoutStore } from '../data/weapons/groundStores'
import { ROCKET_SPECS } from '../data/weapons/rockets'
import { parseStationSelection } from '../data/weapons/stationLoadout'
import { keyLabel, preferences, type Action } from '../input/PilotPreferences'
import type { AircraftSpec } from '../types/aircraft'
import type { MissileSpec } from '../types/weapons'
import { AGM_MAX_RANGE_M, AGM_TARGET_CONE_DEG } from '../weapons/AirToGroundRelease'
import { AUTO_LASE_SEC } from '../weapons/laserGuidance'
import { MAVERICK_POINT_RADIUS_M } from '../weapons/MaverickSeeker'
import { WP_MARK_SEC } from '../weapons/RocketSystem'
import { BORESIGHT_CONE_DEG } from '../weapons/SeekerCue'
import { element } from './PilotOptions'

/** The jet, load and mission the stores would be used in. */
export interface StoreGuideContext {
  spec: AircraftSpec
  /** Every station's choice, as saved: `mk82*3`, `none`. */
  selections: readonly string[]
  /** A JTAC works this mission: it gives a 9-line and may lase. */
  jtac: boolean
  night: boolean
}

export interface StoreNeed {
  text: string
  /** This load or mission cannot meet it. */
  unmet?: boolean
}

export interface StoreGuide {
  label: string
  summary: string
  needs: StoreNeed[]
}

const SUMMARIES: Readonly<Record<string, string>> = {
  aim9x: 'Short-range heat-seeker for the merge. Turns very hard and shrugs off most flares.',
  aim9m: 'Short-range heat-seeker for the merge. Turns very hard and shrugs off most flares.',
  r73: 'Short-range heat-seeker for the merge. Very agile, a little easier to decoy than an AIM-9X.',
  aim120b: 'Medium-range radar missile. Finishes the attack on its own radar.',
  aim260: 'Long-range radar missile. Flies further than an AIM-120 and is harder to fool with chaff.',
  r77: 'Medium-range radar missile. Finishes the attack on its own radar.',
  agm65: 'Infrared guided missile for tanks and vehicles, day or night. Fire and forget.',
  agm65d: 'Infrared guided missile for tanks and vehicles, day or night. Fire and forget.',
  agm65h: 'TV guided missile for tanks and vehicles, daylight only. Fire and forget.',
  agm65e: 'Laser guided missile for a vehicle that you or a JTAC has marked.',
  mk82: 'Unguided 500 lb bomb. Good against trucks, buildings and groups of vehicles.',
  gbu12: 'Laser guided 500 lb bomb. Accurate, and follows the laser if you move it.',
  gbu38: 'GPS guided 500 lb bomb. Accurate on a fixed point, but does not follow a moving target.',
  cbu87: 'Cluster bomb. Scatters bomblets over a wide area, best on groups of vehicles.',
  hydra70_he: 'Pod of unguided explosive rockets for trucks and light armour. Weak against tanks.',
  hydra70_wp: `Pod of white smoke rockets for marking a spot. The smoke lasts ${WP_MARK_SEC} s; little damage.`,
  [A10_POD_ID]: 'Camera and laser for finding, tracking and marking ground targets.',
}

const key = (action: Action): string => keyLabel(preferences.keys[action])
const km = (metres: number): string => `${Math.round(metres / 1000)} km`

/** How to put the pod on a target. */
const podKeys = (): string => `${key('tgpToggle')} for power, ${key('tgpLock')} to track`

/** Who can mark the target: the pod if one is aboard, and a JTAC. */
interface Markers {
  pod: boolean
  jtac: boolean
}

/** A need only the pod or a JTAC can meet. */
function markNeed(what: string, podText: string, jtacText: string, by: Markers): StoreNeed {
  if (by.pod) return { text: `${what}: ${podText}, or ${jtacText}.` }
  if (by.jtac) return { text: `${what}: ${jtacText}. No targeting pod is loaded.` }
  return { text: `${what}. Load a targeting pod: this mission has no JTAC.`, unmet: true }
}

const laserFrom = (): string => `the targeting pod (${podKeys()}, ${key('laserToggle')} to lase)`

function missileNeeds(missile: MissileSpec, ctx: StoreGuideContext, by: Markers): StoreNeed[] {
  const radar = hasOnboardRadar(ctx.spec)
  if (missile.category === 'IR_MISSILE') {
    const gimbal = missile.irSeeker?.gimbalLimitDeg ?? BORESIGHT_CONE_DEG
    const cue = radar ? `Look at it or lock it on radar (${key('radarLockTarget')})` : 'Look at it'
    return [
      { text: `An aircraft within ${km(missile.maxRangeM)} and ${BORESIGHT_CONE_DEG}° of the nose.` },
      { text: `${cue} to fire up to ${gimbal}° off the nose.` },
    ]
  }
  if (missile.category === 'ARH_MISSILE') {
    const active = missile.arSeeker?.terminalActivationRangeM
    return [
      {
        text: `A radar track within ${km(missile.maxRangeM)}: select one (${key('radarSelectNext')}) or lock it (${key('radarLockTarget')}).`,
        unmet: !radar,
      },
      ...(active ? [{ text: `Keep the radar on the target until the missile is ${km(active)} from it.` }] : []),
    ]
  }
  const needs: StoreNeed[] = [{
    text: `A vehicle within ${km(AGM_MAX_RANGE_M)} and ${AGM_TARGET_CONE_DEG}° of the nose${by.pod ? `, or one the targeting pod is tracking (${podKeys()})` : ''}.`,
  }]
  const mode = maverickMode(missile.id)
  if (mode === 'TV') needs.push({ text: 'Daylight. It will not lock when the time of day is night.', unmet: ctx.night })
  if (mode === 'LASER') {
    needs.push(markNeed(
      `A laser spot within ${MAVERICK_POINT_RADIUS_M} m of the vehicle, on your laser code`, laserFrom(), 'a JTAC laser', by))
  }
  return needs
}

function bombNeeds(id: string, by: Markers): StoreNeed[] {
  const bomb = BOMB_SPECS[id]!
  const needs: StoreNeed[] = []
  if (bomb.laserGuided) {
    needs.push(markNeed('A laser spot on the target until impact, on your laser code', laserFrom(), 'a JTAC laser', by))
    if (by.pod) needs.push({ text: `If the pod is tracking, the laser comes on by itself for the last ${AUTO_LASE_SEC} s.` })
  } else if (bomb.gpsGuided) {
    needs.push(markNeed('A target point before release', `the targeting pod (${podKeys()})`, 'a JTAC 9-line', by))
  } else {
    needs.push({ text: `No lock. Put the HUD impact point on the target and release (${key('fireMissile')}).` })
  }
  // With a designated point the release key only consents: stepCcrp drops the bomb.
  if (bomb.gpsGuided) {
    needs.push({ text: `Press release (${key('fireMissile')}) and fly at the point: the bomb drops by itself.` })
  } else if (by.pod) {
    needs.push({ text: `If the pod is tracking, press release (${key('fireMissile')}) and fly at the target: the bomb drops by itself.` })
  }
  if (bomb.cluster) needs.push({ text: `Release above ${bomb.cluster.functionAglM} m over the ground for the widest spread.` })
  if (bomb.armingSec) needs.push({ text: `At least ${bomb.armingSec} s of fall to arm. Dropped too low, it is a dud.` })
  return needs
}

/** What a station's choice is and needs; null for an empty station or an unknown store. */
export function storeGuide(selection: string, ctx: StoreGuideContext): StoreGuide | null {
  const { weaponId } = parseStationSelection(selection)
  const tank = getFuelTankSpec(weaponId)
  if (tank) {
    return {
      label: tank.displayName,
      summary: `${tank.fuelKg} kg of extra fuel, burned before the fuel inside the jet.`,
      needs: [{ text: `Nothing to use it. An empty tank still adds drag: tap ${key('jettison')} to drop it.` }],
    }
  }
  const store = getLoadoutStore(weaponId)
  const summary = SUMMARIES[weaponId]
  if (!store || !summary) return null

  // A pod comes with every jet but the A-10C, which has to load one.
  const by: Markers = { pod: ctx.spec.id !== 'a10c' || ctx.selections.includes(A10_POD_ID), jtac: ctx.jtac }
  const missile = Object.hasOwn(MISSILE_SPECS, weaponId) ? MISSILE_SPECS[weaponId] : undefined
  const rocket = Object.hasOwn(ROCKET_SPECS, weaponId) ? ROCKET_SPECS[weaponId] : undefined
  let needs: StoreNeed[]
  if (missile) needs = missileNeeds(missile, ctx, by)
  else if (rocket) {
    needs = [{ text: `No lock. Put the HUD impact point on the target; each press (${key('fireMissile')}) fires one of ${rocket.podRounds}.` }]
  } else if (weaponId === A10_POD_ID) {
    needs = [{
      text: `Power it (${key('tgpToggle')}), track a target in clear view (${key('tgpLock')}), then lase it (${key('laserToggle')}).`,
    }]
  } else needs = bombNeeds(weaponId, by)

  const airToAir = missile !== undefined && missile.category !== 'AGM_MISSILE'
  const othersAirToAir = ctx.selections.some(choice => {
    const category = getLoadoutStore(parseStationSelection(choice).weaponId)?.category
    return category === 'IR_MISSILE' || category === 'ARH_MISSILE'
  })
  if (!airToAir && weaponId !== A10_POD_ID && othersAirToAir && hasOnboardRadar(ctx.spec)) {
    needs.push({ text: `Radar in ground mode (${key('radarAirGround')}) to select it while you carry air-to-air missiles.` })
  }
  return { label: store.label, summary, needs }
}

/** The same words as one hover tooltip; empty for an empty station. */
export function storeTooltip(selection: string, ctx: StoreGuideContext): string {
  const guide = storeGuide(selection, ctx)
  if (!guide) return ''
  return [guide.label, guide.summary, 'To use it:', ...guide.needs.map(need => `• ${need.text}`)].join('\n')
}

/** One entry for each kind of store aboard, with what this load cannot meet in amber. */
export function storeGuideList(ctx: StoreGuideContext): HTMLElement[] {
  const kinds = new Set(ctx.selections.map(choice => parseStationSelection(choice).weaponId))
  return [...kinds].flatMap(id => {
    const guide = storeGuide(id, ctx)
    if (!guide) return []
    const entry = element('div', '', 'border-left:2px solid #226644;padding:2px 0 2px 8px;font-size:11px;line-height:1.5')
    const list = element('ul', '', 'margin:2px 0 0;padding-left:16px;color:#88bb88')
    for (const need of guide.needs) {
      list.append(element('li', need.unmet ? `NOT MET: ${need.text}` : need.text, need.unmet ? 'color:#ffc76a' : ''))
    }
    entry.append(
      element('div', guide.label, 'color:#00ff88;font-weight:bold'),
      element('div', guide.summary, 'color:#aaffcc'),
      list,
    )
    return [entry]
  })
}
