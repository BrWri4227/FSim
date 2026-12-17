---
phase: 01-foundations-track-seams
plan: 09
subsystem: combat
tags: [air-defence, sam, agm, guidance, extraction, seam-s5, vitest]
status: complete

requires:
  - phase: 01-06
    provides: "samMissiles wired to the session bus with weaponClass SAM; AGM ground-fuse event test"
  - phase: 01-07
    provides: "FlightSession tick-order block with the [5b] AirDefence insertion point"
provides:
  - "battlefield/AirDefence.ts: AirDefence class (constructor(samMissiles), tick(dt, player, groundTargets), dispose())"
  - "weapons/AGMGuidance.ts: updateAGMGuidance(m, gt) -> { targetPos, targetVel } | null"
  - "EntityManager.airDefence (private), ticked after the ground-unit despawn/update loop"
  - "MissileSystem AGM guidance branch delegated to updateAGMGuidance"
affects: [track-2-ground-battlefield, phase-07, phase-10, 01-08]

actuals:
  tokens: 6200
  tasks: 2
  commits: 2
plan_head_before: b34514dc3eead439de741e601dd953bcd8aa3afa
plan_head_after: f09732062bd2e7304e227fb7e6ec5be8853a8130

tech-stack:
  added: []
  patterns:
    - "Session system class with tick(dt, ...) and dispose() that borrows, not owns, a MissileSystem"
    - "Guidance branch as a free function that mutates the round's guidance state and returns the steering point or null"

key-files:
  created:
    - src/renderer/battlefield/AirDefence.ts
    - src/renderer/battlefield/AirDefence.test.ts
    - src/renderer/weapons/AGMGuidance.ts
    - src/renderer/weapons/AGMGuidance.test.ts
  modified:
    - src/renderer/entities/EntityManager.ts
    - src/renderer/weapons/MissileSystem.ts

key-decisions:
  - "Ground handling split into two passes: EntityManager despawns destroyed sites and steps the rest, then AirDefence.tick engages in the same reverse order; each site's engagement reads only its own state and its own rounds, so launches are identical"
  - "AirDefence borrows samMissiles: EntityManager keeps ownership, bus wiring (weaponClass SAM), decoy callback and disposal; AirDefence.dispose releases nothing and is called from EntityManager.dispose for the lifecycle contract"
  - "updateAGMGuidance takes the already-looked-up GroundTarget (groundById stays in MissileSystem) so the function has no map dependency"

patterns-established:
  - "Track 2 ground air-defence work (AAA, line-of-sight shoot-back) edits battlefield/AirDefence.ts, not EntityManager.update"
  - "Track 2 Maverick seeker lock edits weapons/AGMGuidance.ts, not MissileSystem.update"

requirements-completed: [FND-05]

coverage:
  - id: D1
    description: "SAM engagement runs from AirDefence.tick with unchanged gating: ready site in engagement range launches one round tagged with its id, one round airborne per site, detection-only emitter, silence beyond detection, destroyed sites skipped"
    requirement: FND-05
    verification:
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#launches exactly one round from a ready site inside engagement range"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#keeps one round in the air per site, even once reloaded"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#only lights up the RWR between engagement and detection range"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#stays silent beyond detection range"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#skips a destroyed site"
        status: pass
    human_judgment: false
  - id: D2
    description: "End to end: EntityManager.update -> AirDefence launch -> RELEASE with weaponClass SAM on the injected session bus, once across two ticks"
    requirement: FND-05
    verification:
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#a site spawned on the manager launches once and publishes a SAM RELEASE on the session bus"
        status: pass
      - kind: unit
        ref: "src/renderer/entities/EntityManager.combatEvents.test.ts#a SAM launch and fused hit are published as weaponClass SAM under the site's id"
        status: pass
    human_judgment: false
  - id: D3
    description: "AGM guidance lives in updateAGMGuidance with the four transitions pinned; MissileSystem behaviour unchanged"
    requirement: FND-05
    verification:
      - kind: unit
        ref: "src/renderer/weapons/AGMGuidance.test.ts#updateAGMGuidance"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#an AGM fuze hit on a ground unit is one GROUND HIT with the legacy damage"
        status: pass
      - kind: command
        ref: "npm run ci"
        status: pass
    human_judgment: false

duration: 4 min
completed: 2026-12-17
---

# Phase 1 Plan 09: AirDefence and AGMGuidance extractions Summary

**Ground SAM-site engagement moved verbatim from EntityManager.update into `battlefield/AirDefence.tick`, and the ground-attack guidance branch moved from MissileSystem.update into `weapons/AGMGuidance.updateAGMGuidance`, each pinned by its own unit tests, with the full CI green.**

## Performance

- **Duration:** 4 min
- **Started:** 2026-12-17T16:16:53Z
- **Completed:** 2026-12-17T16:21:22Z
- **Tasks:** 2
- **Files modified:** 6 (4 created, 2 modified)

## Accomplishments

- `AirDefence` (constructor takes the SAM `MissileSystem`; `tick(dt, player, groundTargets)`; `dispose()`) runs the engagement pass in reverse site order: same 3-D distance, detection/engagement defaults (50 km / 40 km), one-round-airborne check, emitter push, synthetic straight-up launch state 6 m above the site, the same `launch(...)` arguments and `triggerSamCooldown()`. Then it steps `samMissiles.update(...)` with the same datalink lookup and pushes RWR emitters.
- `EntityManager.update` keeps the reverse ground loop for despawn and `gt.update` only, then calls `this.airDefence.tick(dt, player, this.groundTargets)`. The SAM bus wiring from 01-06 stays in the constructor. `EntityManager.dispose` calls `airDefence.dispose()` before `samMissiles.dispose()`.
- `updateAGMGuidance(m, gt)` holds the AGM branch body verbatim. MissileSystem calls `updateAGMGuidance(m, groundById.get(m.targetEntityId))` and assigns the steering pos/vel from a non-null result.
- New tests: 6 in AirDefence.test.ts (five direct, one end-to-end through `EntityManager.update` and an injected bus) and 4 in AGMGuidance.test.ts.

## Task Commits

1. **Task 1: SAM engagement through AirDefence.tick (tracer)**: `9ff79a0` (refactor)
2. **Task 2: AGM guidance branch to weapons/AGMGuidance.ts**: `f097320` (refactor)

## Files Created/Modified

- `src/renderer/battlefield/AirDefence.ts`: the ground air-defence session system (SAM engagement, SAM round stepping, RWR emitter push)
- `src/renderer/battlefield/AirDefence.test.ts`: engagement gating and the SAM RELEASE on the bus
- `src/renderer/weapons/AGMGuidance.ts`: `updateAGMGuidance`
- `src/renderer/weapons/AGMGuidance.test.ts`: the four guidance transitions
- `src/renderer/entities/EntityManager.ts`: inline SAM block removed; `airDefence` field, construction, tick and dispose added
- `src/renderer/weapons/MissileSystem.ts`: AGM branch body replaced with the `updateAGMGuidance` call

## Verification

- Task 1 verify: AirDefence, EntityManager.kills, EntityManager.wingmen, scenarioEngagement (plus EntityManager.combatEvents and FlightSession.tickOrder): 6 files, 50 tests pass. Tracer gate re-run passed, then expansion went ahead.
- Task 2 verify: AGMGuidance, combatEvents.weapons, MissileSystem.passThrough, combatFixes: 4 files, 47 pass plus 2 expected-fail (pre-existing `it.fails`).
- `npm run ci`: typecheck, eslint and vitest exit 0, with 122 files, 1317 passed and 4 expected-fail.
- Acceptance greps:
  - `samMissiles.launch(` in EntityManager: 0
  - `airDefence.tick` in EntityManager: 1
  - `addSAMEmitterThreats` in AirDefence: 1
  - `Air-to-ground guidance` in MissileSystem: 0
  - `updateAGMGuidance` in MissileSystem: 2 (see deviation 2)

## Decisions Made

- Two-pass ground handling (EntityManager steps the units, then AirDefence engages) as the plan set out. Launch decisions are identical because each site reads only its own state and its own rounds.
- AirDefence borrows `samMissiles` and does not own it. Ownership, bus wiring, decoy callback and disposal stay in EntityManager.
- `updateAGMGuidance` receives the looked-up target. `groundById` stays in MissileSystem, where the fuse and blast code also uses it.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Test sites stepped past the spawn hold-fire delay**
- **Found during:** Task 1
- **Issue:** `GroundTarget` starts with `samCooldownRemainingSec = SPAWN_FIRE_DELAY_SEC`, so a freshly built SA10 is not `samReadyToFire()`. The first test draft expected a launch on tick 1.
- **Fix:** The test setup calls `site.update(SPAWN_FIRE_DELAY_SEC)` (imported from `mission/spawnRules`), which stands in for the caller's pass-1 update. Production code is unchanged.
- **Files modified:** src/renderer/battlefield/AirDefence.test.ts
- **Commit:** 9ff79a0

### Acceptance-criterion notes

**2. `grep -c "updateAGMGuidance" MissileSystem.ts` is 2, not 1**
- The count covers the named import line and the single call site. `grep -c "updateAGMGuidance("` is 1, which meets the criterion's intent of one call in the guidance state machine.
- I kept the named import rather than switch to a namespace import just to satisfy the literal count.

### Behaviour notes (no code change)

**3. Cross-site event order within one tick**
- In the old single loop, a destroyed site's `DESTROYED` event (from `despawnGround`) and a higher-index site's SAM `RELEASE` could interleave in reverse list order.
- With two passes, every `DESTROYED` for the tick is emitted before any SAM `RELEASE`.
- This only matters in a tick where one site dies and another launches. It does not change launch timing, ranges, cooldowns or credit. No existing test depends on that interleaving.

**Total deviations:** 1 auto-fixed (Rule 3, test-only), 1 acceptance-count note, 1 behaviour note.
**Impact:** None on game behaviour: the SAM gating and AGM guidance outcomes are identical.

## Known Stubs

None. `AirDefence.dispose()` has an empty body on purpose, because AirDefence owns nothing. The plan specifies that.

## Issues Encountered

None.

## Next Phase Readiness

- Seam S5 (EntityManager and MissileSystem half) is in place. Phase 7 grows `AirDefence`, and Phase 10 grows `AGMGuidance`.
- Ready for 01-08, which closes PR 3 (rebase and gate).

## Self-Check: PASSED

- FOUND: src/renderer/battlefield/AirDefence.ts
- FOUND: src/renderer/battlefield/AirDefence.test.ts
- FOUND: src/renderer/weapons/AGMGuidance.ts
- FOUND: src/renderer/weapons/AGMGuidance.test.ts
- FOUND: 9ff79a0 (ancestor of HEAD)
- FOUND: f097320 (ancestor of HEAD)
