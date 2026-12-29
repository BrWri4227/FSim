import * as THREE from 'three'
import { HOOK_DOWN_RAD, HOOK_ON_DECK_RAD, type DeckGear } from '../physics/CarrierOps'

/** Moves the tailhook and launch bar the Hornets carry. Each hangs from a pivot tagged `userData.deckPart`. */
export type DeckPart = 'hook' | 'bar'

export const HOOK_STOWED_RAD = 0
/** Folded up along the nose leg, and reaching forward to the shuttle on the deck. */
export const BAR_STOWED_RAD = 1.25
export const BAR_DOWN_RAD = -0.22

export interface DeckGearRig { hook: THREE.Object3D[]; bar: THREE.Object3D[] }

export function createDeckGearRig(root: THREE.Object3D): DeckGearRig {
  const rig: DeckGearRig = { hook: [], bar: [] }
  root.traverse(o => {
    const part = o.userData.deckPart as DeckPart | undefined
    if (part) rig[part].push(o)
  })
  return rig
}

export function updateDeckGearRig(rig: DeckGearRig, d: Pick<DeckGear, 'hook' | 'bar'>, onGround: boolean): void {
  // On the wheels the hook trails along the deck instead of reaching through it.
  const down = onGround ? HOOK_ON_DECK_RAD : HOOK_DOWN_RAD
  for (const o of rig.hook) o.rotation.x = THREE.MathUtils.lerp(HOOK_STOWED_RAD, down, d.hook)
  for (const o of rig.bar) o.rotation.x = THREE.MathUtils.lerp(BAR_STOWED_RAD, BAR_DOWN_RAD, d.bar)
}
