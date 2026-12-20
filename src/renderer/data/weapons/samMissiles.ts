import type { MissileSpec } from '../../types/weapons'

/**
 * Rounds fired by ground SAM sites. Kept out of MISSILE_SPECS (the player's
 * store catalogue and the shared WEAPON_IDS registry) so no loadout can carry
 * them and no wire format changes; MissileSystem.launch falls back to this
 * table.
 *
 * `sam_radar` stands in for the radio-command rounds of the SA-8 and SA-15:
 * guided on the site's track while the site can see the target, defeated by
 * chaff and by breaking line of sight. Figures follow 9M33M2 / 9M331
 * (Mach ~2.5, 15 kg fragmentation warhead, 10-12 km reach).
 *
 * `sam_ir` stands in for the 9M37 (SA-13) and Igla-class MANPADS: a small,
 * fast IR round with a modest warhead, defeated by flares.
 */
export const SAM_RADAR: MissileSpec = {
  id: 'sam_radar',
  displayName: 'Radar SAM',
  category: 'ARH_MISSILE',
  nation: 'RUS',
  massKg: 167,
  dragCd: 0.35,
  flightDragFactor: 2.2,
  bodyDiameterM: 0.235,
  maxThrustN: 42000,
  burnTimeSec: 5,
  maxGOverload: 30,
  maxSpeedMach: 2.7,
  proxFuseRadiusM: 12,
  lethalRadiusM: 11,
  maxRangeM: 15000,
  batteryLifeSec: 30,
  navigationConstant: 4,
  arSeeker: {
    peakPowerW: 150,
    antennaGainDB: 28,
    frequencyGHz: 10,
    // Command guidance: the "seeker" is the site's radar, so it is on from launch.
    terminalActivationRangeM: 20000,
  },
  dataLinkUpdateHz: 5,
  eccmResistance: 0.35,
}

export const SAM_IR: MissileSpec = {
  id: 'sam_ir',
  displayName: 'IR SAM',
  category: 'IR_MISSILE',
  nation: 'RUS',
  massKg: 40,
  dragCd: 0.35,
  flightDragFactor: 2.6,
  bodyDiameterM: 0.12,
  maxThrustN: 14000,
  burnTimeSec: 2.5,
  maxGOverload: 25,
  maxSpeedMach: 2.0,
  proxFuseRadiusM: 4,
  lethalRadiusM: 5,
  maxRangeM: 6000,
  batteryLifeSec: 16,
  navigationConstant: 4,
  irSeeker: {
    gimbalLimitDeg: 40,
    trackingRateRadS: 12,
    minHeatSignatureKW: 1.0,
    flareRejectionCapability: 0.55,
    fovDeg: 2.5,
    hmsCapable: false,
  },
  dataLinkUpdateHz: 0,
}

export const SAM_MISSILE_SPECS: Record<string, MissileSpec> = {
  [SAM_RADAR.id]: SAM_RADAR,
  [SAM_IR.id]: SAM_IR,
}
