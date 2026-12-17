---
phase: 06-a-10-airframe-cockpit
verified: 2026-12-17T23:05:00Z
status: human_needed
score: 5/5 must-haves verified
covered_files:
  - ".planning/phases/06-a-10-airframe-cockpit/06-01-PLAN.md"
  - ".planning/phases/06-a-10-airframe-cockpit/06-01-SUMMARY.md"
  - ".planning/phases/06-a-10-airframe-cockpit/06-02-PLAN.md"
  - ".planning/phases/06-a-10-airframe-cockpit/06-02-SUMMARY.md"
  - ".planning/phases/06-a-10-airframe-cockpit/06-03-PLAN.md"
  - ".planning/phases/06-a-10-airframe-cockpit/06-03-SUMMARY.md"
  - ".planning/phases/06-a-10-airframe-cockpit/06-04-PLAN.md"
  - ".planning/phases/06-a-10-airframe-cockpit/06-04-SUMMARY.md"
  - ".planning/phases/06-a-10-airframe-cockpit/06-05-PLAN.md"
  - ".planning/phases/06-a-10-airframe-cockpit/06-05-SUMMARY.md"
  - "src/renderer/App.ts"
  - "src/renderer/FlightSession.ts"
  - "src/renderer/aircraftmodels/a10c/A10CCockpit.ts"
  - "src/renderer/aircraftmodels/a10c/A10CExterior.test.ts"
  - "src/renderer/aircraftmodels/a10c/A10CExterior.ts"
  - "src/renderer/aircraftmodels/core/AirframeKit.ts"
  - "src/renderer/aircraftmodels/core/CockpitSimAdapter.ts"
  - "src/renderer/audio/AircraftAudio.ts"
  - "src/renderer/audio/AudioManager.ts"
  - "src/renderer/avionics/FCS.ts"
  - "src/renderer/cockpit/A10CDisplays.test.ts"
  - "src/renderer/cockpit/A10CThreatDisplays.test.ts"
  - "src/renderer/cockpit/CockpitController.ts"
  - "src/renderer/cockpit/MFDPages/EWPage.ts"
  - "src/renderer/cockpit/MFDPages/MaverickPage.ts"
  - "src/renderer/cockpit/MFDPages/StoresPage.ts"
  - "src/renderer/cockpit/MFDPages/UnavailablePage.ts"
  - "src/renderer/cockpit/MFDRenderer.ts"
  - "src/renderer/cockpit/RWRDisplay.ts"
  - "src/renderer/data/afterburnerProfiles.ts"
  - "src/renderer/data/aircraft/a10c.ts"
  - "src/renderer/data/aircraft/capabilities.ts"
  - "src/renderer/data/aircraft/catalog.ts"
  - "src/renderer/data/aircraft/envelopes.test.ts"
  - "src/renderer/data/aircraft/envelopes.ts"
  - "src/renderer/data/aircraft/identity.ts"
  - "src/renderer/data/aircraft/rosterCompleteness.test.ts"
  - "src/renderer/data/aircraft/turnPerformance.ts"
  - "src/renderer/data/hardpoints/a10c_hardpoints.ts"
  - "src/renderer/data/hardpoints/presets.test.ts"
  - "src/renderer/entities/Aircraft.ts"
  - "src/renderer/entities/PlayerAircraft.ts"
  - "src/renderer/entities/radarFreeJet.test.ts"
  - "src/renderer/mission/ScenarioSpawner.ts"
  - "src/renderer/mission/a10cScenarios.test.ts"
  - "src/renderer/mission/scenarios.ts"
  - "src/renderer/physics/EngineThrust.test.ts"
  - "src/renderer/physics/FlightModel.ts"
  - "src/renderer/physics/PerformanceEnvelope.test.ts"
  - "src/renderer/physics/TurnRateRegression.test.ts"
  - "src/renderer/scene/AfterburnerEffect.test.ts"
  - "src/renderer/scene/AfterburnerEffect.ts"
  - "src/renderer/scene/ControlSurfaces.ts"
  - "src/renderer/scene/ImpactPresentation.test.ts"
  - "src/renderer/scene/PlaceholderMeshes.test.ts"
  - "src/renderer/scene/PlaceholderMeshes.ts"
  - "src/renderer/scene/hardpointFit.test.ts"
  - "src/renderer/systems/OverGModel.test.ts"
  - "src/renderer/systems/OverGModel.ts"
  - "src/renderer/types/aircraft.ts"
  - "src/renderer/types/optionalSeams.test.ts"
  - "src/renderer/ui/HUDElements/ThrottleBar.ts"
  - "src/renderer/ui/LoadoutScreen.ts"
  - "src/renderer/ui/MultiplayerLobbyScreen.ts"
  - "src/shared/network/validation.test.ts"
  - "src/shared/registry/ids.test.ts"
  - "src/shared/registry/ids.ts"
covered_digest: "v4:sha256:49b4b431bcf43ed84ac444feb6d2ef0b5d41d08860aaa5dfc53bd2641fc00cef"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 5/5
  gaps_closed:
    - "WR-02: the radar-free A-10C still ran a radar, built tracks and locks (fixed 91fcd83)"
    - "WR-03: FLIR page read NO POD FITTED while the TGP key, HUD inset and Maverick lock worked (fixed ffd4c85)"
  gaps_remaining: []
  regressions: []
deferred:
  - truth: "Pod designate, track and lase with a settable laser code (the FLIR page now draws the pod, but these workflows are not part of this phase)"
    addressed_in: "Phase 10"
    evidence: "Phase 10 success criterion 1: 'In the targeting pod view, the player can designate, track and lase a target with a settable laser code'"
  - truth: "GAU-8 cannon and recoil (A-10C gunSpec is null)"
    addressed_in: "Phase 9"
    evidence: "Phase 9 success criterion 1: 'The GAU-8 fires at about 3,900 spm ... Its recoil acts on the A-10 while firing'"
  - truth: "A-10 accepted in multiplayer / server validation"
    addressed_in: "Phase 13"
    evidence: "Phase 13 goal: 'A-10 in the lobby ... server validation' (MP-01)"
human_verification:
  - test: "Pick the A-10C in the single-player loadout screen, launch Free Flight, view in chase and external view, cycle gear and flaps, deflect pitch/roll/yaw, load a full store set"
    expected: "Reads as an A-10 (nacelles, twin fins, tall canopy, drooped tip); gear legs fold into the pods with no visible clipping mid-travel; elevators, ailerons and twin rudders move the right way; stores meet the pylons and do not hang through the gear pods"
    why_human: "Tests check scale, endpoints, direction and symmetry only. No render has been looked at by any executor; silhouette fidelity and mid-travel clipping are visual"
  - test: "Sit in the A-10C cockpit, put the FLIR page on an MFD, press the TGP key and look at a ground target"
    expected: "The FLIR page reads FLIR OFF until the pod is switched on, then draws the pod picture and agrees with the HUD inset and the Maverick page's lock; it never reads NO POD FITTED"
    why_human: "WR-03 fix: tests assert the page text only ('FLIR OFF', not NO POD FITTED); the live pod picture on the MFD canvas was never looked at"
  - test: "Sit in the A-10C cockpit at the default seat without zooming"
    expected: "Both MFDs, the tab row, the gauges, the dedicated RWR scope and the FLARE/CHAFF readout are legible at about 9 degrees (MFDs) and about 5 degrees (RWR, counts); no shimmer or z-fighting on the wear decals or the canvas faces; legends face the seat the right way up; HUD sight line is clear"
    why_human: "Legibility, lighting and z-fighting under the log depth buffer cannot be judged from geometry assertions"
  - test: "Click bezel keys with the mouse, press F1/F2, switch camera twice, click the RWR and counts"
    expected: "Pages change from both routes, both selections survive camera changes, the right button still freelooks, and clicking the RWR/counts does nothing"
    why_human: "Hit-area feel and input interplay are interactive; tests drive a synthetic ray"
  - test: "Run a mission with a SAM site or hostile fighter in the A-10C with both MFDs on other pages; dispense flares and chaff with the existing keys"
    expected: "The dedicated scope reacts to a real lock, SAM and launch; counts fall on the panel and the stores page and turn amber at zero; EW page FLR/CHF agree"
    why_human: "Tests use the player's own RWR injectors and synthetic events, not a live scenario"
  - test: "Jet-select menu for head_on_bvr, cap_wingman and base_defense; loading-screen intro; base_defense wave 3; press the radar-mode, next-track and lock keys in the A-10C (and once in an F-16 as a control)"
    expected: "Amber 'No onboard radar' note on the A-10C card only for radar-mentioning missions; reworded intro and wave call read naturally; NO ONBOARD RADAR shows once per press and not while held; in the A-10C no radar track or lock appears on the HUD, gunsight or stores page, while the F-16 still locks"
    why_human: "Layout and tone of the wording; the key test stubs the session. WR-02 fix: the new test proves the entity ignores the keys, not what the player sees in a live scenario"
  - test: "Fly at least one air-to-air mission (head_on_bvr or cap_wingman) and one chained mission to the end in the A-10C"
    expected: "The mission can actually be won with the A-10C's available stores (no gun, no radar page) and the 170 m/s start does not make it tedious"
    why_human: "The scenario test completes missions by injecting kill counts into the mission tracker; it does not prove the A-10C can kill the bandits. Feel and winnability need a playtest"
  - test: "Re-check the published anchors against their sources: 381 kn sea-level level speed, 120 kn stall, 6,000 ft/min climb, +7.33 g at 31,000 lb"
    expected: "Figures match the cited USAF/manufacturer data"
    why_human: "06-01 states the figures were written from memory with no network access. Sustained-turn (10-18 deg/s) and roll (0.8-1.8 s) bounds are labelled estimate, so they guard regressions but do not verify the airframe against data"
---

# Phase 6: A-10 Airframe & Cockpit Verification Report

**Phase Goal:** The player can pick the A-10C and fly it in existing single-player scenarios, with a flight model matched to published figures, a real-scale exterior model and a CAS-ready cockpit.
**Verified:** 2026-12-17T23:05:00Z
**Status:** human_needed
**Re-verification:** Yes, after review fixes WR-02 (91fcd83) and WR-03 (ffd4c85)

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | A-10C flyable with speeds, stall, climb, sustained turn, roll and loadout-dependent G limits matched to published figures within test tolerances, guarded by the per-class envelope test | VERIFIED (with caveat) | `a10c` registered in `ids.ts`, `catalog.ts` roster, flight model in `a10c.ts` (157 lines, twin TF34 72 kN, `afterburnerThrottleMin: 1`, `loadFactorLimits`). `envelopes.ts` carries an `ATTACKER` descriptor with a per-bound `basis` of published, derived or estimate. `PerformanceEnvelope.test.ts` measures dash Mach, 1 g stall, best climb, steady turn and a full-aft-stick pull through the real FCS from simulated aero/engine code, not from descriptors (read at lines 60-172, 205-255). I re-ran the envelope and roster tests myself: pass. Caveat: sustained turn and roll bounds are `estimate`, stall/climb are published with unstated conditions (bands widened), and the anchors were typed from memory (see human item 8) |
| 2 | Real-scale procedural exterior with animated gear and control surfaces, visible in external view | VERIFIED (visual pending) | `A10CExterior.ts` (145 lines) built from AirframeKit hull/surface/intake/nozzle/gear primitives; bound at `PlaceholderMeshes.ts:310` (`a10c: () => new A10CExterior(...)`), `INTERIM_EXTERIOR_STAND_INS` now empty, gear clearance row at line 425. `setGear(...)` with nose and main legs, flap/aileron/elevator/rudder `controls`. Dimensions tested against published (16.25 m / 17.53 m / 4.45 m / 47.3 m2) in `A10CExterior.test.ts` (24 tests) and the fleet table in `PlaceholderMeshes.test.ts`. Tests pass. Silhouette fidelity unverified (human item 1) |
| 3 | Cockpit modelled with MFD pages for TGP, Maverick, stores/status and RWR | VERIFIED | `A10CCockpit.ts` (330 lines) registered at `CockpitController.ts:44`; `MFD_POLICIES.a10c` pages `STORES, EW, FLIR, MAVERICK, DATALINK`, startup STORES left / EW right, exclusive, with tabs. `MaverickPage.ts` and `UnavailablePage.ts` exist and are substantive. Input wired: F1/F2 -> `cycleLeftMFD/RightMFD` (`FlightSession.ts:610,615`), mouse -> `pickBezel` (`:254`, listener added `:385`, removed `:2175`). Re-checked after WR-03 (ffd4c85): `a10c.ts:130` now declares `sensors: { radar: false, targetingPod: true }`; `CockpitController.ts:78` derives `pod` from that flag and `MFDRenderer.ts:57` returns NO POD FITTED only when it is false, so the A-10C FLIR page draws the pod (`drawFLIRPage`, `MFDRenderer.ts:210`) and agrees with the TGP key, HUD inset and Maverick lock. `A10CDisplays.test.ts` asserts the A-10C page shows `FLIR OFF` and not NO POD FITTED, and NO POD FITTED is still covered on a podless spec (D-05 kept). Designate/track/lase is Phase 10 work (see Deferred) |
| 4 | RWR and countermeasures (flares and chaff) work against existing threats | VERIFIED | Dedicated `rwr_scope` and `rwr_counts` faces in the cockpit model, bound by `RWRDisplay.ts` (`CockpitController.ts:161`, updated per frame at `:347` from `player.rwr.state`, `player.cmds.flareCount/chaffCount`). Same `drawRWRScope` as the EW page. A-10C spec sets `cmdsFlareCount 120 / cmdsChaffCount 240`, dispensing goes through the existing key path and `CMDS`. `A10CThreatDisplays.test.ts` (26 tests) passes, including the SAM/missile/lock cases with both MFDs on other pages, amber at zero, and no click reaching the dispenser. Tests use synthetic emitters, not a live scenario (human item 5) |
| 5 | A-10 selectable in existing single-player scenarios, including air-to-air; scenarios keep working though it has no radar | VERIFIED | `sensors: { radar: false }` in `a10c.ts`; `hasOnboardRadar(spec)` in `scenarios.ts`; `scenarioForAircraft` called from `App.ts:224` and `LoadoutScreen.ts:291`, `menuRadarNote` at `LoadoutScreen.ts:325`, `phaseMessageFor` at `FlightSession.ts:1173`, radar-key feedback at `FlightSession.ts:968`. `a10cScenarios.test.ts` (27 tests) passes: every solo mission starts, spawns and completes in the tracker, text has no "radar" after rewording, shared data unmodified. Re-checked after WR-02 (91fcd83): `PlayerAircraft.update` (lines 365-371) now runs `toggleAirGround`, `radar.update`, select-next, lock and unlock only inside `if (hasOnboardRadar(this.spec))`; the check lives in `data/aircraft/capabilities.ts` and `mission/scenarios.ts:3,770` re-exports it, so the entity, menu note, mission text and key caption all read one source. `radarFreeJet.test.ts` (3 tests) passes: an F-16 gets tracks and locks the bandit ahead, the A-10C gets no tracks, no selected track and no STT target. AI aircraft radar (`AIAircraft.ts:340`) is untouched. Remaining weakness: mission completion is still simulated by injecting kill counts (human item 7) |

**Score:** 5/5 truths verified (0 present, behavior-unverified). Eight human-verification items remain.

### Deferred Items

| # | Item | Addressed In | Evidence |
|---|------|-------------|----------|
| 1 | Pod designate, track and lase with a settable laser code (the FLIR page itself now draws the pod) | Phase 10 | Phase 10 SC 1 |
| 2 | GAU-8 cannon and recoil (`gunSpec: null`) | Phase 9 | Phase 9 SC 1 |
| 3 | A-10 in multiplayer and server validation | Phase 13 | Phase 13 goal (MP-01) |

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `src/renderer/data/aircraft/a10c.ts` | Flight model and roster data | VERIFIED | 157 lines, substantive, in catalog and id registry |
| `src/renderer/data/aircraft/envelopes.ts` | ATTACKER envelope descriptor | VERIFIED | Sourced bounds with basis labels |
| `src/renderer/aircraftmodels/a10c/A10CExterior.ts` | Procedural exterior | VERIFIED | Wired via `PlaceholderMeshes.ts:310` |
| `src/renderer/aircraftmodels/a10c/A10CCockpit.ts` | Cockpit and paired displays | VERIFIED | Wired via `CockpitController.ts:44` |
| `src/renderer/cockpit/RWRDisplay.ts` | Dedicated RWR and counts | VERIFIED | Wired at `CockpitController.ts:161,347,374` |
| `src/renderer/cockpit/MFDPages/MaverickPage.ts`, `UnavailablePage.ts` | New page bodies | VERIFIED | Used by `MFDRenderer` |
| `src/renderer/mission/scenarios.ts` | Jet-aware wording | VERIFIED | Used by App, LoadoutScreen, FlightSession |
| `src/renderer/ui/LoadoutScreen.ts` | Menu note | VERIFIED | `menuRadarNote` at line 325 |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `a10c.ts` | `catalog.ts` | roster entry; `MULTIPLAYER_ROSTER` filters it out | WIRED | `catalog.ts:11,26` |
| `A10CExterior.ts` | `PlaceholderMeshes.ts` | `EXTERIORS.a10c` | WIRED | line 310 |
| `A10CCockpit.ts` | `CockpitController.ts` | `DETAILED_COCKPIT_FACTORIES.a10c`, `MFD_POLICIES.a10c` | WIRED | lines 44, 71 |
| `LoadoutScreen.ts` | `scenarios.ts` | `scenarioForAircraft`, `menuRadarNote` | WIRED | lines 27, 291, 325 |
| `scenarios.ts` | `App.ts` / `FlightSession.ts` | `scenarioForAircraft`, `phaseMessageFor`, `hasOnboardRadar` | WIRED | `App.ts:224`, `FlightSession.ts:45,968,1173` |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|--------|
| `RWRDisplay` | `rwr.state`, flare/chaff counts | `player.rwr.state`, `player.cmds.*` each frame | Yes | FLOWING |
| MAVERICK page | rounds, lock | `maverickRounds(stores)`, `pod.lockedEntityId` | Yes | FLOWING |
| FLIR page | pod fitted | `spec.sensors?.targetingPod === true` (true for the A-10C), `player.targetingPod.state` | Yes | FLOWING (after WR-03) |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Phase test files (initial) | `npx vitest run` on roster, envelope, A10CExterior, A10CDisplays, A10CThreatDisplays, a10cScenarios | 6 files, 181 passed, 1 skipped (Vmax at 11 km, no published figure) | PASS |
| Typecheck | `npx tsc --noEmit -p .` | exit 0, no output | PASS |
| Full suite (re-verification) | `npx vitest run` at HEAD 3d0b8d6 | 133 files, 1537 passed, 1 skipped, 0 failed | PASS |
| Typecheck (re-verification) | `npx tsc --noEmit -p .` | exit 0 | PASS |

### Probe Execution

Step 7c: SKIPPED (no probes declared by the phase; none under `scripts/*/tests/probe-*.sh` referenced in PLAN or SUMMARY).

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| A10-01 | 06-01 | Fly an A-10C matching published performance | SATISFIED (caveat) | Truth 1; turn and roll are estimates |
| A10-02 | 06-02 | Procedural exterior at real scale, animated gear and surfaces | SATISFIED | Truth 2 |
| A10-03 | 06-03, 06-04 | Modelled cockpit with the MFD pages the CAS loop needs (TGP, Maverick, stores/status, RWR) | SATISFIED | Truth 3; the HUD half belongs to A10-04 / Phase 9. TGP page is a placeholder until Phase 10 |
| A10-05 | 06-04 | RWR and countermeasures | SATISFIED | Truth 4 |
| CAS-08 | 06-01, 06-05 | Selectable in existing single-player scenarios, degrading gracefully without radar | SATISFIED (warning) | Truth 5; radar object still active (WR-02) |

All five phase requirement IDs appear in plan frontmatter and in REQUIREMENTS.md. No orphans: REQUIREMENTS.md maps only A10-01/02/03/05 and CAS-08 to Phase 6 (A10-04/06/07 are Phase 9). Bookkeeping: REQUIREMENTS.md still shows all five unchecked and "Pending", and every SUMMARY has `requirements-completed: []`; the orchestrator should update these on acceptance.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `src/renderer/entities/PlayerAircraft.ts` | 363-371 | WR-02: radar ran for the radar-free jet | Resolved (91fcd83) | Gated on `hasOnboardRadar(this.spec)`; verified in code and by `radarFreeJet.test.ts` |
| `src/renderer/data/aircraft/a10c.ts` | 130 | WR-03: FLIR page said NO POD FITTED while the pod worked | Resolved (ffd4c85) | `targetingPod: true` declared; verified in code and by `A10CDisplays.test.ts` |
| `src/shared/registry/ids.ts`, `src/shared/network/validation.ts` | 19, 61 | Server profile validation accepts `a10c` (WR-01, open) | Warning | "Multiplayer excluded" is enforced only by the lobby UI; deferred to Phase 13 by the phase's own notes |
| `src/renderer/data/aircraft/identity.ts` | 148-155 | A-10C widens comparison-bar ranges for every jet, including the multiplayer lobby (WR-04, open) | Warning | Existing jets' ACCEL/TURN/SURV bars change |
| `src/renderer/cockpit/RWRDisplay.ts` | 42-47 | Four canvas textures re-uploaded every frame, one static (WR-05, open) | Warning | Performance only |
| `src/renderer/mission/scenarios.ts` (`sea_lane` intro) | n/a | Intro still tells the pilot to finish with the gun, but `gunSpec` is null | Info | Wording inconsistency; noted in 06-05 SUMMARY, not blocking |

No `TBD`, `FIXME` or `XXX` markers in files touched by the phase. `06-REVIEW-DISPOSITION.md` now marks WR-02 and WR-03 `fixed` and the other three warnings (WR-01, WR-04, WR-05) and five info items still `open`; none is a must-have blocker. The two fixes removed the only open items that weakened Truths 3 and 5.

### Human Verification Required

See the `human_verification` list in the frontmatter (eight items): exterior and cockpit visual checks, the FLIR page with the pod switched on, bezel/input feel, live RWR and countermeasure behaviour, menu and mission wording plus the no-lock behaviour of the radar keys, an actual air-to-air playthrough in the A-10C, and a re-check of the published anchors, which were written from memory. `06-UAT.md` was written from the previous seven items and still needs the FLIR item added and the radar-key item reworded.

### Gaps Summary

No must-have truth failed, so there are no blocking gaps. Automated evidence is strong: the phase test files pass, the typecheck is clean, and I confirmed in code that each artifact exists, is substantive and is wired into the live path (roster, exterior factory, cockpit controller, session input, menu and mission text). The status is `human_needed` rather than `passed` because every executor reported that nothing was viewed on screen, the mission-completion test injects kill counts instead of fighting, and the reference figures were not checked against sources. Re-verification confirmed WR-02 and WR-03 in code and with a full green run (133 files, 1537 passed, 1 skipped), so the "no radar" and pod stories are now consistent across entity, cockpit, menu and mission text. Remaining follow-up: triage WR-01, WR-04, WR-05 and the five info items.

---

_Verified: 2026-12-17T23:05:00Z_
_Verifier: Claude (gsd-verifier)_
