---
phase: 13-multiplayer-integration
plan: "17"
subsystem: multiplayer
tags: [air-defence, aaa, tracers, near-miss, replication, combat-batch, traffic]
requires:
  - phase: 13-16
    provides: the ground-fire message, RemoteGroundFire and the src/test/defenceGame.ts harness
  - phase: 13-05
    provides: CombatBatcher and the message rate test
  - phase: 13-15
    provides: AAA and SAM hits delivered in the combat batch, so drawn rounds need no damage
provides:
  - bursts in ground-fire (unit, direction, rounds), validated and relayed
  - cosmetic gun rounds on every machine, at most 512, with near-miss reports
  - a combat hit queue that stays at two batches however many guns are on one pilot
  - a measured traffic test with 30 firing units
affects: [13-18, 13-19, 13.1]
actuals:
  tokens: 10378
  tasks: 2
  commits: 4
commits: 4
plan_head_before: c2d08a8961c4850086d7e6ccb1a49d7bb8263708
plan_head_after: 844d165bf3583ddbde7bc2d28e6e6573eca39b1f
tech-stack:
  added: []
  patterns:
    - what is replaced each frame (missiles, tracks) goes with silence; what is told once (rounds) is added up and then lives by itself
    - a combat hit merges into the newest waiting entry of its kind in any batch
key-files:
  created: []
  modified:
    - src/renderer/network/RemoteGroundFire.ts
    - src/renderer/battlefield/AirDefence.ts
    - src/renderer/network/CombatBatcher.ts
    - src/renderer/network/MultiplayerClient.ts
    - src/renderer/entities/EntityManager.ts
    - src/renderer/FlightSession.ts
    - src/shared/network/validation.ts
    - src/shared/network/MultiplayerTypes.ts
    - src/shared/network/serialization.ts
    - src/server/GameServer.ts
key-decisions:
  - "A burst's direction is where the gun laid it, aim error included; each machine adds the gun's own spread"
  - "One silent second drops missiles and tracks only; drawn rounds finish their flight and go at once on a handover, new match or lost link"
  - "Each drawn round is reported as a near miss at most once, which is what single player does"
  - "The client adds up bursts of frames that arrive between two ticks"
requirements-completed: []
coverage:
  - id: D1
    description: Gun fire of the simulator's ground units is drawn on every other machine, from the unit that fired, with its tracer spacing, and hurts nobody.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#gun bursts are drawn on every machine and hurt nobody by themselves"
        status: pass
      - kind: unit
        ref: "src/renderer/network/RemoteGroundFire.test.ts#drawn rounds never exceed their pool"
        status: pass
      - kind: unit
        ref: "src/renderer/network/RemoteGroundFire.test.ts#rounds in the air finish their flight when the guns stop"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#a change of owner, a new match and a lost link take the drawn rounds with them"
        status: pass
    human_judgment: false
  - id: D2
    description: A pilot hears rounds that pass close to him on a machine that does not run the guns.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#a pilot hears rounds that pass close to him"
        status: pass
    human_judgment: false
  - id: D3
    description: Only well-formed bursts are relayed, and an oversized frame is cut by the sender.
    requirement: MP-04
    verification:
      - kind: unit
        ref: "src/shared/network/validation.test.ts#accepts bursts at every limit and refuses one past it"
        status: pass
      - kind: integration
        ref: "src/renderer/network/GroundFire.integration.test.ts#a frame with more than the limits is cut and not refused"
        status: pass
    human_judgment: false
  - id: D4
    description: With 30 units firing the host stays under the message and size limits and every hit arrives; a quiet field sends nothing.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/HitRate.integration.test.ts#thirty firing units stay under the message and size limits"
        status: pass
      - kind: integration
        ref: "src/renderer/network/HitRate.integration.test.ts#a quiet battlefield sends no ground fire"
        status: pass
      - kind: unit
        ref: "src/renderer/network/CombatBatcher.test.ts#more shooters than one batch holds do not make the queue grow"
        status: pass
    human_judgment: false
  - id: D5
    description: Flak from another player's machine looks and sounds right in a running game.
    verification: []
    human_judgment: true
    rationale: "Nothing here was seen or heard in a running game."
duration: 26min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 17: Draw the enemy's flak on every machine Summary

**Every machine now draws and hears the ground units' gun fire, and the busiest host sends 71 messages a second with 30 units firing.**

## Performance

- **Duration:** about 26 min
- **Completed:** 2026-12-23
- **Tasks:** 2
- **Files modified:** 15 (10 source, 5 test)

## Accomplishments

- `ground-fire` carries a burst per gun: unit id, one direction and the rounds fired since the last frame. A frame with only bursts counts as active.
- Other machines fly their own rounds from it with the gun's muzzle speed, drag, spread and tracer spacing, with muzzle flash and airburst. They run no hit test and emit no combat event.
- At most 512 are in the air; the next replaces the oldest.
- Unsent burst counts go with `clearInFlight` and `reset`.
- `takeGroundFire` cuts missiles, tracks and bursts to their ground limits (32, 64, 64).

## Measured traffic

30 units firing without pause and without aim error on one pilot, 8 SAMs, his state, two AI and the host's gun, over 6 s under default server options:

| Measure | Value | Limit |
|---|---|---|
| Busiest one-second window (host) | 71 messages | plan 100, server 150 |
| Largest message sent (ground-fire) | 4,861 bytes | 65,536 |
| Largest `ground-fire` the validator accepts | 41,074 bytes | 65,536 |
| Other largest: combat-batch, ai-state, state | 4,238 / 1,229 / 527 bytes | 65,536 |
| Most combat batches waiting | 2 | - |

All 9,748 hits arrived. Pings are not in the peak (about 1 a second).

## Task Commits

1. **Task 1: See the flak that another machine fires (tracer)** - `a55022d` (test), `ffd80c7` (feat)
2. **Task 2: Stay under the limits while the whole field is firing** - `ba8bf76` (test), `844d165` (fix)

## TDD evidence

- Task 1: the four planned titles failed on missing behaviour. The tracer check was re-run after the feat commit (122 tests).
- Task 2: with realistic aim the message and size limits held at once, so there was nothing to shorten. With the guns aimed without error the traffic test failed (SAM hits still queued) and so did the new batcher test; `844d165` fixes both. The quiet-field test passed once written, from task 1's code.
- The RED classifier was not run (`tdd_mode` is not set).

## Verification

- Full suite: 192 files, 2460 passed, 1 skipped.
- `npm run typecheck`, `npm run lint` and `npm run build:server` passed with no warnings.
- Solo: the guns' random sequence is untouched (the burst count draws no numbers) and the existing AirDefence tests pass unchanged.

## Deviations from Plan

**1. [Rule 1 - Bug] The hit queue grew without end with many shooters**
- **Found during:** Task 2
- **Issue:** A batch holds 32 entries and a hit was only merged into the last waiting batch. With more shooters than that on one pilot, batches queued faster than 10 a second could send them: 61 waiting after 6 s.
- **Fix:** `CombatBatcher.add` merges into the newest matching entry of any waiting batch. No limit changed.
- **Files:** `CombatBatcher.ts`, `CombatBatcher.test.ts` (outside the plan's list)
- **Committed in:** `844d165`

**2. [Rule 1 - Bug] Bursts would be lost between ticks**
- **Issue:** The client kept only the newest frame, right for missiles and tracks but not for rounds told once.
- **Fix:** Waiting bursts are added up (at most 256).
- **Committed in:** `ffd80c7`

**3. [Plan text] Silence does not remove drawn rounds**
- One empty frame ends each pause between bursts, and nothing follows. Clearing rounds after one silent second would cut them short mid-flight.

**4. [Plan text] Near misses are per round, not per burst**
- The plan says "once per burst as in single player"; single player reports each round once, and the replay log merges them into one mark. Drawn rounds follow single player.

**5. Files outside the plan's list:** `MultiplayerClient.ts`, `FlightSession.ts`, `GameServer.ts`, `MultiplayerTypes.ts`, `serialization.ts` for the new field.

Existing ground-fire test fixtures gained `bursts: []`. No assertion was loosened. `PROTOCOL_VERSION` stays 3.

## Issues Encountered

- The new traffic test first timed out on a ping in loaded runs: it sent each simulated second in one lump. It now yields every tick and starts on a fresh rate window; four heavily loaded runs passed afterwards.
- One loaded run had an unrelated failure on a blocked ephemeral port (1719), logged in `deferred-items.md`.

## Next Phase Readiness

- The 512 pool covers Ground War's six guns. With some 30 guns firing without pause it holds only about 0.3 s of rounds, so tracers would end a few hundred metres out (and be heard only that close to the gun). Phase 13.1 should raise it or store only nearby rounds if it fields that many.
- A drawn round is not the simulator's round: a hit can arrive without a tracer through the jet, and the reverse.
- A frame the server refuses or drops loses its bursts for good; only the drawing is affected.
- MP-04 stays pending: 13-18 and 13-19 also carry it.

## Self-Check: PASSED

The four commits are reachable from HEAD and all six acceptance titles pass.
