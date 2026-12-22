# Phase 13: Multiplayer Integration - Context

**Gathered:** 2026-12-21
**Status:** Ready for planning (split on 2026-12-21; can run now, Phases 4 and 5 are merged)

<domain>
## Phase Boundary

The shared battlefield of this milestone works in LAN multiplayer under one protocol version bump (2 to 3): the A-10 in the lobby, batched hits, team-owned ground units, AAA and SAMs, ground-kill credit, respawn and host handover. Requirements: MP-01, MP-03 to MP-08.

**Split (user decision, 2026-12-21):** this phase was too large. Visible remote weapons and co-op CAS (MP-02, MP-09, D-05 to D-12, D-16) moved to Phase 13.1. Decision numbers are unchanged. Hit batching starts here and MP-02 completes in 13.1.

**Release (user decision, 2026-12-21):** 13 and 13.1 are released together, so there is still one protocol bump (2 to 3), made here. This phase may be merged and tested, but not published on its own. 13.1 adds its messages under version 3.

Not in scope: everything moved to Phase 13.1, a human JTAC role (MP-V2-01), moving ground forces, and syncing individual tracer rounds.

</domain>

<decisions>
## Implementation Decisions

### Ground units in team matches
- **D-01:** Ground units in team-versus-team play come in a new match scenario in the lobby (a ground war). Dogfight stays pure air combat and plays exactly as today.
- **D-02:** Destroying an enemy ground unit adds points to the same team score as air kills, with small values per unit type. Values shown to the user as an example: truck 1, tank 2, SAM 3, aircraft 3. Tunable. The points apply to the ground-war match; Dogfight scoring does not change.
- **D-03:** Destroyed units stay destroyed, as wrecks, for the whole match. If one side loses every ground unit, the other side wins at once. The score limit and time limit also still end the match.
- **D-04:** The two ground forces are mirrored, same units on both sides, each near its own side's start line. Attackers must cross to the enemy side, and a team's own AAA and SAMs cover it at home.

### Host leaving mid-match
- **D-13:** When the host disconnects from a dedicated server, the next player's game takes over the battlefield from the last known state: the same wrecks, unit damage, remaining targets and mission progress. AI aircraft still vanish as today. — **Reversibility:** costly — the server must hold ground and mission state, not only relay it, and the late-join snapshot depends on the same state.
  - Scope after the split: this phase carries over wrecks, unit damage, remaining units, ammunition and score. "Mission progress" means the CAS missions and is delivered in Phase 13.1. The co-op missions that exist today (Head-On BVR, CAP with Wingman) have no phases, wave count or shared outcome to carry over, and Formation Relay progress is already held by the server.
- **D-14:** When the host goes back to the lobby but stays connected, the battlefield is handed to a pilot who is still flying. The original host keeps the lobby controls (rules, start, rematch). — **Reversibility:** costly — it splits today's single host role into a room owner and a simulation owner across the server, client and session checks.
- **D-15:** On a handover everyone sees a short notice ("Host left. Battlefield handed over."). AAA and SAMs hold fire for a few seconds, and rounds and missiles they had already fired disappear.

### Claude's Discretion
- Exact point values, unit types, counts and positions in the ground war, its default score and time limits, and its name. Default: air defences near a start line must not reach the enemy's spawn area.
- Free-for-all with ground units. Default: the ground war is team-only.
- Hits on your own side's ground units in the ground war. Default: refused by the server, like friendly fire between players. Co-op CAS must still accept them, because D-09 depends on it.
- Which existing scenarios offer the A-10 in the lobby (MP-01 only requires that it can be selected), and which CAS missions are offered. Default: all three.
- How gun bursts, impacts and effects are grouped, message formats and rates, and who takes over if several pilots are flying.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scope and rules
- `.planning/ROADMAP.md` — Phase 13 goal, success criteria, dependencies; Track Ownership Rules (Phase 13 owns the wire files).
- `.planning/REQUIREMENTS.md` — MP-01 to MP-09; Out of Scope (client-authoritative ground damage, syncing every tracer).
- `.planning/PROJECT.md` — protocol compatibility constraint, briefing-only JTAC, static battlefield.

### Multiplayer design and pitfalls
- `.planning/research/ARCHITECTURE.md` — "Multiplayer flow for the new content" (host simulates, `ground-hit`, `ground-state`, late join). D-13 and D-14 go beyond it.
- `.planning/research/PITFALLS.md` — Pitfall 5 (per-round messages, rate limit, trust), Pitfall 29 (death flows), and the multiplayer lines of the "looks done but isn't" checklist.
- `.planning/research/FEATURES.md` — section 9, multiplayer integration.
- `.planning/codebase/CONCERNS.md` — protocol fragility and trust model. Its "death drops the player out" entry looks out of date (see code insights).
- `docs/dedicated-server.md` — how the head-less server is run.

### Prior phases
- `.planning/phases/07-ground-battlefield-air-defences/07-SUMMARY.md` — unit types, air-defence tuning; AAA and SAMs engage only the local player so far.
- `.planning/phases/08-jtac-9-line-brief-radio-voice/08-CONTEXT.md` — brief playback, interruption, kneeboard.
- `.planning/phases/09-a10-gun-bombs-rockets/09-SUMMARY.md` — weapon ids and round rendering.
- `.planning/phases/10-targeting-pod-precision-weapons/10-CONTEXT.md` — laser codes (D-10 to D-12), racks (D-16).
- `.planning/phases/11-cas-missions/11-CONTEXT.md` — win and lose rules, marks, damage reports.
- `.planning/phases/12-jtac-callouts-cas-debrief/12-CONTEXT.md` — callouts, grading, timeline, personal bests.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/renderer/FlightSession.ts` — `beginRespawn` and `completeRespawn` already respawn a pilot into the live match with a 5-second overlay. MP-06 looks largely built; it needs a test and the D-11 position, so confirm before planning new work.
- `src/renderer/mission/multiplayerSpawn.ts` — pure start and respawn poses for versus, free-for-all and co-op. Start lines are 30 km apart (`VERSUS_HALF_SEPARATION_M`).
- `src/renderer/battlefield/groundIds.ts` — deterministic ground ids, the same on every machine.
- `src/shared/registry/ids.ts` — network validation already accepts the A-10 id. Only `MULTIPLAYER_ROSTER` in `src/renderer/data/aircraft/catalog.ts` hides it, and tests in `rosterCompleteness.test.ts` and `a10cScenarios.test.ts` pin that and must change with MP-01.
- `ai-state` and `ai-death` in `src/shared/network/MultiplayerTypes.ts` — the model for host-owned state with server checks.
- `src/renderer/network/MultiplayerSession.integration.test.ts` and `src/server/GameServer.test.ts` — existing test harnesses.

### Established Patterns
- The server never simulates. It checks range, side and sender, keeps the score, and relays.
- A join with any other protocol version, or a different build, is already refused with a reason, so MP-08 is mainly the bump and its tests.
- The server elects the longest-connected player as host when the seat is empty.

### Integration Points and gaps
- `HitEvent.weapon` is only `GUN` or `MISSILE`, and a hit carries one zone and one severity. Bursts, bombs, rockets, Mavericks and ground targets need more.
- The server limits each player to 150 messages a second. The GAU-8 fires about 65 rounds a second.
- `MAX_INBOUND_DAMAGE_SEVERITY` is 1.0 and larger values fail validation. Research measured missile severity up to 1.15 (MP-07); re-check the value after Phase 2.
- `spawnPhase` and `suppressAI` skip spawning on clients that are not the host. Ground units must exist on every client.
- `GameServer.ts` counts AI kills for the pilot only, never the team score. D-02 needs a separate rule for ground kills. Team score also moves by one per player kill, so aircraft worth more than one point need a per-scenario value.
- `updateMissionEnd` ignores mission success and failure in a live session, and `updateCoopWaves` respawns bandits forever in co-op. D-09 needs a server message for the mission result, and `MatchState` has no such outcome.
- After a match ends, `App.enterDebrief` goes straight to the lobby and skips the debrief. D-12 needs the CAS debrief shown there.
- `GameServer.ts` on host disconnect clears all AI and sends an empty `ai-state`. D-13 needs ground and mission state kept.
- `return-to-lobby` leaves `hostId` unchanged, so the battlefield would stop while the host sits in the lobby. D-14 fixes this.
- `welcome` carries no ground, mark or mission state for a late joiner.
- `onDisconnected` calls `onMultiplayerFailed` with a message only. D-16 needs a debrief from that path.
- The CAS missions are `multiplayer: 'none'`, and the Phase 12 plans build the callout assessor for solo tasks only.
- AAA and SAMs target only the local player; MP-04 needs remote players as targets.

### Dependencies to confirm when they land
- Phases 10, 11 and 12 are planned but not built. Check the final shapes of marks, laser spots, pass history, grading and `FlightResult` before fixing the wire format, since there is only one bump.

</code_context>

<specifics>
## Specific Ideas

- Notices shown to the user: "Host left. Battlefield handed over." and "The host ended the session".
- The ground war should let an A-10 pilot help win the match, not only the fighter pilots.

</specifics>

<deferred>
## Deferred Ideas

None raised. Two options were considered and not chosen: reinforcements for destroyed ground groups, and carrying on solo after an in-game host quits.

</deferred>

---

*Phase: 13-Multiplayer Integration*
*Context gathered: 2026-12-21*
