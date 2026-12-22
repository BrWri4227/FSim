---
phase: 13-multiplayer-integration
plan: "16"
type: execute
wave: 15
depends_on: ["13-15"]
files_modified:
  - src/renderer/network/MultiplayerClient.ts
  - src/renderer/network/MultiplayerClient.test.ts
  - src/renderer/network/SessionEnd.integration.test.ts
  - src/renderer/network/FullSession.integration.test.ts
  - src/renderer/types/mission.ts
  - src/renderer/ui/DebriefScreen.ts
  - src/renderer/ui/debriefTitle.ts
  - src/renderer/ui/debriefTitle.test.ts
  - src/renderer/persistence/Logbook.ts
  - src/renderer/persistence/Logbook.test.ts
  - src/renderer/App.ts
  - src/renderer/FlightSession.ts
  - src/renderer/FlightSession.test.ts
  - docs/dedicated-server.md
autonomous: true
requirements: [MP-01, MP-02, MP-03, MP-04, MP-05, MP-06, MP-07, MP-08, MP-09]
estimate:
  tokens: 44000
  raw_tokens: 44000
  tasks: 3
  confidence: low
must_haves:
  truths:
    - "D-16: when a host who runs the session in his own game quits, the others see 'The host ended the session.' and then their debrief up to that moment, marked incomplete and without a grade."
    - "An incomplete sortie never becomes a personal best, a win or a loss. Its flight time and kills stay in the logbook, marked as incomplete."
    - "A pilot who loses his own connection goes back to the lobby with his seat held, as today, and is not told that the host quit."
    - "A host who quits after the match has ended does not take the finished result away."
    - "One server can run Dogfight, Ground War and a CAS mission one after another with the same players, and nothing of one match is left in the next."
    - "The server guide describes what the server now holds, who simulates, and that every player and the server need the same new version."
  prohibitions:
    - statement: "D-16 must not show a grade, a win or a loss for a session that the host ended early."
      status: resolved
      verification: judgment
      reason: "Flagged-unverified. Unit tests cover it, but no SPEC check is wired. Review by hand at phase end."
  artifacts:
    - path: src/renderer/network/SessionEnd.integration.test.ts
      provides: "Host quit and connection loss told apart by a real server"
    - path: src/renderer/network/FullSession.integration.test.ts
      provides: "Three match types in one session with three real clients"
    - path: docs/dedicated-server.md
      provides: "The server's role after this phase"
  key_links:
    - from: src/renderer/network/MultiplayerClient.ts
      to: src/renderer/FlightSession.ts
      via: "DisconnectInfo says whether the host ended the session"
    - from: src/renderer/FlightSession.ts
      to: src/renderer/App.ts
      via: "A FlightResult with sessionEnded opens the debrief and then the lobby"
---

<objective>
End a session cleanly when the host quits, and prove that the whole phase works together.

Purpose: a quitting host throws the others out without a word about their flight today. And fifteen plans that pass on their own still have to pass as one game.
Output: the incomplete debrief, a full-session test, the server guide and the final checks for the phase.

Needs everything before it. After this plan version 3 may be released.
</objective>

<execution_context>
@~/.claude/gsd-core/workflows/execute-plan.md
@~/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/PROJECT.md
@.planning/ROADMAP.md
@.planning/STATE.md
@.planning/phases/13-multiplayer-integration/13-CONTEXT.md
@.planning/phases/13-multiplayer-integration/13-RESEARCH.md
@.planning/phases/13-multiplayer-integration/13-VALIDATION.md
@.planning/phases/13-multiplayer-integration/13-15-SUMMARY.md
</context>

<tasks>

<task type="tracer" tdd="true">
  <name>1. Show an incomplete debrief when the host ends the session</name>
  <precondition>13-15-SUMMARY.md exists, and a co-op CAS match ends with the team debrief.</precondition>
  <files>src/renderer/network/MultiplayerClient.ts, src/renderer/network/MultiplayerClient.test.ts, src/renderer/network/SessionEnd.integration.test.ts, src/renderer/types/mission.ts, src/renderer/ui/DebriefScreen.ts, src/renderer/ui/debriefTitle.ts, src/renderer/ui/debriefTitle.test.ts, src/renderer/persistence/Logbook.ts, src/renderer/persistence/Logbook.test.ts, src/renderer/App.ts, src/renderer/FlightSession.ts, src/renderer/FlightSession.test.ts</files>
  <read_first>
    - `src/server/GameServer.ts`: `close`, which sends code 1001 with "The host ended the session."
    - `src/renderer/network/MultiplayerClient.ts`: the close handler, `DisconnectInfo`, `describeClose`, the held seat
    - `src/renderer/FlightSession.ts`: `watchForDisconnect`, `finishMission`, `showMatchEnd`
    - `src/renderer/App.ts`: the multiplayer-failed callback in `buildFlight`, `enterDebrief`, `recordResult`
    - `src/renderer/ui/DebriefScreen.ts`: `debriefTitle`, `titleColor`, the CAS block
    - `src/renderer/persistence/Logbook.ts`: the record format and how it reads old entries
  </read_first>
  <reversibility rating="reversible">One more way into the debrief and one optional field on the result.</reversibility>
  <behavior>
    - Two clients fly a CAS mission. The server closes in the way it does when its host quits. Each game shows the message and then the debrief: "SESSION ENDED", "Incomplete. Not graded.", flight time, kills and, in CAS, his own passes so far without a letter.
    - The same in Ground War and Dogfight, without the CAS part.
    - The button leads to the lobby, which is not connected and shows the message.
    - The connection drops with code 1006: no debrief, the lobby opens with the present text about the held seat.
    - The host quits while the match-end board or the team debrief is open: the finished result stays, and leaving it leads to the lobby.
    - The logbook entry is marked incomplete. Old logbook files load unchanged. No best time or grade is stored.
  </behavior>
  <action>Implement D-16. Add hostEnded to DisconnectInfo, true only for close code 1001 on a close that the player did not ask for. In watchForDisconnect, when hostEnded is true, a flight is running and no result has been shown, end the sortie with the current state: outcome aborted and a new optional field sessionEnded true on FlightResult. Build the result before the client's data are cleared: take scores, own passes and remaining targets from what the session already holds, because the close handler empties the client. For any other close keep the path to the lobby.
    In App.enterDebrief treat sessionEnded as its own case: never the match-end shortcut, no personal best, and a button that opens the lobby with the message. Move debriefTitle and titleColor to debriefTitle.ts so they can be tested, and add the title "SESSION ENDED" with the line "Incomplete. Not graded.". CAS rows show the viewer's own passes without grade or part scores. Add an optional incomplete flag to the logbook record, tolerated when it is absent. Career totals count flight time and kills of such an entry and no win or loss.</action>
  <acceptance_criteria>
    - Passing title "a quitting host leaves the others with an incomplete, ungraded debrief"
    - Passing title "a dropped connection still returns to the lobby with the seat held"
    - Passing title "a finished result survives the host's exit"
    - Passing title "an incomplete sortie is logged without a win, a loss or a best"
    - Passing title "old logbook files load unchanged"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- SessionEnd MultiplayerClient FlightSession.test debriefTitle Logbook --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for SessionEnd.integration.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>When the host leaves, the others keep the story of their flight.</done>
</task>

<task type="auto" tdd="true">
  <name>2. Play three match types in one session with three players</name>
  <files>src/renderer/network/FullSession.integration.test.ts</files>
  <read_first>
    - The integration tests of this phase: GroundWar, GroundHits, GroundScore, Handover, AirDefenceHits, GroundFire, RemoteWeapons, and the four CoopCas suites
    - `src/renderer/network/MultiplayerSession.integration.test.ts`: `joinClient`, `waitFor`
    - `src/server/GameServer.ts`: every reset in `startMatch` and `returnToLobbyPhase`
  </read_first>
  <reversibility rating="reversible">Tests only.</reversibility>
  <behavior>
    - A, B and C join a server with its default options, one of them in the A-10C. They play a Dogfight to its score limit, a Ground War to a wipeout and a CAS mission to success.
    - After each change of match nothing is left of the last one: no units, wrecks, marks, pass records, ammunition, lost jets, ground fire or points.
    - During the Ground War A runs the battlefield and drops out. B takes over, A comes back with his score, and the match ends normally.
    - During the CAS mission C joins late, B makes a mistake, and all three get the same grade.
    - No client is ever over the server's message limit, and no message is refused for its size.
    - Air AI co-op scenarios still work: a wave, a kill, a new wave.
  </behavior>
  <action>Write one test for each of the three matches on a shared session, with short, explicit steps and no fixed sleeps, using waitFor with a clear message. Use the real client, server, batcher, BattlefieldSync, CasSync and AirDefence classes, and replace only the renderer and the audio with stubs. Count sent and refused messages for each client and second. Keep the whole file under 25 seconds. If a test finds a defect, fix it in the file that causes it, add that file to the summary, and add a small test next to the code.</action>
  <acceptance_criteria>
    - Passing title "a Dogfight, a Ground War and a CAS mission follow each other cleanly"
    - Passing title "a handover and a return in the middle of a Ground War"
    - Passing title "a late joiner and a mistake in a CAS mission give one shared grade"
    - Passing title "nobody exceeds the message limits in a full session"
    - Passing title "AI waves still arrive in the older co-op scenarios"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- FullSession MultiplayerSession Handover CoopCas --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for FullSession.integration.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>An evening with friends works from the first match to the last.</done>
</task>

<task type="auto">
  <name>3. Update the server guide and run the final checks</name>
  <files>docs/dedicated-server.md</files>
  <read_first>
    - `docs/dedicated-server.md`: "What the server does" and the Raspberry Pi notes
    - `package.json`: the ci, build and build:server scripts
    - `.planning/phases/13-multiplayer-integration/13-VALIDATION.md`: the task table and the manual checks
    - All summaries of this phase, for open points and changed numbers
  </read_first>
  <reversibility rating="reversible">Documentation and checks.</reversibility>
  <action>Rewrite "What the server does" for the present behavior: it holds ground unit health, points, mission progress, the mark, pass records and the match, and it still simulates nothing. Name the room host and the player who runs the battlefield as two roles, and describe the handover, what a joining player receives, and the limits for combat messages. Replace the message list, where the old hit message no longer exists. State that the server and all players must be on the same version and build, and that a server from an earlier version must be updated, since it will refuse new players and new servers refuse old ones. Correct the sentence about load on a Raspberry Pi only if the message counts from 13-03 and 13-09 change it.
    Then run `npm run ci`, `npm run build` and `npm run build:server`. Do not publish a release. In the summary list the command results, the measured message counts, every flagged assumption and prohibition below, and the manual checks as open until a person has done them. Fill in the status column of 13-VALIDATION.md only for commands that were really run.</action>
  <acceptance_criteria>
    - `npm run ci`, `npm run build` and `npm run build:server` each exit 0, and the summary quotes their last lines
    - `docs/dedicated-server.md` names ground units, both roles, the handover and the version rule, and no longer lists a single-hit message
    - The summary lists each manual check as open or as done by a named person
    - The commits of this plan touch only the files listed in its frontmatter, plus any defect fix that the summary names
  </acceptance_criteria>
  <verify>
    <automated>npm run ci && npm run build && npm run build:server</automated>
    <fails_when>Non-zero exit from any of the three commands, or a test run that reports 0 tests.</fails_when>
    [VALIDATED: bash -n exit 0]
    <human-check>At phase end, with a dedicated server and at least two real players. (1) A-10C and weapons: one player attacks with gun, bombs, rockets and Mavericks while the other watches. Check that jet, stores, tracers, falling weapons, explosions and sounds look right and in the right place, and that one close missile and one long gun burst hurt the other player. (2) Ground War: play one full match with at least one A-10C on each side. Judge the points, the length, the balance and whether the air defences of both sides are fair, with working radar and missile warnings on a machine that does not run the battlefield. (3) Handover: with three clients close the one that runs the battlefield, and in another match let the host go to the lobby. Check the notice, the pause in the firing, the wrecks and the score. (4) Co-op CAS: two pilots fly each of the three missions. One makes a mistake, and the other must not hear or read it. Check marks, laser, reports with callsigns, check-fire, respawn near the IP, a late joiner, both endings and the time limit, and that both see the same grade. (5) Host quits in mid-mission: check the message and the incomplete debrief. (6) A game on the older version tries to join and is told why it cannot. (7) Read through the flagged prohibitions and assumptions and record anything that was not checked.</human-check>
  </verify>
  <done>The checks are green, the guide is true, and the manual list is ready for the players.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|---|---|
| Server close message → player's game | A close reason decides which screen opens and what is shown. |
| Server guide → operator | Wrong instructions lead to mixed versions or an open server. |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|---|---|---|---|---|---|
| T-13-45 | Tampering | Close reason shown on screen | low | mitigate | The code decides the path. The reason is limited by the protocol to 123 bytes and written with textContent. |
| T-13-46 | Repudiation | Incomplete results in the logbook | low | mitigate | A separate flag keeps them out of wins, losses and bests. |
| T-13-47 | Denial of service | Mixed versions after the update | medium | mitigate | Refusal with a reason from 13-01 and a clear version rule in the guide. |
| T-13-SC | Tampering | Toolchain | high | mitigate | No package-manager installs. Any new [ASSUMED] or [SUS] package needs a legitimacy review and a blocking human check first. |
</threat_model>

<verification>
Run `npm run ci`, `npm run build` and `npm run build:server` in that order, without publishing. Check in the phase's diff that the protocol version changed once and is 3, and that every message type in the shared types has a check in validation.ts or carries no data from a player.
</verification>

<success_criteria>
All nine requirements and sixteen decisions have a passing automated check, the guide matches the server, and the open manual checks are listed in one place.
</success_criteria>

## Artifacts this phase produces

- `src/renderer/network/MultiplayerClient.ts`: `DisconnectInfo.hostEnded`
- `src/renderer/types/mission.ts`: `FlightResult.sessionEnded`
- `src/renderer/ui/debriefTitle.ts` (new file): `debriefTitle`, `titleColor`, and its test
- `src/renderer/persistence/Logbook.ts`: optional `incomplete` flag
- `src/renderer/network/SessionEnd.integration.test.ts`, `src/renderer/network/FullSession.integration.test.ts` (new files)
- `docs/dedicated-server.md`: updated guide

## Source coverage audit

| Source | ID | Result | Plan | Status |
|---|---|---|---|---|
| GOAL | 13 | A-10C, ground units and CAS shared by all players of a session | 01–16 | COVERED |
| GOAL | Criterion 1 | A-10C in the lobby, older protocol refused at join | 01, 02 | COVERED |
| GOAL | Criterion 2 | Weapons visible to all, hits grouped under the rate limit, close missile hits accepted | 01, 03, 10 | COVERED |
| GOAL | Criterion 3 | Team-owned units checked by the server, late join with wrecks, one owner of the air defences | 04–09 | COVERED |
| GOAL | Criterion 4 | Ground kills in score and feed, respawn into the match | 01, 06, 12 | COVERED |
| GOAL | Criterion 5 | Co-op CAS with one 9-line, marks, calls and reports | 11–15 | COVERED |
| REQ | MP-01 | A-10C selectable and shown with its stores | 02, 10 | COVERED |
| REQ | MP-02 | Grouped hits and visible weapons | 03, 09, 10 | COVERED |
| REQ | MP-03 | Shared ground units and late join | 04–07 | COVERED |
| REQ | MP-04 | One simulated air defence for all | 07–09 | COVERED |
| REQ | MP-05 | Ground attack in score and feed | 05, 06 | COVERED |
| REQ | MP-06 | Respawn into the running match | 01, 12 | COVERED |
| REQ | MP-07 | Lethal missile hits accepted | 01, 03 | COVERED |
| REQ | MP-08 | Version 3 and refusal with a reason | 01 | COVERED |
| REQ | MP-09 | Co-op CAS | 11–15 | COVERED |
| RESEARCH | Server-held ledger | Ground and mission state on the server | 05, 06, 09, 11 | COVERED |
| RESEARCH | Room owner and simulator | Two roles and an epoch | 07 | COVERED |
| RESEARCH | Message budget | 100 ms groups, tests at the default limit | 03, 09, 16 | COVERED |
| RESEARCH | Re-check of Phases 10 to 12 | First task of 10, 11, 13, 14 and 15 | 10, 11, 13–15 | COVERED |
| RESEARCH | Shared damage table | Moved to src/shared and compared with the catalogs | 04 | COVERED |
| CONTEXT | D-01, D-04 | Ground War scenario with mirrored forces | 04 | COVERED |
| CONTEXT | D-02, D-03 | Points, wrecks and wipeout | 06 | COVERED |
| CONTEXT | D-05 | One 9-line and one target set | 11, 12 | COVERED |
| CONTEXT | D-06, D-07 | Private corrections, team reports | 14 | COVERED |
| CONTEXT | D-08 | One shared mark | 13 | COVERED |
| CONTEXT | D-09 | One result for all | 11 | COVERED |
| CONTEXT | D-10, D-12 | Lost jets, team grade, private passes | 15 | COVERED |
| CONTEXT | D-11 | Safe respawn near the IP | 12 | COVERED |
| CONTEXT | D-13, D-14, D-15 | Handover, lobby controls, notice and pause | 07, 09, 11 | COVERED |
| CONTEXT | D-16 | Incomplete debrief when the host quits | 16 | COVERED |

## Edge rows

| Requirement | Edge | Resolution |
|---|---|---|
| MP-02 | Boundary | Tested in 03 (100 ms, list limits, 4,500 m and 70,500 m), 05 (ground claims) and 10 (effect lists) |
| MP-02 | Precision | Hits on aircraft are never added up or rounded, tested in 03. Raw ground damage is summed and compared with solo to one millionth, tested in 05. Only drawn positions are rounded, 09 and 10 |
| MP-08 | Adjacency | Only exactly 3 is accepted, tested in 01 |
| MP-08 | Empty | Missing, null and non-numeric versions refused with a reason, tested in 01 |
| MP-08 | Ordering | Version, build, password, full, tested in 01 |
| MP-01, 03, 04, 05, 06, 07, 09 | Unclassified | Listed as flagged assumptions below, with the edges that the plans did find written as truths |

## Flagged assumptions

Nobody has confirmed these. Look at them during the manual checks.

1. All plans share version 3. A build that is published before 13-16 would speak version 3 without the later messages.
2. MP-01: research expects the A-10C to work as another player's jet. 13-02 tests it. Its bomb and Maverick loads in the lobby come from the Phase 10 presets.
3. MP-03: the Ground War numbers are first values to tune: 15 units a side, 31 points, limit 40, 20 minutes, 12 km from the centre.
4. MP-04: a ground unit fires at the nearest enemy it sees, and the 5-second pause and the 20 percent switching rule are tuning values. If the owner's game hangs without closing, the air defences stop until the server's heartbeat removes it.
5. MP-05: a jet destroyed by ground fire gives no points. A pilot crippled by an enemy player who then crashes still counts for that player, as today.
6. MP-06: the respawn seems complete in the present code. 13-01 proves it, and 13-12 adds the CAS position.
7. MP-07: the lost missile hit was found by reading the code. The first test in 13-01 shows whether it is real. The highest severity is 1.15 because of the formula in the missile code.
8. MP-09: each pilot is judged by his own difficulty setting, so the same flight can score differently for two pilots.
9. MP-09: rearming at the base, as built in 11-07, works for each pilot by himself in co-op.
10. MP-09: a pilot who reconnects loses the list of his own earlier passes. The team grade still counts them.
11. MP-09: the first voice brief starts by each pilot's own arrival near the IP. The second one starts for all at the same time.
12. MP-09: a CAS match lasts at most 45 minutes by default, and records that arrive more than 2 seconds after the end are left out.
13. MP-09: a co-op grade shows team part scores. In a team of two a pilot can guess from them that the other one made a mistake.
14. Weapons drawn for other players can differ slightly from the shooter's own on the way down. The impact point is always the shooter's.

The judgment-only prohibitions in the plans 01, 05, 07, 08, 11, 14, 15 and 16 also need a look by hand.

<output>
Create `.planning/phases/13-multiplayer-integration/13-16-SUMMARY.md` when done, with command results, open manual checks and flagged assumptions.
</output>
