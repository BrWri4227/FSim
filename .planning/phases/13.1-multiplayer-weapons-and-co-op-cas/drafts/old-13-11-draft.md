---
phase: 13-multiplayer-integration
plan: "11"
type: execute
wave: 10
depends_on: ["13-10"]
files_modified:
  - src/shared/combat/groundRules.ts
  - src/shared/combat/groundRules.test.ts
  - src/shared/network/MultiplayerTypes.ts
  - src/shared/network/validation.ts
  - src/shared/network/validation.test.ts
  - src/server/GroundLedger.ts
  - src/server/GroundLedger.test.ts
  - src/server/CasMatch.ts
  - src/server/CasMatch.test.ts
  - src/server/GameServer.ts
  - src/server/GameServer.test.ts
  - src/renderer/network/MultiplayerClient.ts
  - src/renderer/network/BattlefieldSync.ts
  - src/renderer/network/BattlefieldSync.test.ts
  - src/renderer/network/CoopCas.integration.test.ts
  - src/renderer/mission/groundPlacement.ts
  - src/renderer/mission/groundPlacement.test.ts
  - src/renderer/mission/scenarios.ts
  - src/renderer/mission/cas/CasCatalog.ts
  - src/renderer/mission/cas/CasCatalog.test.ts
  - src/renderer/mission/a10cScenarios.test.ts
  - src/renderer/mission/multiplayerSpawn.ts
  - src/renderer/mission/multiplayerSpawn.test.ts
  - src/renderer/ui/MultiplayerLobbyScreen.ts
  - src/renderer/FlightSession.ts
  - src/renderer/FlightSession.test.ts
autonomous: true
requirements: [MP-09]
estimate:
  tokens: 52000
  raw_tokens: 52000
  tasks: 3
  confidence: low
must_haves:
  truths:
    - "MP-09: the lobby offers the three CAS missions as co-op missions, and every pilot in the session flies the same one on the same side."
    - "D-05: the team has one 9-line and one set of targets. Any pilot may attack any target, the JTAC gives nobody a target of his own, and a target destroyed by one pilot is done for all."
    - "D-09: the server decides the result and ends the match for everyone at the same moment. Destroying every briefed target is a success. Destroying a friendly vehicle is a failure. Reaching the lobby's time limit is a failure."
    - "D-09 ordering: when one weapon destroys the last target and a friendly vehicle together, the result is a failure."
    - "Air defences and neutral vehicles are not briefed targets. Destroying them neither completes nor fails the mission."
    - "In the mission with a second task, the next targets appear for everyone when the first set is destroyed, and they cannot be hurt before that."
    - "D-13: when another player takes over the battlefield in the middle of a CAS mission, the targets left, the current task and the friendly vehicles stay as they were."
    - "Pilots cannot damage each other's jets in a CAS mission, whatever side they chose in the lobby."
    - "Solo CAS missions keep their targets, rules and results."
  prohibitions:
    - statement: "MP-09 must not end a CAS mission as a success on one machine and as a failure on another."
      status: resolved
      verification: judgment
      reason: "Flagged-unverified. Integration tests cover it, but no SPEC check is wired. Review by hand at phase end."
  artifacts:
    - path: src/server/CasMatch.ts
      provides: "Task progress and mission result on the server"
    - path: src/renderer/network/CoopCas.integration.test.ts
      provides: "Success, friendly loss, time limit and second task with two real clients"
  key_links:
    - from: src/server/GroundLedger.ts
      to: src/server/CasMatch.ts
      via: "Destroyed units are judged by role and task"
    - from: src/server/CasMatch.ts
      to: src/server/GameServer.ts
      via: "The outcome ends the match through endMatch"
    - from: src/renderer/network/BattlefieldSync.ts
      to: src/renderer/mission/groundPlacement.ts
      via: "The current task index decides which units are in the world"
---

<objective>
Fly the three CAS missions as a team, with one result for everybody.

Purpose: this is the first complete co-op CAS sortie, from the lobby to a shared success or failure.
Output: the missions in the lobby, one target set held by the server, and all three ways the mission can end.

Needs Phase 10 through 13-10 and all of Phase 11, whose missions, tasks and rules it shares. It needs nothing from Phase 12.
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
@.planning/phases/13-multiplayer-integration/13-10-SUMMARY.md
@.planning/phases/11-cas-missions/11-CONTEXT.md

Files that Phase 11 creates and this plan reads or changes: `src/renderer/mission/cas/CasCatalog.ts` and its test (11-01), `src/renderer/ui/CasBriefingScreen.ts` (11-03), `src/renderer/mission/cas/CasOutcome.test.ts` (11-05), `src/renderer/mission/cas/CasRetask.ts` (11-08).
</context>

<tasks>

<task type="tracer" tdd="true">
  <name>1. Clear the briefed targets together and win for the whole team</name>
  <precondition>11-01-SUMMARY.md to 11-08-SUMMARY.md exist in .planning/phases/11-cas-missions, and the catalog in src/renderer/mission/cas/CasCatalog.ts lists all three missions.</precondition>
  <files>src/shared/combat/groundRules.ts, src/shared/combat/groundRules.test.ts, src/shared/network/MultiplayerTypes.ts, src/shared/network/validation.ts, src/shared/network/validation.test.ts, src/server/GroundLedger.ts, src/server/CasMatch.ts, src/server/CasMatch.test.ts, src/server/GameServer.ts, src/server/GameServer.test.ts, src/renderer/network/MultiplayerClient.ts, src/renderer/network/BattlefieldSync.ts, src/renderer/network/BattlefieldSync.test.ts, src/renderer/network/CoopCas.integration.test.ts, src/renderer/mission/groundPlacement.ts, src/renderer/mission/groundPlacement.test.ts, src/renderer/mission/scenarios.ts, src/renderer/mission/cas/CasCatalog.ts, src/renderer/mission/cas/CasCatalog.test.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - The landed Phase 11 code and summaries: mission ids, phases, the destroy_target_set objective, unit roles, task centre, the re-task trigger, the friendly-loss rule
    - `src/renderer/mission/groundPlacement.ts` and `src/server/GroundLedger.ts` from 13-04 and 13-05
    - `src/renderer/FlightSession.ts`: `sessionOwnsEnd`, `updateMissionEnd`, `beginPhase`, `showMatchEnd`
    - `src/renderer/mission/MissionTracker.ts`: how required targets are counted
    - `src/server/GameServer.ts`: `endMatch`, `startMatch`, manifest handling
    - `src/renderer/mission/scenarios.ts`: `MULTIPLAYER_SCENARIOS`
  </read_first>
  <reversibility rating="costly">The server learns mission roles and tasks. D-13 and the team debrief build on this state.</reversibility>
  <behavior>
    - Two pilots fly the first mission. One destroys two targets, the other the last one. Both games end the match as a success in the same moment, with the same remaining count before it.
    - A destroyed air defence unit or neutral truck changes no count.
    - In the mission with two tasks, the second set is not in the world and a report against it is refused until the first set is done. Then it appears on both machines at the same positions, and destroying it ends the mission.
    - A new simulator takes over between the two tasks. The task index and the remaining targets stay.
    - The local mission tracker of either pilot cannot end the match on its own.
  </behavior>
  <action>First compare the landed Phase 11 code with the names in this plan and use the landed ones. If a mission, the role data or the re-task is missing, stop and report the Phase 11 plan by number. Do not invent a substitute mission.
    Implement D-05 and the success half of D-09. Add role and task index to each placement and manifest unit, with the roles TARGET, THREAT, FRIENDLY and NEUTRAL. groundPlacements returns the units of all tasks from the fixed mission start, with the ids that solo uses. scenarioRules gets kind CAS for the three mission ids, with a test that every mission in CasCatalog has CAS rules and the other way round.
    CasMatch.ts is a plain class: load(units), onDestroyed(unit), taskIndex, remaining(taskIndex) by unit type, and outcome. A task is complete when all its TARGET units are destroyed. Refuse a manifest with a task that has no target. After the last task the outcome is success. Add an optional cas object to MatchState with taskIndex and outcome, broadcast it with every change, include it in the welcome message, and call endMatch without a winning side.
    BattlefieldSync spawns the units of tasks up to the current index and keeps later ones out of the world. The ledger refuses hits on units of a later task. In a session the mission tracker reads required targets from confirmed state and reports progress only. Change the three missions from solo-only to co-op, keep them in the solo list, and update the Phase 11 test that says they have no lobby entry.</action>
  <acceptance_criteria>
    - Passing title "two pilots finish one target set and both games end in success"
    - Passing title "threats and neutral vehicles do not count"
    - Passing title "the second task appears for everyone when the first is done"
    - Passing title "task progress survives a handover"
    - Passing title "every CAS mission has server rules"
    - The summary lists the Phase 11 names that were found and any difference from this plan
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CoopCas CasMatch GroundLedger groundRules groundPlacement BattlefieldSync CasCatalog GameServer validation --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CoopCas.integration.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>A team can fly a CAS mission from start to a shared success.</done>
</task>

<task type="auto" tdd="true">
  <name>2. Fail together when a friendly vehicle is lost or time runs out</name>
  <files>src/shared/combat/groundRules.ts, src/server/CasMatch.ts, src/server/CasMatch.test.ts, src/server/GameServer.ts, src/server/GameServer.test.ts, src/server/GroundLedger.ts, src/server/GroundLedger.test.ts, src/renderer/network/CoopCas.integration.test.ts, src/renderer/mission/multiplayerSpawn.ts, src/renderer/mission/multiplayerSpawn.test.ts, src/renderer/FlightSession.ts, src/renderer/FlightSession.test.ts</files>
  <read_first>
    - `src/server/GameServer.ts`: `sameSide`, `isFFA`, the time limit timer, `leadingTeam`, the `death` block
    - `src/renderer/mission/MissionTracker.ts`: the friendly-loss branch from 11-06
    - `src/renderer/entities/EntityManager.ts`: `setLocalTeam`, `teamOf`, and how teammates are protected from local hits
    - `src/renderer/FlightSession.ts`: `updateMissionEnd`, the lose conditions
  </read_first>
  <reversibility rating="reversible">Rules in one server class.</reversibility>
  <behavior>
    - A pilot destroys a friendly vehicle. The match ends as a failure for both pilots at once. A friendly vehicle that is only damaged changes nothing here.
    - One cluster bomb destroys the last target and a friendly vehicle in one report. The result is failure, in either order of the entries.
    - The time limit passes with targets left: failure. The limit passes after a success: the success stands. A limit of 0 means no limit.
    - Two pilots who chose different sides in the lobby fly as one team. Their guns and missiles do not hurt each other, and enemy air defences fire at both.
    - A pilot is shot down: the mission goes on, and nobody scores.
  </behavior>
  <action>Complete D-09. Judge all destroyed units of one combat batch together, with a lost friendly before a completed task, and let the first outcome of a match stand. On the server the time limit timer sets outcome failure for a CAS match instead of comparing team scores. Add sideOf(peer) to the server, which returns BLUE for every pilot in a scenario of kind CAS and the profile's side otherwise, and use it in sameSide, in ground hit checks and for air defence targets. Do the same on the client when the local team is set each tick. In CAS, hits on friendly and neutral units are accepted, because D-09 depends on them. Air kills, ground points and the score limit do not end a CAS match, and the lobby's score limit is ignored for it. A pilot's death never ends it. Send the reason with the outcome: targets, friendly or time.</action>
  <acceptance_criteria>
    - Passing title "losing a friendly vehicle fails the mission for everyone"
    - Passing title "a bomb that destroys the last target and a friendly is a failure"
    - Passing title "running out of time is a failure and never undoes a success"
    - Passing title "all pilots fly on one side in a CAS mission"
    - Passing title "a shot-down pilot does not end the mission"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CoopCas CasMatch GroundLedger GameServer multiplayerSpawn FlightSession.test --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CasMatch.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>Every pilot gets the same verdict for the same reason.</done>
</task>

<task type="auto" tdd="true">
  <name>3. Pick a CAS mission in the lobby and know what the team is flying</name>
  <files>src/renderer/ui/MultiplayerLobbyScreen.ts, src/shared/combat/groundRules.ts, src/shared/combat/groundRules.test.ts, src/server/GameServer.test.ts, src/renderer/mission/scenarios.ts, src/renderer/mission/a10cScenarios.test.ts, src/renderer/mission/cas/CasCatalog.test.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - `src/renderer/ui/MultiplayerLobbyScreen.ts`: scenario cards, `coopTeam`, the launch panel, the co-op note
    - `src/renderer/ui/CasBriefingScreen.ts` from 11-03: the situation, threat and map content
    - `src/renderer/data/hardpoints/presets.ts`: the A-10C presets from 10-06 and which one each mission recommends
    - `src/renderer/mission/a10cScenarios.test.ts`: the aircraft lists per scenario
  </read_first>
  <reversibility rating="reversible">Lobby display and defaults.</reversibility>
  <behavior>
    - The lobby lists the three missions as co-op, with name, short situation and threats taken from the mission data.
    - Choosing one sets a time limit of 45 minutes, hides the score limit and disables free-for-all. Side choice is replaced by a note that everyone flies on one side.
    - The A-10C is recommended for these missions, and any other jet can still be chosen. A pilot who has the A-10C and no choice of his own yet gets the mission's preset.
    - The developer test scenario for the brief is still not offered.
  </behavior>
  <action>Read titles, threats and the recommended preset from the mission catalog, so the lobby keeps no copies. Set the default time limit in scenarioRules to 45 minutes. For CAS show all pilots in one list and launch with team BLUE, whatever side the host has, instead of the host's side that other co-op scenarios use. Change the co-op note for these missions, since no AI waves arrive in them. Use textContent for every new line. Keep the other co-op scenarios as they are.</action>
  <acceptance_criteria>
    - Passing title "the lobby offers the three CAS missions as co-op"
    - Passing title "a CAS mission has a 45 minute limit and no score limit"
    - Passing title "the brief test scenario stays out of the lobby"
    - The diff of `src/renderer/ui/MultiplayerLobbyScreen.ts` adds no mission name, threat text or preset id as a literal
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- a10cScenarios CasCatalog groundRules GameServer CoopCas --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for a10cScenarios.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>A group of friends can choose a CAS mission and take off together.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|---|---|
| Simulating player → server mission data | Roles and tasks in the manifest decide who wins. |
| Pilot → server mission result | A reported hit can end the mission for everyone. |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|---|---|---|---|---|---|
| T-13-30 | Tampering | Roles and tasks in ground-manifest | high | mitigate | Accepted once from the simulator, known roles only, at least one target per task, at most 8 tasks. Later rewrites are refused. |
| T-13-31 | Tampering | Mission outcome | high | mitigate | Only the server sets it, from its own ledger. No client message carries an outcome. The first outcome stands. |
| T-13-32 | Tampering | Deliberate friendly fire on vehicles | low | accept | The rules require these hits to count, the session is friends-only, and the match can be restarted at once. |
| T-13-SC | Tampering | Toolchain | high | mitigate | No package-manager installs. Any new [ASSUMED] or [SUS] package needs a legitimacy review and a blocking human check first. |
</threat_model>

<verification>
Run `npx vitest run src/server src/renderer/network src/shared src/renderer/mission`, `npm run typecheck` and `npm run build:server`. Run the solo CAS suites from Phase 11 and confirm that they pass unchanged, apart from the lobby entry test.
</verification>

<success_criteria>
All three missions can be flown by a team with one target set, and the server ends each of them once, with the same result for every pilot.
</success_criteria>

## Artifacts this phase produces

- `src/server/CasMatch.ts` (new file): `CasMatch`
- `src/server/CasMatch.test.ts`, `src/renderer/network/CoopCas.integration.test.ts` (new files)
- `src/shared/network/MultiplayerTypes.ts`: `MatchState.cas` with `taskIndex`, `outcome` and `reason`, and `role` and `task` on manifest units
- `src/server/GameServer.ts`: `sideOf`
- `src/shared/combat/groundRules.ts`: CAS entries in `scenarioRules`

<output>
Create `.planning/phases/13-multiplayer-integration/13-11-SUMMARY.md` when done, with the Phase 11 reconciliation notes.
</output>
