/**
 * Which F-16 exterior to build
 * (docs/superpowers/specs/2026-12-24-f16-model-comparison-design.md).
 *  - `blender`  what the game flies: `code` plus geometry and maps baked by
 *               scripts/bake-f16.mjs. Builds as `code` if those files did not load.
 *  - `code`     painted atlas, sky reflections, simple pilot and rails
 *  - `current`  the original exterior, kept for the comparison viewer
 */
export type F16Variant = 'current' | 'code' | 'blender'

export const F16_VARIANTS: readonly F16Variant[] = ['current', 'code', 'blender']

let active: F16Variant = 'blender'

export function getF16Variant(): F16Variant { return active }
export function setF16Variant(v: F16Variant): void { active = v }
