---
phase: 11-cas-missions
verified: "2026-12-23T15:48:49Z"
status: human_needed
score: "7/7 automated requirement paths"
covered_digest: "v4:sha256:f06e945d5263fa530396796c84d1c4a28f683cb6cd38fbef867f795d1299fd24"
covered_files:
  - .planning/phases/11-cas-missions/11-01-PLAN.md
  - .planning/phases/11-cas-missions/11-01-SUMMARY.md
  - .planning/phases/11-cas-missions/11-02-PLAN.md
  - .planning/phases/11-cas-missions/11-02-SUMMARY.md
  - .planning/phases/11-cas-missions/11-03-PLAN.md
  - .planning/phases/11-cas-missions/11-03-SUMMARY.md
  - .planning/phases/11-cas-missions/11-04-PLAN.md
  - .planning/phases/11-cas-missions/11-04-SUMMARY.md
  - .planning/phases/11-cas-missions/11-05-PLAN.md
  - .planning/phases/11-cas-missions/11-05-SUMMARY.md
  - .planning/phases/11-cas-missions/11-06-PLAN.md
  - .planning/phases/11-cas-missions/11-06-SUMMARY.md
  - .planning/phases/11-cas-missions/11-07-PLAN.md
  - .planning/phases/11-cas-missions/11-07-SUMMARY.md
  - .planning/phases/11-cas-missions/11-08-PLAN.md
  - .planning/phases/11-cas-missions/11-08-SUMMARY.md
  - .planning/phases/11-cas-missions/11-09-PLAN.md
  - .planning/phases/11-cas-missions/11-09-SUMMARY.md
  - scripts/verify-radio-package.cjs
  - src/renderer/App.ts
  - src/renderer/FlightSession.tickOrder.test.ts
  - src/renderer/FlightSession.ts
  - src/renderer/audio/radioManifest.json
  - src/renderer/battlefield/CasMarks.ts
  - src/renderer/entities/EntityManager.ts
  - src/renderer/entities/GroundTarget.ts
  - src/renderer/entities/PlayerAircraft.ts
  - src/renderer/mission/MissionTracker.ts
  - src/renderer/mission/ScenarioSpawner.ts
  - src/renderer/mission/a10cScenarios.test.ts
  - src/renderer/mission/cas/Brief.test.ts
  - src/renderer/mission/cas/Brief.ts
  - src/renderer/mission/cas/BriefSequencer.test.ts
  - src/renderer/mission/cas/BriefSequencer.ts
  - src/renderer/mission/cas/CasBda.test.ts
  - src/renderer/mission/cas/CasBda.ts
  - src/renderer/mission/cas/CasBriefing.test.ts
  - src/renderer/mission/cas/CasCalls.ts
  - src/renderer/mission/cas/CasCatalog.test.ts
  - src/renderer/mission/cas/CasCatalog.ts
  - src/renderer/mission/cas/CasMarks.test.ts
  - src/renderer/mission/cas/CasOutcome.test.ts
  - src/renderer/mission/cas/CasRadio.test.ts
  - src/renderer/mission/cas/CasRearm.test.ts
  - src/renderer/mission/cas/CasRearm.ts
  - src/renderer/mission/cas/CasRetask.test.ts
  - src/renderer/mission/cas/CasRetask.ts
  - src/renderer/mission/cas/CasStarts.test.ts
  - src/renderer/mission/scenarios.ts
  - src/renderer/types/mission.ts
  - src/renderer/types/optionalSeams.test.ts
  - src/renderer/ui/BriefKneeboard.test.ts
  - src/renderer/ui/BriefNavigation.test.ts
  - src/renderer/ui/BriefNavigation.ts
  - src/renderer/ui/CasBriefingScreen.ts
  - src/renderer/ui/LoadoutScreen.ts
  - src/renderer/ui/MissionSelectScreen.ts
  - src/renderer/weapons/BombSystem.ts
  - src/test/casAttack.ts
  - src/test/casDepot.ts
  - src/test/casOpenField.ts
  - src/test/casSession.ts
  - tools/radio-smoke/brief.cjs
  - tools/radio-smoke/run.cjs
  - tools/tts/README.md
  - tools/tts/cas11.json
  - tools/tts/generate.py
human_verification:
  - test: "H1: Read the three CAS cards and briefings, using only the keyboard: tab, toggle the start, Enter, Escape"
    expected: "Text reads well; focus is visible; Enter continues and Escape goes back"
    why_human: "Needs a pilot or a listener."
  - test: "H2: View each briefing, its map and the Depot Ridge RESTRICTIONS box at the smallest and largest window sizes"
    expected: "Labels are readable and do not overlap; the page opens at the top"
    why_human: "Needs a pilot or a listener."
  - test: "H3: Open each kneeboard and Insert map in flight"
    expected: "Open Field shows \"None nearby\" and \"No restrictions\" with no zone; Timber Edge shows the attack-heading wedge and friendlies; Depot Ridge shows altitude, egress and friendlies, all legible"
    why_human: "Needs a pilot or a listener."
  - test: "H4: Fly each of the three cards from the air start with the recommended load"
    expected: "Line 1 about 3 s after the first frame, no browser voice over it; weather and daylight as briefed; no terrain trap on the run in"
    why_human: "Needs a pilot or a listener."
  - test: "H5: Fly each card from the runway"
    expected: "Steerpoints, map and card up at once; no JTAC speech until within 3 km of the IP, then line 1 once"
    why_human: "Needs a pilot or a listener."
  - test: "H6: Change aircraft on a CAS card and fly it"
    expected: "The jet and its loads work; the A-10's saved choices are unchanged afterwards"
    why_human: "Needs a pilot or a listener."
  - test: "H7: Open Field: find and attack the vehicles"
    expected: "They stand in open ground with the gun behind; the third kill brings the success debrief; the difficulty is the lowest of the three"
    why_human: "Needs a pilot or a listener."
  - test: "H8: Timber Edge: find the tanks at high and low graphics detail"
    expected: "Findable, with trees behind them; friendlies 700 m west are recognisable"
    why_human: "Needs a pilot or a listener."
  - test: "H9: Timber Edge: fly both taskings on one Mixed CAS load, under fire"
    expected: "Finishable without rearming; the missile teams and ZSU-23-4 are dangerous but fair"
    why_human: "Needs a pilot or a listener."
  - test: "H10: Depot Ridge: find the depot under BROKEN cloud from the grid and attack with Bombs, leaving defences alive"
    expected: "Visible, finishable within the load; SA-8 difficulty is the highest of the three"
    why_human: "Needs a pilot or a listener."
  - test: "H11: Compare friendly orange panels with the zone from the cockpit"
    expected: "Friendlies are told apart from enemy trucks"
    why_human: "Needs a pilot or a listener."
  - test: "H12: Run in on Open Field; watch the red smoke from 5 to 8 km, by eye and through the pod"
    expected: "Clearly red, drifting with the wind, not hidden by the cockpit; the correction matches where it landed"
    why_human: "Needs a pilot or a listener."
  - test: "H13: Run in on Timber Edge; enter code 1564 if not preset, use an AGM-65E"
    expected: "The laser is found on a surviving tank and expires after about 60 s"
    why_human: "Needs a pilot or a listener."
  - test: "H14: On leg two, watch the white WP"
    expected: "Distinct from red smoke, drifting, visible for about 60 s, correction matches"
    why_human: "Needs a pilot or a listener."
  - test: "H15: Let a mark expire with targets alive, turn out and run in again"
    expected: "A new mark each time; none on the way out"
    why_human: "Needs a pilot or a listener."
  - test: "H16: Listen to all four briefs, the mark calls, damage reports and check-fire, in the package with the network off"
    expected: "Intelligible, digits and call signs right, joins between clips not jarring, captions match"
    why_human: "Needs a pilot or a listener."
  - test: "H17: Note when \"Mark on the way\" is heard"
    expected: "Acceptable between brief lines 7 to 9; if not, the mark should wait for the brief to end"
    why_human: "Needs a pilot or a listener."
  - test: "H18: Compare a report's \"From the smoke\" direction and distance with the scene"
    expected: "They match the wreck and the next target; counts and types are right"
    why_human: "Needs a pilot or a listener."
  - test: "H19: Say Again during a brief; be interrupted by a missile warning"
    expected: "The brief restarts from line 1; an interrupted line is read again; the mark correction is not repeated by Say Again"
    why_human: "Needs a pilot or a listener."
  - test: "H20: Finish a mission at 1x and at 4x time"
    expected: "The last report is heard whole, then the debrief; nothing speaks after it"
    why_human: "Needs a pilot or a listener."
  - test: "H21: Start from the runway, take off, return, land and rearm"
    expected: "Tower and ground calls (browser voice), including the rearm call, do not talk over the JTAC. See the note below"
    why_human: "Needs a pilot or a listener."
  - test: "H22: Damage a friendly without destroying it"
    expected: "One check-fire call; the mission goes on"
    why_human: "Needs a pilot or a listener."
  - test: "H23: Destroy a friendly"
    expected: "A neutral feed line with no flash, splash call, sound or replay kill mark; wording reads as a casualty; the mission fails"
    why_human: "Needs a pilot or a listener."
  - test: "H24: Drop a bomb inside the friendly zone that harms nothing"
    expected: "No penalty"
    why_human: "Needs a pilot or a listener."
  - test: "H25: Die, and separately eject, with a pass open"
    expected: "The report caption is readable; the result is a loss"
    why_human: "Needs a pilot or a listener."
  - test: "H26: Run out of stores, fly a real approach to Home, stop with brakes held (the A-10 must settle to 1 m/s), move during the countdown, stop again"
    expected: "HUD line readable; cancels on movement; 10 s later the launch stores are on the jet and the same targets remain"
    why_human: "Needs a pilot or a listener."
  - test: "H27: Continue from the success debrief, fly home and land"
    expected: "Free flight, no second report or victory, no rearming"
    why_human: "Needs a pilot or a listener."
  - test: "H28: Timber Edge: let the first report finish, then restart the mission"
    expected: "A short pause, new 9-line, map and steerpoints; first results kept; no flight reset; a restart begins at leg one"
    why_human: "Needs a pilot or a listener."
  - test: "H29: Fire the gun in any mission"
    expected: "Rounds, effects and sounds as before 11-02"
    why_human: "Needs a pilot or a listener."
---

# Phase 11 verification

All nine plans are implemented. `workflow.verifier` is off in the project config, so no separate verifier agent ran: this report was written by the orchestrator from the checks below, after an independent code review and security audit.

At `6cabe1e`: typecheck, lint and build exit 0; 170 test files, 2,258 passed, 1 existing skip. The local Windows package was rebuilt from that commit; the verifier found all 108 radio clips in source, build and package, and the packaged brief and combat smokes passed, muted.

`tools/radio-smoke/run.cjs` is intermittent. One run on this package failed: all 10 scenarios passed, but 26 of 108 clips failed the catalog check. Those 26 then replayed with normal sound levels, and an unmodified full rerun passed 108 of 108. The check fails a clip when its 5 ms page timer records no sound, so a throttled timer is the likely cause; that is not proven.

| Requirement | Verified path | Evidence |
|---|---|---|
| CAS-01 | Three solo cards, four taskings, each winnable with its own load | `CasCatalog`, `CasStarts`, `a10cScenarios` |
| CAS-02 | Briefing, map and preselected editable load | `CasBriefing`, `LoadoutScreen` |
| CAS-03 | Both starts, same battlefield | `CasStarts` |
| CAS-04 | Target set, loss, fratricide, rearm, Continue Flying | `CasOutcome`, `CasRearm`, `MissionTracker` |
| CAS-07 | Second 9-line after the first report | `CasRetask`, `MissionPhases` |
| JTAC-08 | Red smoke, coded laser, white WP, coordinates only | `CasMarks` |
| JTAC-12 | One report per pass and a final one before the debrief | `CasBda`, `CasRadio` |

## Seen in the packaged game

Screenshots were taken with the jet placed by script and made invincible, so they show appearance, not playability:

- mission list, three briefings, loadout screen with the A-10C marked recommended;
- 9-line kneeboard and Insert map on Depot Ridge, Insert map on both Timber Edge taskings;
- red smoke and white WP near their targets, the depot, and orange panels on a friendly truck from about 300 m;
- the Timber Edge handoff from first to second tasking.

No page errors were logged. The orange panels are small, and at 600 m the missile warnings covered the Timber Edge tanks in the HUD, so H8, H9 and H11 deserve attention.

## Not verified

Nobody has flown a mission or heard a clip. The 29 checks are in [11-UAT.md](11-UAT.md). The ten flagged prohibitions in [11-09-SUMMARY.md](11-09-SUMMARY.md) still need review. No requirement is marked complete until then.
