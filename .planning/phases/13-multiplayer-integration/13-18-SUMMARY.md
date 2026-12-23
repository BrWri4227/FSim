---
phase: 13-multiplayer-integration
plan: "18"
subsystem: multiplayer
tags: [air-defence, sam, aaa, ammunition, handover, server-ledger]
requires:
  - phase: 13-17
    provides: ground-fire with missiles, tracks and bursts, and RemoteGroundFire
  - phase: 13-13
    provides: takeOverBattlefield with clearInFlight and holdFire
  - phase: 13-06
    provides: GroundLedger and the ground manifest
provides:
  - SAM and gun rounds left in the server's ledger, only ever going down during a match
  - ammo in ground-fire (client to server) and in sim-changed
  - EntityManager.restoreGroundAmmo and AirDefence.limitGunRounds
  - drawn ground fire cleared on a new match as well as on a handover
affects: [13-19, 13.1]
actuals:
  tokens: 11342
  tasks: 2
  commits: 4
commits: 4
plan_head_before: 236f1bb02bac17f0db9fa8bf10654765e3fd28cd
plan_head_after: ed7f972bb11eaeba89003f567a621bcc69494cd7
tech-stack:
  added: []
  patterns:
    - a changed value is held until its frame has left, and flushed before the role is given up
    - what a new owner restores is applied after syncBattlefield, which may rebuild the field on the same step
key-files:
  created: []
  modified:
    - src/server/GroundLedger.ts
    - src/server/GameServer.ts
    - src/renderer/battlefield/AirDefence.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/FlightSession.ts
    - src/renderer/network/MultiplayerClient.ts
    - src/shared/network/MultiplayerTypes.ts
    - src/shared/network/validation.ts
    - src/shared/network/serialization.ts
key-decisions:
  - "Ammunition is for the server's ledger: the relayed ground-fire carries none, and sim-changed carries every unit that is not full"
  - "A count is recorded when the round is fired, so it is reported though the unit is destroyed, and it is forgotten only once the frame has left"
  - "The ammo list is left out of a message when it is empty"
requirements-completed: []
coverage:
  - id: D1
    description: A new owner of the battlefield continues with the SAM and gun rounds each unit had left, and an empty site stays empty.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#a new owner continues with the ammunition that was left"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#an empty site stays empty after a handover"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#a count goes out though its unit is lost and the first frame did not leave"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#restored sites still hold their fire for five seconds"
        status: pass
    human_judgment: false
  - id: D2
    description: A match starts with full magazines, and reported ammunition can only go down.
    requirement: MP-03
    verification:
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#a match starts with full magazines"
        status: pass
      - kind: unit
        ref: "src/server/GroundLedger.test.ts#reported ammunition never goes up during a match"
        status: pass
      - kind: unit
        ref: "src/shared/network/validation.test.ts#refuses an impossible ammunition count"
        status: pass
    human_judgment: false
  - id: D3
    description: Drawn missiles and tracers go on every machine at a handover and on a new match, and the missile warning ends.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#all drawn ground fire vanishes at a handover"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#a new match takes the drawn ground fire with it"
        status: pass
      - kind: unit
        ref: "src/renderer/network/MultiplayerClient.test.ts#ignores ground fire from before the latest handover"
        status: pass
    human_judgment: false
  - id: D4
    description: A handover in a running game on two machines looks right, with the sky clearing and the sites carrying on as before.
    verification: []
    human_judgment: true
    rationale: "Nothing here was seen in a running game."
duration: 8min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 18: Keep each unit's ammunition through a handover Summary

**The server now counts what every ground unit has left, so a new owner of the battlefield carries on with the same magazines and nobody's drawn fire survives the change.**

## Performance

- **Duration:** about 8 min from the first test to the last task commit
- **Completed:** 2026-12-23T21:19:10Z
- **Tasks:** 2
- **Files modified:** 15 (9 source, 6 test)

## Accomplishments

- The owner reports changed magazines inside `ground-fire`. No new message, and `PROTOCOL_VERSION` stays 3.
- `sim-changed` carries every unit that is not full, and the new owner restores it before his first air defence step, also for a gun whose site does not exist yet.
- A count waits until its frame has left, goes out when the unit is already destroyed or nothing else is active, and is flushed as the owner's flight ends.
- The ledger keeps the lower value and starts full for a new match.

## Task Commits

1. **Task 1: Take over a site with the ammunition it had left (tracer)** - `c456ec5` (test), `84f4fc3` (feat)
2. **Task 2: Trust no refill, and clear the sky for everyone** - `f4b2938` (test), `ed7f972` (feat)

## TDD evidence

- Task 1: the three planned titles failed on their assertions (full magazines after a handover). The test for a lost unit and an unsent frame was added with the implementation. The dispose flush was checked by removing it: the first title then fails (400 gun rounds instead of 200). The tracer check was re-run after the feat commit (60 tests).
- Task 2: the ledger, validator, stale-frame and new-match tests failed on their assertions.
- "all drawn ground fire vanishes at a handover" passed as written (13-13, 13-16 and 13-17 already do it). "restored sites still hold their fire" passed once its own wait was long enough for the MANPADS reaction time.
- The RED classifier was not run (`tdd_mode` is not set).

## Verification

- Full suite: 192 files, 2470 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed with no warnings.
- Traffic with 30 units firing: busiest second still 71 messages. Largest message sent 6,302 bytes (was 4,861). Largest `ground-fire` the validator accepts 51,067 bytes of 65,536.
- Solo: the new record draws no random numbers, and the existing AirDefence tests pass unchanged.

## Deviations from Plan

**1. [Rule 1 - Bug] A restore at the takeover could be wiped**
- **Issue:** A new match and the handover can arrive between two steps; `syncBattlefield` then rebuilds the field after the takeover.
- **Fix:** The ammunition is restored after `syncBattlefield` on that step, not inside `takeOverBattlefield`. `a match starts with full magazines` covers it.
- **Committed in:** `84f4fc3`

**2. [Rule 2 - Missing functionality] Counts could be lost**
- **Issue:** Frames go out 20 times a second, and the role is given up as soon as the flight ends.
- **Fix:** The count is held until `sendGroundFire` reports that the frame left (it now returns a boolean), and `FlightSession.dispose` publishes once before `return-to-lobby`.
- **Committed in:** `84f4fc3`

**3. [Rule 1 - Bug] Drawn fire stayed through a rematch**
- **Issue:** In the lobby phase the field is not rebuilt, so missiles and rounds stayed until silence.
- **Fix:** `receiveGroundFire` clears them when the match start stamp changes.
- **Committed in:** `ed7f972`

**4. [Plan addition]** The relayed `ground-fire` now carries the handover count so that the client can ignore an older frame, as the plan asked.

**5. Files outside the plan's list:** `serialization.ts` (rounding dropped the new field), `MultiplayerClient.test.ts` (stale frame), `HitRate.integration.test.ts` (the worst-case frame now includes 64 ammunition entries; no limit changed).

## Issues Encountered

None open.

## Next Phase Readiness

- A dropped connection cannot be flushed: up to 50 ms of the owner's last shots can be missing from the count.
- A frame the server itself refuses (over 150 messages a second) still counts as sent. A later shot from the same unit corrects it.
- Counts are kept only for a live match whose unit list the server has.
- MP-03 and MP-04 stay pending: 13-19 also carries them.

## Self-Check: PASSED

The four commits are reachable from HEAD, the listed files exist and all seven acceptance titles pass in the full run.
