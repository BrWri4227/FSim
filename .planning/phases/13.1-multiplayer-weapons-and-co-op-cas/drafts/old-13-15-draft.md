---
phase: 13-multiplayer-integration
plan: "15"
type: execute
wave: 14
depends_on: ["13-14"]
files_modified:
  - src/shared/network/MultiplayerTypes.ts
  - src/shared/network/validation.ts
  - src/shared/network/validation.test.ts
  - src/server/CasMatch.ts
  - src/server/CasMatch.test.ts
  - src/server/GameServer.ts
  - src/server/GameServer.test.ts
  - src/renderer/network/MultiplayerClient.ts
  - src/renderer/network/MultiplayerClient.test.ts
  - src/renderer/network/CasSync.ts
  - src/renderer/network/CasSync.test.ts
  - src/renderer/network/CoopCasGrade.integration.test.ts
  - src/renderer/mission/cas/CasScore.ts
  - src/renderer/mission/cas/CasScore.test.ts
  - src/renderer/mission/cas/casDebrief.ts
  - src/renderer/mission/cas/teamDebrief.ts
  - src/renderer/mission/cas/teamDebrief.test.ts
  - src/renderer/mission/cas/AttackAssessor.ts
  - src/renderer/ui/CasDebriefSection.ts
  - src/renderer/ui/CasDebriefSection.test.ts
  - src/renderer/types/mission.ts
  - src/renderer/App.ts
  - src/renderer/FlightSession.ts
  - src/renderer/FlightSession.test.ts
autonomous: true
requirements: [MP-09]
estimate:
  tokens: 48000
  raw_tokens: 48000
  tasks: 3
  confidence: low
must_haves:
  truths:
    - "D-12: after a CAS match every pilot sees the same letter grade for the team, A to F, and below it only his own passes, mistakes and kills."
    - "D-12: no screen names, counts or lists another pilot's mistakes. The part scores are marked as team scores."
    - "D-10: pilots can come back as often as they need. Each lost jet is counted in the debrief and takes 5 points from the team's overall score."
    - "D-10 boundary: the penalty is taken off after the overall score is rounded, and the result stays between 0 and 100. A team at 90 with one lost jet has 85 and a B. The letter limits of the solo grade apply, each limit included."
    - "The ordnance par is the solo par of the mission, whatever the number of pilots."
    - "A failed mission is an F for everyone, with the full debrief."
    - "Weapons that were in the air and passes that were open when the mission ended still count, if they are reported within 2 seconds."
    - "Precision: every game calculates the same grade, because all use the same records in the same order and the solo scoring function."
    - "Empty: a pilot who made no pass sees the team grade and a line that says so. A mission without any pass still gets a result."
    - "Co-op results are never saved as personal bests, and solo grades do not change."
  prohibitions:
    - statement: "MP-09 must not reveal in the debrief which pilot, or that another pilot, made a certain mistake."
      status: resolved
      verification: judgment
      reason: "Flagged-unverified. Render tests cover the text, but no SPEC check is wired. Read the screens by hand at phase end."
  artifacts:
    - path: src/renderer/mission/cas/teamDebrief.ts
      provides: "Team grade from shared records plus the viewer's own passes"
    - path: src/renderer/network/CoopCasGrade.integration.test.ts
      provides: "The same grade on two real clients, with losses and late passes"
  key_links:
    - from: src/renderer/mission/cas/AttackAssessor.ts
      to: src/server/CasMatch.ts
      via: "Each closed pass is sent as one compact record"
    - from: src/server/CasMatch.ts
      to: src/renderer/mission/cas/teamDebrief.ts
      via: "cas-result returns all records without names, and the number of lost jets"
    - from: src/renderer/mission/cas/teamDebrief.ts
      to: src/renderer/mission/cas/CasScore.ts
      via: "The same scoreSortie that solo uses, with the penalty argument"
---

<objective>
End a co-op CAS mission with one fair team grade and a private look at your own flying.

Purpose: the grade is what makes pilots fly the mission again. It must be the same for all and shame nobody.
Output: pass records collected by the server, one grade on every machine, and the CAS debrief after the match.

Needs Phase 12, in particular 12-14 to 12-16, through 13-14.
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
@.planning/phases/13-multiplayer-integration/13-14-SUMMARY.md
@.planning/phases/12-jtac-callouts-cas-debrief/12-CONTEXT.md

Files that Phase 12 creates and this plan changes: `src/renderer/mission/cas/AttackAssessor.ts` (12-06), `src/renderer/mission/cas/casDebrief.ts`, `src/renderer/ui/CasDebriefSection.ts` and its test (12-14), `src/renderer/mission/cas/CasScore.ts` and its test (12-15). It also reads `src/renderer/persistence/CasBest.ts` (12-16).
</context>

<tasks>

<task type="tracer" tdd="true">
  <name>1. Show both pilots the same grade for the mission they flew</name>
  <precondition>12-14-SUMMARY.md, 12-15-SUMMARY.md and 12-16-SUMMARY.md exist in .planning/phases/12-jtac-callouts-cas-debrief, and scoreSortie returns a grade for a solo sortie.</precondition>
  <files>src/shared/network/MultiplayerTypes.ts, src/shared/network/validation.ts, src/shared/network/validation.test.ts, src/server/CasMatch.ts, src/server/CasMatch.test.ts, src/server/GameServer.ts, src/server/GameServer.test.ts, src/renderer/network/MultiplayerClient.ts, src/renderer/network/MultiplayerClient.test.ts, src/renderer/network/CasSync.ts, src/renderer/network/CasSync.test.ts, src/renderer/network/CoopCasGrade.integration.test.ts, src/renderer/mission/cas/teamDebrief.ts, src/renderer/mission/cas/teamDebrief.test.ts, src/renderer/mission/cas/AttackAssessor.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - `src/renderer/mission/cas/casDebrief.ts` from 12-14: `PassRecord`, `CasDebrief`, `DeviationKind`
    - `src/renderer/mission/cas/CasScore.ts` from 12-15: `scoreSortie`, its arguments, weights, limits and rounding
    - `src/renderer/mission/cas/AttackAssessor.ts`: pass closing, `buildDebrief`, freezing
    - `src/server/CasMatch.ts`: outcome and task state
    - `src/renderer/FlightSession.ts`: `showMatchEnd`, `finishMission`, `weaponsSafe`
  </read_first>
  <reversibility rating="costly">The compact pass record becomes part of the version 3 messages. Its fields must be complete before the version is released.</reversibility>
  <behavior>
    - A flies two passes, one with a heading mistake. B flies one clean pass. Both games show the same overall score, part scores and letter, equal to scoreSortie over the three records with the solo par.
    - The last target dies while A's pass is still open. His record arrives within 2 seconds and is part of the grade.
    - B's connection stalls. After 2 seconds the server sends the result without his open pass, and both games show the same grade.
    - A third pilot who left the session 5 minutes earlier had flown a pass. It counts.
    - Records from an ended match, a record with an unknown mistake kind, more than 16 mistakes or 16 weapon entries, or the 65th record of a pilot are refused.
  </behavior>
  <action>First compare the landed records and scoring with this plan. If scoreSortie needs a field that the compact record below does not have, add the field here, because the messages may change only before release.
    Define a compact pass record with everything scoreSortie reads and nothing else: pass number, task index, start time in the match, weapons as weapon id, family, count, on-threat and exempt flags, wrong and friendly unit ids, and mistakes as kinds. Leave out report text and spoken flags. The assessor hands each closed pass to CasSync, which sends pass-record once. The server stores it with a running number, at most 64 for each pilot and 256 for a match, and keeps it when the pilot leaves.
    When the outcome is set, the match state goes to ENDED at once for all, with weapons safe. Each game closes its open pass, sends its records and then passes-done. The server sends cas-result when every flying pilot is done, or 2 seconds after the end by its own clock. It holds all records in the order of their running numbers without any pilot id, the outcome, the reason and the number of lost jets.
    teamDebrief.ts is a pure function of cas-result, the mission's par and the local assessor's frozen record. It calls scoreSortie once for the team and adds the viewer's own passes from local memory. If no result arrives within 5 seconds after the end, show the debrief without a grade and say that the team grade did not arrive.</action>
  <acceptance_criteria>
    - Passing title "both pilots get the same grade from the same records"
    - Passing title "a pass that was open at the end still counts"
    - Passing title "a stalled pilot delays the result by two seconds at most"
    - Passing title "the result names no pilot"
    - Passing title "refuses malformed, late and excess pass records"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CoopCasGrade teamDebrief CasMatch CasSync CasScore GameServer validation MultiplayerClient --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CoopCasGrade.integration.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>The mission ends with one grade that everyone earned together.</done>
</task>

<task type="auto" tdd="true">
  <name>2. Count lost jets in the team's grade</name>
  <files>src/server/CasMatch.ts, src/server/CasMatch.test.ts, src/server/GameServer.ts, src/server/GameServer.test.ts, src/renderer/mission/cas/CasScore.ts, src/renderer/mission/cas/CasScore.test.ts, src/renderer/mission/cas/teamDebrief.ts, src/renderer/mission/cas/teamDebrief.test.ts, src/renderer/network/CoopCasGrade.integration.test.ts</files>
  <read_first>
    - `src/renderer/mission/cas/CasScore.ts` from 12-15: the overall rounding and the letter rules
    - `src/server/GameServer.ts`: the `death` block and `DEATH_DEBOUNCE_MS`
    - `src/renderer/FlightSession.ts`: `beginRespawn` and what counts as a loss
  </read_first>
  <reversibility rating="reversible">One optional argument with the default 0, and one counter.</reversibility>
  <behavior>
    - Overall 90 with no loss is an A, and with one loss 85 and a B. 80 with one loss is 75 and a C. 12 with three losses is 0 and an F.
    - Overall 92 with one mistake in the records stays below an A, with or without losses.
    - A pilot loses two jets, leaves the session, and a new one joins. The count stays 2.
    - Two death reports from one pilot within the server's debounce time count once.
    - A pilot who ejects from an undamaged jet loses a jet. A pilot who returns to the lobby in a flying jet does not.
    - Every solo score from 12-15 is the same as before.
  </behavior>
  <action>Implement D-10. Count jetsLost in CasMatch from accepted death reports while the match is LIVE, as a number of the match and not as a sum over the players present. Add an optional overallPenalty argument with the default 0 to scoreSortie and subtract it from the rounded overall score before the letter is chosen, held between 0 and 100. Then the part scores, the A rule about mistakes, the friendly damage cap and the F for a failure stay in one place. Export LOST_JET_PENALTY 5 from teamDebrief.ts. Show the number of lost jets and the points they cost next to the team grade. Use parUnits of the mission unchanged for a team.</action>
  <acceptance_criteria>
    - Passing title "each lost jet takes five points from the team"
    - Passing title "the penalty can lower the letter and never goes below zero"
    - Passing title "losses of a pilot who left still count"
    - Passing title "a solo score is unchanged without a penalty"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CasScore teamDebrief CasMatch CoopCasGrade GameServer --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CasScore.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>Coming back is free, but losing a jet still matters.</done>
</task>

<task type="auto" tdd="true">
  <name>3. Open the team debrief and then return to the lobby</name>
  <files>src/renderer/mission/cas/casDebrief.ts, src/renderer/mission/cas/teamDebrief.ts, src/renderer/mission/cas/teamDebrief.test.ts, src/renderer/ui/CasDebriefSection.ts, src/renderer/ui/CasDebriefSection.test.ts, src/renderer/types/mission.ts, src/renderer/App.ts, src/renderer/FlightSession.ts, src/renderer/FlightSession.test.ts</files>
  <read_first>
    - `src/renderer/App.ts`: `enterDebrief`, the `fromMatchEnd` shortcut to the lobby, `recordResult`, and the CAS best from 12-16
    - `src/renderer/ui/CasDebriefSection.ts` from 12-14 and 12-15: `casDebriefRows`, `casSummaryLines`, `passTitle`, `DEVIATION_LABELS`
    - `src/renderer/ui/DebriefScreen.ts`: the CAS block, VIEW and the replay
    - `src/renderer/FlightSession.ts`: `leaveToLobby`, `finishMission`, `scheduleMissionEnd`
    - `src/renderer/persistence/CasBest.ts` from 12-16
  </read_first>
  <reversibility rating="reversible">A screen path for one kind of match.</reversibility>
  <behavior>
    - After a CAS match the debrief opens with "TEAM GRADE B", the team part scores, lost jets, targets destroyed by the team and by the viewer, and then the viewer's own passes with mistakes, reports and VIEW.
    - B's debrief has no word about A's passes. Its text does not change when A's mistakes do, apart from the team scores.
    - A pilot without a pass reads that he made no pass.
    - The button returns to the lobby with the connection intact, and the host can start the next match while others still read.
    - The logbook gets the sortie. The personal best of the mission does not change.
    - Ground War, Dogfight and the other scenarios still show the match-end board and go straight to the lobby.
    - When the next match starts while a pilot reads his debrief, he can finish reading and then join it.
  </behavior>
  <action>Implement D-12. Extend CasDebrief with an optional team part: grade, part scores, lost jets, penalty, outcome reason and team target counts. casSummaryLines writes the team lines first when it is present, and marks the part scores as team scores. Build the rows below only from the viewer's own records. In a CAS session skip the match-end board, wait for the result from task 1, then finish the mission with outcome success or failure and open the debrief before the lobby. Keep the socket open through the existing preserveMultiplayer path. Skip the personal best for every session, and never compare a co-op grade with a stored one. Use textContent for every line, callsigns included. Remaining and destroyed totals come from the server's state, the viewer's kills from his confirmed kills.</action>
  <acceptance_criteria>
    - Passing title "the co-op debrief shows the team grade and only the viewer's own passes"
    - Passing title "another pilot's mistakes never appear in the debrief text"
    - Passing title "a pilot without a pass gets a clear line"
    - Passing title "co-op results are never saved as a personal best"
    - Passing title "other match types keep their end-of-match board"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CasDebriefSection teamDebrief FlightSession.test CasBest CoopCasGrade --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CasDebriefSection.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>Pilots read their grade together, look at their own passes alone, and fly again.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|---|---|
| Pilot → server pass records | Each game reports its own weapons and mistakes. |
| Server → every debrief | The collected records reach all players. |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|---|---|---|---|---|---|
| T-13-42 | Information disclosure | cas-result | medium | mitigate | No pilot id, callsign or time of day in the records, only the viewer's own records are shown, and a render test compares texts. |
| T-13-43 | Tampering | pass-record | low | mitigate | Closed lists of weapons and mistake kinds, fixed limits, LIVE or flush window only. A pilot who hides his own mistakes is accepted among friends. |
| T-13-44 | Denial of service | Waiting for records at the end | low | mitigate | 2 seconds on the server and 5 on the client, then the result is shown with what is there. |
| T-13-SC | Tampering | Toolchain | high | mitigate | No package-manager installs. Any new [ASSUMED] or [SUS] package needs a legitimacy review and a blocking human check first. |
</threat_model>

<verification>
Run `npm run test -- Cas Coop teamDebrief FlightSession Debrief`, `npx vitest run src/server src/shared`, `npm run typecheck` and `npm run build:server`. The solo scoring suites from Phase 12 pass unchanged.
</verification>

<success_criteria>
Every pilot sees the same team grade, his own passes only, and the way back to the lobby for another try.
</success_criteria>

## Artifacts this phase produces

- `src/renderer/mission/cas/teamDebrief.ts` (new file): `buildTeamDebrief`, `LOST_JET_PENALTY`
- `src/renderer/mission/cas/teamDebrief.test.ts`, `src/renderer/network/CoopCasGrade.integration.test.ts` (new files)
- `src/shared/network/MultiplayerTypes.ts`: messages `pass-record`, `passes-done` and `cas-result`, type `NetPassRecord`
- `src/renderer/mission/cas/CasScore.ts`: optional `overallPenalty` argument of `scoreSortie`
- `src/renderer/mission/cas/casDebrief.ts`: optional team part of `CasDebrief`

<output>
Create `.planning/phases/13-multiplayer-integration/13-15-SUMMARY.md` when done.
</output>
