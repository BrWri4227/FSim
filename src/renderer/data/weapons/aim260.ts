import type { MissileSpec } from '../../types/weapons'

// AIM-260 JATM. Official performance is classified; published figures
// (~200 km range, ~Mach 5) are open-source estimates. Values here scale those
// estimates against this game's AIM-120B tuning (50 km) rather than using
// them raw, so JATM reads as a clear step up without breaking BVR balance.
// Airframe matches the AIM-120 footprint, which it was built to replace.
export const AIM260: MissileSpec = {
  id: 'aim260',
  displayName: 'AIM-260 JATM',
  category: 'ARH_MISSILE',
  nation: 'USA',
  massKg: 160,
  dragCd: 0.27,
  flightDragFactor: 2.4,
  bodyDiameterM: 0.178,
  maxThrustN: 41000,
  burnTimeSec: 9.5,
  maxGOverload: 35,
  maxSpeedMach: 4.5,
  proxFuseRadiusM: 12,
  lethalRadiusM: 10,
  maxRangeM: 75000,
  batteryLifeSec: 110,
  navigationConstant: 5,
  arSeeker: {
    peakPowerW: 180,
    antennaGainDB: 30,
    frequencyGHz: 10.0,
    terminalActivationRangeM: 12000,
    fovDeg: 50,
    snrThreshold: 7,
  },
  dataLinkUpdateHz: 4,
  eccmResistance: 0.75,
}
