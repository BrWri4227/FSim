---
phase: 11-cas-missions
plan: "02"
subsystem: combat
tags: [gun, combat-events, combat-feedback, fratricide, cas]

requires: []
provides:
  - GUN RELEASE once per burst and GUN IMPACT at terrain contact on the existing CombatEventBus
  - GunSystem.activeRoundCount, the read-only count of gun rounds still in the air
  - Friendly ground guard in combatFeedback (no kill flash, splash call, sound or replay mark)
affects: [11-05, 11-06]

actuals:
  tokens: 3534     # chars/4 over added lines from 25949e4 to a70d4a7
  tasks: 2
  commits: 4       # measured: git rev-list --count plan_head_before..plan_head_after
commits: 4
plan_head_before: 25949e4160db780bb72fd4cac4ff88f9b6a20f3f
plan_head_after: a70d4a7d6b41d378223051c315bf7913f86a02ae

tech-stack:
  added: []
  patterns:
    - "A gun burst runs from its first spawned round until an update() with no trigger"
    - "Ground contacts are reported at most once per shooter per tick"

key-files:
  created: []
  modified:
    - src/renderer/weapons/GunSystem.ts
    - src/renderer/weapons/GunSystem.test.ts
    - src/renderer/ui/combatFeedback.ts
    - src/renderer/ui/combatFeedback.test.ts

key-decisions:
  - "The airborne count accessor is GunSystem.activeRoundCount"
  - "IMPACT marks when a gun struck the ground, not how many rounds did"
  - "The friendly guard covers ground deaths credited to the local shooter in single player only"

patterns-established:
  - "Gun events carry the round's own shooterEntityId; RELEASE carries the gun's current shooter id"

requirements-completed: []

coverage:
  - id: D1
    description: "A burst that hits nothing still gives a RELEASE, ground IMPACT times and a count that drains to zero"
    requirement: "JTAC-12"
    verification:
      - kind: unit
        ref: "src/renderer/weapons/GunSystem.test.ts#terrain-only burst activity"
        status: pass
    human_judgment: false
  - id: D2
    description: "A friendly ground loss gives no victory cue; a hostile kill still scores once"
    requirement: "CAS-04"
    verification:
      - kind: unit
        ref: "src/renderer/ui/combatFeedback.test.ts#friendly casualty suppression"
        status: pass
    human_judgment: true
    rationale: "The plan flags the CAS-04 prohibition for manual review, and the path is not reachable in play until 11-06"

duration: 6min
completed: 2026-12-22
status: complete
---

# Phase 11 Plan 02: Gun pass timing and friendly-loss feedback Summary

**The gun now reports each burst and its ground contacts on the combat bus, and a friendly ground unit destroyed by the pilot gets a plain casualty line in place of a kill celebration.**

## Performance

- **Started:** 2026-12-22T18:59:28Z (worktree creation)
- **Completed:** 2026-12-22T19:04:08Z
- **Tasks:** 2 of 2
- **Files:** 4

## Task Commits

1. **Task 1 (tracer): gun burst events** - `3737894` (test), `b449dc3` (feat)
2. **Task 2: friendly ground losses** - `3c9283b` (test), `a70d4a7` (feat)

## Precondition waiver

Task 1's precondition requires merged Phase 7, 8 and 10 work. **Phase 10 is not merged.** The user was told this and explicitly chose to run 11-02 alone anyway. The orchestrator reported that the Phase 10 plans do not list `GunSystem.ts` or `combatFeedback.ts` among their files; this run did not check that separately. Nothing here depends on Phase 10 code.

## Handoff to 11-05 and 11-06

### Count accessor

`GunSystem.activeRoundCount` (`player.gun.activeRoundCount`): read-only number of that gun's rounds still in the air. It falls only while `update()` runs, so a gun that is no longer updated keeps its last count.

### GUN RELEASE

- One per burst, on the first round actually spawned, from `update()`.
- `shooterId` is the gun's wired shooter id, `weaponId` the gun spec id, `weaponClass` `'GUN'`.
- `shooterState` is a copy of the shooter's `positionNED` and `velocityNED` (not the muzzle's).
- A burst ends on the first `update()` with no trigger. An empty drum ends it too, and `refill()` resets it.
- A dry trigger emits nothing. There is no end-of-burst event.

### GUN HIT

Unchanged: one per round that strikes an aircraft or ground unit.

### GUN IMPACT

- Emitted when a round that hit no unit reaches the ground. Water counts, at the waterline.
- `shooterId` and `weaponId` come from the round itself; `impactNED` is `[n, e, -terrainHeight]`.
- At most one per shooter per update tick. **It is not a round count.**
- None for a round that produced a HIT, or for one that expires at 5 s without contact.

A pass's last player impact is the latest GUN `IMPACT` or GUN `HIT` from the local shooter. AI guns emit the same events under their own ids, so filter on `shooterId`.

### Friendly guard (11-06)

In `combatFeedback`, a `DESTROYED` with `targetKind: 'GROUND'`, `friendlyToLocal: true` and `killerId` equal to the local shooter produces only `notifyKill(localName, victim, false, false)`, drawn in the neutral kill-feed colour.

**The guard is dormant in play until 11-06**, because `EntityManager.despawnGround` still emits `friendlyToLocal: false` for every ground unit. 11-06 also needs to keep friendlies out of `groundKillCount`, `playerGroundKillCount` and `onEnemyDestroyed` there; this plan did not touch `EntityManager`.

## Bus consumers checked

The existing `RELEASE` subscribers (`combatFeedback` and `EntityManager.handleWingmanRadio`) act only on `weaponClass: 'MISSILE'`. `FlightSession`'s own subscription is to `HIT`. No subscriber to `IMPACT` was found. A test drives a real gun burst into the ground through the feedback subscriber and sees no sound, launch count or other feedback.

## Verification

Run on 2026-12-22 from the tree at `a70d4a7`.

| Step | Result |
| --- | --- |
| Task 1 tests before implementation | 12 new failed (no events, no `activeRoundCount`), 12 passed |
| `npm run test -- GunSystem` | exit 0; 2 files, 24 passed, none skipped |
| Task 2 tests before implementation | 5 failed (kill flash, sound, splash, replay mark, double score), 34 passed |
| `npm run test -- combatFeedback` | exit 0; 1 file, 39 passed, none skipped |
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 |

Tracer gate: the Task 1 verify command passed after implementation, so Task 2 went ahead.

After merging to `claude/phase-11-02-gun-events`, the orchestrator ran typecheck, lint, the full suite (155 files, 1772 passed, 1 skipped) and `npm run build`; all exited 0.

## Deviations from Plan

None in the code, apart from the precondition waiver above. Beyond the listed behaviour, `combatFeedback.test.ts` also has a test that a real gun burst gives no launch feedback, which covers the plan's verification note.

## Threat model

T-11-02 is mitigated: canonical shooter ids, copied positions, events only for spawned rounds, and the friendly ground guard. T-11-SC: nothing was installed.

## Known Stubs

None.

## Pending manual checks

- Fire the gun in the packaged or dev game: rounds, impact effects and sounds should look and sound as before.
- After 11-06: destroy a friendly ground unit and confirm a neutral feed line with no flash, sound, splash call or replay kill mark, and that the wording reads as a casualty. The feed line has the same `killer ✕ victim` form as other deaths and does not say "friendly".
- Review the CAS-04 prohibition (flagged for manual review in the plan).

## Requirements

`requirements-completed: []`. **JTAC-12** is only partly served: this gives the pass timing inputs, not the damage report. **CAS-04** is only partly served: this stops the celebration, but mission completion and fratricide failure come in later plans.

## Next Phase Readiness

11-05 can use the three gun events and `activeRoundCount`. 11-06 makes the friendly guard reachable.

---
*Phase: 11-cas-missions*
*Completed: 2026-12-22*

## Self-Check: PASSED

The four source files and commits `3737894`, `b449dc3`, `3c9283b` and `a70d4a7` were all found.
