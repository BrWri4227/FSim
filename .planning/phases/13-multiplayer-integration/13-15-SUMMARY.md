---
phase: 13-multiplayer-integration
plan: "15"
subsystem: multiplayer
tags: [air-defence, sam, aaa, combat-batch, server-validation, kill-credit]
requires:
  - phase: 13-14
    provides: HIT events on remote pilots from air defences that run on the simulator only
  - phase: 13-12
    provides: the server-owned simulator role, simEpoch and the ground ledger
provides:
  - hit weapons AAA and SAM in the combat batch, delivered to the victim alone
  - server checks for ground fire (simulator, epoch, unit, side, reach)
  - reachM per unit in GROUND_UNIT_RULES
  - kill credit that ignores ground fire
  - FlightSession.wireHitReports
affects: [13-16, 13.1]
actuals:
  tokens: 7302
  tasks: 3
  commits: 8
commits: 8
plan_head_before: 75cf624788b101342591d8caa30b5bc6816696b8
plan_head_after: 5021a46c2cc08c2a4a1ccbda7c0e96976379bc10
tech-stack:
  added: []
  patterns:
    - AAA and SAM as a hit weapon mean a ground unit's fire, with the unit id as source
    - a local weapon never strikes a destroyed jet, so a jet lost at a HIT was lost to that hit
key-files:
  created:
    - src/renderer/network/AirDefenceHits.integration.test.ts
  modified:
    - src/shared/network/MultiplayerTypes.ts
    - src/shared/network/validation.ts
    - src/shared/combat/groundRules.ts
    - src/server/GameServer.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/FlightSession.ts
key-decisions:
  - "One flag, shotDownByGround, stands for the last damage of any source; the last pilot and his time are never touched by ground fire"
  - "A destroyed unit's hit is still accepted, so a SAM in the air can land"
  - "The severity-from-catalog test lives in the renderer tests, because src/shared tests also compile without the DOM"
requirements-completed: []
coverage:
  - id: D1
    description: A pilot hit by AAA or a SAM run on another machine takes the damage in his own game, once, and the unit and weapon are recorded.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/AirDefenceHits.integration.test.ts#a SAM fired on one machine hurts the pilot on another"
        status: pass
      - kind: integration
        ref: "src/renderer/network/AirDefenceHits.integration.test.ts#a flak burst hurts a remote pilot like a local one"
        status: pass
      - kind: integration
        ref: "src/renderer/network/AirDefenceHits.integration.test.ts#a hit on the running player is applied once"
        status: pass
    human_judgment: false
  - id: D2
    description: The server relays only ground fire from the current simulator, by a unit of the other side, within its reach.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/server/GameServer.test.ts#refuses a ground unit hit from anyone but the current simulator"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#refuses a hit by a unit of the victim's own side"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#accepts a ground unit hit at its reach and refuses one past it"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#a missile in the air outlives its launcher"
        status: pass
      - kind: unit
        ref: "src/renderer/network/AirDefenceHits.integration.test.ts#no ground weapon in the catalog exceeds its accepted severity"
        status: pass
    human_judgment: true
    rationale: "The plan's MP-04 prohibition asks for a hand review that no pilot is hit by a unit of his own side."
  - id: D3
    description: A jet lost to the ground scores nothing for the other team; one crippled by a pilot still counts for him after ground fire.
    requirement: MP-04
    verification:
      - kind: unit
        ref: "src/renderer/FlightSession.test.ts#a jet destroyed by a ground unit gives nobody points"
        status: pass
      - kind: unit
        ref: "src/renderer/FlightSession.test.ts#a crippling hit by a pilot still counts after ground fire"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#a ground unit is never stored as a killer"
        status: pass
      - kind: integration
        ref: "src/renderer/network/AirDefenceHits.integration.test.ts#a jet lost to a SAM is a loss and nothing else"
        status: pass
      - kind: integration
        ref: "src/renderer/network/AirDefenceHits.integration.test.ts#a crippled jet still counts for the pilot after ground fire"
        status: pass
    human_judgment: false
  - id: D4
    description: Being hit by the defences of another player's machine looks and feels right in a running game.
    verification: []
    human_judgment: true
    rationale: "Nothing here was seen in a running game, and ground fire is not drawn on other machines until 13-16."
duration: 11min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 15: Deliver ground fire and score a lost jet Summary

**AAA and SAM hits now reach the pilot they struck on any machine, the server refuses ground fire that no unit could have delivered, and a jet lost to the ground scores nothing for the other team.**

## Performance

- **Duration:** about 11 min
- **Completed:** 2026-12-23T20:06:05Z
- **Tasks:** 3
- **Files modified:** 12 (7 source, 5 test)

## Accomplishments

- The simulator batches ground fire on remote pilots under the unit's id, in the existing 10-per-second batch. SAM fragments travel with the hit.
- The server passes such a hit to the victim alone, and only from the current simulator and epoch, against the other side and within `reachM` plus 500 m.
- Ground fire never replaces the last pilot who damaged a jet. A jet destroyed by it reports no killer.

## Task Commits

1. **Preparation: one method for the hit reports** - `0386d97` (refactor)
2. **Task 1: An enemy SAM hits another player (tracer)** - `6ff4e38` (test), `56a0048` (feat)
3. **Task 2: Refuse impossible ground fire** - `9e8ecbf`, `7b96419` (test), `bcdf393` (feat)
4. **Task 3: Score a lost jet** - `a64a8e1` (test), `5021a46` (feat)

## TDD evidence

- Task 1: the SAM and flak tests failed because the hit never reached the guest. The local-hit test passed at once. The tracer check was re-run after the feat commit (106 tests).
- Task 2: the side test, the reach test and the catalog test for `reachM` failed. The other new titles already held after task 1.
- Task 3: the two planned `FlightSession` titles, the destroyed-wreck case and the crippled-jet integration test failed on who was named. The server already dropped a unit as killer, so its test and the SAM-kill score passed at once.
- The RED classifier was not run (`tdd_mode` is not set).

## Verification

- Full suite: 190 files, 2428 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed with no warnings.
- One earlier full run, started beside typecheck, lint and the build, had a 5 s timeout in `scenarioEngagement.test.ts`. It passes alone (1.2 s) and in the full run on its own.

## Deviations from Plan

**1. [Rule 3 - Blocking] The hit wiring could not be tested**
- **Issue:** The forwarding was set up in the `FlightSession` constructor, which the test harness bypasses.
- **Fix:** Moved into `wireHitReports`, unchanged, and the tests call it.
- **Committed in:** `0386d97`

**2. [Plan change] An earlier expectation reversed**
- `EntityManager.combatEvents.test.ts` asserted that a SAM hit on a remote player is not passed on. It now expects SAM and AAA to be passed on, and still nothing from the player, a debug missile or for a local target.
- **Committed in:** `56a0048`

**3. [Plan text] The severity test is not in `validation.test.ts`**
- `src/shared` tests are also compiled by the DOM-less server config, which the warhead code breaks. The test is in `AirDefenceHits.integration.test.ts`; `validation.test.ts` now checks the AAA and SAM limits.

`groundRules.test.ts` and `validation.test.ts` were extended, not loosened. No new message types; `PROTOCOL_VERSION` stays 3.

## Issues Encountered

None open.

## Next Phase Readiness

- 13-16: ground rounds and SAMs are still drawn and heard only on the simulator's machine. Copies shown elsewhere must do no damage, because the combat batch now delivers it.
- Kill credit follows the plan's windows as written: a jet that a SAM cripples without destroying (a wing off, or an engine fire), and that then crashes, is still credited to a pilot who scratched it up to 90 s earlier.
- The server does not check that the weapon suits the unit (a gun vehicle named as the source of a SAM hit). Only the running player could send that.
- MP-04 stays pending: 13-16 and later plans also carry it.

## Self-Check: PASSED

The eight commits are reachable from HEAD, the new test file exists and all acceptance titles pass.
