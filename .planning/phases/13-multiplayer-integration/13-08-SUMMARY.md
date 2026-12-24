---
phase: 13-multiplayer-integration
plan: "08"
subsystem: multiplayer
tags: [ground-war, ground-ledger, server-authority, weapons, hit-limits, protocol-v3]
requires:
  - phase: 13-07
    provides: GroundLedger, ground-delta, the ground list of combat-batch, rawDamage and damageKind on bomb hits
provides:
  - Raw damage and kind on ground HIT events from guns, rockets, missiles and Mavericks
  - MAX_RAW_DAMAGE and MAX_GROUND_RANGE_M in shared/combat/groundRules
  - GroundLedger.applyHit(hit, shooter, friendlyHits) with damage, range and side limits
  - Bombs already released keep falling after an ejection and a session respawn
affects: [13-09, 13-10, 13-11, 13-12]
actuals:
  tokens: 6960
  tasks: 3
  commits: 7
commits: 7
plan_head_before: 3ce4a84bf561872f809673fe8b9897223da80094
plan_head_after: 5af0b08b3cb162f08bc2ef68ea83eac253150ba7
tech-stack:
  added: []
  patterns: [the server cuts each ground claim to what the named weapon can do]
key-files:
  created:
    - src/server/GroundLedger.test.ts
    - src/renderer/weapons/groundRules.limits.test.ts
  modified:
    - src/renderer/weapons/GunSystem.ts
    - src/renderer/weapons/RocketSystem.ts
    - src/renderer/weapons/MissileSystem.ts
    - src/shared/combat/groundRules.ts
    - src/server/GroundLedger.ts
    - src/server/GameServer.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/FlightSession.ts
key-decisions:
  - "The bomb limit is 187, the 220 catalog value times the 0.85 splash factor, because no bomb hit does more"
  - "A session respawn keeps bombs already falling; rockets and missiles are still removed"
  - "The catalog check of the limits lives in src/renderer, because src/shared is type-checked without the DOM"
requirements-completed: [MP-03, MP-05]
coverage:
  - id: D1
    description: A gun burst and a rocket salvo do the same to shared units as in single player.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#a gun burst removes the same health on the server as in single player"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#rockets destroy shared units for every player"
        status: pass
      - kind: unit
        ref: "src/renderer/network/CombatBatcher.test.ts#rounds past the limit of one entry leave with the next batch"
        status: pass
    human_judgment: false
  - id: D2
    description: Every ground damage call reports raw damage and kind, and only the local pilot's hits are sent.
    requirement: MP-05
    verification:
      - kind: unit
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#every weapon reports the raw damage it did to a ground unit"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#a Maverick destroys a shared tank for every player"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#only the local pilot's hits are reported"
        status: pass
    human_judgment: false
  - id: D3
    description: The server refuses or cuts claims beyond a weapon's damage or reach, and hits on the shooter's own side in Ground War.
    requirement: MP-03
    verification:
      - kind: unit
        ref: "src/server/GroundLedger.test.ts#cuts an impossible claim to what the weapon can do"
        status: pass
      - kind: unit
        ref: "src/server/GroundLedger.test.ts#accepts a ground hit at the range limit and refuses one just past it"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#refuses hits on the shooter's own side in Ground War"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/groundRules.limits.test.ts#the limits cover the strongest weapon of each kind"
        status: pass
    human_judgment: false
  - id: D4
    description: A falling bomb still counts after its pilot was shot down.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundHits.integration.test.ts#a bomb still counts after its pilot was shot down"
        status: pass
    human_judgment: false
duration: 7min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 08: Every weapon against shared ground units Summary

**Guns, rockets, missiles and Mavericks now hurt shared ground units, and the server limits every ground claim by damage, range and side.**

## Performance

- **Duration:** about 7 min from the first edit (reading not counted)
- **Completed:** 2026-12-23T16:47Z
- **Tasks:** 3
- **Files modified:** 14, tests included

## Accomplishments

- Each ground damage call in the four weapon files reports its raw damage and kind. A test fails when a new call in `weapons/` has no shot covering it.
- `GroundLedger.applyHit` cuts a claim to `rounds` times the weapon's maximum, and refuses a unit out of reach, a shooter with no known position and, in Ground War, a unit of his own side.
- Bombs already released land after their pilot is shot down.
- The protocol version stays 3.

## Task Commits

1. **Task 1: Strafe and rocket a shared unit** - `be12fc7` (test), `87c422c` (feat)
2. **Task 2: Hit a shared unit with a Maverick or a missile** - `5fc822c` (test), `a2ea758` (feat)
3. **Task 3: Refuse what a weapon could not have done** - `99d8435` (test), `f8cb66c` (feat), `5af0b08` (fix)

## TDD evidence

Each test commit ran and failed before its implementation: task 1 with 2 failures (no gun change, no rocket wreck), task 2 with 3 and task 3 with 6, all on assertions or waits for the missing behaviour. The batching title of task 1 passed at once, because 13-07 already built that limit. The RED classifier was not run (`tdd_mode` is not set). The tracer check for task 1 was re-run after its commit (71 tests) before task 2 started.

## Verification

- Full suite: 185 files, 2348 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed.

## Deviations from Plan

**1. [Rule 1 - Bug] A shot-down pilot's bomb never landed**
- **Found during:** Task 3
- **Issue:** `PlayerAircraft.update` returned early after an ejection, so bombs stopped in mid-air, and `respawn` then removed them. The server rule alone could not meet the plan's truth.
- **Fix:** The bombs keep updating while the pilot is out, and the session respawns with `keepBombs`. `respawn()` without the option still clears them. In single player, a bomb already released now lands after an ejection too.
- **Files modified:** `PlayerAircraft.ts`, `FlightSession.ts` (both outside the plan's list)
- **Commit:** `5af0b08`

**2. [Rule 3 - Blocking] The limits test could not live in groundRules.test.ts**
- **Found during:** Task 3
- **Issue:** It runs the real weapon systems, which need the DOM, and `tsconfig.node.json` checks `src/shared` without it.
- **Fix:** It is `src/renderer/weapons/groundRules.limits.test.ts`, with the same title.
- **Commit:** `f8cb66c`

**Plan details that differ from the code**
- There are six ground damage calls (gun, rocket, bomb splash, cluster, missile fuze, missile splash), not seven. There is no bomb proximity call.
- Two 13-07 tests changed their setup, not their assertions: the wingman now reports a position, and the direct ledger calls use the new signature.

**Total deviations:** 2 auto-fixed. **Impact:** one small client change beyond the plan's files.

## Open issues

- **Rockets, missiles and gun rounds in flight** still stop while the pilot is out and are removed at respawn. Only bombs were in the plan's truth.
- **The limits trust `rounds`.** Nothing ties a claim to ammunition or rate of fire, so one forged entry within the limits (30 rounds of `BOMB`, say) destroys any unit in reach. This is the mitigation T-13-11 specifies.
- **Range uses the shooter's position at report time**, not at release. After a respawn that is the new jet's position.
- From 13-07, still open: a pilot who goes back to the lobby mid-match and flies again sees destroyed units standing.

## Next Phase Readiness

- All air-to-ground weapons work against shared units.
- `friendlyGroundHits`, the damage caps and the range limits are now enforced.
- MP-03 and MP-05 stay pending in REQUIREMENTS.md while later plans list them.

## Self-Check: PASSED

The two created files exist, and the seven task commits are reachable from HEAD.
