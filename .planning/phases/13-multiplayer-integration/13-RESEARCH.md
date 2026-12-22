# Phase 13: Multiplayer Integration - Research

**Researched:** 2026-12-21
**Domain:** LAN multiplayer (ws relay server, host-simulated AI, Electron + Three.js + TypeScript flight game)
**Confidence:** HIGH for what today's code does; MEDIUM for the proposed design; LOW for anything that depends on Phases 10 to 12 (planned, not built)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Ground units in team matches
- **D-01:** Ground units in team-versus-team play come in a new match scenario in the lobby (a ground war). Dogfight stays pure air combat and plays exactly as today.
- **D-02:** Destroying an enemy ground unit adds points to the same team score as air kills, with small values per unit type. Values shown to the user as an example: truck 1, tank 2, SAM 3, aircraft 3. Tunable. The points apply to the ground-war match; Dogfight scoring does not change.
- **D-03:** Destroyed units stay destroyed, as wrecks, for the whole match. If one side loses every ground unit, the other side wins at once. The score limit and time limit also still end the match.
- **D-04:** The two ground forces are mirrored, same units on both sides, each near its own side's start line. Attackers must cross to the enemy side, and a team's own AAA and SAMs cover it at home.

#### Co-op CAS teamwork
- **D-05:** The team gets one shared 9-line and one shared target set. Pilots choose freely who attacks what. The JTAC does not assign targets.
- **D-06:** Calls about a mistake (wrong target, heading, altitude, wrong ordnance, abort) are heard and shown only by the pilot at fault. The brief, marks, check-fire and damage reports go to the whole team.
- **D-07:** Each pilot's pass gets its own damage report, starting with that pilot's callsign in text, and gives the team's remaining targets. The solo pass rules (Phase 11 D-16 to D-19) apply per pilot.
- **D-08:** The first pilot to head in from the IP triggers the mark. There is one mark, in the same place for the whole team. It is renewed when it has faded and any pilot heads in.

#### Co-op CAS ending and respawn
- **D-09:** The mission result ends the match for everyone at the same moment, decided through the server: success when all briefed targets are destroyed, failure when a friendly unit is destroyed (the solo rules). Reaching the lobby time limit counts as a failure.
- **D-10:** Respawns are unlimited, with the existing 5-second wait and full reload. Each lost jet is counted in the debrief and lowers the team grade.
- **D-11:** A co-op CAS respawn is in the air near the IP, outside the air defences' range, even when the pilot first started on the runway.
- **D-12:** The debrief shows one shared A to F team grade, the same for every pilot, and below it the viewer's own passes, mistakes and kills. Other pilots' mistakes are not shown.

#### Host leaving mid-match
- **D-13:** When the host disconnects from a dedicated server, the next player's game takes over the battlefield from the last known state: the same wrecks, unit damage, remaining targets and mission progress. AI aircraft still vanish as today. — **Reversibility:** costly — the server must hold ground and mission state, not only relay it, and the late-join snapshot depends on the same state.
- **D-14:** When the host goes back to the lobby but stays connected, the battlefield is handed to a pilot who is still flying. The original host keeps the lobby controls (rules, start, rematch). — **Reversibility:** costly — it splits today's single host role into a room owner and a simulation owner across the server, client and session checks.
- **D-15:** On a handover everyone sees a short notice ("Host left. Battlefield handed over."). AAA and SAMs hold fire for a few seconds, and rounds and missiles they had already fired disappear.
- **D-16:** When an in-game host quits, the server goes with them and the session ends. The others see "The host ended the session" and then the normal debrief up to that point, marked incomplete and ungraded.

### Claude's Discretion
- Exact point values, unit types, counts and positions in the ground war, its default score and time limits, and its name. Default: air defences near a start line must not reach the enemy's spawn area.
- Free-for-all with ground units. Default: the ground war is team-only.
- Hits on your own side's ground units in the ground war. Default: refused by the server, like friendly fire between players. Co-op CAS must still accept them, because D-09 depends on it.
- A pilot joining late in co-op CAS gets the current tasking on the kneeboard and map without the voice brief replaying. Say Again replays only for the pilot who pressed it.
- Whether target counts grow with team size. Default: the solo missions unchanged.
- How much a lost jet lowers the grade, the ordnance par for a team, and per-pilot air or runway start. Co-op results do not count as personal bests by default.
- Which existing scenarios offer the A-10 in the lobby (MP-01 only requires that it can be selected), and which CAS missions are offered. Default: all three.
- When two pilots use the same laser code, a weapon follows only its own pilot's laser or the JTAC's spot by default.
- How gun bursts, impacts and effects are grouped, message formats and rates, and who takes over if several pilots are flying.

### Deferred Ideas (OUT OF SCOPE)
None raised. Two options were considered and not chosen: reinforcements for destroyed ground groups, and carrying on solo after an in-game host quits.

(CONTEXT also states as out of scope: a human JTAC role (MP-V2-01), moving ground forces, and syncing individual tracer rounds.)
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| MP-01 | Players can select the A-10 in the multiplayer lobby | Two gates: the roster filter, and `App.storesForPreset` which drops bombs and rockets (Pitfall 2) |
| MP-02 | GAU-8, bombs, rockets, Mavericks replicate fire, impacts, damage; hits aggregated | `combat-batch` at 10 Hz, `firing` flag, `release` events, cosmetic remote simulation (Pattern 2) |
| MP-03 | Team-owned ground units, server-validated hits and state, late-join snapshot | Server-held ground ledger (Pattern 1) |
| MP-04 | AAA and SAMs engage opposing players under one authority | Simulator role plus target list in `AirDefence` (Pattern 4) |
| MP-05 | Ground kills credited, in scores and kill feed | Server ledger credits the sender of the killing hit; `ground-delta.killerId` |
| MP-06 | Players respawn into the shared match | Already built (`beginRespawn`/`completeRespawn`); needs a test and the D-11 position |
| MP-07 | Lethal missile hits accepted by the server | Confirmed bug: severity reaches 1.15, cap is 1.0 (Pitfall 1) |
| MP-08 | One protocol bump; mismatched clients refused | Refusal already works; change `2` to `3` and add tests |
| MP-09 | Co-op CAS with shared 9-line, marks, callouts, BDA | Server owns task index, mark, outcome, pass records; assessor stays per client (Pattern 5) |
</phase_requirements>

## Summary

Four things shape the plan. First, MP-07 is a live bug: a missile passing within about 0.54 lethal radii produces severity above 1.0, and the server silently drops that hit. No sender-side clamp exists. Second, ground damage today is applied directly by each shooter's own game (four weapon systems call `applyDamage`), and ground units are not spawned at all on non-host clients. Third, D-13, D-14, D-03, D-09 and the "no client-authoritative ground damage" wording of MP-03 all require the server to know ground state. Fourth, one id (`hostId`) currently means both "room owner" and "who simulates"; D-14 needs two.

The recommended design keeps the server free of simulation but gives it a small **ground ledger** (hp, destroyed, killer, SAM magazines, mission task index, the one mark, pass records). The simulator then only runs AI aircraft and AAA/SAM behaviour, so a handover transfers almost nothing: the new simulator already has the ground units and builds a fresh `AirDefence` with hold-fire. This goes further than `.planning/research/ARCHITECTURE.md` ("host applies"), which CONTEXT already says D-13/D-14 go beyond.

No new packages are needed. The work is large and concentrated in `FlightSession.ts`, `GameServer.ts`, `MultiplayerTypes.ts` and `MultiplayerClient.ts`, so plan mostly sequential waves and put new logic in new modules.

**Primary recommendation:** Bump the protocol once in the first slice (with the MP-07 fix and hit batching), then build ground ledger, then simulator handover, then AAA/SAM, then co-op CAS, then debrief.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Ground hp, destroyed, killer, wrecks | Server (ledger) | Every client renders it | D-13, late join, D-03 |
| Team score, kill points, wipeout, CAS outcome | Server | - | D-02, D-03, D-09 |
| Room owner (rules, start, rematch) | Server `hostId` | Lobby UI | Unchanged |
| Simulation owner (AI aircraft, AAA/SAM) | One client (`simulatorId`) | Server elects and gates | D-14, MP-04 |
| Damage to a player aircraft | Victim's client | Server checks sender, side, range | Existing pattern |
| Ground hit detection | Shooter's client | Server validates and applies | Server has no terrain or ballistics |
| Remote weapon visuals | Receiving client (cosmetic only) | - | No tracer sync |
| JTAC mistake assessment (D-06) | Each pilot's client | Never sent | Private by construction |
| Shared mark, task index, pass records | Server | Clients render | D-08, D-12, D-13 |
| 9-line text and voice | Each client | - | Same build, same data |

## Project Constraints (from CLAUDE.md)

- vexp: call `run_pipeline` once at task start, skip it when the task already names files or symbols; use `get_skeleton` for files to understand; `verify_done` before calling a multi-file task complete, then run the tests it names; use native search for literal sweeps. No vexp tool was available in this research session. [VERIFIED: .claude/CLAUDE.md]
- No `.claude/skills/` or `.agents/skills/` directory exists. [VERIFIED: directory listing]
- Not from CLAUDE.md but binding: ROADMAP "Track Ownership Rules" give Phase 13 the wire files and the only `PROTOCOL_VERSION` bump. [VERIFIED: .planning/ROADMAP.md]

## Standard Stack

### Core (all already installed)
| Library | Version | Purpose |
|---------|---------|---------|
| `ws` | `^8.20.0` | Server sockets, `maxPayload`, perMessageDeflate [VERIFIED: package.json] |
| `three` | `^0.165.0` | Remote visuals [VERIFIED: package.json] |
| `vitest` | `^4.1.5` (ran as v4.1.12) | Tests [VERIFIED: package.json, test run] |
| TypeScript | `^5.4.5` | [VERIFIED: package.json] |

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| JSON messages | Binary encoding | Not needed: message counts are the limit, not bytes |
| Hand-written validators | zod | New dependency; `validation.ts` is the house pattern |

**Installation:** none.

## Package Legitimacy Audit

No external packages are installed by this phase. Removed: none. Flagged: none.

## What Is Verified Today vs Only Promised

### Verified in code
| Fact | Evidence |
|------|----------|
| `export const PROTOCOL_VERSION = 2` | `src/shared/network/MultiplayerTypes.ts:26` |
| `export const MAX_MESSAGE_BYTES = 64 * 1024`, `export const MAX_INBOUND_DAMAGE_SEVERITY = 1.0` | `src/shared/network/validation.ts:9-10` |
| `const msgRateLimit = opts.msgRateLimit ?? 150` (fixed 1 s window, counts every message, excess dropped silently) | `src/server/GameServer.ts:122, 335-343, 430` |
| Join refused when `(claimedVersion ?? 0) !== PROTOCOL_VERSION` | `GameServer.ts:471` |
| `weapon: 'GUN' \| 'MISSILE'`; one zone and one severity per hit | `MultiplayerTypes.ts:331` |
| Only air GUN and MISSILE hits are sent, one `hit` per event | `FlightSession.ts:560-568, 2220-2241` |
| Gun, bomb, rocket, missile systems call `gt.applyDamage` locally | `GunSystem.ts`, `BombSystem.ts`, `RocketSystem.ts`, `MissileSystem.ts` |
| `suppressAI: this.isMultiplayerLive() && !this.isSessionHost(),` which returns `{ enemies: 0, groundTargets: 0 }` | `FlightSession.ts:711`, `ScenarioSpawner.ts:185-187` |
| `if (gt.team !== 'RED') continue`; target is only `player.state` | `AirDefence.ts:243-256` |
| `return-to-lobby` sets `peer.state = null`, leaves `hostId` | `GameServer.ts:590-595` |
| Host disconnect clears AI and elects the longest-connected peer | `GameServer.ts:764-796, 200-205` |
| Team score moves by 1 per player kill only; AI kills never add to team | `GameServer.ts:634, 757-759` |
| `const sessionOwnsEnd = this.isMultiplayerLive()` (live ignores mission success/failure) | `FlightSession.ts:1220-1225` |
| `if (result.fromMatchEnd && backToLobby)` skips the debrief | `App.ts:321` |
| `MULTIPLAYER_ROSTER ... filter(spec => spec.id !== 'a10c')` | `data/aircraft/catalog.ts:26` |
| `storesForPreset`: `if (!missile) continue` | `App.ts:21-25` |
| Multiplayer pause does not freeze the sim (`this.paused = isSingle`); a hidden or unfocused window keeps advancing on a timer | `FlightSession.ts:653-661, 924-940` |
| `NetworkAircraft` exposes `cmds` (flares, chaff) and `MissileSystem` reads `target.cmds` for decoys | `NetworkAircraft.ts:61-64`, `MissileSystem.ts:336-361` |
| Deterministic ground ids `gt:<scenarioId>:<groupKey>:<index>` | `battlefield/groundIds.ts` |
| `data/weapons/groundStores.ts` already exists (`getLoadoutStore` covers missiles, bombs, rockets) | read this session |

### Only promised by plans (not in code)
| Phase | Promised items Phase 13 will touch |
|-------|------------------------------------|
| 10 (0/6) | `battlefield/Marks.ts` (mark state, laser code), `MaverickSeeker.ts`, `TargetingPod.ts`, JDAM and GBU-12 release snapshot, `data/hardpoints/racks.ts`, `netStores.ts`, A-10 11-station presets, lobby preset preview |
| 11 (0/9) | `CasCatalog.ts` (3 missions, all `multiplayer: 'none'`), objective `destroy_target_set`, `CasMarks.ts`, `CasBda.ts`, `CasRetask.ts`, `CasRearm.ts`, ground `role` on `GroundTarget`, check-fire and friendly lose condition |
| 12 (0/17) | `AttackAssessor.ts`, `JtacCalls.ts`, `casDebrief.ts` (`PassRecord`, `CasDebrief`), `FlightResult.cas`, `CasScore.scoreSortie`, `CasDebriefSection.ts`, radio priorities, local-only `releaseId` on combat events |

Phase 12 explicitly keeps wire files unchanged, builds the assessor for solo only (12-04: "Construct AttackAssessor only for solo CAS") and 12-17 tests "Verify no assessor in multiplayer or non-CAS sessions". Phase 13 must change both.

## Architecture Patterns

### System Architecture Diagram

```
 SHOOTER CLIENT                        SERVER (no simulation)                 ALL CLIENTS
 weapons -> CombatEventBus
   | air hits, ground hits
   v
 CombatBatcher (flush 100 ms) --combat-batch--> validate sender/side/range/caps
                                    |  air part ------------------------------> victim applies damage
                                    |  ground part -> GroundLedger.apply()
                                    |        hp, killer, points, wipeout
                                    |        --ground-delta---------------------> apply hp; wreck; DESTROYED
                                    |                                             on local bus; kill feed
 gun flag (in state), release ------+------------------------------------------> cosmetic tracers/bombs

 SIMULATOR CLIENT (simulatorId, epoch)
   AI aircraft + AirDefence --ai-state, ground-fire, combat-batch--> gate on sender+epoch --> render, RWR, hits

 ANY PILOT head-in --mark-request--> ledger: one live mark ----mark------------> draw smoke / laser spot
 pass closes ------pass-record-----> ledger stores ---------cas-call relay----> team BDA / check-fire
                                     outcome rule -> match ENDED(outcome) ----> flush passes -> cas-result
                                                                                -> CAS debrief -> lobby

 LATE JOIN / RECONNECT: welcome carries simulatorId, epoch, ledger snapshot, mark, task index
```

### Recommended Project Structure
```
src/shared/network/   MultiplayerTypes.ts, validation.ts, serialization.ts   (messages, limits)
src/shared/combat/    groundRules.ts     armour table, per-kind damage caps, unit hp/armour, points, scenario rules
src/server/           GroundLedger.ts    pure state + apply(); no socket code
                      GameServer.ts      routing, election, match end only
src/renderer/network/ CombatBatcher.ts   local hits -> one message per 100 ms
                      BattlefieldSync.ts server snapshot/deltas -> EntityManager + bus
                      CasSync.ts         mark, task index, team calls, pass records
FlightSession.ts      one-line hooks only (file is 2322 lines and order-pinned by tickOrder test)
```

The server build includes only `src/server/**` and `src/shared/**` (`tsconfig.server.json`), so keep anything the server needs in `shared/`. Do not import renderer data into the server. Add a test asserting `shared/combat` values match the renderer catalogs (ground hp, armour class, weapon damage).

### Pattern 1: Server-held ground ledger (MP-03, MP-05, D-02, D-03, D-13)
- **Spawn:** every client spawns ground units locally from the scenario, placed from the scenario's `playerSpawn`/world origin, never from the pilot's own pose. Ids are already deterministic. Today `spawnGroundTargets` offsets from the local player's pose.
- **Manifest:** the first simulator sends `ground-manifest` once per match (id, specId, team, position, heading, required, friendly, task). The server accepts each id once; later messages cannot rewrite it. It needs positions for range checks only.
- **Hits:** clients never mutate ground hp in multiplayer. Put a report-only mode on `GroundTarget.applyDamage` (single choke point) and report `raw` damage, `damageKind` and `rounds`. Add `rawDamage`/`damageKind` to ground HIT events so the batcher reports only `shooterId === 'player'`.
- **Validation:** server clamps raw to the per-kind maximum and rounds to the per-window maximum, applies armour from the shared table, subtracts from its hp, and broadcasts the delta.
- **Kill:** the sender of the hit that takes hp to 0 gets `killerId`, `groundKills`, points (ground war only).
- **Snapshot:** `welcome` carries only units that differ from full health. Apply a snapshot **silently** (no DESTROYED events, no kill counts).
- **Reset:** `start-match` and `request-rematch` clear the ledger and clients respawn all units.

### Pattern 2: Weapon replication (MP-02)
- **Damage:** one `combat-batch` per 100 ms holding air hits and ground hits. A missile entry carries all zones of the detonation (`parts`). Today only the primary zone is sent, while local AI also take an extra FUSELAGE hit and fragment hits (`MissileSystem.ts:595-620`), so remote players are tougher than AI.
- **Gun visuals:** add `firing?: boolean` to `NetPlayerState` and send on change. Receiver draws cosmetic tracers from that aircraft's pose with `RoundRenderer`.
- **Bombs, rockets:** `release` message (weaponId, position, velocity, aim point if guided). Receiver runs the same ballistics with **no** damage, no events, no ground-target list.
- **Mavericks and AAMs:** already travel in `state.missiles` as visuals. [ASSUMED for AGM; add a test]

### Pattern 3: Split room owner from simulator (D-13, D-14, D-15)
Server state: `hostId` (unchanged meaning), `simulatorId: string | null`, `simEpoch: number`.

| Event | Server action |
|-------|---------------|
| First `state` while `simulatorId` is null | Assign (host if the host is flying, else this peer), `epoch++`, broadcast `sim-changed` |
| Simulator sends `return-to-lobby` or closes | Clear AI, broadcast empty `ai-state`, pick `hostId` if flying, else longest-connected peer with `state !== null`, else null; `epoch++` |
| Host relaunches while another simulates | No change (sticky) |
| Nobody flying | Ledger persists; time limit keeps running; next pilot with state becomes simulator |

- All simulator messages (`ai-state`, `ai-death`, `ground-manifest`, `ground-fire`, AI/AAA hits) require `sender === simulatorId` and the current `epoch`.
- **Role is event-driven.** `startInternal` decides AI spawning once today. Move that to a "became simulator" handler, since the role can arrive after launch.
- **New simulator:** build a new `AirDefence`, hold fire a few seconds for both SAMs (reuse the `SPAWN_FIRE_DELAY_SEC` cooldown) and guns, take SAM rounds remaining from the ledger (otherwise magazines refill), do not copy AAA rounds or missiles (D-15). Ground units and mission state are already local or server-held.
- **Others:** on `sim-changed` with a previous simulator, show "Host left. Battlefield handed over." and remove replicated ground missiles.
- Keep `isHost()` for lobby and match-end buttons; add `isSimulator()` and switch every `isSessionHost()` caller to it.

### Pattern 4: AAA and SAM against players (MP-04)
- `AirDefence.tick` takes a list of aircraft targets with teams (local player plus `NetworkAircraft`). Each site picks a target on the opposing team; remove the `'RED'` filter.
- Pass remote aircraft as `enemies` to `samMissiles.update` and launch with `targetEntityId` = peer id. Id lookup and decoys then work without changing `MissileSystem` (verified paths above).
- AAA rounds must sweep every opposing target, not just the player.
- Forward hits: extend `onCombatHit` to `'AAA'` and `'SAM'` for remote targets; add those to the wire `weapon` union; server accepts them only from the simulator, with a live ground unit of the opposing team as source.
- `ground-fire` (10 Hz, only when something is active): SAM missiles (`NetMissileState` plus site id) and `tracking` entries (site, target, engaging, firing) for remote RWR, missile warning and cosmetic tracers.
- In multiplayer give SAM missiles an empty ground-target list, or their ground splash is credited to the simulating pilot.

### Pattern 5: Co-op CAS (MP-09)
| Item | Owner | How |
|------|-------|-----|
| 9-line (D-05) | Each client | Built from scenario data; server sends only `taskIndex` |
| Task advance | Server | When all required units of the task are destroyed; client presents the re-task after its own damage report plus delay |
| Mark (D-08) | Server | Any client detecting its own head-in sends `mark-request {taskIndex}`; server grants if no live mark, broadcasts seq and expiry; offset seeded from match start time and seq |
| Mistake calls (D-06) | Local | Never sent |
| BDA, check-fire (D-07) | Shooter composes structured fields | `cas-call`; server stamps the sender; receiver resolves callsign from the roster; remaining count from the ledger |
| Outcome (D-09) | Server | Success: last task's required units destroyed. Failure: any friendly destroyed, or lobby time limit (today the timer calls `endMatch(leadingTeam())`; branch on scenario kind). Add `outcome` to `MatchState` |
| Grade (D-10, D-12) | Clients compute | Each client sends `pass-record` on pass close; on ENDED, 2 s flush window, then server broadcasts pass records **without pilot ids** and jets lost; every client runs the same `scoreSortie`; own passes come from local memory |
| Debrief | `App.enterDebrief` | Show CAS debrief before lobby when `result.cas` exists |
| Host quit (D-16) | Client | On close code 1001 with reason `The host ended the session.`, build a `FlightResult` marked incomplete and ungraded before teardown; today `onDisconnected` only passes a message to `onMultiplayerFailed` |
| Respawn (D-11) | `multiplayerSpawn.ts` | New `cas` kind: air pose near the IP outside air-defence range |
| Late join | Client | Kneeboard and map from `taskIndex`; skip `startBriefing` voice |

Emit server-confirmed kills on the local bus as `DESTROYED` with `killerId: 'player'` when local. Phase 11 and 12 modules then keep working from the same events.

### Ground war setup (discretion, proposal) [ASSUMED]
- Scenario `multiplayer: 'versus'`, team-only, mirrored force about 3 km in front of each start line (lines are 30 km apart: `VERSUS_HALF_SEPARATION_M=15000`). Reuse `column` / `layeredDefence` from `mission/airDefenceTemplates.ts`. No SA-10.
- Per side: 4 `ural` (1 pt), 4 `t90` (2), 2 `bmp2` (2), 2 `zsu234` (3), 1 `zu232` (3), 1 `sa8` (3), 1 `sa13` (3): 15 units, 31 points. Aircraft 3, score limit 40, time 20 min.

### Anti-Patterns to Avoid
- One message per gun round.
- Making ground units `invincible` on clients: `applyDamage` then returns 0 and the report is empty.
- Letting cosmetic remote bombs call `applyDamage` or emit bus events.
- Deciding spawn or role once at session start.
- Free text in relayed calls. Send fields, render with `textContent`.

## Wire Shapes, Sizes and Rates

### Proposed messages (all new or changed under v3)
| Direction | Message | Fields |
|-----------|---------|--------|
| C>S | `combat-batch` | `epoch?`, `air[{sourceId,targetId,weapon,parts[[zone,severity]]}]`, `ground[{targetId,kind,raw,rounds}]` |
| C>S | `release` | `items[{weaponId,positionNED,velocityNED,aimNED?}]` |
| Sim>S | `ground-manifest` | `epoch`, `units[{id,specId,team,positionNED,headingDeg,required,friendly,task}]` |
| Sim>S | `ground-fire` | `epoch`, `missiles[]`, `tracking[{siteId,targetId,engaging,firing}]`, `magazines[]` |
| C>S | `mark-request`, `cas-call`, `pass-record` | as Pattern 5 |
| S>C | `sim-changed` | `simulatorId`, `epoch`, `previousId` |
| S>C | `ground-delta` | `units[{id,hp,destroyed,killerId?,points?}]` |
| S>C | `mark`, `cas-call`, `cas-result` | as Pattern 5 |
| changed | `welcome` | + `simulatorId`, `epoch`, `ground`, `cas` |
| changed | `ai-state`, `ai-death` | + `epoch` |
| changed | `match-state` | + `outcome?: 'success'\|'failure'` |
| changed | `NetScore` | + `groundKills`, `points` |
| changed | `NetPlayerState` | + `firing?`; `stores` may need a count (Phase 10) |

### Sizes (representative JSON, uncompressed, measured with a scratch script)
| Message | Bytes |
|---------|-------|
| `state`, 0 / 4 missiles, 11 stores | 763 / 1,458 |
| `state`, 32 missiles, 24 stores | 6,768 |
| `ai-state` 4 AI x 2 missiles / 32 x 4 (existing worst case) | 4,048 / 43,340 |
| `ground-manifest` 40 / 128 units | 6,113 / 19,517 |
| `ground-delta` 8 units | 497 |
| ground hit batch, 6 targets | 505 |
| `ground-fire`, 8 SAM missiles | 1,476 |

All are below 65,536. Set `MAX_NET_GROUND_UNITS = 128` and bound every array.

### Rates against 150 msg/s per peer
Gun rates: M61 6000 rpm = 100/s, GAU-8 3900 = 65/s, GSh-301 1800 = 30/s. [VERIFIED: `rateOfFireRPM` in `data/weapons/m61a1.ts:9`, `gau8.ts:20`, `gsh301.ts:9`]

| Case (upper bound, every round hitting) | Arithmetic | Total |
|------------------------------------------|-----------|-------|
| Today, pilot with M61 | 20 state + 1 ping + 100 hit | 121 |
| Today, host with two AI guns (30/s each) on peers | 20 + 20 ai + 1 + 100 + 60 | 201 (dropped) |
| v3 pilot | 20 state + 5 extra + 1 ping + 10 batch + 10 release + 2 mission | 48 |
| v3 simulator | 48 + 20 ai-state + 10 ground-fire (AI/AAA hits ride in the batch) | 78 |

`const critical = state.ejected || state.structuralFailure` (`MultiplayerClient.ts:516`) sends state every tick (60/s) while down. Change it to send on transition only; otherwise the simulator sits near 118/s.

## Trust Model

Friends-only LAN model: the server validates, it does not simulate.

| Message | Server checks |
|---------|---------------|
| air hit | joined sender; source is sender, or AI/ground unit and sender is simulator; opposing team; range (`GUN` 4000 + 500 m, `MISSILE` 70,000 m; add `AAA`, `SAM`); severity cap per weapon (gun 1.0, missile/SAM 1.15); parts at most 6 |
| ground hit | unit in manifest and alive; side rule (ground war refuses own side, CAS accepts); horizontal range from sender's last state; raw and rounds caps per damage kind; no "shooter alive" requirement (bombs land after death) |
| manifest, ground-fire, ai-* | simulator and epoch; ids unique; spec in shared registry; counts capped |
| release | own weapon id in registry; rate cap; finite vectors |
| mark-request | match live, CAS, current task, no live mark |
| cas-call, pass-record | CAS only, numbers bounded, kinds from a fixed set, per-peer cap; `from` stamped by server |
| scores, outcome, task index | never accepted from a client |

## Don't Hand-Roll

| Problem | Don't Build | Use Instead |
|---------|-------------|-------------|
| Ground ids | New counters | `groundUnitId` |
| Spawn and respawn poses | New math | `multiplayerSpawn.ts` |
| AAA/SAM behaviour for remote targets | A server or second AD model | `AirDefence` with a target list |
| Missile decoys for remote pilots | New logic | `NetworkAircraft.cmds` |
| Tracers | New meshes | `RoundRenderer` |
| Layouts | Hand coordinates | `airDefenceTemplates` |
| Scoring grade | Server copy of grade rules | Phase 12 pure `scoreSortie` on each client |
| A/G store data | New table | `getLoadoutStore` in `groundStores.ts` |
| Session test rig | Mocks | `startTestSession`, existing server and client harnesses |

## Common Pitfalls

1. **Lethal missile hits dropped (MP-07).** `const severity = (lethality * coreFalloff) ** 2 * 1.15` (`MissileSystem.ts:594`) reaches 1.15; `isWellFormedHit` requires at most 1.0; no clamp exists. Any miss under about 0.536 x lethal radius is rejected. Fix: raise the shared cap for missiles to 1.15 (do not clamp; the A-10's `damageResilience: 2.2` divides it) and add a test that drives a real dead-centre value through the server.
2. **A-10 launches without bombs or rockets.** Removing the roster filter is not enough: `storesForPreset` reads only `MISSILE_SPECS`. Build stores with `getLoadoutStore` (or the Phase 10 builder). Update `rosterCompleteness.test.ts` and `a10cScenarios.test.ts`.
3. **Ground units missing on guests.** `suppressAI` suppresses ground too. Split into "no AI aircraft" and always spawn ground.
4. **Double authority.** Any remaining local `applyDamage` mutation desyncs wrecks. Test: a guest firing on a unit leaves hp unchanged until the delta arrives.
5. **Snapshot replays history.** Late-join apply must not emit DESTROYED or add kills. `despawnGround` currently emits DESTROYED with `friendlyToLocal: false`, which is wrong for friendlies.
6. **Magazines refill on handover** unless the ledger tracks SAM rounds.
7. **Lobby START vs simulator.** Never assume the host flies first or at all (D-14).
8. **Stale tests that pin old behaviour:** `GameServer.test.ts` host-leave and promotion cases (about lines 578 and 871), version refusal (line 324), Phase 12's "no assessor in multiplayer".
9. **Rematch keeps the session running**, so wrecks, mark, task index and pass records must reset on both sides.
10. **Kill credit after ground fire.** A ground hit overwrites `lastDamageSourceId`, and the server rejects a non-peer killer, so a peer who damaged the jet first loses credit. Keep the last *peer* attacker separately.
11. **Phase 11 modules assume local timing.** `CasMarks`, `CasRetask` and `MissionTracker` must accept externally supplied mark and task state.

## Code Examples (proposed shapes, not existing code)

```ts
// shared/network/validation.ts
export const MAX_SEVERITY: Record<HitWeapon, number> = { GUN: 1.0, MISSILE: 1.15, AAA: 1.0, SAM: 1.15 }

// server/GroundLedger.ts
apply(hit: GroundHit, sender: string): GroundDelta | null {
  const u = this.units.get(hit.targetId)
  if (!u || u.destroyed) return null
  const raw = Math.min(hit.raw, maxRawFor(hit.kind, hit.rounds))
  u.hp = Math.max(0, u.hp - armouredDamage(raw, hit.kind, armourOf(u.specId)))
  if (u.hp === 0) { u.destroyed = true; u.killerId = sender }
  return { id: u.id, hp: u.hp, destroyed: u.destroyed, killerId: u.killerId }
}

// server election, run on simulator loss
const flying = [...peers.values()].filter(p => p.profile && p.state)
simulatorId = flying.find(p => p.id === hostId)?.id ?? flying[0]?.id ?? null
simEpoch++
```

## Suggested Slicing (MVP vertical slices)

| Slice | Delivers | Requirements | Test proof |
|-------|----------|--------------|-----------|
| S1 | v3 bump, severity fix, `combat-batch` for air hits, state-flood fix, respawn test | MP-07, MP-08, MP-06, part MP-02 | Client-server integration: direct hit accepted; 65 rps burst stays under limit |
| S2 | A-10 in lobby with full stores, gun flag, releases, cosmetic visuals | MP-01, MP-02 | Lobby launch keeps bombs; peer sees release |
| S3 | Ground war scenario, `shared/combat`, ledger, deltas, snapshot, points, wipeout, kill feed | MP-03, MP-05, D-01 to D-04 | Two clients kill a unit; third joins late and sees wreck |
| S4 | `simulatorId`/epoch, election, handover notice | D-13, D-14, D-15 | Host leaves, guest becomes simulator, stale epoch dropped |
| S5 | AAA/SAM against all opposing players | MP-04 | Remote pilot takes a SAM hit; decoy works |
| S6 | Co-op CAS: task index, mark, calls, outcome, respawn near IP, late join | MP-09, D-05 to D-09, D-11 | Two clients complete one mission; friendly kill fails both |
| S7 | Team grade, CAS debrief after match, host-quit debrief | D-10, D-12, D-16 | Both see same grade; disconnect yields incomplete debrief |

**Ordering:** S1 first. S3 before S4, S4 before S5 (AD runs on the simulator), S5 before S6, S6 before S7. S2 is independent of S3 but needs Phase 10. S1 and the version, severity and A-10 roster work do not depend on Phases 10 to 12.
**Hot files:** `FlightSession.ts`, `GameServer.ts`, `MultiplayerTypes.ts`, `validation.ts`, `MultiplayerClient.ts`. Do not run two plans that edit these in one wave.

## Re-check When Phases 10 to 12 Land

- [ ] Mark and laser state type (`Marks.ts`, `CasMarks.ts`): can it be injected from the server, and what fields (kind, code, expiry)?
- [ ] New weapon ids (JDAM, AGM-65 variants) added to `WEAPON_IDS`; rack counts vs `NetStore` tuple and `MAX_NET_STORES 24`.
- [ ] Release snapshot shape for guided bombs (aim point, laser code) for the `release` message.
- [ ] `PassRecord`, `CasDebrief`, `scoreSortie` signature: are records serialisable, can passes from several pilots be concatenated, what is `parUnits` for a team?
- [ ] `releaseId` and BDA "quiet 5 s" logic: does it work when destruction is confirmed by the server?
- [ ] Unit roles, required ids, chained-task spawn (does the manifest need per-task appends?).
- [ ] `FlightResult` and `DebriefScreen` changes; `App.enterDebrief` after 12-16.
- [ ] `FlightSession.ts` line numbers and the tick-order block.
- [ ] Ground-unit hp, armour and damage values before copying them to `shared/`.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Player AGM rounds already appear in `state.missiles` | Pattern 2 | Mavericks need their own replication |
| A2 | Ground-war composition, points, limits | Ground war setup | Balance only; tunable |
| A3 | `a10c` renders correctly as a `NetworkAircraft` | MP-01 | Model or animation work |
| A4 | Server-held ledger (goes beyond the architecture note) is acceptable | Pattern 1 | Redesign of S3 and S4; confirm in planning |
| A5 | 100 ms damage batching delay is not noticeable | Pattern 2 | Lower to 50 ms (20 msg/s still fits) |
| A6 | 2 s end-of-match flush is enough for pass records | Pattern 5 | Grade misses a late pass |
| A7 | All Phase 10 to 12 items | Promised table | Wire format wrong with only one bump |

## Open Questions

1. **Does a jet downed by AAA/SAM or a crash score for the other team in the ground war?** Today only credited player kills score. Recommendation: no.
2. **Does the simulator respawn co-op AI waves after a handover?** `updateCoopWaves` will spawn a new wave when the new simulator sees zero enemies. Recommendation: keep; it matches "AI vanish as today".
3. **How long can a silent dead simulator stall air defences?** Until the server heartbeat terminates it. Recommendation: accept.
4. **Lost-jet penalty and team par** (discretion). Recommendation: 5 overall points per jet; par = solo par, not scaled by team size.

## Environment Availability

| Dependency | Available | Version |
|------------|-----------|---------|
| Node | yes | v22.20.0 |
| vitest | yes | v4.1.12 |
| `ws` | yes | `^8.20.0` |

No missing dependencies. Two-machine LAN acceptance needs a person.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest (node environment, `src/test/canvasStub.ts`) |
| Config file | `vitest.config.ts` |
| Quick run command | `npx vitest run src/server src/renderer/network src/shared` (10 files, 188 tests passed, about 27 s on 2026-12-21) |
| Full suite command | `npm run ci` (not run in this research) |

### Phase Requirements to Test Map
| Req | Behavior | Type | Command (`npx vitest run ...`) | Exists? |
|-----|----------|------|--------------------------------|---------|
| MP-01 | A-10 listed; launch keeps A/G stores | unit | `rosterCompleteness a10cScenarios App.mpStores` | roster tests yes; store test Wave 0 |
| MP-02 | Burst batched and under limit; release cosmetic only | unit + integration | `CombatBatcher MultiplayerSession` | batcher Wave 0 |
| MP-03 | Ledger validates, clamps, snapshots | unit + server | `GroundLedger GameServer` | ledger Wave 0 |
| MP-04 | Site engages opposing remote pilot only | unit | `AirDefence` | extend |
| MP-05 | Credit, points, kill feed | server + integration | `GameServer MultiplayerSession` | extend |
| MP-06 | Death then respawn stays in match | unit + integration | `FlightSession MultiplayerSession` | extend |
| MP-07 | Severity 1.15 accepted, above rejected | unit + server | `validation GameServer` | extend |
| MP-08 | v2 join refused with `version` | server | `GameServer` | exists; extend |
| MP-09 | Outcome, single mark, private calls, pass relay | server + integration | `GameServer CasSync` | Wave 0 |
| D-13/14 | Election, epoch gating | server | `GameServer` | extend |
| D-16 | Disconnect produces incomplete result | unit | `FlightSession App` | Wave 0 |

### Sampling Rate
- **Per task commit:** the single named test file (under 30 s).
- **Per wave merge:** the quick run command plus `npm run typecheck`.
- **Phase gate:** `npm run ci` and `npm run build` green, `npm run build:server` succeeds, then two-client manual UAT.

### Wave 0 Gaps
- [ ] `src/server/GroundLedger.test.ts`
- [ ] `src/renderer/network/CombatBatcher.test.ts`, `BattlefieldSync.test.ts`, `CasSync.test.ts`
- [ ] `src/shared/combat/groundRules.test.ts` (matches renderer catalogs)
- [ ] A multi-client helper extending `MultiplayerSession.integration.test.ts` (join, launch, leave, late join)
- [ ] A rate-limit test using `msgRateLimit` at its default

## Security Domain

ASVS level 1, block on high (`.planning/config.json`).

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes (unchanged) | Existing session password |
| V3 Session Management | yes | Existing resume token; do not restore the simulator role on resume |
| V4 Access Control | yes | Sender role (host vs simulator), team, epoch checks |
| V5 Input Validation | yes | Hand-written validators in `validation.ts`; cap every array and number |
| V6 Cryptography | no new use | - |

| Threat | STRIDE | Mitigation |
|--------|--------|------------|
| Non-simulator sends AI/ground messages | Spoofing | `simulatorId` and epoch gate |
| Inflated damage or forged kills | Tampering | Caps, server-held hp, server-only scores |
| Manifest rewrite to move or revive units | Tampering | Accept each id once per match |
| Message flood or oversize | DoS | Existing rate limit and `maxPayload`, bounded arrays |
| Markup in callsign or call text | Injection | Structured fields, `textContent` |
| Other pilots' mistakes leaking (D-12) | Information disclosure | Strip pilot ids from relayed pass records; never send mistake calls |

## Sources

### Primary (HIGH confidence, read this session)
- `src/server/GameServer.ts`, `src/shared/network/{MultiplayerTypes,validation,serialization}.ts`, `src/shared/registry/ids.ts`
- `src/renderer/{App,FlightSession}.ts`, `network/MultiplayerClient.ts`, `battlefield/{AirDefence,groundIds}.ts`, `entities/{EntityManager,GroundTarget,NetworkAircraft}.ts`, `weapons/{GunSystem,BombSystem,RocketSystem,MissileSystem,Warhead}.ts`, `mission/{multiplayerSpawn,ScenarioSpawner}.ts`, `data/weapons/groundStores.ts`
- `.planning/phases/10-*`, `11-*`, `12-*` plans (Phase 12 at commit `bf9fef5`), `ROADMAP.md`, `REQUIREMENTS.md`
- `.planning/research/{ARCHITECTURE,PITFALLS,FEATURES}.md`, `docs/dedicated-server.md` (update it: the server will hold state)

### Secondary / Tertiary
- None. No web sources were needed. `.planning/codebase/` maps were not relied on (stale).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH, no new dependencies
- Current-code findings: HIGH, read directly; the MP-07 rejection is from code reading, not a failing run
- Architecture: MEDIUM, proposed and not prototyped
- Phase 10 to 12 integration: LOW until built

**Research date:** 2026-12-21
**Valid until:** Phases 10 to 12 land or 2026-12-28, whichever is first
