---
phase: 01-foundations-track-seams
plan: 05
subsystem: combat
tags: [combat, hit-resolver, proximity-fuse, rng, render-free, vitest, refactor]
status: complete

requires:
  - phase: 01-01
    provides: "Missile pass-through and one-shot-kill it.fails repros with their controls (end-to-end tripwire for the fuze move)"
  - phase: 01-04
    provides: "combat/ contracts: Hittable + hittableFromAircraft, HitVolume (DEFAULT_AIR_HIT_VOLUME, GROUND_POINT_VOLUME), HitResolver.sweepRound + HitContact"
provides:
  - "HitResolver.proximityFuse + FuseResult (swept closest-approach fuze, adds tClosestSec and impactNED)"
  - "HitResolver.pointProximity and blastTargets (ground fuze, bomb proximity and terrain splash comparisons, strict <)"
  - "Hittable.hittableFromGround (GroundCategory -> TargetClass, zero velocity, 0 m point volume)"
  - "combatBoundary.test.ts: render-free import rule for every non-test combat module, plus a no-document run of HitResolver"
  - "combat/rng.ts: Rng, defaultRng, createSeededRng (mulberry32)"
  - "MissileSystem.setRng; optional trailing rng on hitZoneFromMissileApproach and evaluateFlareSeduction"
affects: [01-06, phase-02-hit-resolution, HIT-01, HIT-02, HIT-05, HIT-06, track-1-replays]

actuals:
  tokens: 11155
  tasks: 3
  commits: 3
plan_head_before: 28f12b24e00b17c0b7549efc9f2f045757862b1e
plan_head_after: 181a91a68620f604b3364afcdce80feee23200c1

tech-stack:
  added: []
  patterns:
    - "Legacy entry points become thin wrappers over combat/HitResolver, keeping their signature and return shape"
    - "Parity tests compare against a frozen copy of the pre-move math, not against the wrapper (which now delegates)"
    - "Decision rolls take an optional trailing `rng: Rng = defaultRng`; systems hold `private rng` with a setter"
    - "defaultRng looks up Math.random on every call so vi.spyOn(Math, 'random') keeps controlling outcomes"
    - "Boundary test scans source text for value imports and self-checks its scanner on synthetic sources"

key-files:
  created:
    - src/renderer/combat/combatBoundary.test.ts
    - src/renderer/combat/rng.ts
    - src/renderer/combat/rng.test.ts
  modified:
    - src/renderer/combat/HitResolver.ts
    - src/renderer/combat/HitResolver.test.ts
    - src/renderer/combat/Hittable.ts
    - src/renderer/weapons/Warhead.ts
    - src/renderer/weapons/IRSeeker.ts
    - src/renderer/weapons/MissileSystem.ts

key-decisions:
  - "proximityFuse inlines v3sub/v3dot/clamp/v3len in the same operation order, so missDistanceM is bit-identical to the old Warhead math (asserted with toBe, not only toBeCloseTo)"
  - "pointProximity returns null for a destroyed target, mirroring the `continue` both inline loops run before their distance test"
  - "blastTargets computes deltas as centre minus target and reports distanceM = Math.hypot(dx, dy) (horizontal) or Math.sqrt(d2) (3-D), the values the splash and bomb falloffs use"
  - "hittableFromGround reports zero velocity per plan even though GroundTargetState has a velocityNED; every ground check today is position-only"
  - "MissileSystem also passes this.rng to hitZoneFromMissileApproach, so a seeded MissileSystem makes all three decision rolls reproducible"

patterns-established:
  - "combat/ value imports: './' and '../types/' only; type-only imports may point anywhere"

requirements-completed: []

duration: 12min
completed: 2026-12-17
---

# Phase 1 Plan 05: Missile fuze, point and blast checks, ground adapter, render-free boundary and the rng seam Summary

**The missile proximity check now runs through a pure `HitResolver.proximityFuse`, bit-identical to the old Warhead math. The resolver also gains `pointProximity`, `blastTargets` and a `hittableFromGround` adapter. A boundary test pins `combat/` as render-free, and the wing-pick, flare and chaff rolls go through an injectable mulberry32-seedable `Rng`.**

## Performance

- **Duration:** about 12 min
- **Completed:** 2026-12-17
- **Tasks:** 3/3
- **Files:** 9 (3 created, 6 modified)

## Accomplishments

- `Warhead.checkProximityFuse` is now a thin wrapper over `proximityFuse`. It has the same `{ detonate, missDistanceM }` and the same `<= gate`. `MissileSystem.update` reaches the resolver through it, and the 01-01 pass-through repros and controls keep their outcomes (4 expected fails in the full run, unchanged).
- Six fuze parity cases (the three Warhead.test.ts cases plus t = 0 clamp, t = dt clamp and oblique 3-D) compare `proximityFuse` and the wrapper against a frozen copy of the pre-move math. Gate edges are pinned at ±0.01 m, both stationary and on a swept mid-tick pass. The mid-tick case pins `tClosestSec ≈ dt/2` and `impactNED = pos + vel·t`.
- `pointProximity` and `blastTargets` use the same comparisons as MissileSystem.ts:579-587, BombSystem.ts:155-160 and the two terrain-splash loops (MissileSystem.ts:606, BombSystem.ts:175). Edge probes cover radius - 0.01 m, exactly on the radius and radius + 0.01 m. The other probes cover horizontal vs 3-D, destroyed targets skipped, input order kept and an empty list giving [].
- `hittableFromGround` maps SAM_SITE→SAM, ARMOR→ARMOR, SHIP→SHIP and STRUCTURE→STRUCTURE, checked on real `GroundTarget` instances. Position and destroyed state are read live.
- `combatBoundary.test.ts` scans every non-test `.ts` under `combat/` for value imports and allows only `./` and `../types/`. It rejects three, `/ui/`, `/audio/`, `/scene/`, `/entities/` and `utils/MathUtils`. The scanner checks itself against synthetic sources first. The test then loads `HitResolver` with `globalThis.document` deleted and runs all three checks on plain objects.
- `combat/rng.ts` adds `defaultRng`, which calls the platform random function on every call, and `createSeededRng` (mulberry32). The wing pick, flare seduction and chaff seduction all use the injected source, and the missile id stays on the platform random function. `grep -c Math.random` now gives Warhead 0, IRSeeker 0, MissileSystem 1 and rng.ts 3.

## Task Commits

1. **Task 1: proximityFuse tracer (fuze through the resolver)** - `3a01c8b` (feat)
2. **Task 2: point and blast checks, ground adapter, boundary test** - `5954891` (feat)
3. **Task 3: rng seam** - `181a91a` (feat)

## Files Created/Modified

- `src/renderer/combat/HitResolver.ts` - adds `FuseResult`, `proximityFuse`, `pointProximity` and `blastTargets`
- `src/renderer/combat/Hittable.ts` - adds `hittableFromGround` (type-only GroundTarget and GroundCategory imports)
- `src/renderer/combat/HitResolver.test.ts` - adds the fuze parity, gate-edge and mid-tick cases, the point and blast edges, and the ground adapter mapping
- `src/renderer/combat/combatBoundary.test.ts` - render-free import rule and a no-document resolver run
- `src/renderer/combat/rng.ts` - `Rng`, `defaultRng`, `createSeededRng`
- `src/renderer/combat/rng.test.ts` - seeded determinism, range, spy-following default, and a reproducible chaff roll through `MissileSystem.setRng`
- `src/renderer/weapons/Warhead.ts` - fuze wrapper; `hitZoneFromMissileApproach(..., rng = defaultRng)`
- `src/renderer/weapons/IRSeeker.ts` - `evaluateFlareSeduction(..., rng = defaultRng)`
- `src/renderer/weapons/MissileSystem.ts` - `private rng`, `setRng`; the chaff roll, flare call and wing pick use `this.rng`

## Boundary test bite (Task 2 acceptance)

For this demonstration only, I appended `import * as THREE from 'three'` and `export const _leak = THREE.REVISION` to `src/renderer/combat/HitVolume.ts`. Then I ran `npx vitest run src/renderer/combat/combatBoundary.test.ts`:

```
× HitVolume.ts value-imports only from './' or '../types/'
+   "import * as THREE from 'three'  <- imports the three package",
Tests  1 failed | 8 passed (9)
```

After that I ran `git checkout -- src/renderer/combat/HitVolume.ts` to undo the edit. `git status` was clean for that file, and none of the commits contain the edit.

## Decisions Made

See `key-decisions` in the frontmatter. The main one: `proximityFuse` repeats the old math in the same order, so parity is exact, not just close.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] MissileSystem passes `this.rng` to the wing pick too**
- **Found during:** Task 3
- **Issue:** The plan threaded `this.rng` only into the chaff roll and the flare call. The beam-aspect wing pick in MissileSystem's air-fuze block would still have used the platform random function, so a seeded MissileSystem would not have made every weapon decision roll reproducible (must-have truth 7).
- **Fix:** `hitZoneFromMissileApproach(m.velocityNED, target.state.attitudeQuat, this.rng)`. With the default rng the behaviour is identical.
- **Files modified:** src/renderer/weapons/MissileSystem.ts
- **Commit:** 181a91a

**2. [Rule 1 - Test validity] The parity oracle is a frozen copy of the pre-move fuze math**
- **Found during:** Task 1
- **Issue:** The wrapper now delegates to `proximityFuse`, so comparing only the wrapper with `proximityFuse` would be tautological and could not catch drift in the math.
- **Fix:** `legacyFuse` in HitResolver.test.ts is the old function body built on MathUtils. Each case asserts that `proximityFuse` matches it (toBeCloseTo 9 digits and toBe) and that the wrapper `toEqual`s it.
- **Commit:** 3a01c8b

**3. [Rule 3 - Blocking] "No canvas stub" run**
- **Found during:** Task 2
- **Issue:** `vitest.config.ts` applies `src/test/canvasStub.ts` to every file, and one test file cannot opt out of it.
- **Fix:** The boundary test deletes `globalThis.document` before it dynamically imports HitResolver, runs the checks on plain objects, then restores `document` in `finally`.
- **Commit:** 5954891

**4. [Rule 1 - Test validity] Beam geometry for the seeded chaff test**
- **Found during:** Task 3
- **Issue:** In the head-on setup from countermeasures.test.ts, the target's radial speed drives `beamFactor` to about 0. The seeded runs never seduced (-1 for seeds 1, 2 and 3), so "same outcome twice" would have passed with nothing tested. A single cloud dropped before the seeker went ACTIVE had also drifted out of the resolution cell.
- **Fix:** The target now beams east. The test waits for ACTIVE, then drops a fresh 500 m² cloud 50 m behind the target every 10 ticks. Seed 1 now commits on tick 1, both times. The test asserts that a seduction happened, that seeds 1 and 2 each repeat their result, and that a source fixed at 0 or 0.999999 decides the result whatever the Math.random spy returns.
- **Commit:** 181a91a

**Total deviations:** 4 auto-fixed (1 missing functionality, 2 test validity, 1 blocking). No gameplay behaviour changed. The full CI run is green.

## Issues Encountered

None beyond the deviations above.

## Verification

- Task 1: `npx vitest run src/renderer/combat/HitResolver.test.ts src/renderer/weapons/Warhead.test.ts src/renderer/weapons/combatFixes.test.ts src/renderer/weapons/MissileSystem.passThrough.test.ts` gave 64 passed and 2 expected fail.
- Task 2: `npx vitest run src/renderer/combat/HitResolver.test.ts src/renderer/combat/combatBoundary.test.ts` gave 48 passed, and `npm run typecheck` exited 0.
- Task 3: `npx vitest run src/renderer/combat/rng.test.ts src/renderer/combat/combatBoundary.test.ts src/renderer/weapons/Warhead.test.ts src/renderer/weapons/countermeasures.test.ts` gave 40 passed.
- Full gate: `npm run ci` exited 0, with 117 files, 1264 passed and 4 expected fail.
- Acceptance greps:
  - `proximityFuse` appears in Warhead.ts (≥1).
  - `export function proximityFuse`, `export function blastTargets` and `export function hittableFromGround` each appear once.
  - `Math.random` counts: Warhead 0, IRSeeker 0, MissileSystem 1, rng.ts 3.

## Next Phase Readiness

- Plan 01-06 can move the MissileSystem ground fuze and splash loops and the BombSystem loops onto `pointProximity`, `blastTargets` and `hittableFromGround`, using the operators pinned here.
- Track 1 can make combat rolls reproducible with `MissileSystem.setRng(createSeededRng(seed))`. DamageModel randomness is untouched; Phase 2 (HIT-05/06) owns it.

## Self-Check: PASSED

- Files: combatBoundary.test.ts, rng.ts and rng.test.ts all exist.
- Commits: 3a01c8b, 5954891 and 181a91a are all ancestors of HEAD.
