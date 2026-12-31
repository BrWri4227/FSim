import type { Vec3 } from '../types/common'

/**
 * Internal weapon bays: which stations each one holds, where its opening is cut
 * out of the exterior, and how far a rail swings out before its missile fires.
 */
export interface WeaponBaySpec {
  stations: readonly string[]
  /** The way the opening faces. */
  facing: 'DOWN' | 'LEFT' | 'RIGHT'
  /** Opening along the airframe's X (facing down) or Y (facing sideways), m. */
  across: readonly [number, number]
  /** Opening along the airframe's Z (nose at −Z), m. */
  along: readonly [number, number]
  /** Two doors meeting in the middle, or one hinged on the first or second `across` edge. */
  doors: 'PAIR' | 'FIRST' | 'SECOND'
  depthM: number
  /** Rail stations: travel of the rail out of the bay, body axes (forward, right, down). */
  swingM?: Readonly<Record<string, Vec3>>
}

export const WEAPON_BAYS: Readonly<Record<string, readonly WeaponBaySpec[]>> = {
  f22: [
    { stations: ['MB1', 'MB2', 'MB3'], facing: 'DOWN', across: [-0.76, 0.76], along: [-3.82, -0.06], doors: 'PAIR', depthM: 0.5 },
    { stations: ['SB-L'], facing: 'LEFT', across: [-0.54, -0.15], along: [-3.32, 0.42], doors: 'PAIR', depthM: 0.42, swingM: { 'SB-L': [0, -0.42, 0.06] } },
    { stations: ['SB-R'], facing: 'RIGHT', across: [-0.54, -0.15], along: [-3.32, 0.42], doors: 'PAIR', depthM: 0.42, swingM: { 'SB-R': [0, 0.42, 0.06] } },
  ],
  f35a: [
    { stations: ['MB-L', 'SB-L'], facing: 'DOWN', across: [-1.16, -0.12], along: [-3.2, 0.62], doors: 'PAIR', depthM: 0.5, swingM: { 'SB-L': [0, 0, 0.5] } },
    { stations: ['MB-R', 'SB-R'], facing: 'DOWN', across: [0.12, 1.16], along: [-3.2, 0.62], doors: 'PAIR', depthM: 0.5, swingM: { 'SB-R': [0, 0, 0.5] } },
  ],
  su57: [
    { stations: ['MB-L', 'MB-R'], facing: 'DOWN', across: [-0.82, 0.82], along: [-1.4, 2.4], doors: 'PAIR', depthM: 0.45 },
    { stations: ['IB-L'], facing: 'DOWN', across: [-2.72, -2.18], along: [-1.35, 1.75], doors: 'PAIR', depthM: 0.42, swingM: { 'IB-L': [0, 0, 0.42] } },
    { stations: ['IB-R'], facing: 'DOWN', across: [2.18, 2.72], along: [-1.35, 1.75], doors: 'PAIR', depthM: 0.42, swingM: { 'IB-R': [0, 0, 0.42] } },
  ],
}

export const weaponBaysOf = (aircraftId: string): readonly WeaponBaySpec[] => WEAPON_BAYS[aircraftId] ?? []
