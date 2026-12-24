---
phase: 12-jtac-callouts-cas-debrief
plan: "02"
subsystem: weapons
tags: [release-identity, combat-events, bombs, rockets, cluster, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: the 12-01 contract table
  - phase: 11-cas-missions
    provides: the casOpenField harness, CasBda and BombSystem.outstandingCount
provides:
  - "releaseId on bomb and rocket RELEASE, HIT and IMPACT events"
  - "BombSystem.unresolvedReleaseIds and RocketSystem.unresolvedReleaseIds"
  - "createAttackRun in src/test/casAttackRun.ts"
  - "One RELEASE per cluster bomb"
affects: [12-03, 12-04, 12-06, 12-07, 12-08, 12-09, 12-10, 12-12, 12-17]

actuals:
  tokens: 5209
  tasks: 2
  commits: 5
plan_head_before: a52e8b7a0fed0f5e96a26fabb9f07befdbc988bb
plan_head_after: df7813884301ce9e3648ea9c9ccf87ebfd4580d0
commits: 5

tech-stack:
  added: []
  patterns:
    - "A weapon system allocates a release identity at launch and copies it to every effect"

key-files:
  created:
    - src/test/casAttackRun.ts
  modified:
    - src/renderer/combat/CombatEvents.ts
    - src/renderer/weapons/BombSystem.ts
    - src/renderer/weapons/RocketSystem.ts
    - src/renderer/weapons/combatEvents.weapons.test.ts
    - src/renderer/weapons/a10Weapons.test.ts

key-decisions:
  - "releaseId is '<shooterId>:BOMB:<n>' or '<shooterId>:ROCKET:<n>', counted per weapon system and never reset"
  - "A release stays in unresolvedReleaseIds until its last HIT and IMPACT have been emitted"
  - "Bombs keep the contact fuze from 294eb37; no IMPACT-less proximity path was added back"

requirements-completed: []

coverage:
  - id: D1
    description: "A bomb, including a CBU-87, is one RELEASE and every effect carries its identity, in any order of landing"
    requirement: JTAC-11
    verification:
      - kind: integration
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#a cluster drop is one release and one weapon used"
        status: pass
      - kind: integration
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#a bomb that fuzes on a vehicle still counts as an effect"
        status: pass
      - kind: integration
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#same-tick bombs finish in reverse order with their original release IDs"
        status: pass
    human_judgment: false
  - id: D2
    description: "Overlapping rockets keep their own identities through splash, a WP mark, expiry and a foreign shooter"
    requirement: CAS-05
    verification:
      - kind: integration
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#overlapping rockets keep their identities through splash and expiry"
        status: pass
    human_judgment: false
  - id: D3
    description: "A cluster pattern stays unresolved while its bomblets are falling"
    verification:
      - kind: unit
        ref: "src/renderer/weapons/a10Weapons.test.ts#a CBU-87 stays unresolved until its bomblets have landed"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 02: Bomb and Rocket Release Identity Summary

**Every bomb and rocket now carries one local `releaseId` from the moment it leaves the jet to its last HIT and IMPACT, and a CBU-87 reports one RELEASE instead of two.**

## Performance

- **Duration:** about 4 min from the first write to the end of verification (ended 2026-12-23T20:28:58Z); reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 2 of 2
- **Files:** 6

## Accomplishments

- `releaseId?: string` is on the RELEASE, HIT and IMPACT members of `CombatEvent`. It is renderer-local; weapons that allocate none (gun, missiles, air defences) leave it out.
- `BombSystem` and `RocketSystem` each expose `unresolvedReleaseIds`. `outstandingCount` and `getRockets().length` count as before, so the Phase 11 pass rules are unchanged.
- `getRockets()` entries include `releaseId`. A WP mark's smoke is not in the unresolved set.
- `createAttackRun` wraps the Phase 11 sortie harness, keeps every combat event, and exposes the jet's pickle path (`drop`, `maverick`, `strafe`).

## Notes for later plans

- The research and pattern notes about a proximity-fuzed bomb that emits no IMPACT are out of date: commit `294eb37` removed that branch. Every bomb that reaches the ground emits its HITs, then one IMPACT, under the same ID. A CBU HIT carries the victim's position; its IMPACT carries the pattern centre.
- An ID can leave the set with no effect at all: a rocket given up after 25 s, a bomb past 60 s, a dispenser with no predicted impact, or `clear()` on respawn.
- Listeners still see the ID as unresolved while the last effect is being emitted. After `update` returns it is gone.
- DESTROYED carries no `releaseId`.
- Dropping the second RELEASE also means a dispenser that opens after a re-task no longer opens a pass on the new task in `CasBda`, which matches its rule that a weapon still out belongs to the earlier tasking. No new test covers that case; the existing `CasRetask` tests pass.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Bombs (tracer) | `ce2667e` (test, RED), `ea7e8af` (test), `370bff1` (feat) |
| 2 Rockets | `782df46` (test, RED), `df78138` (feat) |

Tracer gate: the Task 1 verify command passed again after `370bff1` (84 tests, the three named titles listed) before Task 2 started.

## TDD evidence

- Task 1: five tests failed on the planned assertions (two cluster RELEASEs, `releaseId` undefined, `unresolvedReleaseIds` undefined). The first classifier run was rejected as `invalid_record` because Vitest printed an array diff over several lines; the target assertion was changed to compare one string (`ea7e8af`), and the rerun returned `RED_EVIDENCE_OK`. Semantic assessment: the target ran and failed because the dispenser reported a second RELEASE.
- Task 2: the first record returned `RED_EVIDENCE_OK` but was rejected on inspection, because it failed on a fixture fault (Open Field has two tanks, not three). After the fix it failed on the missing IDs (`',,,,'`), `RED_EVIDENCE_OK`.
- No REFACTOR commit.

## Verification

Run on 2026-12-23 at `df78138`.

| Step | Result |
|------|--------|
| `npm run test -- combatEvents a10Weapons CasBda --reporter=verbose` | 4 files, 85 passed; all four named titles listed |
| `grep -Fc "kind: 'RELEASE'" src/renderer/weapons/BombSystem.ts` | 1 |
| `ci.sh`: typecheck, lint, build | exit 0 |
| `ci.sh`: `vitest run` | 181 of 182 files; 2337 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file, `PROTOCOL_VERSION` or Track 1 file changed. Release timing is untouched (JTAC-07).

## Deviations from Plan

**1. [Rule 1] One acceptance detail was stale.** The plan asks for "a real Mk-82 that emits no IMPACT". The landed bomb has a contact fuze and always reports an IMPACT, so the test under that title checks the ground HIT and its ID, and that the single IMPACT carries the same ID. No bomb behaviour was changed to fit the plan.

The existing exact-shape test "a drop gives one RELEASE with class BOMB" now expects the `releaseId`.

## Flagged assumptions and pending manual checks

None. The identity is not shown in game, so there is nothing to check in the simulator for this plan.

## Known Stubs

None.

## Threat model

T-12-11 mitigated: identities are immutable per instance, scoped by shooter and class, and reverse completion is tested. Rejecting ambiguous matches falls to the consumer (12-04). T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-03 can carry the same field through gun bursts and missiles (Track 1 handoff).

## Requirements

`requirements-completed: []`. JTAC-11 and CAS-05 stay pending; later Phase 12 plans list them.

## Self-Check: PASSED

`src/test/casAttackRun.ts` exists, the five commits are ancestors of HEAD, the four acceptance titles pass, and the RELEASE count is 1. The one remaining suite failure is the known `LethalHits` test.
