---
phase: 13-multiplayer-integration
plan: "13"
type: execute
wave: 12
depends_on: ["13-12"]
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
  - src/renderer/network/CoopCasMarks.integration.test.ts
  - src/renderer/battlefield/CasMarks.ts
  - src/renderer/battlefield/Marks.ts
  - src/renderer/mission/cas/CasMarks.test.ts
  - src/renderer/FlightSession.ts
autonomous: true
requirements: [MP-09]
estimate:
  tokens: 40000
  raw_tokens: 40000
  tasks: 2
  confidence: low
must_haves:
  truths:
    - "D-08: the first pilot who heads in from the IP triggers the mark. Everyone in the team sees one mark, at the same place, and hears the JTAC announce it."
    - "D-08: when the mark has faded and targets are left, the next pilot who heads in gets a new one, and again the whole team sees it."
    - "Ordering: when two pilots head in at the same moment, one mark appears. The request the server handles first counts and the second is ignored."
    - "Boundary: a mark stands for exactly 60 seconds of server time. A request in the last moment before that gives nothing new, and one at 60 seconds gives a new mark."
    - "A pilot who joins while a mark is burning sees it for the time it has left."
    - "The JTAC's laser spot works for every pilot whose bomb has the matching code. A pilot's own laser is his alone."
    - "The coordinates-only mission has no mark, whoever heads in."
    - "Solo missions mark their targets exactly as before."
  artifacts:
    - path: src/renderer/network/CasSync.ts
      provides: "Shared CAS cues between the session and the local mission"
    - path: src/renderer/network/CoopCasMarks.integration.test.ts
      provides: "One mark for two pilots, renewal, laser and late join"
  key_links:
    - from: src/renderer/battlefield/CasMarks.ts
      to: src/renderer/network/CasSync.ts
      via: "In a session the ingress check asks the server instead of placing a mark"
    - from: src/server/CasMatch.ts
      to: src/renderer/battlefield/CasMarks.ts
      via: "cas-mark names the aim target and a seed, and every game derives the same position"
---

<objective>
Give the whole team one mark at one place, triggered by whoever attacks first.

Purpose: CasMarks from Phase 11 places a mark for one local pilot. In a session each game would mark a different spot at a different time.
Output: marks granted by the server and drawn alike everywhere, laser included.

Needs Phase 10 for the laser spots and Phase 11 for the marks, both through 13-12. It needs nothing from Phase 12.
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
@.planning/phases/13-multiplayer-integration/13-12-SUMMARY.md
@.planning/phases/11-cas-missions/11-CONTEXT.md

Files that earlier phases create and this plan changes: `src/renderer/battlefield/Marks.ts` (10-02), `src/renderer/battlefield/CasMarks.ts` and `src/renderer/mission/cas/CasMarks.test.ts` (11-04).
</context>

<tasks>

<task type="tracer" tdd="true">
  <name>1. Head in first and mark the target for everyone</name>
  <precondition>11-04-SUMMARY.md and 11-08-SUMMARY.md exist in .planning/phases/11-cas-missions, and src/renderer/battlefield/CasMarks.ts places smoke, white phosphorus and laser marks in solo.</precondition>
  <files>src/shared/network/MultiplayerTypes.ts, src/shared/network/validation.ts, src/shared/network/validation.test.ts, src/server/CasMatch.ts, src/server/CasMatch.test.ts, src/server/GameServer.ts, src/server/GameServer.test.ts, src/renderer/network/MultiplayerClient.ts, src/renderer/network/MultiplayerClient.test.ts, src/renderer/network/CasSync.ts, src/renderer/network/CasSync.test.ts, src/renderer/network/CoopCasMarks.integration.test.ts, src/renderer/battlefield/CasMarks.ts, src/renderer/mission/cas/CasMarks.test.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - `src/renderer/battlefield/CasMarks.ts` from 11-04: the ingress check, the choice of the aim target, the seeded origin, expiry, the two calls and the direction text
    - `src/renderer/mission/cas/CasMarks.test.ts` from 11-04: the pinned positions and timing
    - `src/server/CasMatch.ts` from 13-11
    - `src/renderer/FlightSession.ts`: the mark step of the tick and the pinned tick order
    - `src/renderer/FlightSession.tickOrder.test.ts`: the pinned steps
    - `src/server/GameServer.ts`: the welcome payload and how game time is measured
  </read_first>
  <reversibility rating="costly">The trigger and the choice of mark move from the local game to the server for sessions. Solo keeps its own path.</reversibility>
  <behavior>
    - A and B fly the first mission. A turns in from the IP. Both see red smoke at the same position within 0.1 m, both hear "Mark on the way" and then "Mark on top", and both read the same correction from mark to target.
    - B turns in 10 seconds later: nothing new happens. After 60 seconds the smoke is gone for both. B turns in again and both see a new mark.
    - A and B turn in within the same tick: one mark, one pair of calls.
    - The target the mark pointed to is destroyed while others live. The next mark uses the nearest living one.
    - C joins 40 seconds after the mark: he sees smoke for 20 seconds and hears no call.
    - A request for an old task, without a live match, in the coordinates-only mission, or with no targets left is ignored.
  </behavior>
  <action>First compare the landed CasMarks and Marks code with this plan and use the landed names. If the mark cannot be placed from an aim target and a seed, stop and describe what is missing.
    Split CasMarks at one point: detecting the ingress and placing the mark. In solo both halves stay connected as they are. In a session the ingress check calls CasSync, which sends mark-request with the task index, at most once per second. CasMatch grants it when the match is LIVE, the index is current, the task has a mark kind, targets are left and no mark is alive. It picks the living target nearest the centre of all targets of the task, equal distances settled by manifest order, and creates a sequence number, a 32-bit seed and an expiry 60 seconds later by its own clock. The server broadcasts cas-mark with task index, sequence, aim target id, seed, age in seconds and life in seconds. Send ages and never clock times, because the players' clocks differ. The manifest carries each task's mark kind: SMOKE, WP, LASER or NONE.
    CasMarks places the mark from that message with the same terrain sampling and seeded offset as in solo, so all games compute the same point. Play the two calls for every pilot in the air and skip them for a mark older than 5 seconds. Include a living mark in the welcome message. Drop a mark with an old sequence number, and clear the mark at a task change, a new match and in the three places where the client resets its state. Keep the mark step at its pinned place in the tick.</action>
  <acceptance_criteria>
    - Passing title "one pilot heads in and the whole team sees the same mark"
    - Passing title "two requests at once give one mark"
    - Passing title "a faded mark is renewed by the next pilot who heads in"
    - Passing title "a late joiner sees a burning mark for the rest of its time"
    - Passing title "no mark is granted for an old task or without targets"
    - Every solo mark test from 11-04 and 11-08 passes unchanged
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CoopCasMarks CasSync CasMarks CasMatch GameServer validation MultiplayerClient FlightSession.tickOrder --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CoopCasMarks.integration.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>One pilot's run in lights up the target for the whole team.</done>
</task>

<task type="auto" tdd="true">
  <name>2. Share the JTAC's laser, and never a pilot's own</name>
  <files>src/renderer/battlefield/Marks.ts, src/renderer/battlefield/CasMarks.ts, src/renderer/mission/cas/CasMarks.test.ts, src/renderer/network/CasSync.ts, src/renderer/network/CasSync.test.ts, src/renderer/network/CoopCasMarks.integration.test.ts, src/renderer/FlightSession.ts</files>
  <read_first>
    - `src/renderer/battlefield/Marks.ts` from 10-02: how pod and JTAC spots are stored, codes, masking
    - `src/renderer/weapons/laserGuidance.test.ts` from 10-03: loss and reacquisition
    - `src/renderer/battlefield/CasMarks.ts` from 11-08: the coded JTAC laser of the second mission
    - The laser rule comment that 13-10 placed at the weapon's spot lookup
  </read_first>
  <reversibility rating="reversible">Ownership checks on existing spots.</reversibility>
  <behavior>
    - The second mission's laser comes on for both pilots at the same target with the briefed code. Each drops a guided bomb with that code, and each bomb follows the JTAC's spot.
    - A lases a truck with his pod and the same code. B's bomb does not see it, and B's pod search does not show it.
    - The lased target dies: the spot goes out for both and comes back on another target when someone heads in again.
    - A wrong code gives no lock and the same feedback as in solo.
    - Terrain between the JTAC and the target hides the spot for both.
  </behavior>
  <action>Give every laser spot in the mark state an owner: the local pilot or the JTAC. In a session the JTAC spot is created and removed only from cas-mark, with the code from the task data, so no code travels in a message. Guided weapons and the pod's spot search accept the local pilot's spot and the JTAC's. Since no player spot is ever sent, there is no path for a third one, and a test asserts that no client message has a field for a laser position or code. When the lased target is destroyed, the server ends the mark's life at once and sends the change, and a renewal follows the rule from task 1. Clear the spot on respawn only for the pilot's own laser.</action>
  <acceptance_criteria>
    - Passing title "both pilots can use the JTAC's laser at the same time"
    - Passing title "a pilot's own laser is invisible to the others"
    - Passing title "the laser moves on only after someone heads in again"
    - Passing title "no message carries a pilot's laser"
  </acceptance_criteria>
  <verify>
    <automated>npm run test -- CoopCasMarks CasSync CasMarks Marks laserGuidance TargetingPod --reporter=verbose</automated>
    <fails_when>Non-zero exit, any missing named test title above, or no passing tests listed for CasSync.test.ts.</fails_when>
    [VALIDATED: bash -n exit 0]
  </verify>
  <done>The JTAC lases for the team and each pilot lases for himself.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|---|---|
| Pilot → server mark request | Any pilot can ask for a mark at any time. |
| Server → every game | One message places smoke or a laser spot in every world. |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|---|---|---|---|---|---|
| T-13-35 | Denial of service | mark-request | low | mitigate | One living mark at a time and one accepted request per second and player. |
| T-13-36 | Tampering | cas-mark content | medium | mitigate | The server alone chooses target, seed and life. A request carries only the task index. |
| T-13-37 | Information disclosure | Pilots' laser spots | low | mitigate | No message has a field for them, and a test guards that. |
| T-13-SC | Tampering | Toolchain | high | mitigate | No package-manager installs. Any new [ASSUMED] or [SUS] package needs a legitimacy review and a blocking human check first. |
</threat_model>

<verification>
Run `npm run test -- CoopCas CasMarks CasSync laserGuidance FlightSession`, `npx vitest run src/server src/shared`, `npm run typecheck` and `npm run build:server`.
</verification>

<success_criteria>
There is never more than one JTAC mark, it is at the same place for everyone, and any pilot can bring it back by heading in.
</success_criteria>

## Artifacts this phase produces

- `src/renderer/network/CasSync.ts` (new file): `CasSync`
- `src/renderer/network/CasSync.test.ts`, `src/renderer/network/CoopCasMarks.integration.test.ts` (new files)
- `src/shared/network/MultiplayerTypes.ts`: messages `mark-request` and `cas-mark`, and the mark kind of each task in the manifest
- `src/server/CasMatch.ts`: `requestMark`, `currentMark`

<output>
Create `.planning/phases/13-multiplayer-integration/13-13-SUMMARY.md` when done.
</output>
