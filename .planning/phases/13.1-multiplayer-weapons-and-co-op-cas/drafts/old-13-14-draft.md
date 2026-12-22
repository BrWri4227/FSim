---
phase: 13-multiplayer-integration
plan: "14"
type: execute
wave: 13
depends_on: ["13-13"]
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
  - src/renderer/network/BattlefieldSync.ts
  - src/renderer/network/BattlefieldSync.test.ts
  - src/renderer/network/CoopCasRadio.integration.test.ts
  - src/renderer/mission/cas/AttackAssessor.ts
  - src/renderer/mission/cas/AttackAssessor.test.ts
  - src/renderer/mission/cas/CasBda.ts
  - src/renderer/mission/cas/CasBda.test.ts
  - src/renderer/mission/cas/JtacCalls.ts
  - src/renderer/mission/cas/JtacCalls.test.ts
  - src/renderer/mission/cas/CasSortie.test.ts
  - src/renderer/FlightSession.ts
autonomous: true
requirements: [MP-09]
estimate:
  tokens: 48000
  raw_tokens: 48000
  tasks: 3
  confidence: low
must_haves:
  truths:
    - "D-07: each pilot's pass gets one damage report. The whole team hears and reads it, it starts in text with that pilot's callsign, and it gives what the team still has to destroy."
    - "D-07: the solo pass rules hold for each pilot by himself. A pass ends 5 quiet seconds after his own last impact, whatever the other pilots are doing."
    - "D-06: a call about a mistake, such as a wrong target, heading, altitude or weapon, or an abort, is heard and shown only by the pilot who made it. No message about it leaves his game."
    - "D-06: the brief, the marks, check-fire and the damage reports reach every pilot in the mission."
    - "A pilot gets credit in his report only for what his own weapons destroyed, even when two pilots hit the same group."
    - "Ordering: check-fire comes before everything else. A pilot's own calls come before reports about his teammates, and teammates' reports are spoken in the order the server sent them."
    - "Empty: a pass that hit nothing gets 'No effect' and what remains. A pilot who dropped nothing gets no report."
    - "Each pilot's mistakes are judged by the difficulty setting in his own game."
  prohibitions:
    - statement: "MP-09 must not show, play or send one pilot's mistake to another pilot."
      status: resolved
      verification: judgment
      reason: "Flagged-unverified. A traffic test covers it, but no SPEC check is wired. Listen for it by hand at phase end."
  artifacts:
    - path: src/renderer/network/CoopCasRadio.integration.test.ts
      provides: "Who hears what, with two real clients and recorded radio calls"
    - path: src/renderer/network/CasSync.ts
      provides: "Team calls in and out"
  key_links:
    - from: src/renderer/mission/cas/AttackAssessor.ts
      to: src/renderer/network/CasSync.ts
      via: "onPassClosed hands the finished report to the team"
    - from: src/renderer/network/BattlefieldSync.ts
      to: src/renderer/mission/cas/AttackAssessor.ts
      via: "A confirmed loss carries the local release that caused it"
    - from: src/server/GameServer.ts
      to: src/renderer/network/CasSync.ts
      via: "cas-call is stamped with the sender and the team's remaining targets"
---

<objective>
Give every pilot his own JTAC judgement and the whole team the calls that concern everyone.

Purpose: Phase 12 assesses one solo pilot and stays off in a session. In a team the controller must report each pass to all and keep corrections private.
Output: the assessor in co-op CAS, team damage reports and check-fire, and silence about other pilots' mistakes.

Needs Phase 12, in particular 12-04 to 12-13, and Phase 11 through 13-13.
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
@.planning/phases/13-multiplayer-integration/13-13-SUMMARY.md
@.planning/phases/12-jtac-callouts-cas-debrief/12-CONTEXT.md

Files that earlier phases create and this plan changes: `src/renderer/mission/cas/CasBda.ts` and its test (11-05), `src/renderer/mission/cas/AttackAssessor.ts`, `src/renderer/mission/cas/JtacCalls.ts` and their tests (12-04 to 12-13), `src/renderer/mission/cas/CasSortie.test.ts` (12-17).
</context>

<tasks>

<task type="tracer" tdd="true">
  <name>1. Report one pilot's pass to the whole team</name>
  <precondition>12-01-SUMMARY.md to 12-17-SUMMARY.md exist in .planning/phases/12-jtac-callouts-cas-debrief, and a solo CAS sortie produces pass records and a grade.</precondition>
  <files>src/shared/network/MultiplayerTypes.ts, src/shared/network/validation.ts, src/shared/network/validation.test.ts, src/server/CasMatch.ts, src/server/CasMatch.test.ts, src/server/GameServer.ts, src/server/GameServer.test.ts, src/renderer/network/MultiplayerClient.ts, src/renderer/network/MultiplayerClient.test.ts, src/renderer/network/CasSync.ts, src/renderer/network/CasSync.test.ts, src/renderer/network/BattlefieldSync.ts, src/renderer/network/BattlefieldSync.test.ts, src/renderer/network/CoopCasRadio.integration.test.ts, src/renderer/mission/cas/AttackAssessor.ts, src/renderer/mission/cas/AttackAssessor.test.ts, src/renderer/mission/cas/CasBda.ts, src/renderer/mission/cas/CasBda.test.ts, src/renderer/mission/cas/CasSortie.test.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - The landed Phase 12 code and summaries: `AttackAssessor` (tick, onPassClosed, correctionFor), releaseId on combat events, the pass id, and where the session decides that the assessor is solo only
    - `src/renderer/mission/cas/CasBda.ts` from 11-05: the quiet time, report text, clips and the final report
    - `src/renderer/mission/cas/CasSortie.test.ts` from 12-17: the check that no assessor runs in multiplayer
    - `src/renderer/network/BattlefieldSync.ts`: how a confirmed loss becomes a DESTROYED event
    - `src/server/CasMatch.ts`: `remaining`
    - `src/renderer/ui/pilotText.ts`: how callsigns are made safe for display
  </read_first>
  <reversibility rating="reversible">The assessor starts in one more kind of session, and one message is added.</reversibility>
  <behavior>
    - A, callsign Hog 1, destroys one of three tanks and stops firing. After 5 seconds both games show "Hog 1: One tank destroyed, two tanks remaining." and speak the same clips once.
    - B destroys a second tank while A's 5 seconds run. A's report gives one destroyed and the team's one remaining, and B's own report follows with one destroyed and one remaining.
    - A and B hit the same tank and the server credits A. Only A's report names it.
    - A pass without effect says "No effect" and what remains, with the correction from his own impacts.
    - The server's confirmation comes 300 ms after the impact. The kill still belongs to the right pass and release.
    - A message with free text, an unknown unit type, a count above the number of targets, or more than one report per second is refused.
  </behavior>
  <action>First compare the landed Phase 12 code with this plan and use the landed names. If pass records, the report text or the call policy is missing, stop and report the Phase 12 plan by number.
    Start the assessor and the damage reports for the local pilot in sessions whose scenario kind is CAS, and turn the test from 12-17 around: active in co-op CAS, off in every other session. Feed them only with the local pilot's events. RemoteOrdnance emits none, so other pilots' weapons cannot reach them.
    A loss is confirmed by the server after the impact. BattlefieldSync keeps, for each unit, the last local release that hurt it, for 10 seconds, and puts that release id on the DESTROYED event when the server names the local pilot as killer. When another pilot is the killer the event has his id and no release id, and the assessor counts nothing.
    On pass close send cas-call with kind BDA: destroyed counts by unit type, the reference kind (SMOKE, HITS or none), an eight-way direction and a rounded distance. No text is sent. The server checks that the sender flies in a LIVE CAS match, stamps his id and the remaining counts of the current task from CasMatch, and sends it to everyone, the sender included. Every game builds text and clips from the fields with the solo functions, and puts the callsign and a colon in front of the text only. The sender waits for the echo and does not speak on his own, so all hear the same numbers. If no echo arrives in 2 seconds, his game reports with its own numbers.</action>
  <acceptance_criteria>
    - Passing title "the team hears one report with the pilot's callsign and what remains"
    - Passing title "two pilots at work get one report each with their own kills"
    - Passing title "a late confirmation still counts for the right pass"
    - Passing title "a report can carry no text and no impossible count"
    - Passing title "the assessor runs in co-op CAS and in no other session"
    - The summary lists the Phase 12 names that were found and any difference from this plan
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CoopCasRadio CasSync BattlefieldSync CasBda AttackAssessor CasSortie CasMatch GameServer validation MultiplayerClient --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CoopCasRadio.integration.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>The team knows after every pass who destroyed what and what is left.</done>
</task>

<task type="auto" tdd="true">
  <name>2. Keep corrections private and warn everyone when friendlies are hit</name>
  <files>src/shared/network/MultiplayerTypes.ts, src/shared/network/validation.ts, src/shared/network/validation.test.ts, src/server/GameServer.ts, src/server/GameServer.test.ts, src/renderer/network/CasSync.ts, src/renderer/network/CasSync.test.ts, src/renderer/network/CoopCasRadio.integration.test.ts, src/renderer/mission/cas/JtacCalls.ts, src/renderer/mission/cas/JtacCalls.test.ts, src/renderer/mission/cas/AttackAssessor.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - `src/renderer/mission/cas/JtacCalls.ts` from 12-05 and 12-08: ranks routine, urgent, abort and checkfire, and the full list of reachable calls
    - `src/renderer/mission/cas/AttackAssessor.ts`: every place that raises a mistake, a warning or check-fire
    - `src/renderer/FlightSession.ts`: `transmit`, `presentRadio`, captions, and what the replay marks record
    - The difficulty setting that 12-06 reads for its margins
  </read_first>
  <reversibility rating="reversible">Routing of calls.</reversibility>
  <behavior>
    - A releases outside the heading limits, picks the wrong weapon, tracks a wrong target and is told to abort. He hears each call. B hears and sees nothing, and none of A's outgoing messages differs in form from those of a clean pass.
    - A's bomb damages a friendly vehicle. Both pilots hear check-fire at once, over any other call, with the direction of the friendlies.
    - Two check-fire calls within 3 seconds are spoken once.
    - A flies on Ace and B on Rookie. The same run is a mistake for A and allowed for B.
    - In the feed, the captions, the kneeboard and the replay of B there is no trace of A's mistake.
  </behavior>
  <action>Implement D-06 by making privacy the default: CasSync sends only the kinds BDA and CHECK_FIRE, and the list is a closed union in the shared types. Split the call policy's output into private calls, which go to the local radio, and team calls, which go to CasSync. Classify every entry of the reachable call list in one table, with a test that fails when a new call has no class. CHECK_FIRE carries only the id of the damaged friendly vehicle. The server accepts it from a pilot whose hit damaged that vehicle in the ledger within the last 5 seconds, and at most once in 3 seconds for the whole match. Each game computes the direction from its own mission data. Check-fire takes the highest rank on every machine. Leave the difficulty margins local and say so in the summary. Record sent messages in the test for a clean and a faulty pass and compare their types and fields.</action>
  <acceptance_criteria>
    - Passing title "a mistake is heard only by the pilot who made it"
    - Passing title "no message reveals a mistake"
    - Passing title "check-fire reaches the whole team before any other call"
    - Passing title "every JTAC call is either private or for the team"
    - Passing title "each pilot is judged by his own difficulty"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CoopCasRadio CasSync JtacCalls AttackAssessor GameServer validation --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for JtacCalls.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>A pilot can make a mistake without an audience, and nobody misses a check-fire.</done>
</task>

<task type="auto" tdd="true">
  <name>3. Keep the radio clear with several pilots at work</name>
  <files>src/renderer/network/CasSync.ts, src/renderer/network/CasSync.test.ts, src/renderer/network/CoopCasRadio.integration.test.ts, src/renderer/mission/cas/CasBda.ts, src/renderer/mission/cas/CasBda.test.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - `src/renderer/audio/RadioVoice.ts` as changed by 12-08: queue, ranks, expiry and interruption
    - `src/renderer/mission/cas/BriefSequencer.ts`: how the brief is interrupted and resumed
    - `src/renderer/mission/cas/CasRetask.ts` from 11-08: the wait for the report before the second brief
  </read_first>
  <reversibility rating="reversible">Queue rules for teammates' reports.</reversibility>
  <behavior>
    - Four pilots finish a pass within 2 seconds. Each pilot hears his own report first and then at most two of the others. A teammate's report that waited more than 20 seconds is shown as text and not spoken.
    - A teammate's report does not interrupt the brief, a private correction or the pilot's own report.
    - The remaining count that is spoken never goes up from one report to the next.
    - The report that announces the end of a task is always spoken, and the second brief follows it on every machine.
    - A pilot who waits for his respawn reads the reports, and the ones that are too old are not played when he returns.
  </behavior>
  <action>Give teammates' reports the routine rank, a lifetime of 20 seconds and a queue limit of two. When the queue is full, drop the oldest one that does not end a task. When a newer report has arrived before an older one is spoken, take the remaining counts of the newer one for both. Show every report as text at once, whatever happens to its voice. Mark the report that completes a task and exempt it from dropping and expiry. In the session CasRetask waits for that report or for the 10 seconds set in 13-12, whichever comes first. Keep the constants together at the top of CasSync.ts.</action>
  <acceptance_criteria>
    - Passing title "a pilot hears his own report before his teammates'"
    - Passing title "an old teammate report is shown but not spoken"
    - Passing title "the spoken remaining count never rises"
    - Passing title "the report that ends a task is never dropped"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CasSync CoopCasRadio CasBda CasRetask RadioVoice BriefSequencer --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CasSync.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>With a full flight on station the controller is still easy to follow.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|---|---|
| Pilot → server → team radio | One pilot's game can make the JTAC speak in every other game. |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|---|---|---|---|---|---|
| T-13-38 | Information disclosure | Mistakes of other pilots | medium | mitigate | A closed list of two team calls, a class for every reachable call, and a test on real outgoing traffic. |
| T-13-39 | Tampering | cas-call content | medium | mitigate | Structured fields only, known unit types, counts limited by the ledger, remaining counts and sender stamped by the server. |
| T-13-40 | Spoofing | Callsign markup in reports | medium | mitigate | The callsign comes from the server's cleaned profile and is written with textContent or canvas text. |
| T-13-41 | Denial of service | Check-fire and report flood | low | mitigate | One report per second and pilot, one check-fire in 3 seconds, and a queue limit in every client. |
| T-13-SC | Tampering | Toolchain | high | mitigate | No package-manager installs. Any new [ASSUMED] or [SUS] package needs a legitimacy review and a blocking human check first. |
</threat_model>

<verification>
Run `npm run test -- CoopCas Cas Jtac AttackAssessor RadioVoice FlightSession`, `npx vitest run src/server src/shared`, `npm run typecheck` and `npm run build:server`. The solo suites of Phase 12 pass unchanged, apart from the test that kept the assessor out of sessions.
</verification>

<success_criteria>
Every pilot is judged by himself and in private, and the team hears one clear picture of the target area.
</success_criteria>

## Artifacts this phase produces

- `src/shared/network/MultiplayerTypes.ts`: message `cas-call` with the kinds `BDA` and `CHECK_FIRE`
- `src/shared/network/validation.ts`: `isValidCasCall`
- `src/renderer/network/CasSync.ts`: team call queue and its constants
- `src/renderer/mission/cas/JtacCalls.ts`: a private or team class for every call
- `src/renderer/network/CoopCasRadio.integration.test.ts` (new file)

<output>
Create `.planning/phases/13-multiplayer-integration/13-14-SUMMARY.md` when done, with the Phase 12 reconciliation notes.
</output>
