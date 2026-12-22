---
phase: "13"
slug: "multiplayer-integration"
status: draft
nyquist_compliant: true
wave_0_complete: false
created: "2026-12-21"
---

# Phase 13 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest (node environment, `src/test/canvasStub.ts`) |
| **Config file** | `vitest.config.ts` |
| **Quick run command** | `npx vitest run src/server src/renderer/network src/shared` |
| **Full suite command** | `npm run ci` |
| **Estimated runtime** | ~27 seconds for the quick run (188 tests, 2026-12-21); full suite not timed |

---

## Sampling Rate

- **After every task commit:** run the single test file named in the task
- **After every plan wave:** run the quick run command plus `npm run typecheck`
- **Before `/gsd-verify-work`:** `npm run ci`, `npm run build` and `npm run build:server` must be green
- **Max feedback latency:** 30 seconds per task

---

## Per-Task Verification Map

Commands run from the repository root. Add `--reporter=verbose` to see the test titles. The column "File exists" compares with the source tree of 2026-12-22. No task needs a file from Phases 10 to 12. Visible remote weapons and co-op CAS are validated in Phase 13.1.

| Task ID | Plan | Wave | Requirements | Threat Ref | What it proves | Test type | Automated command | File exists | Status |
|---------|------|------|--------------|------------|----------------|-----------|-------------------|-------------|--------|
| 13-01-01 | 01 | 1 | MP-07, MP-08, MP-06 | T-13-01, T-13-02, T-13-03 | Hit another player dead centre and have it count | unit + integration | `npm run test -- LethalHits MultiplayerSession validation` | new: `LethalHits.integration.test.ts` | ⬜ pending |
| 13-01-02 | 01 | 1 | MP-07, MP-08, MP-06 | T-13-01, T-13-02, T-13-03 | Speak version 3 and refuse every other version with a reason | unit | `npm run test -- GameServer probeServer MultiplayerClient` | yes, or made by an earlier plan | ⬜ pending |
| 13-01-03 | 01 | 1 | MP-07, MP-08, MP-06 | T-13-01, T-13-02, T-13-03 | Come back into the same match after being shot down | unit + integration | `npm run test -- Respawn FlightSession.test` | new: `Respawn.integration.test.ts` | ⬜ pending |
| 13-02-01 | 02 | 1 | MP-01 | T-13-04, T-13-05 | Pick the A-10C in the lobby and launch it loaded | unit + integration | `npm run test -- rosterCompleteness a10cScenarios A10Lobby` | new: `A10Lobby.integration.test.ts` | ⬜ pending |
| 13-02-02 | 02 | 1 | MP-01 | T-13-04, T-13-05 | Launch every lobby load exactly as it is listed | unit + integration | `npm run test -- presetStores A10Lobby` | new: `presetStores.test.ts` | ⬜ pending |
| 13-02-03 | 02 | 1 | MP-01 | T-13-04, T-13-05 | See another player's A-10C drawn as it is loaded | unit + integration | `npm run test -- NetworkAircraft.a10c A10Lobby presetStores` | new: `NetworkAircraft.a10c.test.ts` | ⬜ pending |
| 13-03-01 | 03 | 2 | MP-07 | T-13-06, T-13-07, T-13-08, T-13-09 | Land a gun burst on another player through one grouped message | unit + integration | `npm run test -- LethalHits MultiplayerSession FlightSession.test` | yes, or made by an earlier plan | ⬜ pending |
| 13-03-02 | 03 | 2 | MP-07 | T-13-06, T-13-07, T-13-08, T-13-09 | Keep grouped hits exact and inside fixed limits | unit | `npm run test -- CombatBatcher validation GameServer` | new: `CombatBatcher.test.ts` | ⬜ pending |
| 13-03-03 | 03 | 2 | MP-07 | T-13-06, T-13-07, T-13-08, T-13-09 | Move AI hits over and remove the single-hit message | unit + integration | `npm run test -- GameServer validation MultiplayerSession MultiplayerClient EntityManager && npm run typecheck` | yes, or made by an earlier plan | ⬜ pending |
| 13-04-01 | 04 | 3 | MP-03 | T-13-48, T-13-49 | Fly Ground War from both lines and find the same battlefield | unit + integration | `npm run test -- GroundWar groundPlacement ScenarioSpawner GroundBattlefield` | new: `groundPlacement.test.ts`, `GroundWar.integration.test.ts` | ⬜ pending |
| 13-04-02 | 04 | 3 | MP-03 | T-13-48, T-13-49 | Make the two forces fair and put them on usable ground | unit + integration | `npm run test -- groundWar GroundWar multiplayerSpawn scenarioEngagement` | new: `groundWar.test.ts` | ⬜ pending |
| 13-05-01 | 05 | 4 | MP-07 | T-13-50, T-13-51 | Stay under the message limit through sustained fire and a fall | unit + integration | `npm run test -- HitRate MultiplayerClient` | new: `HitRate.integration.test.ts` | ⬜ pending |
| 13-05-02 | 05 | 4 | MP-07 | T-13-50, T-13-51 | Give a missile its full effect on another player's jet | unit + integration | `npm run test -- LethalHits CombatBatcher MissileSystem combatEvents combatFixes EntityManager` | yes, or made by an earlier plan | ⬜ pending |
| 13-06-01 | 06 | 4 | MP-03 | T-13-13, T-13-52 | Choose Ground War in the lobby and get a team-only match | unit + integration | `npm run test -- groundRules GameServer MultiplayerSession` | new: `groundRules.test.ts` | ⬜ pending |
| 13-06-02 | 06 | 4 | MP-03 | T-13-13, T-13-52 | Give the server the health and armour of every ground unit | unit | `npm run test -- groundRules DamageTable combatBoundary GroundBattlefield && npm run build:server` | yes, or made by an earlier plan | ⬜ pending |
| 13-07-01 | 07 | 5 | MP-03, MP-05 | T-13-10, T-13-12 | Turn one confirmed loss into a wreck in every game | unit + integration | `npm run test -- GroundHits GroundWar GameServer validation` | new: `GroundHits.integration.test.ts` | ⬜ pending |
| 13-07-02 | 07 | 5 | MP-03, MP-05 | T-13-10, T-13-12 | Drop a real bomb on a shared truck | unit + integration | `npm run test -- GroundHits CombatBatcher combatEvents AirToGroundRelease FlightSession.test` | yes, or made by an earlier plan | ⬜ pending |
| 13-07-03 | 07 | 5 | MP-03, MP-05 | T-13-10, T-13-12 | Apply confirmed losses in any order of arrival | unit + integration | `npm run test -- BattlefieldSync EntityManager GroundHits` | new: `BattlefieldSync.test.ts` | ⬜ pending |
| 13-08-01 | 08 | 6 | MP-03, MP-05 | T-13-11 | Strafe and rocket a shared unit | unit + integration | `npm run test -- combatEvents CombatBatcher GroundHits a10Weapons` | yes, or made by an earlier plan | ⬜ pending |
| 13-08-02 | 08 | 6 | MP-03, MP-05 | T-13-11 | Hit a shared unit with a Maverick or a missile | unit + integration | `npm run test -- combatEvents GroundHits MissileSystem` | yes, or made by an earlier plan | ⬜ pending |
| 13-08-03 | 08 | 6 | MP-03, MP-05 | T-13-11 | Refuse what a weapon could not have done | unit + integration | `npm run test -- groundRules GroundLedger GroundHits GameServer` | new: `GroundLedger.test.ts` | ⬜ pending |
| 13-09-01 | 09 | 7 | MP-05 | T-13-14, T-13-15 | Destroy a unit and score for the team | unit + integration | `npm run test -- GroundScore groundRules GameServer MultiplayerSession MultiplayerClient` | new: `GroundScore.integration.test.ts` | ⬜ pending |
| 13-09-02 | 09 | 7 | MP-05 | T-13-14, T-13-15 | End the match by points, by time or by clearing the field | unit + integration | `npm run test -- GroundScore GroundLedger GameServer` | yes, or made by an earlier plan | ⬜ pending |
| 13-10-01 | 10 | 8 | MP-05 | T-13-17 | Read a ground kill in the feed on every machine | unit + integration | `npm run test -- BattlefieldSync GroundScore FlightSession.test` | yes, or made by an earlier plan | ⬜ pending |
| 13-10-02 | 10 | 8 | MP-05 | T-13-17 | Show ground kills on the board and the end-of-match table | unit + integration | `npm run test -- Scoreboard GroundScore FlightSession.test` | new: `Scoreboard.test.ts` | ⬜ pending |
| 13-11-01 | 11 | 9 | MP-03 | T-13-16, T-13-53 | Join late and see the true battlefield | unit + integration | `npm run test -- GroundWar GroundLedger BattlefieldSync MultiplayerClient` | yes, or made by an earlier plan | ⬜ pending |
| 13-11-02 | 11 | 9 | MP-03 | T-13-16, T-13-53 | Start the next match with a clean field | unit + integration | `npm run test -- GroundWar GroundScore BattlefieldSync GameServer FlightSession.test` | yes, or made by an earlier plan | ⬜ pending |
| 13-12-01 | 12 | 10 | MP-04, MP-03 | T-13-18, T-13-20 | Hand the battlefield to another pilot when its owner drops out | unit + integration | `npm run test -- Handover GroundWar FlightSession.test` | new: `Handover.integration.test.ts` | ⬜ pending |
| 13-12-02 | 12 | 10 | MP-04, MP-03 | T-13-18, T-13-20 | Listen only to the player who runs the battlefield now | unit + integration | `npm run test -- GameServer MultiplayerClient validation Handover` | yes, or made by an earlier plan | ⬜ pending |
| 13-12-03 | 12 | 10 | MP-04, MP-03 | T-13-18, T-13-20 | Open co-op missions with the same AI as before | unit + integration | `npm run test -- MultiplayerSession Handover ScenarioSpawner FlightSession.test` | yes, or made by an earlier plan | ⬜ pending |
| 13-13-01 | 13 | 11 | MP-04 | T-13-19 | Let the host go to the lobby while the others keep fighting | unit + integration | `npm run test -- Handover GameServer FlightSession.test` | yes, or made by an earlier plan | ⬜ pending |
| 13-13-02 | 13 | 11 | MP-04 | T-13-19 | Change the owner of the AI without doubles | unit + integration | `npm run test -- Handover EntityManager FlightSession.test` | yes, or made by an earlier plan | ⬜ pending |
| 13-13-03 | 13 | 11 | MP-04 | T-13-19 | Give everyone a fair pause after a handover | unit + integration | `npm run test -- AirDefence MissileSystem FlightSession.test Handover` | yes, or made by an earlier plan | ⬜ pending |
| 13-14-01 | 14 | 12 | MP-04 | T-13-23 | Let both sides' units shoot at whoever is their enemy | unit | `npm run test -- AirDefence GroundBattlefield EntityManager MissileSystem` | new: `AirDefence.teams.test.ts` | ⬜ pending |
| 13-14-02 | 14 | 12 | MP-04 | T-13-23 | Choose targets fairly among several enemy pilots | unit | `npm run test -- AirDefence GroundBattlefield TerrainLOS` | yes, or made by an earlier plan | ⬜ pending |
| 13-15-01 | 15 | 13 | MP-04 | T-13-21, T-13-22 | Let an enemy SAM site hit another player | unit + integration | `npm run test -- AirDefenceHits AirDefence CombatBatcher EntityManager` | new: `AirDefenceHits.integration.test.ts` | ⬜ pending |
| 13-15-02 | 15 | 13 | MP-04 | T-13-21, T-13-22 | Refuse ground fire that could not have happened | unit + integration | `npm run test -- GameServer validation groundRules AirDefenceHits` | yes, or made by an earlier plan | ⬜ pending |
| 13-15-03 | 15 | 13 | MP-04 | T-13-21, T-13-22 | Score a jet lost to the ground correctly | unit + integration | `npm run test -- FlightSession.test GameServer AirDefenceHits GroundScore` | yes, or made by an earlier plan | ⬜ pending |
| 13-16-01 | 16 | 14 | MP-04 | T-13-24, T-13-54 | Warn a pilot about a missile that another machine is flying | unit + integration | `npm run test -- GroundFire AirDefence FlightSession.test` | new: `GroundFire.integration.test.ts` | ⬜ pending |
| 13-16-02 | 16 | 14 | MP-04 | T-13-24, T-13-54 | Accept only well-formed ground fire from the running player | unit + integration | `npm run test -- validation serialization GroundFire GameServer` | yes, or made by an earlier plan | ⬜ pending |
| 13-16-03 | 16 | 14 | MP-04 | T-13-24, T-13-54 | Follow a replicated missile from launch to its end | unit + integration | `npm run test -- RemoteGroundFire GroundFire countermeasure` | new: `RemoteGroundFire.test.ts` | ⬜ pending |
| 13-17-01 | 17 | 15 | MP-04 | T-13-25 | See the flak that another machine fires | unit + integration | `npm run test -- GroundFire RemoteGroundFire AirDefence validation` | yes, or made by an earlier plan | ⬜ pending |
| 13-17-02 | 17 | 15 | MP-04 | T-13-25 | Stay under the limits while the whole field is firing | unit + integration | `npm run test -- HitRate GroundFire` | yes, or made by an earlier plan | ⬜ pending |
| 13-18-01 | 18 | 16 | MP-04, MP-03 | T-13-26 | Take over a site with the ammunition it had left | unit + integration | `npm run test -- Handover GroundFire FlightSession.test` | yes, or made by an earlier plan | ⬜ pending |
| 13-18-02 | 18 | 16 | MP-04, MP-03 | T-13-26 | Trust no refill, and clear the sky for everyone at a handover | unit + integration | `npm run test -- GroundLedger validation AirDefence Handover RemoteGroundFire` | yes, or made by an earlier plan | ⬜ pending |
| 13-19-01 | 19 | 17 | MP-01, MP-03, MP-04, MP-05, MP-06, MP-07, MP-08 | T-13-47 | Play a Dogfight and then a Ground War in one session | unit + integration | `npm run test -- FullSession MultiplayerSession GroundScore` | new: `FullSession.integration.test.ts` | ⬜ pending |
| 13-19-02 | 19 | 17 | MP-01, MP-03, MP-04, MP-05, MP-06, MP-07, MP-08 | T-13-47 | Survive a late joiner and a handover in the middle of a Ground War | unit + integration | `npm run test -- FullSession Handover HitRate` | yes, or made by an earlier plan | ⬜ pending |
| 13-19-03 | 19 | 17 | MP-01, MP-03, MP-04, MP-05, MP-06, MP-07, MP-08 | T-13-47 | Update the server guide and run the final checks | full suite and builds | `npm run ci && npm run build && npm run build:server` | yes, or made by an earlier plan | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

Each task writes its tests first, so there is no separate Wave 0 plan. The shared pieces and the task that creates them:

- [ ] `src/test/multiplayerClients.ts`, a multi-client helper taken from `MultiplayerSession.integration.test.ts` (join, launch, leave, late join): 13-01-01
- [ ] `src/renderer/network/CombatBatcher.test.ts`: 13-03-02
- [ ] `src/renderer/network/HitRate.integration.test.ts`, a rate-limit test with `msgRateLimit` at its default: 13-05-01
- [ ] `src/shared/combat/groundRules.test.ts` (rules match the renderer catalogs): 13-06-01, 13-06-02
- [ ] `src/renderer/network/BattlefieldSync.test.ts`: 13-07-03
- [ ] `src/server/GroundLedger.test.ts`: 13-08-03

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Another player's A-10 and its stores look right, and a close missile and a long gun burst hurt | MP-01, MP-07 | Visual judgement | Two clients in one match; one attacks while the other watches |
| Ground war feels balanced and the air defences are fair, with working warnings and visible fire on every machine | MP-03, MP-04, MP-05 | Play feel | Play one full match with at least one A-10 per side. Until other loads exist, use "+ Load A/G stores" in the F12 debug overlay |
| Shot down, wait, fresh jet, same score | MP-06 | Needs a real match | Get shot down once in the same match |
| Handover notice, ceasefire and continued match | D-13 to D-15 | Needs a dedicated server and real clients | Start a dedicated server with three clients; close the one that runs the battlefield mid-match, and in another match let the host go to the lobby |
| A late joiner sees the same wrecks | MP-03 | Comparison of two screens | Join in minute five and compare with another player |
| An older game is refused with a clear reason | MP-08 | Needs an older build | Join with a game on version 2 |

All of these are collected in the one human check of task 13-19-03. The phase must not be published before Phase 13.1.

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [ ] Feedback latency < 30s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** plan check passed 2026-12-22 (test times are measured during execution)
