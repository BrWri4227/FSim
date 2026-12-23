---
phase: "11"
slug: cas-missions
status: verified
threats_open: 0
asvs_level: 1
created: "2026-12-23"
---

# Phase 11 security verification

The retroactive ASVS Level 1 audit (block on high) covered authored mission data entering the spawner, restored choices and mission text entering the briefing and loadout screens, weapon events and radio callbacks driving the verdict, the in-flight rearm, and the offline radio manifest. All ten threats in the nine plans are dispositioned `mitigate`, and each mitigation was found in the code. 11-02 was checked at HEAD; its merge is already in the `fa9c44b` base.

| Threat | Severity | Evidence | Status |
|---|---|---|---|
| T-11-01 Faulty mission data silently drops required units | Medium | `CasCatalog.ts:100-107,119,153-157` rejects unknown units and roles, wrong teams, non-finite values, empty task or target sets and duplicate task IDs when the catalog is imported. `MissionTracker.ts:107-112,220-224` counts only active target-set IDs and never wins on an empty set. Tests: `CasCatalog.test.ts:341-366`, `a10cScenarios.test.ts:497-505`. | Closed |
| T-11-02 Gun activity or kill credit is attributed wrongly | Medium | `GunSystem.ts:180-183,221` stamps each round with the canonical shooter ID. `230-241,259` reports a release with copied positions only after a round spawns. `combatFeedback.ts:82` suppresses celebration for a friendly ground loss. Tests: `GunSystem.test.ts:247,283,319`, `combatFeedback.test.ts:457`. | Closed |
| T-11-03 Restored choices or mission text alter the launch or become markup | High | Mission text uses `textContent` or canvas text (`PilotOptions.ts:8-13`, `CasBriefingScreen.ts:162,243-246`, `LoadoutScreen.ts:337`, `MissionSelectScreen.ts:72`). `casLaunchIssue` (`LoadoutScreen.ts:87-93`) blocks a missing task or non-finite start at `CasBriefingScreen.ts:202-211` and `LoadoutScreen.ts:499-503,849`. Unknown aircraft and presets fall back (`LoadoutScreen.ts:160-163,209`). `stationLoadout.ts:28-80` refuses bad stations, stores, counts and weight. Tests: `CasBriefing.test.ts:406-431,439-458,460-478`. | Closed |
| T-11-04 Invalid vectors or repeated runs accumulate emitters and calls | Medium | `CasMarks.ts:261-268` refuses a non-finite landing point and holds it within 150 m. `118,144` allow one pending request and one mark per task. `311` reuses the scene's smoke fields. `157-195` withdraws stale work. Tests: `CasMarks.test.ts:351,427-488,600`. | Closed |
| T-11-05 Duplicate events or missing audio inflate totals or strand the pilot | Medium | `CasBda.ts:253-263,290-292` counts each task death once. `155-169,213-221,363-376` drops old generations. `189-194` uses a sim-time fallback. Playback is bounded by the radio's 16-call queue (`RadioVoice.ts:217-223`) and three refusals (`CasBda.ts:372`). Listeners are removed at `CasBda.ts:223-228` and `FlightSession.ts:2505,2538`. Tests: `CasBda.test.ts:219,296,312,339,356`, `RadioVoice.test.ts:271`. | Closed |
| T-11-06 A shared model or stale role identifies the wrong friendlies | Medium | `CasCatalog.ts:105` ties role to team. `EntityManager.ts:471-495` judges by the unit's own role, keeps the real killer and credits no friendly kill. `MissionTracker.ts:131-134` builds membership from the rosters, and `150-153` judges fratricide before a win or next leg. `CasBda.ts:269-273` skips units killed that tick. Tests: `CasOutcome.test.ts:276-376,388-424,443-535`. | Closed |
| T-11-07 Stale or malformed counts duplicate stores or break flight mass | Medium | `PlayerAircraft.ts:830-832` deep-copies the launch load. `839-873` validates every store and round count before applying any. `CasRearm.ts:64-68,79-84` serves one completion per touchdown and cancels when the service is no longer eligible. `FlightSession.ts:2506` drops it on disposal. Tests: `CasRearm.test.ts:318,355,443,497`. | Closed |
| T-11-08 A stale callback advances the wrong task or leaves a spot | Medium | `CasRetask.ts:14-23` restarts the pause for each report generation. `MissionTracker.ts:115-129,198-204` starts a phase once. `CasBda.ts:382-386` latches the closing report once. `CasMarks.ts:157-178,280-282` removes and expires owned spots. Tests: `CasRetask.test.ts:210,223,264,279`, `CasMarks.test.ts:791,889`. | Closed |
| T-11-09 Unsafe media paths leave the renderer or absent speech is hidden | High | `RadioVoice.ts:69,354-359` requests only manifest paths. `verify-radio-package.cjs:55,61-63` rejects remote, absolute and traversing entries, `26-52,102-123` rejects missing, malformed or altered WAVs, and `80-100` rejects unauthored text. Tests: `CasRadio.test.ts:277-314` (verifier), `256,338` (missing media). No main or preload change. | Closed |
| T-11-SC Unreviewed dependency enters the toolchain | High | `package.json` and `package-lock.json` are unchanged from `fa9c44b`, and no new third-party package is imported, so no install review was triggered. Checked by diff; there is no automated test. | Closed |

The phase diff (`fa9c44b` to `a5d2be3`) changes nothing under `src/shared`, `src/server`, `src/renderer/network`, `src/main` or `src/preload`: no wire protocol change and no new IPC. It adds no dependency, remote fetch or HTML string sink. It replaces mission-text `innerHTML` on the mission list and loadout banner with text properties. The 11-02 merge touches only the gun system, combat feedback, their tests and planning files.

No summary reports a threat flag, so there are no unregistered flags.

Limits of the evidence, none of which opens a threat:

- T-11-04: the explicit finite check is on the smoke landing point. The laser spot takes the live unit position, where the nearest-distance comparison screens north and east (`CasMarks.ts:241-247,254`) but the down value is not checked again.
- T-11-05: `CasBda` has no count cap of its own on waiting reports. The bound comes from the radio queue, the refusal limit and the sim-time deadlines.
- T-11-07: there is no service generation counter. The rearm is synchronous, and touchdown identity plus the station comparison reject a stale service or manifest.
- T-11-09: `verify-radio-package.cjs` is run by hand and is not in `npm run ci`. CI covers its manifest and source-clip checks through `CasRadio.test.ts`; the build and package folders are checked only by the manual run.

The audit accepted no exceptions. The CAS tests and the related gun, feedback, radio, scenario, entity and tick-order tests passed: 524 of 524 across 17 files. The full CI suite and the packaged checks were not rerun for this audit.
