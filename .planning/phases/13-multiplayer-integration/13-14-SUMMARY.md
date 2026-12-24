---
phase: 13-multiplayer-integration
plan: "14"
subsystem: multiplayer
tags: [air-defence, sam, aaa, target-selection, co-op, simulator-role]
requires:
  - phase: 13-12
    provides: isSimulator, the server-owned role and serverOwned ground units
  - phase: 13-13
    provides: AirDefence.holdFire and clearInFlight, giveUpBattlefield
provides:
  - AirTarget list in AirDefence.tick; both sides' units engage the other side only
  - TARGET_SWITCH_RATIO target choice, AirDefence.getTargetId and reset
  - air defences on in a session, on the simulator only
  - HIT events on remote pilots, ready to be delivered
affects: [13-15, 13-16, 13.1]
actuals:
  tokens: 8848
  tasks: 2
  commits: 5
commits: 5
plan_head_before: bffe021561686de9df04d0a4768793f2ac6c16f0
plan_head_after: 00d15de59e4eeac216f6801897725565a10ca318
tech-stack:
  added: []
  patterns:
    - a unit's side is compared with the pilot's side; nothing tests for RED
    - one terrain check per site and refresh, shared by the present pilot and one other
key-files:
  created:
    - src/renderer/battlefield/AirDefence.teams.test.ts
  modified:
    - src/renderer/battlefield/AirDefence.ts
    - src/renderer/battlefield/AirDefence.test.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/FlightSession.ts
key-decisions:
  - "A site keeps its pilot until another is at 0.8 of his distance, or he is unseen for as long as a reaction-time track takes to decay"
  - "While a nearer pilot is masked, looks alternate between him and the present one, so the terrain checks never exceed those for one pilot"
  - "A pilot who has ejected or lost the airframe is no target, in single player too"
  - "SAM rounds get no ground list when the units are server-owned"
requirements-completed: []
coverage:
  - id: D1
    description: Guns and SAMs of both sides engage only pilots of the other side, local or remote.
    requirement: MP-04
    verification:
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#both sides' units fire only at the other side"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#a site can launch at a remote pilot"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#a SAM chasing a remote pilot is lost to the flares he drops"
        status: pass
    human_judgment: true
    rationale: "The plan's MP-04 prohibition asks for a hand review that no unit engages its own side."
  - id: D2
    description: Only the simulator runs air defences, and its SAMs leave shared vehicles alone.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#no unit fires on a machine that does not run the battlefield"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#a SAM that falls beside a shared vehicle does not damage it"
        status: pass
    human_judgment: false
  - id: D3
    description: Each unit fights one pilot at a time, chosen by the same rule for both teams.
    requirement: MP-04
    verification:
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#a site takes the nearest enemy and keeps him until another is clearly closer"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#changing targets restarts the reaction time"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#equal distances are settled the same way every time"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#pilots on the ground or out of the jet are left alone"
        status: pass
      - kind: unit
        ref: "src/renderer/battlefield/AirDefence.teams.test.ts#more pilots do not multiply the terrain checks"
        status: pass
    human_judgment: false
  - id: D4
    description: Single player launches, rounds and hits are unchanged.
    requirement: MP-04
    verification:
      - kind: other
        ref: "temporary seeded 240 s run through EntityManager.update, log before and after byte-identical (24 launches, 2388 rounds, 214 hits)"
        status: pass
    human_judgment: false
  - id: D5
    description: Being shot at by the defences in a session looks and feels right in a running game.
    verification: []
    human_judgment: true
    rationale: "Nothing here was seen in a running game."
duration: 11min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 14: Air defences pick their targets among all enemy pilots Summary

**Both sides' guns and SAMs now run on the simulator's machine in a session and engage the nearest enemy pilot they can see, local or remote, by one rule.**

## Performance

- **Duration:** about 11 min
- **Completed:** 2026-12-23T18:00:13Z
- **Tasks:** 2
- **Files modified:** 5 (3 source, 2 test)

## Accomplishments

- `AirDefence.tick` takes a list of pilots. Single player is a list of one on BLUE.
- SAMs reach remote pilots with their flares and chaff. AAA rounds stop at the first enemy in their way and pass through friends.
- A unit keeps its pilot until another is clearly closer or he stays out of sight, then needs its reaction time again.
- Air defences are on in sessions again, on the simulator only.

## Task Commits

1. **Task 1: Both sides shoot at their enemy (tracer)** - `6aeb4ce` (test), `f63ad19` (feat)
2. **Task 2: Choose fairly among several pilots** - `8b441cc` (test), `8e75621` (feat)
3. **Fresh sites on a new match** - `00d15de` (fix)

## TDD evidence

- Task 1: the teams test and the adapted `AirDefence.test.ts` failed because `tick` took one player. Solo output was captured from that code first. The tracer check was re-run after the feat commit (104 tests) before Task 2.
- Task 2: all seven new tests failed, on the missing ratio and `getTargetId`.
- The RED classifier was not run (`tdd_mode` is not set).

## Verification

- Full suite: 189 files, 2413 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed with no warnings.
- `AirDefence.test.ts` changed only in how the target is passed in and in the case about the player's own side.

## Deviations from Plan

**1. [Rule 1 - Bug] A new match kept the old sites**
- **Found during:** after Task 2
- **Issue:** Unit ids repeat from match to match, so a rebuilt field kept spent gun magazines, tracks and rounds in the air. It could not happen while defences were off in sessions.
- **Fix:** `AirDefence.reset`, called by `EntityManager.clearGroundUnits`, with a test.
- **Committed in:** `00d15de`

**2. [Behaviour] Single player differs once the pilot is out**
- The plan says both that single player behaves as before and that a pilot who has ejected is no target. Units used to keep firing at an abandoned or destroyed jet still in the air; they now stop. Nothing differs while he is flying.

`MissileSystem.ts` was listed but needed no change: its `enemies` list already reaches remote jets.

**Total deviations:** 1 auto-fixed, 1 judgement on the plan's text. No new wire messages; `PROTOCOL_VERSION` stays 3.

## Issues Encountered

None open.

## Next Phase Readiness

- 13-15: a hit on a remote pilot is a `HIT` event on the simulator's bus: `shooterId` is the ground unit, `targetId` the pilot's network id, `targetKind` `AIR`, `weaponClass` `SAM` or `AAA`, with `zone`, `damage` and, for SAMs, `extraHits`. `EntityManager.onCombatHit` forwards only AI shooters, so nothing is sent yet.
- 13-16: ground rounds and SAM missiles are not replicated, and the RWR hears only sites that are on the local pilot. Remote pilots see and hear nothing of the fire yet.
- A SAM whose remote pilot leaves coasts on; it can then fuse only on a pilot some other SAM is aimed at.
- An exact tie between the simulator's own pilot and a remote one compares `player` with the network id.
- MP-04 stays pending: 13-15 and 13-16 also carry it.

## Self-Check: PASSED
