/**
 * Which exterior the detailed jets build
 * (docs/superpowers/specs/2026-12-24-f16-model-comparison-design.md).
 *  - `blender`  what the game flies: `code` plus geometry and maps baked by
 *               scripts/bake-jets.mjs. Builds as `code` if those files did not load.
 *  - `code`     painted atlas, sky reflections and a simple pilot
 *  - `current`  the original exterior, kept for the comparison viewer
 */
export type JetVariant = 'current' | 'code' | 'blender'

export const JET_VARIANTS: readonly JetVariant[] = ['current', 'code', 'blender']

let active: JetVariant = 'blender'

export function getJetVariant(): JetVariant { return active }
export function setJetVariant(v: JetVariant): void { active = v }
