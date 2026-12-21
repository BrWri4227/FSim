---
phase: "11"
slug: cas-missions
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-21"
---

# Phase 11 — Validation Strategy

After each task run its focused tests. After each wave run npm run test and npm run build. Verify Phase 8 and 10 contracts on the integration branch before execution.



### Test Framework

Use installed Vitest 4.1.12, Node environment, `include: ['src/**/*.test.ts']` and `setupFiles: ['src/test/canvasStub.ts']`. Scripts include `"test": "vitest run"` and `"ci": "npm run typecheck && npm run lint && npm run test"`. [VERIFIED: vitest.config.ts:1-11] [VERIFIED: package.json:10-17] [VERIFIED: npm list vitest --depth=0]

Baseline command `npm run test -- MissionTracker MissionPhases ScenarioSpawner.groundIds a10cScenarios FlightSession.tickOrder` returned “5 passed (5)”, “44 passed (44)”, “Duration  3.63s”. This covers existing behavior only. [VERIFIED: local Vitest baseline run]

### Phase Requirements → Test Map

Proposed quick suite filters below are new Wave 0 test names. Pair each with the production entry point. [VERIFIED: .planning/REQUIREMENTS.md:102-108] [VERIFIED: .planning/REQUIREMENTS.md:120-124]

| ID | Automated checks | Quick command | Coverage |
|---|---|---|---|
| CAS-01 | Three cards, four tasks, valid IDs, terrain and team membership, restrictions, no lobby entries | `npm run test -- CasCatalog a10cScenarios` | New and existing |
| CAS-02 | Brief map, preset actually equipped, manual changes, other jet, saved defaults, Back | `npm run test -- CasBriefing` | New |
| CAS-03 | All six starts, same unit positions, one-shot IP speech, restart | `npm run test -- CasStarts ScenarioSpawner.groundIds` | New and existing |
| CAS-04 | Threat kills, duplicate death, friendly warning, simultaneous fatal blast, death, out of stores, home reload and Continue | `npm run test -- CasOutcome CasRearm MissionTracker` | New and existing |
| CAS-07 | BDA completion then pause then exactly one spawn and replacement, stale callbacks and replay | `npm run test -- CasRetask MissionPhases` | New and existing |
| JTAC-08 | Inbound edge, wind, colour, offset limit, code change, expiry, re-mark, coordinates-only | `npm run test -- CasMarks` | New |
| JTAC-12 | Burst misses, pending clusters, delayed impacts, grouped counts, terminal summary, pause, unavailable audio and disposal | `npm run test -- CasBda FlightSession.tickOrder` | New and existing |

### Sampling Rate

Run the relevant filter per task. At wave boundaries use `npm run ci`. Before verification also run `npm run build`, Phase 8's package verifier and manual simulator acceptance. [VERIFIED: package.json:8-17] [VERIFIED: .planning/phases/08-jtac-9-line-brief-radio-voice/08-01-PLAN.md:45-58]

### Wave 0 Gaps

- Add deterministic fixtures with a fake sim clock, controlled voice completion and a real bus, spawner, tracker and supported weapon updates. Exercise loss, replacement, retry and disposal at each pending boundary. [VERIFIED: src/renderer/FlightSession.tickOrder.test.ts:84-101]
- Extend the all-scenario harness and pin session order around marks, reports and evaluation. Require one end-to-end pass through an authored mission before adding remaining variants. [VERIFIED: src/renderer/mission/a10cScenarios.test.ts:267-331]
- Manually verify all six launches, aircraft switching, daylight tree visibility, actual wind drift, mixed-unit voice and map agreement, rearm and return, terminal report and Continue. The Node harness uses a canvas stub. [VERIFIED: vitest.config.ts:3-10]



## Manual verification

Fly each mission from both starts. Check map alignment, ground visibility, audible calls and subtitles, mark expiry, rearm and final report before debrief. Repeat Mission 2 through replacement and restart. Record packaged voice and fallback separately. Exercise friendly damage, friendly loss and player death. Reject duplicate calls or stale marks.

## Sign-off

- [ ] All task tests collected and passing
- [ ] Full suite and build green
- [ ] Six starts and failure paths recorded

## Per-Task Verification Map

| Task | Wave | Check | Status |
|---|---|---|---|
| 11-01-1 | 1 | npm run test -- a10cScenarios MissionTracker MissionPhases | pending |
| 11-01-2 | 1 | npm run test -- CasCatalog ScenarioSpawner.groundIds a10cScenarios | pending |
| 11-02-1 | 1 | npm run test -- GunSystem | pending |
| 11-02-2 | 1 | npm run test -- combatFeedback | pending |
| 11-03-1 | 2 | npm run test -- CasBriefing | pending |
| 11-03-2 | 2 | npm run test -- CasBriefing LoadoutScreen presets | pending |
| 11-03-3 | 2 | npm run test -- CasStarts ScenarioSpawner.groundIds BriefSequencer | pending |
| 11-04-1 | 3 | npm run test -- CasMarks | pending |
| 11-04-2 | 3 | npm run test -- CasMarks FlightSession.tickOrder | pending |
| 11-04-3 | 3 | npm run test -- CasRadio RadioVoice | pending |
| 11-05-1 | 4 | npm run test -- CasBda FlightSession.tickOrder | pending |
| 11-05-2 | 4 | npm run test -- CasBda CasOutcome FlightSession.tickOrder MissionTracker | pending |
| 11-05-3 | 4 | npm run test -- CasRadio CasBda CasOutcome | pending |
| 11-06-1 | 5 | npm run test -- CasOutcome MissionTracker combatFeedback | pending |
| 11-06-2 | 5 | npm run test -- CasOutcome CasCatalog CasBda | pending |
| 11-06-3 | 5 | npm run test -- CasMarks CasStarts CasCatalog a10cScenarios | pending |
| 11-07-1 | 5 | npm run test -- CasRearm Practice | pending |
| 11-07-2 | 5 | npm run test -- CasRearm racks hardpointFit a10Weapons | pending |
| 11-08-1 | 6 | npm run test -- CasMarks CasCatalog Marks MaverickSeeker laserGuidance | pending |
| 11-08-2 | 6 | npm run test -- CasRetask MissionPhases | pending |
| 11-08-3 | 6 | npm run test -- CasRetask CasMarks CasStarts MissionPhases a10cScenarios | pending |
| 11-09-1 | 7 | npm run test -- CasRadio RadioVoice | pending |
| 11-09-2 | 7 | npm run test -- CasRadio CasBda BriefSequencer RadioVoice | pending |
| 11-09-3 | 7 | npm run test -- CasStarts CasBriefing CasCatalog CasOutcome CasRetask | pending |
