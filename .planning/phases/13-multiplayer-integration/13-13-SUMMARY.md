---
phase: 13-multiplayer-integration
plan: "13"
subsystem: multiplayer
tags: [simulator-role, handover, co-op, air-defence, lobby]
requires:
  - phase: 13-12
    provides: electSimulator, isSimulator, takeOverBattlefield, coopGame harness
provides:
  - a pilot leaving the cockpit for the lobby gives up the battlefield at once
  - EntityManager.removeSimulatedAI and FlightSession.giveUpBattlefield
  - AirDefence.holdFire and clearInFlight, HANDOVER_HOLD_FIRE_SEC
  - EntityManager.airDefence, now readable by the session
affects: [13-14, 13-15, 13-16, 13.1]
actuals:
  tokens: 5282
  tasks: 3
  commits: 6
commits: 6
plan_head_before: 989a82286c25755bc87c3646036f92e840a0bd86
plan_head_after: ff87d539ad4bc75dd1df396d927fab4b9590a807
tech-stack:
  added: []
  patterns:
    - what a new owner rebuilds goes in takeOverBattlefield, what an old one drops in giveUpBattlefield
key-files:
  created: []
  modified:
    - src/renderer/FlightSession.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/battlefield/AirDefence.ts
    - src/renderer/mission/spawnRules.ts
    - src/renderer/network/Handover.integration.test.ts
    - src/test/coopGame.ts
key-decisions:
  - "return-to-lobby is sent as the flight is torn down, not only when the lobby screen opens, so a debrief does not stall the battlefield"
  - "The 5-second pause follows a handover in a live match only; an emptied battlefield taken up again has none"
requirements-completed: []
coverage:
  - id: D1
    description: A host who goes to the lobby keeps the lobby controls while another flying pilot takes the battlefield at once, and on relaunch joins it like any other player.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#the host keeps the lobby controls after handing over the battlefield"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#leaving the cockpit for the lobby hands the battlefield over at once"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#a host who relaunches joins the battlefield another pilot runs"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#running the battlefield gives no room rights"
        status: pass
    human_judgment: false
  - id: D2
    description: After a change of owner there is one set of AI, nobody is credited for the removed one, and the new owner brings a fresh wave for everyone.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#the new owner brings a fresh AI wave for everyone"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#losing the role removes the local AI at once"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#removing AI at a handover credits nobody"
        status: pass
    human_judgment: false
  - id: D3
    description: A change of role never changes a player's own jet, stores or score.
    requirement: MP-04
    verification:
      - kind: unit
        ref: "src/renderer/FlightSession.test.ts#a change of role keeps the player's own jet, stores and score"
        status: pass
    human_judgment: false
  - id: D4
    description: Ground rounds and missiles in the air vanish at a handover and air defences hold fire for 5 seconds.
    requirement: MP-04
    verification:
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#air defences hold fire for five seconds after a handover"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#rounds and missiles in the air disappear without doing damage"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.test.ts#a second handover restarts the pause"
        status: pass
      - kind: unit
        ref: "src/renderer/FlightSession.test.ts#taking over clears the air and holds fire, losing the role only clears it"
        status: pass
    human_judgment: false
  - id: D5
    description: The handover looks and feels right in a running game.
    verification: []
    human_judgment: true
    rationale: "Nothing here was seen in a running game, and air defences do not fire in a session before 13-14."
duration: 5min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 13: Change the battlefield owner cleanly Summary

**The host can sit in the lobby while the match goes on, a change of owner leaves one set of AI, and air defences have a 5-second pause after a handover.**

## Performance

- **Duration:** about 5 min from the first test to the last task commit
- **Completed:** 2026-12-23T17:45:54Z
- **Tasks:** 3
- **Files modified:** 9 (4 source, 5 test and test helpers)

## Accomplishments

- Leaving the cockpit for the lobby hands the battlefield over at once. Host rights stay with `hostId`.
- A pilot who loses the role removes his own AI, wingman and missiles without credit. The new owner's first wave comes after the usual 15 seconds.
- A handover in a live match clears ground rounds and SAMs and holds fire for 5 seconds.

## Task Commits

1. **Task 1: Host goes to the lobby** - `5e23883` (test), `dd54dc9` (feat)
2. **Task 2: One set of AI** - `ead26ed` (test), `0441a7e` (feat)
3. **Task 3: Pause after a handover** - `750f992` (test), `ff87d53` (feat)

## TDD evidence

- Task 1: two tests failed, both waiting for a handover that did not happen. The server side of D-14 already worked from 13-12, so the lobby-control, room-rights and jet-and-score tests passed at once. The tracer check was re-run after its commit (82 tests).
- Task 2: three tests failed on their assertions or on the old AI staying up.
- Task 3: four tests failed because the pause, its constant and `clearInFlight` did not exist.
- The RED classifier was not run (`tdd_mode` is not set).

## Verification

- Full suite: 188 files, 2400 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed with no warnings.
- Every earlier AirDefence test passes unchanged.

## Deviations from Plan

**1. [Rule 2 - Missing functionality] The battlefield stalled while the leaving pilot read his debrief**
- **Found during:** Task 1
- **Issue:** `return-to-lobby` was sent only when the lobby screen opened. Until then the server took the pilot for flying and left him the battlefield, with no game running it.
- **Fix:** `FlightSession.dispose` sends it when it keeps the connection for the lobby. The lobby screen's later send changes nothing.
- **Files modified:** `src/renderer/FlightSession.ts`
- **Committed in:** `dd54dc9`

`GameServer.ts` and `MissileSystem.ts` were listed but needed no change: the election already covered D-14, and `MissileSystem.clear` already removes missiles without an explosion.

**Total deviations:** 1 auto-fixed. No protocol change; `PROTOCOL_VERSION` stays 3.

## Issues Encountered

None open.

## Next Phase Readiness

- Air defences are still off in a session, so the pause shows in play only once 13-14 turns them on.
- `clearInFlight` runs on the new owner and the old one. If 13-15 or 13-16 show ground rounds or SAMs on other machines, those copies must be cleared there too.
- The co-op wingman does not return after a handover.
- The lobby still tells the host "You run the AI for everyone" (`MultiplayerLobbyScreen.ts`), which has not been always true since 13-12.
- MP-04 stays pending: 13-14 to 13-16 also carry it.

## Self-Check: PASSED

The six commits are reachable from HEAD and all acceptance titles pass.
