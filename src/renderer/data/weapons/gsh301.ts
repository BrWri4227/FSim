import type { GunSpec } from '../../types/aircraft'

/**
 * GSh-30-1 (GSh-301). Its high-explosive shells carry a self-destruct fuze;
 * published figures for the A-670M are 7.5 to 14.5 s after firing.
 */
export const GSH301: GunSpec = {
  id: 'gsh301',
  muzzleVelocityMS: 860,
  roundMassKg: 0.39,
  roundDiameterM: 0.03,
  ballisticCd: 0.35,
  rateOfFireRPM: 1800,
  totalRounds: 150,
  maxRangeM: 2500,
  selfDestructSec: [7.5, 14.5],
}
