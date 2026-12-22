---
phase: 13-multiplayer-integration
plan: "12"
type: execute
wave: 11
depends_on: ["13-11"]
files_modified:
  - src/renderer/mission/multiplayerSpawn.ts
  - src/renderer/mission/multiplayerSpawn.test.ts
  - src/renderer/mission/cas/CasCatalog.ts
  - src/renderer/mission/cas/CasRetask.ts
  - src/renderer/mission/cas/CasRetask.test.ts
  - src/renderer/mission/cas/CasStarts.test.ts
  - src/renderer/network/MultiplayerClient.ts
  - src/renderer/network/CoopCas.integration.test.ts
  - src/renderer/network/CoopCasRespawn.integration.test.ts
  - src/renderer/ui/MultiplayerLobbyScreen.ts
  - src/renderer/App.ts
  - src/renderer/FlightSession.ts
  - src/renderer/FlightSession.test.ts
  - src/shared/network/MultiplayerTypes.ts
  - src/server/GameServer.ts
  - src/server/GameServer.test.ts
autonomous: true
requirements: [MP-09, MP-06]
estimate:
  tokens: 44000
  raw_tokens: 44000
  tasks: 3
  confidence: low
must_haves:
  truths:
    - "D-11: a pilot who loses his jet in a CAS mission flies again after 5 seconds, in the air near the IP and outside the range of every air defence unit of the mission, even when he first took off from the runway."
    - "MP-06: he returns to the same mission with the same targets left, full stores and his score, as often as he needs."
    - "Boundary: a respawn point exactly at an air defence unit's engagement range plus the 2 km margin is allowed. One metre closer is not."
    - "Each pilot chooses his own start, in the air near the IP or on the runway. Two pilots on the runway never start inside each other."
    - "D-05: every pilot has the same 9-line on his kneeboard and map. A pilot who was there at the start hears the JTAC read it, once."
    - "A pilot who joins late or respawns sees the current 9-line, the remaining targets and the friendly positions at once, without the voice brief. Say Again plays it for him only."
    - "In the mission with a second task every pilot gets the new 9-line at the same time after the damage report. A late joiner sees only the task that is current."
  artifacts:
    - path: src/renderer/mission/multiplayerSpawn.ts
      provides: "casStart and casRespawn poses"
    - path: src/renderer/network/CoopCasRespawn.integration.test.ts
      provides: "Loss, respawn, late join and re-task with real clients"
  key_links:
    - from: src/renderer/FlightSession.ts
      to: src/renderer/mission/multiplayerSpawn.ts
      via: "completeRespawn uses the CAS pose when the scenario kind is CAS"
    - from: src/renderer/network/MultiplayerClient.ts
      to: src/renderer/mission/cas/CasRetask.ts
      via: "The server's task index starts the second task instead of the local count"
---

<objective>
Bring pilots into a running CAS mission: at the start, after a loss, late, and at the second task.

Purpose: a team sortie lasts long enough for people to be shot down and to join late. Each of them must know the task and be able to help.
Output: safe respawns near the IP, a start choice for each pilot, and tasking that is always current.

Needs Phase 11 through 13-11. It needs nothing from Phase 12.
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
@.planning/phases/13-multiplayer-integration/13-11-SUMMARY.md
@.planning/phases/11-cas-missions/11-CONTEXT.md

Files that Phase 11 creates and this plan changes: `src/renderer/mission/cas/CasCatalog.ts` (11-01), `src/renderer/mission/cas/CasStarts.test.ts` (11-03), `src/renderer/mission/cas/CasRetask.ts` and its test (11-08).
</context>

<tasks>

<task type="tracer" tdd="true">
  <name>1. Fly again near the IP after being shot down</name>
  <precondition>13-11-SUMMARY.md exists and CoopCas.integration.test.ts passes, so the Phase 11 missions already run in a session.</precondition>
  <files>src/renderer/mission/multiplayerSpawn.ts, src/renderer/mission/multiplayerSpawn.test.ts, src/renderer/mission/cas/CasCatalog.ts, src/renderer/network/CoopCasRespawn.integration.test.ts, src/renderer/FlightSession.ts, src/renderer/FlightSession.test.ts</files>
  <read_first>
    - `src/renderer/mission/multiplayerSpawn.ts`: `respawnPose`, `initialSpawn`, `spawnSlot`, `lateralOffset`
    - `src/renderer/FlightSession.ts`: `multiplayerSpawnInput`, `applySpawnPose`, `beginRespawn`, `completeRespawn`
    - `src/renderer/mission/cas/CasCatalog.ts` from 11-01 and 11-03: IP, target area, air start and threat data for each mission and task
    - `src/renderer/data/groundTargets/catalog.ts`: `samEngagementRangeM` and gun ranges
    - `src/renderer/ai/TerrainAvoidance.ts`: `liftSpawnClearOfTerrain`
    - `src/renderer/data/aircraft/a10c.ts`: `airStartSpeedMS`
  </read_first>
  <reversibility rating="reversible">Pure spawn math with one caller.</reversibility>
  <behavior>
    - For each mission, each task and each of 8 slots, the respawn point is within 6 km of the IP when that is safe, at least the largest engagement range plus 2,000 m from every living and dead air defence unit, clear of the terrain, and faces the target.
    - When the IP itself lies inside an engagement range, the point moves away from the target along the line through the IP until it is safe.
    - A pilot who started on the runway respawns in the air. An A-10C respawns at its own air start speed and a fighter at the usual one.
    - Two pilots who respawn in the same second are at least 500 m apart.
    - After the respawn the same targets are left, his score is unchanged, and his stores, gun and flares are full.
  </behavior>
  <action>Implement D-11. Add casRespawn(input) to multiplayerSpawn.ts as a pure function of IP, target centre, threat positions with ranges, slot and aircraft speed. Use every air defence unit of the current and earlier tasks, whether alive or destroyed, so the result does not depend on timing. Search outward along the line from target to IP in steps of 250 m, up to 40 km, and spread slots sideways by 800 m and upward by 100 m. Export CAS_RESPAWN_MARGIN_M 2000. Raise the point with liftSpawnClearOfTerrain. In FlightSession choose this pose in completeRespawn when scenarioRules says CAS and keep the versus and co-op AI branches as they are. Leave the 5-second wait, reload and overlay unchanged. Clear the pilot's own open pass and laser spot on respawn, and keep the shared mission state.</action>
  <acceptance_criteria>
    - Passing title "a CAS respawn is near the IP and outside every air defence's range"
    - Passing title "a runway starter comes back in the air"
    - Passing title "respawn points keep their distance from each other"
    - Passing title "a respawned pilot continues the same mission with full stores"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- multiplayerSpawn CoopCasRespawn FlightSession.test Respawn --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CoopCasRespawn.integration.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>Losing a jet costs seconds and never drops the pilot in front of a SAM.</done>
</task>

<task type="auto" tdd="true">
  <name>2. Start in the air or on the runway, each pilot as he likes</name>
  <files>src/renderer/mission/multiplayerSpawn.ts, src/renderer/mission/multiplayerSpawn.test.ts, src/renderer/mission/cas/CasStarts.test.ts, src/renderer/ui/MultiplayerLobbyScreen.ts, src/renderer/App.ts, src/renderer/FlightSession.ts, src/renderer/network/CoopCas.integration.test.ts</files>
  <read_first>
    - `src/renderer/ui/CasBriefingScreen.ts` from 11-03: the start toggle and how the chosen start reaches the flight
    - `src/renderer/ui/MultiplayerLobbyScreen.ts`: the launch panel and `onLaunch`
    - `src/renderer/App.ts`: `enterLobby`, `enterFlight`
    - `src/renderer/scene/TerrainHeight.ts`: `getRunwaySpawnNED`
    - `src/renderer/mission/ScenarioSpawner.ts`: `applyPlayerSpawn`, the runway start
    - The Phase 11 rule for starting the brief: 3 seconds after an air start, or on coming within 3 km of the IP
  </read_first>
  <reversibility rating="reversible">A local choice that is not sent to anyone.</reversibility>
  <behavior>
    - Two pilots in one session choose different starts. One begins in the air near the IP, the other stands on the runway, and both have the same targets at the same places.
    - Eight pilots who all choose the runway stand at least 40 m apart, on the paved surface, facing down the runway.
    - Eight air starters are at least 500 m apart and outside every air defence's range.
    - The air starter hears the brief after 3 seconds, and the runway starter when he comes near the IP. Each hears it once.
  </behavior>
  <action>Add a start choice to the lobby's launch panel, shown only for CAS missions, with Air near the IP as the default and Runway as the other option. Pass it through onLaunch to the flight in the form the briefing screen from 11-03 already uses. Do not send it over the network, because each game places its own jet and the flight state shows the result. Add casStart(input) for both choices: the air start uses the slot spacing of this module on the mission's air start point, and the runway start places slots in two staggered columns along the runway, 40 m apart. Keep the ground units on the fixed mission position from 13-04 for both choices. Let each pilot's own game start the voice brief by the solo rule.</action>
  <acceptance_criteria>
    - Passing title "pilots with different starts share one battlefield"
    - Passing title "eight pilots fit on the runway without touching"
    - Passing title "each pilot hears the brief once, by his own start"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- multiplayerSpawn CasStarts CoopCas --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CasStarts.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>One pilot can enjoy the takeoff while another is already on station.</done>
</task>

<task type="auto" tdd="true">
  <name>3. Give latecomers and the whole team the current task</name>
  <files>src/shared/network/MultiplayerTypes.ts, src/server/GameServer.ts, src/server/GameServer.test.ts, src/renderer/network/MultiplayerClient.ts, src/renderer/network/CoopCasRespawn.integration.test.ts, src/renderer/mission/cas/CasRetask.ts, src/renderer/mission/cas/CasRetask.test.ts, src/renderer/FlightSession.ts, src/renderer/FlightSession.test.ts</files>
  <read_first>
    - `src/renderer/mission/cas/CasRetask.ts` from 11-08: what starts the second brief and what it resets
    - `src/renderer/mission/cas/BriefSequencer.ts`: delivered lines, Say Again, interruption
    - `src/renderer/FlightSession.ts`: `startBriefing`, the kneeboard, `practiceLines`, the re-task step
    - `src/server/GameServer.ts`: the cas data in the welcome message from 13-11
  </read_first>
  <reversibility rating="reversible">Presentation of state that the server already holds.</reversibility>
  <behavior>
    - A pilot joins 5 minutes into the first task with one of three targets destroyed. His kneeboard shows the whole 9-line, his map shows the targets area and friendlies, two targets are left, and no voice plays. Say Again reads the brief to him and to nobody else.
    - The same is true for a pilot who respawns.
    - The last target of the first task falls. Both pilots get the second 9-line after the damage report and 2 seconds, with the same mark and target data. Neither gets it twice.
    - A pilot who joins during the second task sees the second 9-line only.
    - A pilot who is waiting to respawn when the task changes has the new task when he flies again.
  </behavior>
  <action>Send the current match age with the welcome message, as seconds since the start by the server's clock. A game that joins a LIVE match older than 30 seconds, or respawns, marks all lines of the current brief as delivered in text and skips the voice. Give BriefSequencer or its caller an explicit way to start in that state, instead of racing through the lines. Drive CasRetask in a session from the server's task index and keep the local trigger for solo. Keep the solo pause after the damage report. If a game has not finished its report within 10 seconds after the task index changed, start the second brief anyway, so nobody is left without a task. Keep Say Again local. Reset the pilot's own marks, codes and pass state at a task change in the way the solo re-task does.</action>
  <acceptance_criteria>
    - Passing title "a late joiner has the current task in text without the voice brief"
    - Passing title "Say Again plays only for the pilot who asked"
    - Passing title "the second task reaches every pilot once"
    - Passing title "a pilot waiting to respawn returns to the new task"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CoopCasRespawn CasRetask BriefSequencer FlightSession.test GameServer --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CasRetask.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>Whoever is in the air knows the task that counts now.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|---|---|
| Server → joining pilot | Match age and task index decide what his game shows and plays. |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|---|---|---|---|---|---|
| T-13-33 | Tampering | Task index in the client | medium | mitigate | The index is checked against the number of tasks in the local mission data before it is used. An unknown index leaves the current task in place. |
| T-13-34 | Tampering | A pilot's own spawn position | low | accept | Each game has always placed its own jet. The session is friends-only and the server still checks range and side for every hit. |
| T-13-SC | Tampering | Toolchain | high | mitigate | No package-manager installs. Any new [ASSUMED] or [SUS] package needs a legitimacy review and a blocking human check first. |
</threat_model>

<verification>
Run `npm run test -- CoopCas multiplayerSpawn Cas FlightSession`, `npx vitest run src/server src/shared`, `npm run typecheck` and `npm run build:server`.
</verification>

<success_criteria>
Every pilot, whether first, late or just shot down, is in a safe place with the current task and can go on with the team's attack.
</success_criteria>

## Artifacts this phase produces

- `src/renderer/mission/multiplayerSpawn.ts`: `casStart`, `casRespawn`, `CAS_RESPAWN_MARGIN_M`
- `src/shared/network/MultiplayerTypes.ts`: match age in the welcome message
- `src/renderer/network/CoopCasRespawn.integration.test.ts` (new file)
- A start choice for CAS missions in the lobby launch panel

<output>
Create `.planning/phases/13-multiplayer-integration/13-12-SUMMARY.md` when done.
</output>
