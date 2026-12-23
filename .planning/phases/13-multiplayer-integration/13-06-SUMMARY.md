---
phase: 13-multiplayer-integration
plan: "06"
subsystem: multiplayer
tags: [ground-war, lobby, match-config, damage-table]
requires:
  - phase: 13-04
    provides: Ground War scenario and its id
provides:
  - Ground War is team against team in the lobby and on the server, with 40 points and 20 minutes
  - Shared scenario rules, armour table and per-unit health, armour and SAM rounds
affects: [13-07, 13-08, 13-11, 13-12]
actuals:
  tokens: 3678
  tasks: 2
  commits: 4
plan_head_before: c58e37c7b4f3bf99c1f93cce1808641143dbcc9d
plan_head_after: 353ffab46db8e4cf6f2b1d0e4b7e04cac323eaad
tech-stack:
  added: []
  patterns: [rules the server needs live in src/shared and the renderer re-exports them]
key-files:
  created:
    - src/shared/combat/groundRules.ts
    - src/shared/combat/groundRules.test.ts
  modified:
    - src/renderer/ui/MultiplayerLobbyScreen.ts
    - src/server/GameServer.ts
    - src/server/GameServer.test.ts
    - src/renderer/combat/DamageTable.ts
    - src/renderer/combat/combatBoundary.test.ts
key-decisions:
  - The server forces team mode for Ground War but keeps the limits the host sends
  - ArmourClass stays exported from types/groundTarget as well; a test holds the two types equal
requirements-completed: [MP-03]
coverage:
  - id: D1
    description: Ground War is always a team match, also when a client asks for free-for-all, and automatic teams balance it.
    requirement: MP-03
    verification:
      - kind: integration
        ref: "src/server/GameServer.test.ts#Ground War is always a team match"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#automatic teams balance Ground War"
        status: pass
    human_judgment: false
  - id: D2
    description: Each scenario brings its default limits, and a changed limit lasts until the scenario changes.
    requirement: MP-03
    verification:
      - kind: unit
        ref: "src/shared/combat/groundRules.test.ts#each scenario brings its own default limits"
        status: pass
      - kind: unit
        ref: "src/shared/combat/groundRules.test.ts#a changed limit survives until the scenario changes"
        status: pass
    human_judgment: false
  - id: D3
    description: The lobby disables free-for-all for Ground War and says why.
    requirement: MP-03
    verification: []
    human_judgment: true
    rationale: The test environment has no DOM, and the lobby was not opened in the app.
  - id: D4
    description: The server has the health, armour and SAM rounds of every ground unit, and solo damage is unchanged.
    requirement: MP-03
    verification:
      - kind: unit
        ref: "src/shared/combat/groundRules.test.ts#the shared rules match the ground unit catalog"
        status: pass
      - kind: unit
        ref: "src/shared/combat/groundRules.test.ts#every armour multiplier is the same as before"
        status: pass
      - kind: unit
        ref: "src/renderer/combat/combatBoundary.test.ts#combat code may import the shared combat rules and nothing else outside"
        status: pass
    human_judgment: false
duration: 5min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 06: Ground War lobby rules Summary

**A host can pick Ground War and gets a team-only match to 40 points or 20 minutes, and the server now reads the same armour and unit data as the game.**

## Performance

- **Duration:** about 5 min after the required reading
- **Started:** 2026-12-23T16:19:44Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments

- `scenarioRules` and `matchConfigForScenario` decide team-only play and default limits for the lobby and the server.
- The server stores a free-for-all Ground War request as team deathmatch and puts automatic joiners on the smaller side.
- The armour table moved to `src/shared/combat/groundRules.ts`; `DamageTable.ts` re-exports it, so no other import changed.
- `GROUND_UNIT_RULES` holds health, armour and SAM rounds per ground unit id.

## Task Commits

1. **Task 1: Choose Ground War in the lobby and get a team-only match** - `c234e47` (test), `3aa0fc1` (feat)
2. **Task 2: Give the server the health and armour of every ground unit** - `086da42` (test), `353ffab` (feat)

## TDD evidence

- Task 1 RED: "automatic teams balance Ground War" failed on `expected 'BLUE' to be 'RED'` (`RED_EVIDENCE_OK`). "Ground War is always a team match" failed on the stored mode being FFA. The `groundRules` tests could not load yet, because the module did not exist.
- Task 2 RED: the boundary test failed because the shared import was reported as a violation (`RED_EVIDENCE_OK`). The catalog and multiplier tests failed on the missing exports.
- In both cases the target ran and failed for the planned reason. The classifier rejected some first reports as malformed (multi-line or escaped assertion messages); a filtered run and the JUnit reporter gave accepted reports.

## Verification

- Full suite: 181 files, 2324 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed.
- The tracer check for Task 1 passed (78 tests) before Task 2 started.
- `DEFAULT_MATCH_CONFIG` is unchanged, so Dogfight keeps 25 points and 12 minutes.

## Deviations from Plan

None - plan executed as written. `types/groundTarget.ts` was not edited.

## Issues Encountered

None.

## Next Phase Readiness

- Any change of scenario now resets both limits to that scenario's defaults, also between two standard scenarios.
- `samRounds` is absent for units that are not SAMs and for the unlimited SA-10.
- `GROUND_UNIT_RULES` is a plain object. Check an id from the network with `GROUND_TARGET_IDS` or an own-property test before the lookup.
- `friendlyGroundHits` is defined but not yet enforced; the plan that adds ground hits must use it.
- MP-03 stays pending in REQUIREMENTS.md, because later plans in this phase also list it.

## Self-Check: PASSED

The seven listed files exist, and the four task commits are reachable from HEAD.
