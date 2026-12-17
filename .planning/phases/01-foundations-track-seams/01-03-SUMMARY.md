---
phase: 01-foundations-track-seams
plan: 03
subsystem: flight-model-tests
tags: [typescript, vitest, envelope, flight-model, roster]

requires:
  - phase: 01-01
    provides: "Verified green baseline"
  - phase: 01-02
    provides: "AircraftId type in src/shared/registry/ids.ts (used for compile-time descriptor completeness)"
provides:
  - "src/renderer/data/aircraft/envelopes.ts: AircraftClass, EnvelopeDescriptor, ENVELOPES (frozen, roster order), getEnvelope(id) (throws naming the id)"
  - "envelopes.test.ts: exact-equality parity of every descriptor field against a frozen copy of the legacy test constants"
  - "PerformanceEnvelope.test.ts and TurnRateRegression.test.ts read every per-aircraft number and test condition from getEnvelope(id)"
affects: [phase-06-a10c, FND-04]

actuals:
  tokens: 4145
  tasks: 2
  commits: 2
plan_head_before: 3e9ab748c63ac45efc2c1e844231ffb8f0582fe9
plan_head_after: 03c2545b58054f2eb9baccfecc4452f23da6eedf

tech-stack:
  added: []
  patterns:
    - "Per-aircraft test inputs live in a frozen descriptor keyed by AircraftId (`satisfies Record<AircraftId, EnvelopeDescriptor>` gives compile-time completeness); guard tests hold only the harness and the operators"
    - "A legacy-parity test with a frozen local copy of the old constants pins descriptor values with `toBe`, so loosening a band needs a visible parity edit"
    - "Class-dependent test cases use `it.skipIf(...)` with the reason in the title, so case counts stay stable"

key-files:
  created:
    - src/renderer/data/aircraft/envelopes.ts
    - src/renderer/data/aircraft/envelopes.test.ts
  modified:
    - src/renderer/physics/PerformanceEnvelope.test.ts
    - src/renderer/physics/TurnRateRegression.test.ts

key-decisions:
  - "turnPerformance.ts stays untouched and remains the single source of the turn bands; envelopes.ts reads sustainedTurnRateRefDegS(id) once at module load and throws if a registered id has no band"
  - "The descriptor table is typed `satisfies Record<AircraftId, EnvelopeDescriptor>` and exported as `Readonly<Record<string, EnvelopeDescriptor>>`, so a new id in AIRCRAFT_IDS fails typecheck until it has a descriptor"
  - "getEnvelope uses Object.hasOwn, so prototype names such as 'toString' throw instead of returning a function"
  - "No case is class-guarded yet beyond the null-Vmax skipIf: the supercruise case still means something for a no-afterburner aircraft (military power must stay below the subsonic ceiling), so it runs for every class"

patterns-established:
  - "Add an aircraft's test envelope by writing its descriptor in envelopes.ts and its legacy row in envelopes.test.ts; neither guard test changes"

requirements-completed: [FND-04]

coverage:
  - id: D1
    description: "Envelope descriptor module with aircraft class, nullable Vmax at 11 km and supercruise/afterburner flags, one FIGHTER descriptor per roster id"
    requirement: FND-04
    verification:
      - kind: unit
        ref: "src/renderer/data/aircraft/envelopes.test.ts"
        status: pass
      - kind: other
        ref: "npm run typecheck (satisfies Record<AircraftId, EnvelopeDescriptor>)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Exact parity with the legacy constants: every Vmax, 0.15 tolerance, 0.95/1.3 dash band, 1.15 supercruise floor, 1.3 ceiling, 550 kt, 206 m/s / 3048 m / 55 deg, 0.35 / 1.20 factors and every turn band"
    requirement: FND-04
    verification:
      - kind: unit
        ref: "src/renderer/data/aircraft/envelopes.test.ts#every descriptor field equals the legacy value"
        status: pass
    human_judgment: false
  - id: D3
    description: "Performance-envelope and turn-rate guard tests read the descriptor with unchanged operators and unchanged case counts (41 and 11)"
    requirement: FND-04
    verification:
      - kind: unit
        ref: "src/renderer/physics/PerformanceEnvelope.test.ts"
        status: pass
      - kind: unit
        ref: "src/renderer/physics/TurnRateRegression.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "PR-2 gate after rebase onto origin/main: ci, build, build:server green"
    requirement: FND-04
    verification:
      - kind: other
        ref: "npm run ci && npm run build && npm run build:server @ 03c2545"
        status: pass
    human_judgment: false

duration: 5min
completed: 2026-12-17
status: complete
---

# Phase 1 Plan 03: Per-class envelope descriptors for the performance and turn-rate tests Summary

**`src/renderer/data/aircraft/envelopes.ts` now holds one frozen `EnvelopeDescriptor` per aircraft, tagged FIGHTER or ATTACKER, with a nullable Vmax at 11 km and supercruise/afterburner flags. Both flight-model guard tests read every per-aircraft number from it, and `envelopes.test.ts` pins each value to the old constants with exact `toBe` checks.**

## Performance

- **Duration:** about 5 min (15:27:00Z to 15:31:15Z, after the context reads)
- **Started:** 2026-12-17T15:27:00Z
- **Completed:** 2026-12-17T15:31:15Z
- **Tasks:** 2
- **Files modified:** 4 (2 created, 2 modified)

## Accomplishments

- `envelopes.ts` exports `AircraftClass`, `EnvelopeDescriptor`, `ENVELOPES` and `getEnvelope`. A small `fighter(id, vmax, supercruise)` builder fills the shared fighter conditions from named constants. The turn band comes from `sustainedTurnRateRefDegS(id)`, read once at module load. The table is `satisfies Record<AircraftId, EnvelopeDescriptor>`, so adding `a10c` to the registry fails typecheck until it has a descriptor.
- `envelopes.test.ts` (23 cases): the key list equals the roster ids in order; per aircraft, every field `toBe` the frozen legacy value; the turn band equals the turnPerformance table; `getEnvelope('nope')` and `getEnvelope('toString')` throw with the id in the message; descriptors are frozen.
- `PerformanceEnvelope.test.ts`: `PUBLISHED_VMAX_HIGH` and `SUPERCRUISERS` are gone. Vmax, tolerance, dash band, supercruise flag/floor/ceiling and G-check speed come from the descriptor. The Vmax case is `it.skipIf(vmaxMachAt11km === null)`, and when null its title states the class rule (the sea-level dash band is the top-speed check). No current aircraft has null, so all 41 cases still run.
- `TurnRateRegression.test.ts`: the start speed, altitude, bank, band and ref factors come from `getEnvelope(id).sustainedTurn`. `DT`, `ROLL_INPUT` and `PITCH_INPUT` stay as harness constants. The "F-22 turns faster than F/A-18C" test is unchanged.

## Operators and counts (FND-04 boundary)

| Check | Operator before | Operator after |
|-------|-----------------|----------------|
| Vmax at 11 km | `abs(delta) < 0.15` | `abs(delta) < vmaxToleranceMach` |
| Sea-level dash | `> 0.95`, `< 1.3` | `> seaLevelDash.minMach`, `< seaLevelDash.maxMach` |
| Supercruise | `> 1.15` / `< 1.3` | `> supercruiseMinMach` / `< subsonicMilCeilingMach` |
| G placard | `maxPull(s, 550)`, window and peak bound unchanged | `maxPull(s, gPlacardCheckKts)`, same window and bound |
| Sustained turn | `>= min * 0.35`, `<= max * 1.20` | `>= minDegS * minRefFactor`, `<= maxDegS * maxRefFactor` |

| File | Passing at HEAD 3e9ab74 | Passing after |
|------|-------------------------|---------------|
| PerformanceEnvelope.test.ts | 41 | 41 |
| TurnRateRegression.test.ts | 11 | 11 |
| envelopes.test.ts | (new) | 23 |

Test titles now interpolate the descriptor values (for example `within 0.15 M of published`, `at 550 kt`). They render the same numbers as before. The dash title now reads `sea-level dash stays between 0.95 and 1.3 M` instead of `is transonic, not Mach 1.5`, because "transonic" would be wrong for a subsonic attacker.

## PR-2 gate (D-04)

| Item | Value |
|------|-------|
| `git fetch origin main` | ok; origin/main = `be6b5b284b266eac1d60aeb777dae329af75ff57` |
| origin/main moved since 01-02? | **No.** `git rebase origin/main` reported "up to date" (no-op) |
| `git merge-base --is-ancestor origin/main HEAD` | exit 0 |
| package-lock.json changed | no (`npm ci` not re-run) |
| HEAD gated | `03c2545b58054f2eb9baccfecc4452f23da6eedf` |
| Date | 2026-12-17T15:31Z |
| `npm run ci` (typecheck + eslint + vitest) | exit 0 |
| `npm run build` | exit 0 |
| `npm run build:server` | exit 0 |
| Vitest | Test Files 112 passed (112); Tests 1195 passed, 4 expected fail (1199) |

The delta from 01-02's run (111 files / 1172 passed) is +1 file (envelopes.test.ts) and +23 tests. The 4 expected failures are 01-01's `it.fails` repros, unchanged. PR 2 (plans 01-02 and 01-03) is ready to open.

## Task Commits

1. **Task 1: Descriptor module plus parity test, consumed end-to-end by the Vmax case (tracer)** - `e187cb5` (feat). Tracer gate: end-of-phase mode with an automated-only verify, so I re-ran the verify (2 files / 64 tests passed) and continued.
2. **Task 2: Move the dash, supercruise, G-placard and sustained-turn checks onto the descriptor** - `03c2545` (refactor)

## Files Created/Modified

- `src/renderer/data/aircraft/envelopes.ts` - descriptor types, the frozen table, `getEnvelope`
- `src/renderer/data/aircraft/envelopes.test.ts` - legacy parity test
- `src/renderer/physics/PerformanceEnvelope.test.ts` - reads the descriptor; constant tables removed
- `src/renderer/physics/TurnRateRegression.test.ts` - reads `sustainedTurn`; no longer imports turnPerformance directly

## Decisions Made

- turnPerformance.ts was not edited (plan 01-02 owns it, and `sustainedTurnTableIds()` stays where rosterCompleteness.test.ts imports it). `sustainedTurnRateRefDegS` stays the public export that catalog.ts, identity.ts and DebugOverlay.ts use.
- Only the null-Vmax case is class-guarded. The supercruise case uses `afterburnerThrottleMin` for military power. For an aircraft with no afterburner that equals full power, and "stays below the subsonic ceiling" is still a real check. Phase 6 can add an `afterburner` skipIf if the A-10 data turns out to need one.
- The `maxPull` harness altitude (3048 m in PerformanceEnvelope.test.ts) stays a harness constant. The plan moves only the G-check speed into the descriptor.
- I did not add an envelopes entry to rosterCompleteness.test.ts (it is outside this plan's file list). The `satisfies Record<AircraftId, ...>` typing and the parity test's roster-key check give the same coverage.

## Deviations from Plan

None. The plan was executed as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- PR 2 (01-02 + 01-03) is gated and ready to open from `claude/phase-01-plans`.
- Phase 6 adds the A-10C by writing an ATTACKER descriptor (`vmaxMachAt11km: null` or its own value, `afterburner: false`, `supercruise: false`, its own dash band and G-check speed) and its row in envelopes.test.ts. Neither guard test needs a special case.

---
*Phase: 01-foundations-track-seams*
*Completed: 2026-12-17*

## Self-Check: PASSED

Both created files exist. Commits e187cb5 and 03c2545 are ancestors of HEAD. Acceptance criteria: PerformanceEnvelope PUBLISHED_VMAX_HIGH 0, getEnvelope 2, envelopes.ts aircraftClass 3, SUPERCRUISERS 0, TurnRateRegression getEnvelope 3, 3048 0.
