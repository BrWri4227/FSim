---
phase: 13-multiplayer-integration
plan: "19"
subsystem: multiplayer
tags: [integration-test, ground-war, dogfight, handover, late-join, message-limits, server-guide]
requires:
  - phase: 13-18
    provides: ammunition kept through a handover, drawn fire cleared on a new match
  - phase: 13-12
    provides: the battlefield owner, the simulator epoch and the handover
  - phase: 13-09
    provides: ground kill scoring and the Ground War end
  - phase: 13-01
    provides: protocol version 3 and respawn
provides:
  - one test file that plays whole sessions through real clients, server and session code
  - server guide for what the server holds, the two roles, the handover and the version rule
  - validation map filled in from commands run
affects: [13.1]
actuals:
  tokens: 16013
  tasks: 3
  commits: 4
commits: 4
plan_head_before: 167920e6d09beb460a515652dc12358c379ffb84
plan_head_after: cf37954cdb1f7eec5f378417128d4306ec32de6c
tech-stack:
  added: []
  patterns:
    - a simulated clock for the server's rate windows, with each frame waiting until both ends have received what was sent
key-files:
  created:
    - src/renderer/network/FullSession.integration.test.ts
  modified:
    - docs/dedicated-server.md
    - .planning/phases/13-multiplayer-integration/13-VALIDATION.md
key-decisions:
  - "The full-session test found no defect, so no source file changed in this plan."
  - "The Raspberry Pi load sentence in the server guide is unchanged: the message counts do not show the relay becoming CPU bound, and nothing was measured on a Pi."
patterns-established:
  - "A full-session test builds the pilot's flight with the jet his profile names and drives the real FlightSession methods for hits, respawn, match end and the return to the lobby."
requirements-completed: [MP-01, MP-03, MP-04, MP-05, MP-06, MP-07, MP-08]
coverage:
  - id: D1
    description: A Dogfight and then a Ground War run in one session, one player in the A-10C, and nothing of a match is left in the next.
    requirement: MP-05
    verification:
      - kind: integration
        ref: "src/renderer/network/FullSession.integration.test.ts#a Dogfight and a Ground War follow each other cleanly"
        status: pass
    human_judgment: false
  - id: D2
    description: A version 2 client is refused while others play, and they notice nothing.
    requirement: MP-08
    verification:
      - kind: integration
        ref: "src/renderer/network/FullSession.integration.test.ts#an old version is refused while others play"
        status: pass
    human_judgment: false
  - id: D3
    description: The older co-op missions still send an opening wave, count a guest's kill and send the next wave.
    verification:
      - kind: integration
        ref: "src/renderer/network/FullSession.integration.test.ts#AI waves still arrive in the older co-op scenarios"
        status: pass
    human_judgment: false
  - id: D4
    description: A late joiner, a handover with a 5-second pause and a returning player in one Ground War, ending with one winner.
    requirement: MP-04
    verification:
      - kind: integration
        ref: "src/renderer/network/FullSession.integration.test.ts#a late joiner, a handover and a return in one Ground War"
        status: pass
    human_judgment: false
  - id: D5
    description: Every machine has the same units, wrecks and scores at four moments of that match.
    requirement: MP-03
    verification:
      - kind: integration
        ref: "src/renderer/network/FullSession.integration.test.ts#all players see the same field and score at every moment"
        status: pass
    human_judgment: false
  - id: D6
    description: No client goes over the server's message limits in that session.
    requirement: MP-07
    verification:
      - kind: integration
        ref: "src/renderer/network/FullSession.integration.test.ts#nobody exceeds the message limits in a full session"
        status: pass
    human_judgment: false
  - id: D7
    description: The server guide describes what the server holds, who simulates, the handover and the version rule.
    verification: []
    human_judgment: true
    rationale: "Prose; nobody has read it through yet."
  - id: D8
    description: The phase looks and plays right in the running game with a dedicated server and real players.
    verification: []
    human_judgment: true
    rationale: "All manual checks are open. Nobody has looked at this phase in the running game."
duration: 27min
completed: 2026-12-23
status: complete
---

# Phase 13 Plan 19: Play a whole session and describe it Summary

**Real clients now play a Dogfight, a Ground War, a late join and a handover against one server in one test file, all green with no source change; the server guide describes the result.**

**This phase must not be published before Phase 13.1.** Nothing was published, pushed or tagged.

## Performance

- **Duration:** about 27 min
- **Started:** 2026-12-23T21:27:41Z
- **Completed:** 2026-12-23T21:55Z
- **Tasks:** 3
- **Files modified:** 3

## Task Commits

1. **Task 1 (tracer): Dogfight then Ground War** - `8b3e111` (test), `f7cb8ad` (test: type fix)
2. **Task 2: late joiner and handover** - `5e92d12` (test)
3. **Task 3: server guide and validation map** - `cf37954` (docs)

Tracer gate: the task 1 verify command was run again after its commit and passed (38 tests), then the plan went on.

## Command results

| Command | Exit | Last lines |
|---------|------|------------|
| `npm run ci` | 0 | `Test Files  193 passed (193)` / `Tests  2476 passed \| 1 skipped (2477)` |
| `npm run build` | 0 | `✓ built in 2.93s` |
| `npm run build:server` | 0 | `tsc -p tsconfig.server.json && node -e "...writeFileSync('dist-server/package.json', ...)"` with no errors |

All 48 commands of the validation map were also run one by one and exited 0.

## Plan-level checks

- **Protocol version:** changed once in the phase's diff (`308574b`, 2 to 3) and is 3.
- **Message checks:** every client message type that carries player data is type-checked. `profile-update`, `join` (profile), `state`, `combat-batch`, `set-match-config`, `ai-state`, `ground-manifest` and `ground-fire` use `validation.ts`. `ping`, `death`, `ai-death` and the other `join` fields are checked inline in `GameServer.ts`, not in `validation.ts`. `query`, `return-to-lobby`, `start-match` and `request-rematch` carry no data.

## Measured message counts

This plan, three clients in a Ground War with a late join, a handover and a return:

| Client | Busiest second, all messages (limit 150) | Busiest second, combat batches (limit 20) |
|--------|------------------------------------------|-------------------------------------------|
| Alpha (ran the battlefield, then dropped and returned) | 63 | 1 |
| Bravo (took over) | 62 | 1 |
| Charlie (joined late) | 21 | 0 |

- 1,245 client messages counted; the largest was 3,753 bytes (limit 65,536).
- 31 pings sent, 31 answered. No message was over a limit and all connections stayed open.
- "Refused" is inferred: the server exposes no refusal counter.

From earlier plans:

- 13-05: one pilot landing 100 hits a second peaks at 32 messages (10 hit messages); a host with two firing AI at 52; one message per hit would have been 122 and hits were lost.
- 13-17: with 30 units firing the busiest host sends 71 messages a second; largest `ground-fire` 4,861 bytes.
- 13-18: the busiest second is still 71; the largest accepted `ground-fire` is 51,067 of 65,536 bytes.

## TDD record

The tests of tasks 1 and 2 describe behaviour that plans 13-01 to 13-18 had already built, so they passed once the test itself was right. There is no RED commit and no GREEN commit. To show the tests can fail:

- With `ground.reset()` commented out in `GameServer.ts`, the first test failed.
- With the handover's `holdFire` commented out in `FlightSession.ts`, the late-joiner test failed.

Both lines were restored before the commit.

## Deviations from Plan

No defect was found, so no source file changed. Differences from the plan's wording:

1. **[Rule 1] Type errors in my own first commit.** `8b3e111` passed vitest but failed `npm run typecheck`. Fixed in `f7cb8ad`.
2. **Short waits exist.** The plan asked for no fixed sleeps. The message meter waits in 50 ms steps until the line is quiet after a join or a dropped link. No assertion depends on a time limit; step timeouts are 10 s.
3. **More than the renderer and audio is stubbed.** The end-of-match screen, the respawn overlay, radio calls and the pod exit are stubbed too.
4. **Shortcuts in the test.** Missiles are placed on their target, the wipeout's bombs are dropped over each unit (one through the A-10C's own station), the respawn countdown runs on fake timers, a clock offset skips the server's 3-second double-death rule, and in task 2 the jets are invincible so the defences keep firing.
5. **Co-op guest on the host's side.** The test joins both pilots on BLUE for the co-op missions, as the lobby does at launch.

The test file runs in about 6 s (budget 25 s).

## Requirements

All seven are marked complete on automated proof. What is still open for each:

| Requirement | Automated proof | Still open |
|-------------|-----------------|------------|
| MP-01 | A-10C lobby and launch tests; flown in the full session | Looks not judged. Lobby loads carry only two AIM-9X and the gun |
| MP-03 | Server ledger, late join, same field on every machine | Balance not judged. The server believes claimed round counts and does not check a weapon against the unit's type |
| MP-04 | Target choice, server checks, handover | Fairness, warnings and drawn fire not judged |
| MP-05 | Scores, points, kill feed | The respawn card ignores ground kills |
| MP-06 | Respawn test and full session | Not played |
| MP-07 | Hit and rate tests | Feel of a missile hit not judged |
| MP-08 | Version 2 refused; one bump to 3 | Phase 13.1 adds messages under version 3, so no build may go out before it is done |

## Manual checks (all OPEN, none done by anyone)

Do these at the end of the phase with a dedicated server and at least two real players.

- [ ] A-10C: one player picks it in the lobby, another watches. Jet, stores and movement look right; one close missile and one long gun burst hurt the other player.
- [ ] Ground War: one full match with at least one A-10C on each side. Give Mavericks and bombs with "+ Load A/G stores" in the F12 debug overlay. Judge points, length, balance and fairness of both air defences. On a machine that does not run the battlefield, check radar and missile warnings, drawn missiles and tracers.
- [ ] Shot down: 5-second wait, fresh jet, score.
- [ ] Handover with three clients: close the game of the player who runs the battlefield, and in another match let the host go to the lobby. Check the notice, the firing pause, wrecks, a site's remaining missiles and the score.
- [ ] Join late in minute five and compare wrecks with another screen.
- [ ] A game on an older version tries to join and is told why it cannot.
- [ ] Read through the prohibitions and assumptions below and record anything not checked.

Never seen in the running game:

- the greyed-out free-for-all button and its note in the lobby
- the G column on the scoreboard and end-of-match table, and ground kills in the feed
- the handover notice and pause
- remote missiles, tracers and warnings
- bombs that keep falling after an ejection (also in single player)

## Judgment-only prohibitions (open, not verified)

- 13-01: MP-08 must not let a player on another protocol version into a session, even briefly or as a spectator.
- 13-07: MP-03 must not let two players' games disagree about whether a ground unit is alive.
- 13-12: MP-04 must not let two players run ground units or AI at the same time, even for one frame after a handover.
- 13-14: MP-04 must not let a ground unit engage a pilot of its own side.
- 13-15: MP-04 must not let a pilot be hit by a ground unit of his own side.
- 13-19: MP-08 must not reach players twice: no build may be published between this plan and the end of Phase 13.1.

## Flagged assumptions (unconfirmed)

1. All plans of Phases 13 and 13.1 share version 3. A build published before 13.1 is finished would speak version 3 without the later messages.
2. MP-01: research expects the A-10C to work as another player's jet, and 13-02 tests it. Lobby loads carry only two AIM-9X and the gun until later presets exist, so bombs, rockets and Mavericks against shared units are proven by tests and the debug loader.
3. MP-03: the Ground War numbers are first values to tune: 15 units a side, 31 points, limit 40, 20 minutes, 12 km from the centre.
4. MP-04: a ground unit fires at the nearest enemy it sees. The 5-second pause and the 20 percent switching rule are tuning values. If the running player's game hangs without closing, air defences stop until the server heartbeat removes it.
5. MP-05: a jet destroyed by ground fire gives no points. A pilot crippled by an enemy player who then crashes still counts for that player.
6. MP-06: respawn seemed complete in the code present at planning time; 13-01 proves it.
7. MP-07: the lost missile hit was found by reading the code; the first test in 13-01 shows whether it was real. The highest severity of 1.15 follows from the formula in the missile code.

## Open points

- Rockets, missiles and gun rounds in flight vanish when the pilot who fired them is shot down; bombs do not.
- The server believes the claimed number of rounds (up to 30 an entry), so a forged client can overstate damage.
- A bomb still falling into the next match, in a flight that was left up, counts there. A pilot who stays on the end screen into the next match keeps his weapons safe.
- The respawn card ignores ground kills, and the free-for-all end table still groups by team.
- Outside Ground War, destroying own-side units counts as a ground kill. `respawnSharedGroundTargets` restores first-phase units only. Both are for 13.1.
- A co-op AI wingman does not come back after a handover, and co-op has no AI until the next wave. A silently dead link keeps the role for up to about 30 s.
- Drawn gun rounds are limited to 512, about 0.3 s of fire from 30 guns, so tracers are cut short under very heavy fire (13.1).
- A dropped link can lose the last 50 ms of ammunition counts.
- The server does not check a ground hit's weapon against the unit's type, or a gun or missile count against the unit.
- A drawn gun round is not the battlefield owner's round. A remote missile leaving a frame within 60 m of an aircraft shows a burst. IR sites send no tracks. A frame carries at most 32 missiles.
- A jet crippled by a SAM that then crashes is still credited to a pilot who scratched it up to 90 s earlier.
- The lobby still tells the host "You run the AI for everyone", which is not always true since 13-12.

## Known Stubs

None in the files of this plan.

## Next Phase Readiness

Every plan of Phase 13 now has a summary. The phase is not marked complete: review, the manual checks and the prohibitions come first. Phase 13.1 follows, and Phases 13 and 13.1 are released together.

## Self-Check: PASSED

The four commits and the four files exist, and the commits of this plan touch only the three files listed in its frontmatter.
