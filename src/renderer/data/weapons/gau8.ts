import type { GunSpec } from '../../types/aircraft'

/**
 * GAU-8/A Avenger, the A-10's seven-barrel 30 mm cannon (.planning/research/STACK.md).
 *
 * - 3,900 rounds per minute once the barrels are up to speed (about half a
 *   second), from a 1,174-round drum;
 * - PGU-14/B API: 0.425 kg projectile at about 1,013 m/s;
 * - combat mix of five API to one HEI;
 * - dispersion: 80 % of rounds inside a 5 mrad radius (about 2.8 mrad, 1 sigma);
 * - recoil about 45 kN at the full rate, a little over half the thrust of both
 *   TF34s, so a long burst visibly slows the jet.
 */
export const GAU8: GunSpec = {
  id: 'gau8',
  muzzleVelocityMS: 1013,
  roundMassKg: 0.425,
  roundDiameterM: 0.03,
  ballisticCd: 0.28,
  rateOfFireRPM: 3900,
  totalRounds: 1174,
  maxRangeM: 3600,
  spinUpSec: 0.55,
  dispersionMrad: 2.8,
  recoilN: 45_000,
  apiPerHei: 5,
  airSeverity: 0.05,
}
