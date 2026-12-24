---
phase: 13-multiplayer-integration
plan: "16"
subsystem: multiplayer
tags: [air-defence, sam, rwr, missile-warning, replication, simulator-role]
requires:
  - phase: 13-15
    provides: SAM and AAA hits on remote pilots in the combat batch, so copies never need to do damage
  - phase: 13-14
    provides: AirDefence on the simulator only, with remote pilots as targets
  - phase: 13-13
    provides: the handover count and clearInFlight
provides:
  - ground-fire message with SAM missiles and radar tracks, checked and relayed by the server
  - RemoteGroundFire, which draws replicated SAMs and feeds the missile and radar warnings
  - isValidGroundFire and quantizeGroundFire
  - AirDefence.takeTracks, EntityManager.takeGroundFire and remoteGroundFire
  - src/test/defenceGame.ts, a shared two-or-three pilot Ground War harness
affects: [13-17, 13.1]
actuals:
  tokens: 9625
  tasks: 3
  commits: 11
commits: 11
plan_head_before: fa19fa47bc0ece3910e7d58cd216f238dd5de10e
plan_head_after: 121f60197bec4bbced05ceba29efbfc24dc332b1
tech-stack:
  added: []
  patterns:
    - what another machine simulates is a whole-set frame, the newest one wins, and nothing in the copy does damage
    - copies belong to a handover count and are dropped when it changes
key-files:
  created:
    - src/renderer/network/RemoteGroundFire.ts
    - src/renderer/network/RemoteGroundFire.test.ts
    - src/renderer/network/GroundFire.integration.test.ts
    - src/test/defenceGame.ts
  modified:
    - src/shared/network/MultiplayerTypes.ts
    - src/shared/network/validation.ts
    - src/shared/network/serialization.ts
    - src/server/GameServer.ts
    - src/renderer/network/MultiplayerClient.ts
    - src/renderer/battlefield/AirDefence.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/FlightSession.ts
key-decisions:
  - "A site's launch is held until the next frame is taken, so the one-tick engaging flag reaches the other pilots"
  - "The warning step of the tick is its own method, updateThreatWarnings, so tests run the real one"
  - "A burst is judged from the last sample to where the missile would have got to, and shown at the point nearest the jet"
requirements-completed: []
coverage:
  - id: D1
    description: A pilot tracked by another machine's radar site sees it on the RWR, then gets the missile warning, and his countermeasure program sees the threat.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#a tracked pilot sees the site and the missile on another machine"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#a bystander sees the missile without a warning"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#the running player's own warnings appear once"
        status: pass
    human_judgment: false
  - id: D2
    description: Only well-formed ground fire from the current simulator is relayed, rounded for sending only.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#ground fire from anyone but the running player is ignored"
        status: pass
      - kind: unit
        ref: "src/shared/network/validation.test.ts#accepts ground fire at every limit and refuses one past it"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#rounding changes the message and not the missile"
        status: pass
    human_judgment: false
  - id: D3
    description: A replicated missile moves smoothly, can be defeated with flares, bursts once or vanishes, and goes with its owner, the match, the link or the sortie.
    requirement: MP-04
    verification:
      - kind: unit
        ref: "src/renderer/network/RemoteGroundFire.test.ts#a replicated missile moves smoothly and explodes once"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#a remote pilot's flares can defeat the missile"
        status: pass
      - kind: unit
        ref: "src/renderer/network/RemoteGroundFire.test.ts#replicated missiles vanish when frames stop"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#a change of owner takes the copies with it"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#a new match, the end of the sortie and a lost link take the copies with them"
        status: pass
    human_judgment: false
  - id: D4
    description: Replicated missiles, their smoke and bursts, and the warnings look and sound right in a running game on two machines.
    verification: []
    human_judgment: true
    rationale: "Nothing here was seen or heard in a running game."
duration: 18min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 16: Show and announce surface-to-air missiles on every machine Summary

**SAMs flown by the simulator now appear on every machine, with the radar warning for the pilot a site is on and the missile warning for the pilot it is coming at.**

## Performance

- **Duration:** about 18 min
- **Completed:** 2026-12-23
- **Tasks:** 3
- **Files modified:** 15 (4 created, 8 source and 3 test files changed)

## Accomplishments

- The simulator sends a `ground-fire` frame 20 times a second while anything is active, and one empty frame when it stops.
- The server relays it only from the current simulator and epoch, and only if every entry is well formed.
- Other machines draw the missiles, carry them on between frames and add them to the inbound warnings. Radar sites on the local pilot go to the RWR.
- Copies are dropped without explosions when the role changes hands, on a new match, on a lost link, at session end and after one silent second.

## Task Commits

1. **Preparation** - `62b81e6`, `cb98f36` (shared test harness), `e292e2b` (warning step as a method)
2. **Task 1: Warn a pilot about a missile another machine flies (tracer)** - `c3c591a` (test), `624a740` (feat)
3. **Task 2: Accept only well-formed ground fire** - `e11a023` (test), `c4cd9b4` (feat)
4. **Task 3: Follow a replicated missile to its end** - `72769c6` (test), `bf89951` (feat), `d5bdc26` (test)
5. **Message budget** - `121f601` (test)

## Message budget

The busiest second for a host with two firing AI, with ground fire added to the load test, is **72 messages** (52 before). The test allows 90 and the server refuses past 150. Pings are not in the figure (about 1 a second).

## TDD evidence

- Task 1: all three titles failed (the radar site never showed; the other two on the missing `remoteGroundFire`). The tracer check was re-run after the feat commit (63 tests).
- Task 2: four tests failed: bad frames were relayed, positions were unrounded and `isValidGroundFire` did not exist.
- Task 3: six tests failed. Five failed on their assertions. The flare title failed on a wait timeout, which is not evidence: flares already reached the simulator's missiles (13-14) and the wait was too tight for the flight. It was rewritten in `d5bdc26`.
- The RED classifier was not run (`tdd_mode` is not set).

## Verification

- `npm run typecheck`, `npm run lint` and `npm run build:server` passed with no warnings.
- Full suite: 192 files, 2443 passed, 1 skipped. See "Issues Encountered" for one intermittent failure.
- Solo: the new copies are empty without a session and `takeGroundFire` is never called; the existing AirDefence tests pass unchanged.

## Deviations from Plan

**1. [Rule 2 - Missing functionality] Copies at a change of owner**
- **Issue:** The plan did not say what happens to copies already on screen when the role moves.
- **Fix:** The session drops them when the handover count changes, and the client discards a frame it has not yet handed over.
- **Test:** `a change of owner takes the copies with it`
- **Committed in:** `bf89951`

**2. [Plan change] Test support outside the file list**
- `src/test/defenceGame.ts` holds the harness that `AirDefenceHits.integration.test.ts` had inline, so both files use it. No assertion changed.
- `HitRate.integration.test.ts` now sends ground fire in its two-AI load. The limit is unchanged.
- `FlightSession.updateThreatWarnings` is the old step [7] code moved as it was.

`PROTOCOL_VERSION` stays 3.

## Issues Encountered

- `countermeasures.test.ts` "chases a decoy that falls behind and reports who it defended" failed once in a full run (line 302, `decoySpeed`). It uses unseeded random rolls and this plan changes nothing under `weapons/`. 30 repeats of the file and the next full run passed. Logged in `deferred-items.md`.

## Next Phase Readiness

- 13-17: gun rounds are still drawn only on the simulator's machine. `NetGroundFire` and `RemoteGroundFire.clear` are the places to extend, and the message peak is now 72 a second.
- A missile that leaves a frame within 60 m of any aircraft shows a burst, even if it really ran out there. The frame does not say why a missile ended.
- As on the simulator, a decoyed missile is still called inbound while it is closing or within 200 m.
- IR sites send no tracks, so they stay silent on the RWR.
- A frame carries at most 32 missiles; the sender cuts the rest.
- MP-04 stays pending: 13-17 to 13-19 also carry it.

## Self-Check: PASSED

The four new files exist, the eleven commits are reachable from HEAD and all nine acceptance titles pass.
