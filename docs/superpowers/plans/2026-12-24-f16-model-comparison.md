# F-16 Model Comparison Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a code-only and a Blender-detailed F-16 beside today's, and compare all three.

**Architecture:** `F16CExterior` takes a `variant`. "code" adds a painted atlas, sky
reflections and simple parts. "blender" is "code" with geometry swapped by mesh name for
baked versions, so the part tree and hinges never change. One script regenerates the assets.

**Tech stack:** three r165, TypeScript, Blender 5.2 (headless, Cycles bake), esbuild, vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-f16-model-comparison-design.md`

## Global constraints

- Default variant is `current`, and its output does not change.
- Under 30,000 triangles; textures at most 2048 px; under 5 MB in total.
- 8 F-16s: `blender` adds at most 0.5 ms per frame over `current` on the RTX 3080 Ti.
- Textures are separate image files (the CSP blocks textures embedded in a glTF).
- Missing or broken assets fall back to `code`.
- No new npm dependencies.

## Review focus

- Night missions: reflections must follow the time of day, or the jet glows (Task 1).
- Fire/damage tint on one jet must not show on another (Task 4).
- First person: the outside pilot must not appear in the player's view (Task 5).
- Assets half-present (model but no textures): fall back, no black jet (Task 3).
- Shape edited after a bake: a test must say so (Task 3).

## Tasks

### Task 1: Code-only variant
Files: create `aircraftmodels/f16c/{f16Variant,F16Paint,F16Details}.ts`,
`aircraftmodels/core/SkyReflection.ts`; modify `F16CExterior.ts`, `PlaceholderMeshes.ts`,
`SceneManager.ts` (time of day → reflection).
Produces: `type F16Variant = 'current' | 'code' | 'blender'`, `getF16Variant()`,
`setF16Variant(v)`, `projectAtlasUVs(geo, toAirframe)`, `paintAtlas(): DataTexture`,
`paintHeight(scale)`, `setSkyReflection(cfg)`.
- [ ] Tests: default is `current`; every triangle in `code` lies inside one atlas region;
  night reflection is darker than day.
- [ ] Implement; check in the viewer.

### Task 2: Bake command
Files: create `scripts/bake-f16.mjs`, `scripts/blender/{exportF16.ts,bake_f16.py}`.
Produces: `public/models/f16c/{f16c.glb,normal.webp,orm.webp,manifest.json}`.
- [ ] `node scripts/bake-f16.mjs` regenerates every file from nothing, within limits.

### Task 3: Load the baked assets
Files: create `aircraftmodels/f16c/F16Assets.ts`; modify `main.ts`.
Produces: `preloadF16Assets(base?): Promise<boolean>`, `installF16Assets(...)`,
`f16SourceHash(root)`.
- [ ] Tests: no assets → same as `code`; part missing → fallback; manifest hash matches.

### Task 4: Comparison viewer and variant tests
Files: create `debug/f16-compare.{html,ts}`, `f16Variants.test.ts`.
- [ ] Tests for all variants: size, clearance, nozzle, control surfaces, damage isolation.
- [ ] Viewer: side by side, four fixed angles, daylight scene, triangle and frame-time stats.

### Task 5: Verify and compare
- [ ] Run the whole existing suite once per variant; typecheck; lint.
- [ ] Moving parts, fire tint and first person checked by eye on `blender`.
- [ ] Production Electron build loads the assets over `file://`.
- [ ] Matching images and the stats table.

Nothing is committed; that is the user's call.
