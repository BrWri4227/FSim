/**
 * Hydra-70 (2.75 in) unguided rockets in a seven-tube LAU-131 pod (WPN-08).
 *
 * Mk 66 motor: about 1.1 s burn, roughly 600 m/s added to the launch speed.
 * M151 HE warhead (about 1 kg of explosive, fragmentation) for killing soft
 * and light targets; M156 white phosphorus for marking: a dense white plume
 * that stands for a minute and a JTAC or wingman can talk from.
 *
 * Masses: rocket with M151 about 11.8 kg; empty LAU-131 about 30 kg.
 */
export interface RocketSpec {
  id: string
  displayName: string
  /** Rocket mass at launch (kg). */
  massKg: number
  /** Mass after the motor burns out (kg). */
  burnoutMassKg: number
  /** Motor thrust (N) and burn time (s). */
  thrustN: number
  burnSec: number
  bodyDiameterM: number
  dragCd: number
  /** Round-to-round dispersion (mrad, 1 sigma). */
  dispersionMrad: number
  /** Raw damage at the centre (before armour) and the radius it falls off to zero over (m). */
  damageAtCenter: number
  lethalRadiusM: number
  /** Leaves a long-standing white marking plume. */
  marking: boolean
  /** Rockets per pod, empty pod mass (kg) and pod drag increment. */
  podRounds: number
  podEmptyMassKg: number
  podDragPenalty: number
  /** Seconds after launch before the warhead can function. */
  armingSec: number
}

export const HYDRA70_HE: RocketSpec = {
  id: 'hydra70_he',
  displayName: 'LAU-131 Hydra-70 HE',
  massKg: 11.8,
  burnoutMassKg: 8.4,
  thrustN: 6000,
  burnSec: 1.05,
  bodyDiameterM: 0.07,
  dragCd: 0.35,
  dispersionMrad: 6,
  damageAtCenter: 55,
  lethalRadiusM: 12,
  marking: false,
  podRounds: 7,
  podEmptyMassKg: 30,
  podDragPenalty: 0.0035,
  armingSec: 0.4,
}

export const HYDRA70_WP: RocketSpec = {
  ...HYDRA70_HE,
  id: 'hydra70_wp',
  displayName: 'LAU-131 Hydra-70 WP (marking)',
  massKg: 11.2,
  burnoutMassKg: 7.8,
  damageAtCenter: 12,
  lethalRadiusM: 6,
  marking: true,
}

export const ROCKET_SPECS: Record<string, RocketSpec> = {
  [HYDRA70_HE.id]: HYDRA70_HE,
  [HYDRA70_WP.id]: HYDRA70_WP,
}
