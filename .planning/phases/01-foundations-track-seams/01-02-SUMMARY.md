---
phase: 01-foundations-track-seams
plan: 02
subsystem: registry
tags: [typescript, vitest, registry, network-validation, roster]

requires:
  - phase: 01-01
    provides: "Verified green baseline and the combat-bug tripwire tests"
provides:
  - "src/shared/registry/ids.ts: AIRCRAFT_IDS (roster order), AircraftId, isAircraftId, GROUND_TARGET_IDS, GroundTargetId, WEAPON_IDS, WeaponId; a pure-literal module with no imports"
  - "Network profile and AI-entity validation reads isAircraftId from the registry"
  - "rosterCompleteness.test.ts: 11 named aircraft tables checked both ways, plus ground-unit and store catalog coverage"
  - "Read-only key accessors: sustainedTurnTableIds, characterTableIds, exteriorModelIds, gearClearanceIds, detailedCockpitIds, mfdBindingIds"
affects: [01-03, phase-06-a10c, phase-13-multiplayer, FND-03]

actuals:
  tokens: 4123
  tasks: 3
  commits: 3
plan_head_before: 7cf1851b37708ecda1d886330779b7f2aecd33ea
plan_head_after: 6ce87e740c2a10850e6a1448b790491e883b13d8

tech-stack:
  added: []
  patterns:
    - "One as-const id tuple in src/shared/registry, with a derived union type and a ReadonlySet type guard"
    - "Private id-keyed tables expose a read-only `xxxIds()` key accessor for the completeness test; the table itself stays private"
    - "Named-table completeness test: it.each over { name, ids() } entries, both directions, with the table name in the title"

key-files:
  created:
    - src/shared/registry/ids.ts
    - src/shared/registry/ids.test.ts
    - src/renderer/data/aircraft/rosterCompleteness.test.ts
  modified:
    - src/shared/network/validation.ts
    - src/shared/network/validation.test.ts
    - src/renderer/data/aircraft/turnPerformance.ts
    - src/renderer/data/aircraft/identity.ts
    - src/renderer/scene/PlaceholderMeshes.ts
    - src/renderer/cockpit/CockpitController.ts
    - src/renderer/aircraftmodels/core/CockpitSimAdapter.ts
    - src/renderer/debug/modelViewer.ts

key-decisions:
  - "WEAPON_IDS includes the legacy `aim9m` alias because MISSILE_SPECS still keys it, so the registry matches the catalog exactly"
  - "Network validation counts as a table through its accepted-id list (AIRCRAFT_IDS filtered by isValidProfile), and a separate case checks that an unregistered id is rejected"
  - "No vi.mock was needed: every per-aircraft module (cockpit, PlaceholderMeshes, CockpitSimAdapter, AircraftAudio) loads in the node test env with the existing canvasStub setup"

patterns-established:
  - "Add an aircraft by adding its id to AIRCRAFT_IDS first; rosterCompleteness.test.ts then names every table still to fill"
  - "A new per-aircraft table gets a `xxxIds()` accessor and one entry in the TABLES list of rosterCompleteness.test.ts"

requirements-completed: [FND-03]

coverage:
  - id: D1
    description: "Shared aircraft id registry (plus ground-unit and store ids) with a strict type guard, compiled into the standalone server"
    requirement: FND-03
    verification:
      - kind: unit
        ref: "src/shared/registry/ids.test.ts"
        status: pass
      - kind: other
        ref: "npm run build:server"
        status: pass
    human_judgment: false
  - id: D2
    description: "Network validation reads the registry; the same ten aircraft are accepted and an unregistered id is rejected"
    requirement: FND-03
    verification:
      - kind: unit
        ref: "src/shared/network/validation.test.ts#accepts a profile for registered aircraft %s"
        status: pass
      - kind: unit
        ref: "src/shared/network/validation.test.ts#rejects an aircraft id that is not in the registry"
        status: pass
    human_judgment: false
  - id: D3
    description: "Roster-completeness test names any of 11 per-aircraft tables that drifts from AIRCRAFT_IDS, in either direction; ground-unit and store registries match their catalogs"
    requirement: FND-03
    verification:
      - kind: unit
        ref: "src/renderer/data/aircraft/rosterCompleteness.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "Model viewer lists aircraft from the registry; PR-2 gate (ci, build, build:server) green"
    requirement: FND-03
    verification:
      - kind: other
        ref: "npm run ci && npm run build && npm run build:server @ 6ce87e7"
        status: pass
    human_judgment: false

duration: 5min
completed: 2026-12-17
status: complete
---

# Phase 1 Plan 02: One aircraft id registry and a roster-completeness test Summary

**`src/shared/registry/ids.ts` is now the single list of aircraft, ground-unit and store ids. Server validation reads it. `rosterCompleteness.test.ts` checks 11 named per-aircraft tables against it in both directions, so a table that is missing a jet, or has a stray key, fails with the table's name in the test title.**

## Performance

- **Duration:** about 5 min of task execution (timed from 15:20:23Z to 15:24:57Z, after the context reads)
- **Started:** 2026-12-17T15:20:23Z
- **Completed:** 2026-12-17T15:24:57Z
- **Tasks:** 3
- **Files modified:** 11 (3 created, 8 modified)

## Accomplishments

- `AIRCRAFT_IDS` is an as-const tuple in roster order: f22, f35a, f16c, f15c, fa18c, fa18e, mig29, su57, su27, su35. `isAircraftId` checks a module-level `ReadonlySet`. The module has zero imports, so `npm run build:server` still compiles it into the CommonJS server.
- `validation.ts` lost its private literal set and its private `isAircraftId`. It now imports the registry's guard. Both call sites (`isValidProfile`, `isValidAIEntity`) behave the same, and the same ten ids are accepted.
- `rosterCompleteness.test.ts` covers these tables: AIRCRAFT_ROSTER (data), network validation, hardpoints, sustained turn table (turnPerformance), afterburner profiles, identity character, engine audio (AircraftAudio), detailed cockpit (CockpitController), MFD binding (CockpitSimAdapter), exterior model (PlaceholderMeshes) and gear clearance (PlaceholderMeshes). A separate describe checks GROUND_TARGET_IDS and WEAPON_IDS against the catalogs.
- The model viewer reads `AIRCRAFT_IDS`. Its local `IDS` literal is gone.

## Proof the test catches drift (Task 2 experiment)

Each run used scratchpad backups and restored the files afterwards. `git diff` then showed only the accessor additions, and the test returned to 14/14 passed.

1. **Missing key:** I deleted the `su35` line from `GEAR_CLEARANCE` in PlaceholderMeshes.ts. Only that table's case failed. `exterior model (PlaceholderMeshes)`, in the same file, still passed.
   ```
   × gear clearance (PlaceholderMeshes) covers every registered aircraft id
   AssertionError: gear clearance (PlaceholderMeshes) is missing: su35: expected [ 'su35' ] to deeply equal []
   Tests  1 failed | 13 passed (14)
   ```
2. **Extra key, the other direction:** I added `su35x` to `SUSTAINED_TURN_RATE_DEG_S`.
   ```
   × sustained turn table (turnPerformance) covers every registered aircraft id
   AssertionError: sustained turn table (turnPerformance) has ids not in AIRCRAFT_IDS: su35x: expected [ 'su35x' ] to deeply equal []
   Tests  1 failed | 13 passed (14)
   ```

## Mocks needed

None. Every module the test imports loads in the Vitest node env with the existing `src/test/canvasStub.ts` setup file. That includes CockpitController and its PilotPreferences and Excursion imports, PlaceholderMeshes, CockpitSimAdapter, AircraftAudio and BombSystem. No source text is parsed.

## PR-2 gate (D-04)

| Item | Value |
|------|-------|
| `git fetch origin main` | ok; FETCH_HEAD = origin/main = `be6b5b284b266eac1d60aeb777dae329af75ff57` |
| origin/main moved since 01-01? | **No.** `git rebase origin/main` reported "up to date" (no-op) |
| `git merge-base --is-ancestor origin/main HEAD` | exit 0 |
| package-lock.json changed | no (`npm ci` not re-run) |
| HEAD gated | `6ce87e740c2a10850e6a1448b790491e883b13d8` (gates ran on a working tree identical to this commit) |
| Date | 2026-12-17T15:24:49Z |
| `npm run ci` (typecheck + eslint + vitest) | exit 0 |
| `npm run build` | exit 0 |
| `npm run build:server` | exit 0 |
| Vitest | Test Files 111 passed (111); Tests 1172 passed, 4 expected fail (1176) |

The delta from 01-01's post-rebase run (109 files / 1126 passed) is +2 files (ids.test.ts, rosterCompleteness.test.ts) and +46 passing tests. The 4 expected failures are 01-01's `it.fails` repros, unchanged. PR 2 also carries plan 01-03, so re-run the fetch, rebase and gates after 01-03 lands, before the PR opens.

## Task Commits

1. **Task 1: Registry to validation to completeness test (tracer)** - `a5985ac` (feat). Tracer gate: end-of-phase mode with an automated-only verify, so I re-ran the verify (3 files / 74 tests passed, build:server exit 0) and continued.
2. **Task 2: Cover every remaining id-keyed aircraft table, both directions** - `57b7b12` (test)
3. **Task 3: Point the model viewer at the registry and close the PR-2 gate** - `6ce87e7` (refactor)

## Files Created/Modified

- `src/shared/registry/ids.ts` - the id registry (aircraft, ground units, stores), pure literals
- `src/shared/registry/ids.test.ts` - accepts all ten, rejects a10c / '' / number / null / undefined / wrong case / padded, no duplicates in any tuple
- `src/renderer/data/aircraft/rosterCompleteness.test.ts` - the named-table completeness test
- `src/shared/network/validation.ts` - imports `isAircraftId` from the registry
- `src/shared/network/validation.test.ts` - accepts every registered id, rejects a10c and F16C
- `src/renderer/data/aircraft/turnPerformance.ts` - `sustainedTurnTableIds()`
- `src/renderer/data/aircraft/identity.ts` - `characterTableIds()`
- `src/renderer/scene/PlaceholderMeshes.ts` - `exteriorModelIds()`, `gearClearanceIds()`
- `src/renderer/cockpit/CockpitController.ts` - `detailedCockpitIds()`
- `src/renderer/aircraftmodels/core/CockpitSimAdapter.ts` - `mfdBindingIds()`
- `src/renderer/debug/modelViewer.ts` - dropdown built from `AIRCRAFT_IDS`

## Decisions Made

- `WEAPON_IDS` keeps the legacy `aim9m` alias because `MISSILE_SPECS` still keys it for old saved loadouts. The registry is a verbatim copy of today's catalog keys, so the set-equality check holds.
- The `isAircraftId` guard now returns `v is AircraftId` instead of `boolean`. Call sites are unchanged, and the guard only narrows types.

## Deviations from Plan

None. The plan was executed as written.

Notes for the reviewer:
- **Model viewer order (debug tool only):** the dropdown now lists aircraft in roster order (f22 first) instead of the old f16c-first order. The default selection is still `f16c` (`params.get('id') ?? 'f16c'`). Gameplay is unaffected.
- **Hand-off to 01-03:** turnPerformance.ts now exports `sustainedTurnTableIds()`. If 01-03 turns turnPerformance.ts into a re-export from `envelopes.ts`, it must keep `sustainedTurnTableIds` exported, or move the "sustained turn table" entry in rosterCompleteness.test.ts to the envelope key list. Otherwise typecheck fails.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 01-03 (envelopes) can run next. It shares PR 2 with this plan. See the hand-off note above.
- Phase 6 adds `a10c` to `AIRCRAFT_IDS`. rosterCompleteness.test.ts will then fail and list every table still missing it. Server validation will accept the id with no separate wire change.

---
*Phase: 01-foundations-track-seams*
*Completed: 2026-12-17*

## Self-Check: PASSED

All 3 created files exist. Commits a5985ac, 57b7b12 and 6ce87e7 are ancestors of HEAD. All Task 1-3 acceptance criteria passed: ids.ts AIRCRAFT_IDS count 5, validation registry/ids 1, literal id list 0, ids.ts imports 0, the three accessor exports 1 each, (PlaceholderMeshes) 2, modelViewer AIRCRAFT_IDS 2, `const IDS = [` 0.
