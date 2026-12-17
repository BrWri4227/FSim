---
phase: 01-foundations-track-seams
plan: 01
subsystem: testing
tags: [vitest, three, combat, regression, baseline, ci]

requires: []
provides:
  - "Verified green baseline at be6b5b2 (ci, build, build:server) and a post-rebase re-run on 03a7c51"
  - "Six named combat-bug test files: 3 LIVE bugs pinned by it.fails repros, 3 ALREADY FIXED bugs pinned by passing regression tests"
  - "Tripwire for Phase 1 refactors: every repro sits beside a passing control on the same harness, with empty-list probes"
affects: [01-02, 01-03, 01-04, 01-05, phase-02-hit-resolution, HIT-01, HIT-02, HIT-03, HIT-09, HIT-10, FDBK-04]

actuals:
  tokens: 10320
  tasks: 3
  commits: 3
plan_head_before: a0efc9fb7955176dccd603c788e429935aa29b6f
plan_head_after: 03a7c5164cb65e31ee320052c68e55a7e581c3ed

tech-stack:
  added: []
  patterns:
    - "it.fails repro + passing control + geometry guard + empty probe in one file, one harness"
    - "ALREADY FIXED (Phase 1 triage) header note citing code path and the proving test"
    - "Private-member seams reached via `as unknown as` typed views or bracket access in tests only"

key-files:
  created:
    - src/renderer/weapons/MissileSystem.passThrough.test.ts
    - src/renderer/weapons/GunSystem.tunnelling.test.ts
    - src/renderer/weapons/MissileSystem.oneShotKill.test.ts
    - src/renderer/scene/ExplosionEffect.realtime.test.ts
    - src/renderer/FlightSession.freeFlightDeath.test.ts
    - src/renderer/input/InputManager.gamepadKeyboard.test.ts
  modified: []

key-decisions:
  - "Explosion speed (FDBK-04), free-flight death (HIT-09) and gamepad-disables-keyboard (HIT-10) triaged ALREADY FIXED; pinned with passing regressions instead of it.fails"
  - "Gun tunnelling repro uses a 300 m/s crossing target sampled at end of tick (relative miss ~0.8 m, sampled distance 5.5 m), with the round injected through GunSystem's private arrays for exact geometry"
  - "One-shot kill repro drives five aspects on collision-course geometry so the AIM-120 seeker is never in the Doppler notch; a separate passing guard proves every aspect fuses at lethality 1, so the repro fails only on the kill ratio (2/5)"
  - "Baseline gates re-run in a temporary detached worktree at be6b5b2 (node_modules junctioned) to get exact counts without the in-progress test files"

patterns-established:
  - "Repro adjacency: an it.fails never stands alone; a same-harness control and an empty probe sit beside it"
  - "Flip, never delete: the Phase 2 plan that fixes a LIVE bug flips its it.fails to it in the same change"

requirements-completed: [FND-01, FND-02]

coverage:
  - id: D1
    description: "Verified green baseline (npm run ci, npm run build, npm run build:server) on be6b5b2 and on the rebased HEAD"
    requirement: FND-01
    verification:
      - kind: other
        ref: "npm run ci && npm run build && npm run build:server @ be6b5b2 and @ 03a7c51"
        status: pass
    human_judgment: false
  - id: D2
    description: "Missile pass-through pinned (air COAST fuze + ground point fuze) with controls"
    requirement: FND-02
    verification:
      - kind: unit
        ref: "src/renderer/weapons/MissileSystem.passThrough.test.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "Gun tunnelling and missing one-shot missile kill pinned with controls"
    requirement: FND-02
    verification:
      - kind: unit
        ref: "src/renderer/weapons/GunSystem.tunnelling.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/MissileSystem.oneShotKill.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "Explosion speed, free-flight death and gamepad+keyboard triaged ALREADY FIXED with passing regressions"
    requirement: FND-02
    verification:
      - kind: unit
        ref: "src/renderer/scene/ExplosionEffect.realtime.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/FlightSession.freeFlightDeath.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/input/InputManager.gamepadKeyboard.test.ts"
        status: pass
    human_judgment: false

duration: 33min
completed: 2026-12-17
status: complete
---

# Phase 1 Plan 01: Verified green baseline and combat-bug reproductions Summary

**Green baseline verified at be6b5b2 (103 files / 1095 tests) and re-verified after the rebase (109 files / 1126 passed + 4 expected fail). Six named Vitest files pin the CONCERNS combat bugs: missile pass-through, gun tunnelling and the missing one-shot kill are LIVE and pinned with it.fails; explosion speed, the frozen free-flight death and gamepad-disables-keyboard are ALREADY FIXED and pinned with passing regressions.**

## Performance

- **Duration:** ~33 min (including the earlier executor run that was cut off by an API error after Task 1)
- **Started:** 2026-12-17T14:45:27Z
- **Completed:** 2026-12-17T15:18:00Z
- **Tasks:** 3
- **Files modified:** 6 (all new test files; no production source touched)

## Baseline

Verified on the commit the plan started from, in a temporary detached worktree, so the in-progress test files could not change the counts.

| Item | Value |
|------|-------|
| Baseline commit | `be6b5b284b266eac1d60aeb777dae329af75ff57` (origin/main) |
| Date | 2026-12-17T15:09:26Z |
| `npm ci` | not run (node_modules already installed from the lockfile) |
| `npm run ci` (typecheck + eslint + vitest) | exit 0 |
| `npm run build` | exit 0 |
| `npm run build:server` | exit 0 |
| Vitest | Test Files 103 passed (103); Tests 1095 passed (1095) |

Note: the CONCERNS.md entry "Release gate is red (`npm run ci`)" is **stale**. FA-18E already has its turn-table entry (`src/renderer/data/aircraft/turnPerformance.ts:11`, `fa18e: { min: 12, max: 20 }`), so P-1 was resolved upstream. CONCERNS.md was not edited here: per D-03, `.planning` docs go to main in their own PR.

No gate failed, so the discretion rule (smallest gameplay-neutral fix) was not needed.

## Bug triage ledger

| # | Bug | CONCERNS entry | Outcome | Test file | Owning requirement |
|---|-----|----------------|---------|-----------|--------------------|
| 1 | Missile pass-through (COAST missile never fuses; ground fuze is a point test) | "Missiles can pass through targets" | LIVE (2 it.fails) | `src/renderer/weapons/MissileSystem.passThrough.test.ts` | HIT-02 |
| 2 | Gun tunnelling (target sampled stationary within the tick) | "Gun rounds tunnel through targets" | LIVE (1 it.fails) | `src/renderer/weapons/GunSystem.tunnelling.test.ts` | HIT-01 |
| 3 | No one-shot missile kill (beam/oblique hits pick a wing; 2/5 aspects end in a kill) | "Single missile hit never destroys an aircraft" | LIVE (1 it.fails) | `src/renderer/weapons/MissileSystem.oneShotKill.test.ts` | HIT-03 |
| 4 | Explosions play 3-7x too fast (visual + audio) | "Explosions play 3-7x too fast" | ALREADY FIXED | `src/renderer/scene/ExplosionEffect.realtime.test.ts` | FDBK-04 |
| 5 | Frozen death in free flight | "Death in free flight..." | ALREADY FIXED | `src/renderer/FlightSession.freeFlightDeath.test.ts` | HIT-09 |
| 6 | Gamepad silently disables keyboard | "Gamepad silently disables keyboard..." | ALREADY FIXED | `src/renderer/input/InputManager.gamepadKeyboard.test.ts` | HIT-10 |

Evidence for the ALREADY FIXED rows (also in each file's header):
- **FDBK-04:** the shared per-scene pool is stepped only by `stepExplosionPool` in `FlightSession.tick` (FlightSession.ts:934). MissileSystem.update and BombSystem.update carry notes saying they do not step it. A missile burst lives its full 1.15 s while three missile systems and a bomb system tick, and the control (old per-system stepping turned back on) ends it in under half that time. Audio is fired once per spawn through `setExplosionAudioHook`, and `impactSoundParams(0,'missile','air').rate === 1`.
- **HIT-09:** the unconditional fallback at the end of `updateMissionEnd` calls `handlePlayerDown` every tick. `updatePilotOut` creates an `EjectionSequence` only for a voluntary ejection, so a kill with the pilot still in the jet schedules 'killed' on the first tick. A real seat sequence from 300 m AGL finishes and ends the sortie in bounded time.
- **HIT-10:** `InputManager.getControls` sets "A held key always wins over the stick for that axis". Held keys give exactly ±1 pitch and roll with a pad at rest and with a pad drifting just past the deadzone.

Each LIVE `it.fails` was checked to fail for the intended reason, by running temporary copies with `it.fails` flipped to `it` (copies deleted afterwards): the gun repro reports `expected [] to have a length of 1`, and the kill repro reports `expected 0.4 to be >= 0.8`.

## Post-rebase gate

| Item | Value |
|------|-------|
| `git fetch origin main` | ok |
| origin/main rebased onto | `be6b5b284b266eac1d60aeb777dae329af75ff57` |
| origin/main moved since Baseline? | **No.** origin/main is still be6b5b2, so `git rebase origin/main` reported "up to date" (no-op). The gates were still re-run on the plan's final HEAD. |
| Rebased HEAD | `03a7c5164cb65e31ee320052c68e55a7e581c3ed` |
| Date | 2026-12-17T15:16:44Z |
| `git merge-base --is-ancestor origin/main HEAD` | exit 0 |
| package-lock.json changed by rebase | no (`npm ci` not re-run) |
| `npm run ci` | exit 0 |
| `npm run build` | exit 0 |
| `npm run build:server` | exit 0 |
| Vitest | Test Files 109 passed (109); Tests 1126 passed, 4 expected fail (1130) |

The count delta is exactly this plan: +6 files, and +35 tests (7 + 9 + 19), of which 4 are `it.fails`. If origin/main moves before PR 1 opens, repeat the fetch, rebase and gates, and run `git fetch origin main && git merge-base --is-ancestor origin/main HEAD` immediately before opening the PR.

## Accomplishments

- Baseline gates verified green, with exact counts, on the commit PR 1 lands on.
- Three live combat bugs pinned by four `it.fails` repros. Each sits beside a passing control, a geometry or fuse guard, and an empty-list probe on the same harness.
- Three CONCERNS entries confirmed fixed upstream, each pinned with a passing regression and a control that shows the harness can see the old failure mode.
- No production source changed (`git diff --quiet a0efc9f HEAD -- src ':(exclude)*.test.ts'` exit 0).

## Task Commits

1. **Task 1: Baseline + missile pass-through repro** - `55f7216` (test). From the earlier executor; re-verified this run: 5 passed, 2 expected fail.
2. **Task 2: Gun tunnelling + one-shot missile kill** - `0c94d76` (test)
3. **Task 3: Explosion speed, free-flight death, gamepad+keyboard triage + post-rebase gate** - `03a7c51` (test)

## Files Created/Modified

- `src/renderer/weapons/MissileSystem.passThrough.test.ts` - air COAST-fuze and ground point-fuze repros (HIT-02)
- `src/renderer/weapons/GunSystem.tunnelling.test.ts` - crossing-target repro, stationary control, empty and list-order probes (HIT-01)
- `src/renderer/weapons/MissileSystem.oneShotKill.test.ts` - five-aspect kill-ratio repro, FUSELAGE kill control, all-aspects fuse guard (HIT-03)
- `src/renderer/scene/ExplosionEffect.realtime.test.ts` - burst-lifetime and audio-once regressions with a multi-step control (FDBK-04)
- `src/renderer/FlightSession.freeFlightDeath.test.ts` - prototype-harness regressions for the killed, ejected and real-seat paths (HIT-09)
- `src/renderer/input/InputManager.gamepadKeyboard.test.ts` - key-over-stick regressions for a resting and a drifting pad (HIT-10)

## Decisions Made

- The three triage bugs are ALREADY FIXED, so their files hold passing regressions with header evidence instead of `it.fails`. The plan allowed either outcome.
- The one-shot kill geometry puts each shot on a lead-collision course (target radial speed ≥ 60 m/s), so the AIM-120 never goes COAST from the Doppler notch. This keeps bug 3 separate from bug 1.
- The gun test places a round directly through the private `rounds`/`roundMeshes` arrays (typed view, test only), so the segment geometry is exact.

## Deviations from Plan

None that change scope. Small in-task fixes, all to the new test files:
- **[Rule 1 - Bug] `-0` vs `0`** in the gamepad empty probe (the stick sign flip yields `-0`). Changed to `toBeCloseTo(0, 9)`. Commit 03a7c51.
- **[Rule 3 - Blocking] eslint `eqeqeq`** on `!= null` in the free-flight harness. Changed to `Boolean(...)`. Commit 03a7c51.

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking), both in new test code.

## Issues Encountered

- The previous executor was cut off by an API error after Task 1. Its commit was re-verified. The baseline was re-run in a temporary worktree at be6b5b2 (since removed, after its node_modules junction was unlinked first) to recover exact counts.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- The Phase 1 refactor plans (01-02+) have their tripwire. Any change to gun, missile, fuze, explosion, mission-end or input behaviour turns a control or repro red.
- The Phase 2 owners of HIT-01, HIT-02 and HIT-03 must flip the matching `it.fails` to `it` in the same change as the fix.
- CONCERNS.md still lists "Release gate is red" (stale) and the three fixed entries. Update them in the D-03 `.planning` docs PR.

---
*Phase: 01-foundations-track-seams*
*Completed: 2026-12-17*

## Self-Check: PASSED

All 6 test files and this SUMMARY exist; commits 55f7216, 0c94d76, 03a7c51 are ancestors of HEAD; recorded origin/main be6b5b2 is an ancestor of HEAD.
