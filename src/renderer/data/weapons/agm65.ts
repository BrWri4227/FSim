import type { MissileSpec } from '../../types/weapons'

export const AGM65: MissileSpec = {
  id: 'agm65',
  displayName: 'AGM-65 Maverick',
  category: 'AGM_MISSILE',
  nation: 'USA',
  massKg: 210,
  dragCd: 0.45,
  bodyDiameterM: 0.305,
  maxThrustN: 11500,
  burnTimeSec: 5.5,
  maxGOverload: 12,
  maxSpeedMach: 1.0,
  proxFuseRadiusM: 4,    // contact-fused but allow small miss-distance for splash
  lethalRadiusM: 18,
  maxRangeM: 22000,
  batteryLifeSec: 90,
  navigationConstant: 4,
  // Shared flight configuration for the game Maverick variants.
  irSeeker: {
    gimbalLimitDeg: 30,
    trackingRateRadS: 8,
    minHeatSignatureKW: 0.5,
    flareRejectionCapability: 0.95,
    fovDeg: 1.5,
    hmsCapable: false,
  },
  dataLinkUpdateHz: 0,
}

export type MaverickMode = 'IR' | 'TV' | 'LASER'

const MAVERICK_MODES: ReadonlyMap<string, MaverickMode> = new Map([
  ['agm65', 'IR'], ['agm65d', 'IR'], ['agm65h', 'TV'], ['agm65e', 'LASER'],
])

export function maverickMode(weaponId: string): MaverickMode | undefined {
  return MAVERICK_MODES.get(weaponId)
}

export const AGM65D: MissileSpec = { ...AGM65, id: 'agm65d', displayName: 'AGM-65D Maverick' }
export const AGM65H: MissileSpec = { ...AGM65, id: 'agm65h', displayName: 'AGM-65H Maverick' }
export const AGM65E: MissileSpec = { ...AGM65, id: 'agm65e', displayName: 'AGM-65E Maverick' }
