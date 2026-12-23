---
phase: 13-multiplayer-integration
plan: "12"
subsystem: multiplayer
tags: [simulator-role, handover, epoch, co-op, game-server]
requires:
  - phase: 13-11
    provides: ground state in the welcome, per-match stamps, groundGame harness
provides:
  - simulatorId and simEpoch on the server, separate from hostId; electSimulator
  - sim-changed message, simulatorId and simEpoch in the welcome
  - epoch on ai-state, ai-death, ground-manifest and AI-sourced combat batches, checked by fromSimulator
  - MultiplayerClient.isSimulator, getSimEpoch, wasHandedOver
  - FlightSession.takeOverBattlefield; SpawnOptions.origin and aiOnly
affects: [13-13, 13-14, 13-15, 13-16, 13-17, 13-18, 13-19, 13.1]
actuals:
  tokens: 13100
  tasks: 3
  commits: 7
commits: 7
plan_head_before: 2450001bfa9b4aa0dbd09ddc9fb6d4f0bc1c3e2e
plan_head_after: ce540528c0f5efc10e5e92cec5537924a4678eff
tech-stack:
  added: []
  patterns:
    - a message only the battlefield's owner may send carries the epoch and passes fromSimulator
    - the client stamps the epoch inside each send method
    - work that needs the role starts in takeOverBattlefield, not at flight start
key-files:
  created:
    - src/renderer/network/Handover.integration.test.ts
    - src/test/coopGame.ts
    - src/test/droppableLink.ts
  modified:
    - src/server/GameServer.ts
    - src/renderer/network/MultiplayerClient.ts
    - src/renderer/FlightSession.ts
    - src/renderer/mission/ScenarioSpawner.ts
    - src/renderer/mission/MissionTracker.ts
    - src/shared/network/MultiplayerTypes.ts
    - src/shared/network/validation.ts
key-decisions:
  - "The role stays with its owner while he flies; otherwise the flying host, then the flying pilot admitted longest ago (a reconnect counts as new)"
  - "A session flight never spawns AI at start; it spawns the opening AI when it is named with handover false, from the scenario's start pose"
  - "A battlefield that was empty and is taken up again opens the mission's AI again"
requirements-completed: []
coverage:
  - id: D1
    description: Another flying pilot takes the battlefield over when the owner drops out, with wrecks, scores and phase unchanged, and everyone is told.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#another pilot takes over when the owner's connection drops"
        status: pass
    human_judgment: false
  - id: D2
    description: A returning owner does not take it back, and with nobody flying it waits without a notice.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#a returning owner does not take the battlefield back"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#a pilot who flies again from the lobby does not take the battlefield back"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#with nobody flying the battlefield waits unchanged"
        status: pass
    human_judgment: false
  - id: D3
    description: Messages from another player or an old epoch change nothing, and a player's own hits survive an old epoch.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/server/GameServer.test.ts#messages from an old epoch or another player change nothing"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#the host is preferred, then the longest connected pilot"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#a hit on an AI goes to the player who runs it"
        status: pass
      - kind: integration
        ref: "src/server/GameServer.test.ts#an old epoch does not lose the player's own hits"
        status: pass
    human_judgment: false
  - id: D4
    description: Co-op missions open with the same AI in the same places, once, and a takeover does not repeat it.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/MultiplayerSession.integration.test.ts#a co-op mission opens with its AI for everyone"
        status: pass
      - kind: integration
        ref: "src/renderer/network/MultiplayerSession.integration.test.ts#the opening AI stands where it stood before"
        status: pass
      - kind: integration
        ref: "src/renderer/network/Handover.integration.test.ts#a takeover does not repeat the opening AI"
        status: pass
    human_judgment: false
  - id: D5
    description: No two players run ground units or AI at once, and a handover and a co-op opening look right in a running game.
    verification: []
    human_judgment: true
    rationale: "The plan's MP-04 prohibition asks for a hand review at phase end; nothing here was seen in a running game."
duration: 12min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 12: Hand over the battlefield Summary

**The server now names one flying pilot to run the battlefield, apart from the room's host, and hands the role on with an epoch when he drops out, so the ground war carries on.**

## Performance

- **Duration:** about 12 min from the first test
- **Completed:** 2026-12-23T17:35:38Z
- **Tasks:** 3
- **Files modified:** 19 (10 source, 9 test and test helpers)

## Accomplishments

- A dropped or returning-to-lobby owner costs the others only the AI aircraft. Everyone sees "Host left. Battlefield handed over."
- AI frames, AI deaths, AI hits and unit lists are accepted only from the current owner with the current epoch. Hits on AI go to him.
- Co-op missions open with the same AI in the same places, though the role arrives after the flight has started.

## Task Commits

1. **Task 1: Hand the battlefield to another pilot** - `30efcfb` (test), `9796522` (feat)
2. **Task 2: Listen only to the player who runs it now** - `1b6cfcc` (test), `e0b7106` (feat)
3. **Task 3: Open co-op missions with the same AI** - `779c93f` (test), `e238e1f` (feat)
4. **Comments that still said host** - `ce54052` (docs)

## TDD evidence

The Task 1 tests failed because `isSimulator` did not exist. The Task 2 and 3 tests failed on their assertions or timed out waiting for the behaviour. "the host is preferred, then the longest connected pilot" passed at once, since Task 1 already built the election. The RED classifier was not run (`tdd_mode` is not set). The tracer check for Task 1 was re-run after its commit (30 tests) before going on.

## Verification

- Full suite: 188 files, 2388 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed with no warnings.

## Deviations from Plan

**1. [Rule 3 - Blocking] Older tests needed the sender to fly**
- **Issue:** The plan expected the older integration tests to stay as they are. A sender who never flies, or has not yet heard that he has the role, is now refused.
- **Fix:** `HitRate`, `GroundWar`, `GroundScore`, `GroundHits` and the AI cases in `MultiplayerSession` fly the sender or wait for the role. Server AI and unit list tests do the same and send the epoch. Assertions are unchanged.
- **Note:** Three of the AI test changes are in the Task 1 commit, which keeps that commit green.

**2. [Rule 3 - Blocking] Additions beyond the plan's text**
- `SpawnOptions.aiOnly` beside `origin`, so the late spawn does not add the ground units twice.
- `MissionTracker.recordOpeningEnemies` and `MultiplayerClient.wasHandedOver`.
- Shared helpers `src/test/droppableLink.ts` (moved out of `GroundWar`) and `src/test/coopGame.ts`.
- One extra test: a pilot who flies again from the lobby does not take the battlefield back.

**Total deviations:** 2 (both blocking). No protocol bump; `PROTOCOL_VERSION` stays 3.

## Issues Encountered

None open.

## Next Phase Readiness

- A new message from the running player (ground fire, for example) needs `epoch`, stamped in the client's send method and checked with `fromSimulator` in `GameServer`.
- Tests that send as the running player must wait for `client.isSimulator()` first.
- `FlightSession.takeOverBattlefield` is the place for what a new owner must rebuild, such as air defences that hold fire (D-15).
- A co-op takeover has no AI, so the existing wave timer sends new bandits 15 s later. The wingman does not come back.
- A co-op `destroy_enemies` objective without `targetCount` would be met before the opening AI arrives. No mission today has one.
- A link that dies silently keeps the role until the server heartbeat ends it, up to about 30 s.

## Self-Check: PASSED

The three new files exist, the seven commits are reachable from HEAD and all acceptance titles pass.
