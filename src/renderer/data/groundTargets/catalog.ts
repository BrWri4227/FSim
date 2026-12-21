import type { AAASpec, GroundTargetSpec } from '../../types/groundTarget'

/**
 * Ground unit data. Performance figures follow .planning/research/STACK.md
 * (published ranges, altitudes and rates of fire); hp and the armour classes
 * are game tuning for combat/DamageTable.
 *
 * SAM missiles: radar sites launch the `sam_radar` round (chaff-decoyed,
 * command/ARH style), IR sites the `sam_ir` round (flare-decoyed); both live in
 * data/weapons/samMissiles.ts so they stay off the player's store list.
 */

export const SA10: GroundTargetSpec = {
  id: 'sa10',
  displayName: 'SA-10 Grumble',
  category: 'SAM_SITE',
  armour: 'LIGHT',
  hpMax: 100,
  rcsM2: 25,
  irSignatureKW: 12,
  speedMS: 0,
  meshSize: { lengthM: 9, widthM: 3, heightM: 4 },
  meshColor: 0x4a5a3a,
  samDetectionRangeM: 60000,
  samMissileId: 'r77',          // re-uses ARH missile catalog for now
  samEngagementRangeM: 50000,
  samReloadSec: 8,
  samMinRangeM: 3000,
  samMinAltM: 25,
  samMaxAltM: 27000,
  samGuidance: 'RADAR',
  samReactionSec: 4,
  samVerticalLaunch: true,
}

/** SA-8 Gecko (9K33 Osa, 9M33M2 round): short-range radar SAM on a six-wheel amphibian. */
export const SA8: GroundTargetSpec = {
  id: 'sa8',
  displayName: 'SA-8 Gecko',
  category: 'SAM_SITE',
  armour: 'LIGHT',
  hpMax: 70,
  rcsM2: 15,
  irSignatureKW: 8,
  speedMS: 0,
  meshSize: { lengthM: 9.1, widthM: 2.8, heightM: 4.2 },
  meshColor: 0x55603e,
  samDetectionRangeM: 30000,
  samMissileId: 'sam_radar',
  samEngagementRangeM: 10000,
  samMinRangeM: 1500,
  samMinAltM: 25,
  samMaxAltM: 5000,
  samReloadSec: 6,
  samGuidance: 'RADAR',
  samReactionSec: 8,
  samRounds: 6,
}

/** SA-15 Gauntlet (Tor-M1): tracked short-range radar SAM, quick reaction, vertical launch. */
export const SA15: GroundTargetSpec = {
  id: 'sa15',
  displayName: 'SA-15 Gauntlet',
  category: 'SAM_SITE',
  armour: 'LIGHT',
  hpMax: 80,
  rcsM2: 15,
  irSignatureKW: 9,
  speedMS: 0,
  meshSize: { lengthM: 7.5, widthM: 3.3, heightM: 5.1 },
  meshColor: 0x4f5a3c,
  samDetectionRangeM: 25000,
  samMissileId: 'sam_radar',
  samEngagementRangeM: 12000,
  samMinRangeM: 1500,
  samMinAltM: 10,
  samMaxAltM: 6000,
  samReloadSec: 4,
  samGuidance: 'RADAR',
  samReactionSec: 6,
  samRounds: 8,
  samVerticalLaunch: true,
}

/** SA-13 Gopher (Strela-10): IR SAM on a tracked carrier. Silent to the RWR; flares work. */
export const SA13: GroundTargetSpec = {
  id: 'sa13',
  displayName: 'SA-13 Gopher',
  category: 'SAM_SITE',
  armour: 'LIGHT',
  hpMax: 60,
  rcsM2: 10,
  irSignatureKW: 6,
  speedMS: 0,
  meshSize: { lengthM: 6.6, widthM: 2.9, heightM: 3.8 },
  meshColor: 0x4c5538,
  samDetectionRangeM: 10000,
  samMissileId: 'sam_ir',
  samEngagementRangeM: 5000,
  samMinRangeM: 800,
  samMinAltM: 10,
  samMaxAltM: 3500,
  samReloadSec: 5,
  samGuidance: 'IR',
  samReactionSec: 5,
  samRounds: 4,
}

/** Shoulder-launched IR SAM team (Igla class). Tiny, soft, short-ranged and silent. */
export const MANPADS: GroundTargetSpec = {
  id: 'manpads',
  displayName: 'MANPADS team',
  category: 'SOFT_VEHICLE',
  armour: 'SOFT',
  hpMax: 10,
  rcsM2: 0.5,
  irSignatureKW: 0.5,
  speedMS: 0,
  meshSize: { lengthM: 2.5, widthM: 2.5, heightM: 1.8 },
  meshColor: 0x5a5a40,
  samDetectionRangeM: 7000,
  samMissileId: 'sam_ir',
  samEngagementRangeM: 4500,
  samMinRangeM: 500,
  samMinAltM: 10,
  samMaxAltM: 3000,
  samReloadSec: 20,
  samGuidance: 'IR',
  samReactionSec: 7,
  samRounds: 2,
}

const ZSU_GUN: AAASpec = {
  muzzleVelocityMS: 970,
  rateOfFireRPM: 3400,
  roundMassKg: 0.19,
  roundDiameterM: 0.023,
  ballisticCd: 0.32,
  selfDestructSec: 7,
  burstRounds: [12, 40],
  burstPauseSec: [1.2, 2.5],
  maxEngageRangeM: 3500,
  effectiveRangeM: 2500,
  maxAltitudeM: 2000,
  detectionRangeM: 20000,
  reactionSec: 3,
  radarDirected: true,
  radarMinAltM: 60,
  dispersionMrad: 3,
  aimErrorMrad: 6,
  tracerEvery: 4,
  roundSeverity: 0.045,
  magazine: 2000,
}

/** ZSU-23-4 Shilka: radar-directed quad 23 mm self-propelled AA gun. */
export const ZSU234: GroundTargetSpec = {
  id: 'zsu234',
  displayName: 'ZSU-23-4 Shilka',
  category: 'AAA',
  armour: 'LIGHT',
  hpMax: 50,
  rcsM2: 12,
  irSignatureKW: 5,
  speedMS: 0,
  meshSize: { lengthM: 6.5, widthM: 3.1, heightM: 3.8 },
  meshColor: 0x4d5636,
  aaa: ZSU_GUN,
}

/** ZU-23-2: towed twin 23 mm, optical sight only. Short bursts, worse aim, no radar. */
export const ZU232: GroundTargetSpec = {
  id: 'zu232',
  displayName: 'ZU-23-2',
  category: 'AAA',
  armour: 'SOFT',
  hpMax: 20,
  rcsM2: 2,
  irSignatureKW: 0.5,
  speedMS: 0,
  meshSize: { lengthM: 4.6, widthM: 2.9, heightM: 1.9 },
  meshColor: 0x535a3e,
  aaa: {
    ...ZSU_GUN,
    rateOfFireRPM: 1600,
    burstRounds: [6, 16],
    burstPauseSec: [1.8, 3.5],
    maxEngageRangeM: 2800,
    effectiveRangeM: 2000,
    maxAltitudeM: 1500,
    detectionRangeM: 6000,
    reactionSec: 5,
    radarDirected: false,
    radarMinAltM: undefined,
    dispersionMrad: 4,
    aimErrorMrad: 10,
    tracerEvery: 3,
    magazine: 400,
  },
}

export const T90: GroundTargetSpec = {
  id: 't90',
  displayName: 'T-90 MBT',
  category: 'ARMOR',
  armour: 'HEAVY',
  hpMax: 100,
  rcsM2: 8,
  irSignatureKW: 5,
  speedMS: 0,
  meshSize: { lengthM: 7, widthM: 3, heightM: 2.5 },
  meshColor: 0x3a4030,
}

/** BMP-2 infantry fighting vehicle: light armour. */
export const BMP2: GroundTargetSpec = {
  id: 'bmp2',
  displayName: 'BMP-2 IFV',
  category: 'ARMOR',
  armour: 'LIGHT',
  hpMax: 60,
  rcsM2: 6,
  irSignatureKW: 4,
  speedMS: 0,
  meshSize: { lengthM: 6.7, widthM: 3.1, heightM: 2.2 },
  meshColor: 0x46503a,
}

/** Ural-4320 cargo truck: soft skin. */
export const URAL: GroundTargetSpec = {
  id: 'ural',
  displayName: 'Ural truck',
  category: 'SOFT_VEHICLE',
  armour: 'SOFT',
  hpMax: 25,
  rcsM2: 5,
  irSignatureKW: 3,
  speedMS: 0,
  meshSize: { lengthM: 7.4, widthM: 2.5, heightM: 2.9 },
  meshColor: 0x4f5538,
}

export const FRIGATE: GroundTargetSpec = {
  id: 'frigate',
  displayName: 'Frigate',
  category: 'SHIP',
  armour: 'SHIP',
  hpMax: 250,
  rcsM2: 220,
  irSignatureKW: 30,
  speedMS: 12,
  meshSize: { lengthM: 130, widthM: 16, heightM: 22 },
  meshColor: 0x2a3540,
}

export const HARDENED_SHELTER: GroundTargetSpec = {
  id: 'shelter',
  displayName: 'Hardened Shelter',
  category: 'STRUCTURE',
  armour: 'STRUCTURE',
  hpMax: 200,
  rcsM2: 30,
  irSignatureKW: 1,
  speedMS: 0,
  meshSize: { lengthM: 22, widthM: 14, heightM: 8 },
  meshColor: 0x686868,
}

export const GROUND_TARGET_SPECS: Record<string, GroundTargetSpec> = {
  [SA10.id]: SA10,
  [T90.id]: T90,
  [FRIGATE.id]: FRIGATE,
  [HARDENED_SHELTER.id]: HARDENED_SHELTER,
  [SA8.id]: SA8,
  [SA15.id]: SA15,
  [SA13.id]: SA13,
  [MANPADS.id]: MANPADS,
  [ZSU234.id]: ZSU234,
  [ZU232.id]: ZU232,
  [BMP2.id]: BMP2,
  [URAL.id]: URAL,
}
