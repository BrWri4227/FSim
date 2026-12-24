---
phase: "12"
slug: jtac-callouts-cas-debrief
status: verified
threats_open: 0
asvs_level: 1
created: "2026-12-23"
---

# Phase 12 security verification

ASVS Level 1 audit, block on high, of the threats authored in the 17 plans. Diff `e6e9fcb` to `50b7f06`. All 19 threats are dispositioned `mitigate`, and each mitigation was found in the code.

Paths: the CAS modules are in `src/renderer/mission/cas/`, weapon systems in `src/renderer/weapons/`, `RadioVoice` in `src/renderer/audio/`, `CasBest` in `src/renderer/persistence/`, and the debrief files in `src/renderer/ui/`.

| Threat | Severity | Evidence | Status |
|---|---|---|---|
| T-12-01 Faulty requested-weapon data | Medium | `CasCatalog.ts:45` types the list as non-empty families. `146-171,203,230` refuses an empty list, an unknown family, an unknown jet or preset, and a load carrying none of the requested weapons, all when the mission is built. Tests: `CasCatalog.test.ts:758,784-795`. | Closed |
| T-12-02 Assessor floods the radio or grows without limit | Medium | Listeners only buffer (`AttackAssessor.ts:267-279`). `note` keeps one finding per kind per pass (`810-815`). `file` discards a closed pass's entries (`666-679`). `dispose` unsubscribes and cancels calls (`393-403`, called at `FlightSession.ts:2571`). Tests: `AttackAssessor.test.ts:78,289,369,1155`, `JtacCalls.test.ts:234`. | Closed |
| T-12-03 Bad limits or poses give false restriction findings | Medium | `CasCatalog.ts:182-192` requires finite heading windows, a floor below the ceiling, and a sector with positive width and finite radius. Non-finite poses are skipped at `attackRules.ts:202-204,259` and `AttackAssessor.ts:470,501`. Tests: `attackRules.test.ts:41,110,126` (every tier, bad poses), `CasCatalog.test.ts:471-481`. | Closed |
| T-12-04 Radio queue overload or endless replay | Medium | `RadioVoice.ts:72,224-231` keeps 16 waiting calls and drops the oldest of the lowest rank. `JtacCalls.ts:270-286,310-336` limits calls per run. `CasBda.ts:203-209,398-418` bounds a report by three refusals and a deadline. Tests: `RadioVoice.test.ts:271,428`, `JtacCalls.test.ts:515`, `CasBda.test.ts:279,300,330`. | Closed |
| T-12-05 A unit's role is read wrongly | Medium | Roles come only from the rosters of this and earlier taskings (`AttackAssessor.ts:296-297,549-553,568-577`), so unknown IDs match nothing and a unit despawned that tick is still known. Tests: `AttackAssessor.test.ts:192,1444,1462,1487`. | Closed |
| T-12-06 Neutral trucks parked where a correct attack could hit them | Low | The trucks are authored at `CasCatalog.ts:304-305,368-369,394-395,466-467`. `CasCatalog.test.ts:82` measures spawned positions on all four tasks: 300 to 600 m from every target. `142` drops every bomb type on every target and finds both trucks undamaged. | Closed |
| T-12-07 Misleading "from hits" correction | Medium | Only the local shooter's effects are buffered (`AttackAssessor.ts:267-269`). `332-340` uses only judged releases of the closing pass and leaves out threat and air-to-air use. `attackRules.ts:126` drops non-finite places. Tests: `CasBda.test.ts:406` (unequal offsets, both axes), `CasCorrection.test.ts:68,85`. | Closed |
| T-12-08 Debrief text becomes markup | Medium | `CasDebriefSection.ts:117-122,137` writes every string with `textContent`, and the row model (`15-23`) is plain strings. The new best line uses `DebriefScreen.ts:275-277`, also `textContent`. The phase diff adds no HTML string sink. Tests: `CasDebriefSection.test.ts:156,209`. | Closed |
| T-12-09 Corrupt saved grades, or saved times overwritten | Medium | `CasBest.ts:24-41` filters grade and seconds and rebuilds each entry. The file only uses the `casBests` key (`9,32,56`). `App.ts:307-311` sends graded wins there and not to `bests`. Tests: `CasBest.test.ts:51,62,82,89,102`, `App.test.ts:59`. | Closed |
| T-12-10 Unsafe or missing radio files in the package | High | `RadioVoice.ts:74,365-367` requests only manifest paths. `verify-radio-package.cjs:76,84` fixes each file name to its clip ID, which refuses remote, absolute and traversing paths. `47-73,131-136` refuses malformed or altered WAVs. `19-44,91` requires every Phase 12 clip. Tests: `CasRadio.test.ts:290,297,309-326,328-343`. I ran the verifier on `release/win-unpacked`: exit 0, 139 clips verified in source, build and package. | Closed |
| T-12-11 Bomb and rocket effects matched to the wrong release | Medium | `BombSystem.ts:102` and `RocketSystem.ts:89` build IDs from shooter, class and a counter that is never reset, and no code reassigns them. `AttackAssessor.ts:209,268,559-560` matches only the exact shooter, class and ID, and drops the rest. Tests: `combatEvents.weapons.test.ts:436,469,502` (reverse completion), `a10Weapons.test.ts:210`, `AttackAssessor.test.ts:245`. | Closed |
| T-12-12 Gun and missile effects matched to the wrong release | Medium | `GunSystem.ts:88,234-235` ties each round to its burst and `348,375,394-403` reports that burst on late effects. `MissileSystem.ts:253,277-278,612,740,748` carries the missile's own ID and launch target. Tests: `GunSystem.test.ts:359,375,394,432`, `combatEvents.weapons.test.ts:256,274,296`. | Closed |
| T-12-13 Voice catalog loses or misstates clips | Medium | `generate.py:123-127` and `verify-radio-package.cjs:101-121` read both catalogs. The phase adds 31 WAVs (108 to 139) and changes or removes none. Tests: `JtacCalls.test.ts:94` (all 266 calls match their clips' words), `CasRadio.test.ts:207,215`, `CasCatalog.test.ts:837`. | Closed |
| T-12-14 Sector mistake charged to the wrong pass | Medium | The watch keeps the original pass, target and sector (`AttackAssessor.ts:448-460`) and counts from the release time (`490-493`). It applies a crossing only once the first non-threat release has settled (`471-474`). Tests: `AttackAssessor.test.ts:798,824,840,867,903`. | Closed |
| T-12-15 One JTAC call silently replaces another | Medium | No request built in `JtacCalls.ts:142-152,185-197` has a key, and `RadioVoice.ts:173,213-221` replaces only keyed calls. Tests on the real pending and loading queues: `JtacCalls.test.ts:422,440,487`, `CasRadio.test.ts:727`. | Closed |
| T-12-16 Unfair "released after abort" | Medium | The abort time is stored for its run only when the call starts (`AttackAssessor.ts:831-835`). It is compared with the release time after settlement and the threat exemption (`759-764,787-791`). Tests: `AttackAssessor.test.ts:1234,1256,1275,1297,1347`, `CasRadio.test.ts:774,801` (expired, cancelled, text-only). | Closed |
| T-12-17 Danger close misjudged | Medium | `attackRules.ts:95` measures a cluster bomb from its centre only. `AttackAssessor.ts:310-312,591,629-631` files all of the tick's damage before judging near misses. Tests: `AttackAssessor.test.ts:1834,1855,1969` (near miss on the same tick as damage, and as a death). | Closed |
| T-12-18 Score inflated or changed later | Medium | Pars must be positive and finite at load (`CasCatalog.ts:204-206,246`) and at scoring (`CasScore.ts:48`). Victims are counted by distinct ID (`50,60`). The first verdict is kept and deep-frozen (`AttackAssessor.ts:201-207,354-366`). Tests: `CasScore.test.ts:94,125,135`, `CasCatalog.test.ts:844`, `AttackAssessor.test.ts:2219,2279`. | Closed |
| T-12-SC Unreviewed dependency enters the toolchain | High | `package.json`, `package-lock.json`, `tools/tts/requirements.txt`, `generate.py` and `catalog.json` (model hashes) are unchanged from `e6e9fcb`. No new third-party package is imported, so no review was triggered. Checked by diff; there is no automated test. | Closed |

The phase changes nothing under `src/shared`, `src/server`, `src/renderer/network`, `src/main` or `src/preload`, and adds no dependency, remote fetch or HTML string sink. No summary reports a threat flag.

## Limits of the evidence

None of these opens a threat.

- **T-12-02:** no test asserts that the bus listeners are gone after `dispose`; that rests on the code. A release still unjudged when its pass closes is discarded without being judged. It stays listed as a weapon used and counts as no mistake.
- **T-12-03:** the attack-heading finite check (`CasCatalog.ts:184`) has no test of its own. The refusal tests cover altitude, egress heading and sector.
- **T-12-04:** "one call per run" is one mistake call. Early warnings and check-fire are separate, and a hit on a vehicle already warned of can add one more. Interruptions do not count toward a report's three refusals, and each one restarts its deadline, so the limit is per attempt. That was already so in Phase 11.
- **T-12-06:** spacing is enforced only by tests, not at load.
- **T-12-08:** no test feeds markup into the debrief; closure rests on the `textContent` calls.
- **T-12-10:** the verifier is run by hand and is not in `npm run ci`. CI covers its manifest and source-clip checks through `CasRadio.test.ts`. The truncated, wrong-format, silent and changed-hash branches have no refusal test. `release/` is git-ignored, so the package result applies only to this local build.
- **T-12-11:** there is no explicit guard against a duplicate ID. A repeat would replace the earlier entry (`AttackAssessor.ts:444`), so uniqueness rests on the counters. No assessor test was found for an effect with a missing or unknown release ID.
- **T-12-12:** missile IDs are a timestamp plus a random number, not a counter. They are unique in practice but not by construction.
- **T-12-14:** a release on a later run ends the watch on the earlier one, even if it was aimed at a threat. This favours the pilot.
- **T-12-18:** the plan says "settled" units, but a release still unjudged at the verdict is also charged to ordnance unless it was aimed at a threat or was a marking rocket (`AttackAssessor.ts:852-857`). This cannot inflate a score. 12-15 records it as an assumption.

## Accepted risks

None.

## Security Audit

| Date | Threats | Closed | Open | Run by |
|---|---|---|---|---|
| 2026-12-23 | 19 | 19 | 0 | gsd-security-auditor |

The auditor ran 864 related tests (all passed) and the package verifier (exit 0, 139 clips).

The review fixes in `d6d4285` came after this audit, so line numbers above are those of `50b7f06`. They touch the areas of T-12-04, T-12-15, T-12-16 and T-12-17 (radio ranks, abort grace, near-miss call) and remove no mitigation; the full test suite passed after them, except the known `LethalHits` failure.
