---
phase: 12-jtac-callouts-cas-debrief
plan: "03"
subsystem: weapons
tags: [release-identity, combat-events, gun, maverick, missiles, vitest]

requires:
  - phase: 12-jtac-callouts-cas-debrief
    provides: releaseId on CombatEvent and createAttackRun (12-02)
  - phase: 11-cas-missions
    provides: GUN RELEASE and IMPACT events, the casOpenField harness
provides:
  - "releaseId on gun RELEASE, HIT and IMPACT events, one per burst"
  - "GunSystem.openReleaseId and GunSystem.unresolvedReleaseIds"
  - "releaseId (the missile id) on missile RELEASE, HIT and IMPACT events"
  - "aimTargetId on the missile RELEASE event"
  - "attacker().launch in src/test/casAttack.ts"
affects: [12-04, 12-06, 12-07, 12-08, 12-09, 12-10, 12-12, 12-17, 13]

actuals:
  tokens: 5020
  tasks: 2
  commits: 4
plan_head_before: 8d1a17936898aefd40f52ee4b5cc1e1eb4d8f342
plan_head_after: a11f07ba7712ef928982c898b43174233be54a97
commits: 4

tech-stack:
  added: []
  patterns:
    - "Per-round identity is held in an instance-owned WeakMap, so the round type is unchanged"

key-files:
  created: []
  modified:
    - src/renderer/weapons/GunSystem.ts
    - src/renderer/weapons/MissileSystem.ts
    - src/renderer/combat/CombatEvents.ts
    - src/renderer/weapons/GunSystem.test.ts
    - src/renderer/weapons/combatEvents.weapons.test.ts
    - src/test/casAttack.ts

key-decisions:
  - "A gun releaseId is '<shooterId>:GUN:<n>', one per burst, counted per gun system and never reset; a missile releaseId is its MissileState.id"
  - "A burst is unresolved while the trigger is up to it or any of its rounds is in the air; openReleaseId names the burst still being fired"
  - "Gun ground IMPACTs coalesce per burst per tick, no longer per shooter per tick"
  - "Every MissileSystem launch carries releaseId and aimTargetId, AI and SAM launches included"

requirements-completed: []

coverage:
  - id: D1
    description: "Two bursts with rounds in the air keep their own identity through terrain contacts and late hits, in either contact order"
    requirement: JTAC-11
    verification:
      - kind: integration
        ref: "src/renderer/weapons/GunSystem.test.ts#late rounds retain the first burst ID after a second burst starts"
        status: pass
      - kind: integration
        ref: "src/renderer/weapons/GunSystem.test.ts#gives late hits the ID of the burst that fired them"
        status: pass
      - kind: integration
        ref: "src/renderer/weapons/GunSystem.test.ts#coalesces ground contacts within a burst and never across two"
        status: pass
    human_judgment: false
  - id: D2
    description: "A burst stays unresolved from its first round until the trigger is up and its last round is gone, through rearm, expiry and disposal"
    requirement: CAS-05
    verification:
      - kind: unit
        ref: "src/renderer/weapons/GunSystem.test.ts#keeps a burst unresolved until the trigger is up and its last round is gone"
        status: pass
      - kind: unit
        ref: "src/renderer/weapons/GunSystem.test.ts#holds each identity through a rearm and a clean expiry, and drops them on disposal"
        status: pass
    human_judgment: false
  - id: D3
    description: "Two same-model Mavericks arriving in reverse order keep their own launch target and identity, on the press tick"
    requirement: JTAC-11
    verification:
      - kind: integration
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#same-model Mavericks keep launch target and release ID through reverse impacts"
        status: pass
    human_judgment: false
  - id: D4
    description: "Missile air hits, splash on several vehicles and a miss all carry the missile's identity"
    requirement: CAS-05
    verification:
      - kind: integration
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#an air hit carries the identity of the missile that made it"
        status: pass
      - kind: integration
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#every victim of one splash carries that missile's identity"
        status: pass
      - kind: integration
        ref: "src/renderer/weapons/combatEvents.weapons.test.ts#a Maverick that misses still names itself and what it was fired at"
        status: pass
    human_judgment: false

duration: 5min
completed: 2026-12-23
status: complete
---

# Phase 12 Plan 03: Gun Burst and Missile Release Identity Summary

**Each gun burst and each missile now carries one local `releaseId` to its HITs and IMPACTs, and a missile RELEASE also names the unit it was launched at.**

## Performance

- **Duration:** about 5 min from the first write to the end of verification (ended 2026-12-23T20:37:55Z); reading before that was not timed
- **Completed:** 2026-12-23
- **Tasks:** 2 of 2
- **Files:** 6

## Accomplishments

- A burst gets its ID on its first actual round. The round keeps it through HIT and IMPACT, after later bursts, a rearm or a change of trigger state.
- `GunSystem` exposes `openReleaseId` and `unresolvedReleaseIds`; `activeRoundCount` counts as before, so the Phase 11 pass rules are unchanged.
- Missile events carry `releaseId`, and the RELEASE carries `aimTargetId`. The missile diff adds five lines and changes no guidance, fuze or damage code.

## Notes for later plans

- Unresolved missiles are read from `getMissiles().map(m => m.id)`; there is no separate getter. Unresolved bursts come from `gun.unresolvedReleaseIds`, which includes the open burst even with no round in the air.
- `openReleaseId` clears on the next gun `update` without a trigger (or a `refill`), not on the button release itself.
- Gun IMPACT is at most one per burst per tick, so two bursts landing together give two.
- An ID can leave with no effect: rounds that expire in the air, a missile that runs out of energy or battery above the ground, `MissileSystem.clear()` on respawn, or `GunSystem.dispose()`.
- While the last effect is being emitted the ID is still unresolved. After `update` returns it is gone.
- `aimTargetId` is the launcher's `targetEntityId`: a ground unit for a Maverick, an aircraft id (possibly `'player'`) for AI and SAM missiles. It does not say what was hit.
- DESTROYED carries no `releaseId`.

## Task Commits

| Task | Commits |
|------|---------|
| 1 Gun bursts (tracer) | `6c424c5` (test, RED), `8be294d` (feat) |
| 2 Mavericks and missiles | `062b8cb` (test, RED), `a11f07b` (feat) |

Tracer gate: the Task 1 verify command passed again after `8be294d` (86 tests, the named title listed) before Task 2 started.

## TDD evidence

- Task 1: `RED_EVIDENCE_OK`. Five new tests failed; the target failed because gun RELEASE events carried no `releaseId` (actual `','`, expected `'player:GUN:1,player:GUN:2'`).
- Task 2: five tests failed on the planned assertions, but the full-file record was rejected (`invalid_record`) because Vitest printed array diffs of other tests over several lines. The `test` commit was chained in the same command and went in before the verdict was read. A rerun filtered to the target (`-t "same-model Mavericks"`), before any implementation, returned `RED_EVIDENCE_OK`: the launches carried no `aimTargetId`.
- No REFACTOR commit.

## Verification

Run on 2026-12-23 at `a11f07b`.

| Step | Result |
|------|--------|
| `npm run test -- GunSystem combatEvents CasBda --reporter=verbose` (at `8be294d`) | 5 files, 86 passed |
| `npm run test -- combatEvents MissileSystem MaverickSeeker CasBda --reporter=verbose` | 6 files, 88 passed; the named title listed |
| `vitest run combatEvents.weapons GunSystem`, five times | 49 passed each time |
| `ci.sh`: typecheck, lint, build | exit 0 |
| `ci.sh`: `vitest run` | 181 of 182 files; 2346 passed, 1 failed (known), 1 skipped |

The known failure is `LethalHits.integration.test.ts` "a remote player takes the same damage as an AI from the same missile" (see deferred-items.md).

No wire file and not `PROTOCOL_VERSION` changed. The Maverick test checks that the RELEASE is stamped on the tick of the button press (JTAC-07).

## Deviations from Plan

**1. [Rule 3 - Blocking] A test helper outside `files_modified`.** `attacker().maverick` waits for its missile to arrive, so two could not be in the air at once. `src/test/casAttack.ts` now has `launch`, which `maverick` calls. Committed in `062b8cb`.

**2. [Rule 1 - Bug] The new test's far shot fell short.** As first written (1500 m out, 200 m up, nose 18 degrees down) the far Maverick struck the ground 39 m short of the tank. The fixture now fires it from 1000 m; no assertion changed and no weapon code was touched for it. Committed in `a11f07b`.

## Issues Encountered

The short Maverick above was not investigated. This plan changes no guidance code, so it is existing behaviour in that test pose; whether a pilot can meet it in game was not checked.

## Merge note for Phase 13

Phase 13 is editing these producers on another branch. `MissileSystem.ts`: two fields on RELEASE and one on each of the air HIT, `emitGroundHit` and `emitImpact`. `GunSystem.ts`: `burstActive` is replaced by `burstId`, plus the two getters, the per-round map, the ID on HIT and IMPACT, the coalescing key and three lines in `dispose`.

## Flagged assumptions and pending manual checks

No manual check: the identity is not shown in game.

- Assumed: "open burst and outstanding burst IDs" means `unresolvedReleaseIds` holds both, with `openReleaseId` naming the open one.

## Known Stubs

None.

## Threat model

T-12-12 mitigated: identities are fixed per burst and per missile, survive a second burst and reverse arrival, and are never reissued by the gun counter. T-12-SC: nothing installed. No new trust-boundary surface.

## Next Phase Readiness

12-04 can correlate every local release (gun, missile, bomb, rocket) to its effects.

## Requirements

`requirements-completed: []`. JTAC-11 and CAS-05 stay pending; later Phase 12 plans list them.

## Self-Check: PASSED

The six files listed exist, the four commits are ancestors of HEAD, and both acceptance titles pass. The one remaining suite failure is the known `LethalHits` test.
