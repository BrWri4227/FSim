---
phase: "13"
slug: multiplayer-integration
status: verified
threats_open: 0
asvs_level: 1
created: "2026-12-23"
---

# Phase 13 security verification

ASVS Level 1 audit, block on high, at `f22b3cf` (phase start `2f582e6`). The register was written with the plans: 35 threats, 31 to mitigate and 4 to accept. All 31 mitigations were found in the code. 22 test files (318 tests) were run for the audit and passed. Line numbers are those of `f22b3cf`.

## Paths

| Short name | Location |
|---|---|
| GS, GL, GST | `src/server/GameServer.ts`, `GroundLedger.ts`, `GameServer.test.ts` |
| V, VT | `src/shared/network/validation.ts`, `validation.test.ts` |
| GR | `src/shared/combat/groundRules.ts` |
| MC, BS, RGF | `src/renderer/network/MultiplayerClient.ts`, `BattlefieldSync.ts`, `RemoteGroundFire.ts` |
| other tests | `src/renderer/network/` unless a path is given |
| UI files | `src/renderer/ui/` (KillFeed and Scoreboard in `HUDElements/`) |

## Threats

| Threat | Severity | Disposition | Evidence (code; test) | Status |
|---|---|---|---|---|
| T-13-01 Hit severity | medium | mitigate | V:19-25, 114-120 finite per-weapon limit (now `isAirHit`), GS:797; VT:166 | CLOSED |
| T-13-02 Old version at join | medium | mitigate | GS:583-592 strict, before profile (593), build (599), password (604); closes at 540-542; GST:362,376,387,399 | CLOSED |
| T-13-03 Version in log | low | mitigate | GS:586-590 text, cut to 32; no test | CLOSED |
| T-13-04 Remote store ids | low | mitigate | `data/weapons/netStores.ts:39-40` skips unknown category and station, V:312-316 bounds; VT:308 (bounds only) | CLOSED |
| T-13-05 Local preset lookup | low | accept | See the accepted risks | Accepted |
| T-13-06 Batch limits | high | mitigate | V:12-25, 106-145 refuses the whole message; GS:797 before any processing; MC:363 rechecks; VT:178,199 | CLOSED |
| T-13-07 Hit source spoofing | high | mitigate | GS:419-441, run per entry (799-800): own source 438; AI source needs simulator and epoch 433; side, range, ejected 424-425, 433-439, V:358; GST:804,822,856,934 | CLOSED |
| T-13-08 Batch rate | medium | mitigate | GS:138,449-458,548 (150/s); 372,551 (64 KiB); 132,797 (20/s); MC:30,364-365 (queue 256); GST:715 | CLOSED |
| T-13-09 Hit disclosure | low | mitigate | GS:798-806 recipient only; `MultiplayerSession.integration.test.ts:89`, GST:785 | CLOSED |
| T-13-10 Unit list spoofing | high | mitigate | GS:761-766 simulator and epoch, LIVE, once; V:148-160; GL:48-55 health and armour from table; `GroundHits.integration.test.ts:104`, GST:934 | CLOSED |
| T-13-11 Ground hit tampering | high | mitigate | GL:60 state, 62 side, 63-64 range, 65 damage cut; `GroundLedger.test.ts:18,30,42`, GST:618 | CLOSED (note 1) |
| T-13-12 Ground list size | medium | mitigate | V:15-17,144; BS:9,76-83 (64 buffered); a 256 queue sits before it, MC:35,375; `BattlefieldSync.test.ts:62`, `GroundLedger.test.ts:18` | CLOSED |
| T-13-13 Match config | low | mitigate | GS:685-692 team-only forced to TDM; V:196-210; GST:595,1124 | CLOSED |
| T-13-14 Ground scoring | high | mitigate | GS:807 LIVE only, 815-826 only on the ledger's destroy step; GL:60,68-72 once per unit; `GroundScore.integration.test.ts:74,123,142` | CLOSED |
| T-13-15 Killer stamp | low | mitigate | GS:809 from the connection; GL:71; `GroundHits.integration.test.ts:84` | CLOSED |
| T-13-16 Stale after rematch | medium | mitigate | GS:325 unique stamp, 674, 815, 829; MC:296,371,437-442,655-656; GST:635, `GroundWar.integration.test.ts:322` | CLOSED (note 2) |
| T-13-17 Name markup | medium | mitigate | GS:623,711,739 cleaned; canvas `KillFeed.ts:50-51`, `Scoreboard.ts:94-98`; text `MatchEndScreen.ts:61,98,153-157`, `RespawnOverlay.ts:50,92`, `MultiplayerLobbyScreen.ts:720-723`; VT:83, `pilotText.test.ts:6` | CLOSED |
| T-13-18 Simulator-only messages | high | mitigate | GS:213-215 checks `simulatorId` and `simEpoch`; used at 411, 433, 737, 753, 763, 771; GST:540,934, `GroundFire.integration.test.ts:169` | CLOSED |
| T-13-19 Rights after handover | medium | mitigate | GS:685,698,704 `hostId` only; GST:1025, `Handover.integration.test.ts:240` | CLOSED |
| T-13-20 Provoked handovers | low | accept | See the accepted risks | Accepted |
| T-13-21 AAA and SAM hit spoofing | high | mitigate | GS:420 to 408-417: simulator and epoch, unit in ledger, other side, within reach, victim not ejected; GST:540,558,564 | CLOSED |
| T-13-22 Ground weapon severity | medium | mitigate | V:22-24; `AirDefenceHits.integration.test.ts:110`, VT:166 | CLOSED |
| T-13-23 Target choice cost | low | mitigate | `battlefield/AirDefence.ts:505-540` one terrain check per refresh; `AirDefence.teams.test.ts:352` | CLOSED |
| T-13-24 Ground-fire relay | high | mitigate | GS:753 checked before relay at 757; MC:392; `GroundFire.integration.test.ts:169` | CLOSED |
| T-13-25 Ground-fire size and rate | medium | mitigate | V:244-283; RGF:34,189 pool 512; MC:398; `RemoteGroundFire.test.ts:132`, `HitRate.integration.test.ts:242` | CLOSED |
| T-13-26 Ammunition report | low | mitigate | GL:52-53,80-87; GS:753-756; `GroundLedger.test.ts:77` | CLOSED |
| T-13-47 Mixed versions | medium | mitigate | GS:590,599-602; MC:96-100; `docs/dedicated-server.md:64-71`; `.planning/ROADMAP.md:420,427`; no tag contains `389af75`; GST:362 | CLOSED (note 3) |
| T-13-48 Unknown scenario id | low | mitigate | `mission/scenarios.ts:894-897` falls back to Dogfight (no ground units, 752); `groundWar.test.ts:30` (both under `src/renderer/mission/`) | CLOSED |
| T-13-49 Placement list size | low | accept | See the accepted risks | Accepted |
| T-13-50 Falling jet send rate | medium | mitigate | MC:600-609,637-638; `MultiplayerClient.test.ts:102`, `HitRate.integration.test.ts:154` | CLOSED |
| T-13-51 Extra hit zones | medium | mitigate | `CombatBatcher.ts:31` ordinary parts, V:115-120; `CombatBatcher.test.ts:39`, VT:199 | CLOSED |
| T-13-52 Unknown id rules | low | mitigate | GR:119-121 own-property check; `groundRules.test.ts:36` | CLOSED |
| T-13-53 Snapshot size | low | accept | See the accepted risks | Accepted |
| T-13-54 Ground-fire content | medium | mitigate | V:255-283 limits, finite checks, whole-frame refusal; GS:753; VT:219,239,256,266 | CLOSED |
| T-13-SC Toolchain | high | mitigate | `git diff 2f582e6..HEAD -- package.json package-lock.json` is empty; no test | CLOSED |

## Accepted risks

The plans set these to "accept". All are low.

- **T-13-05 local preset lookup:** only the pilot's own preset reaches it, and no network input does. `storesForSelection` now has test callers only; the lobby uses `buildStationLoadout`, which shows its errors and disables the launch.
- **T-13-49 placement list size:** the list comes from the game's own scenario data. Only the scenario id crosses the network.
- **T-13-53 snapshot in the welcome message:** at most 64 units.
- **T-13-20 provoked handovers:** the role is sticky. The plan's "one small message" is not exact: a change sends an empty `ai-state`, a `sim-changed` with up to 64 ammunition entries, and a notice. "Friends-only" is not enforced, because the password is optional. The bound is the limit of 150 messages a second.

## What the mitigations do not do

- **T-13-11:** the server cuts damage to the claimed rounds times the weapon's maximum, but the weapon and the rounds are the client's claim. A forged client can destroy any enemy unit in reach with one entry, and score in Ground War.
- **T-13-16:** the match stamp is added when a hit is sent, not when the weapon is fired. A bomb still in the air when a new match starts counts there.
- **T-13-47:** "no release before 13.1" is a process rule. No tag contains this phase, but `origin/main` already carries the commits "phase 13 partial" with protocol version 3, and `scripts/publish-release.cjs` stops there only because the package version is still 0.3.0.
- **T-13-21, T-13-22:** the severity limit follows the claimed weapon and not the unit's type.
- **T-13-25:** the pool of 512 limits the rounds held, not the rounds processed in one tick.
- Side and range checks rest on positions and teams that clients report. The battlefield owner's unit list is not compared with the scenario.

## Limits of the evidence

- No test covers the log cut (T-13-03), the skipped store ids (T-13-04), the client's queue bound (T-13-08) or the toolchain (T-13-SC, checked by diff).
- The refused build string is logged unescaped, at up to 64 characters. It is outside the register.
- No summary reports an unregistered threat flag.
- The manual checks have not been done.
