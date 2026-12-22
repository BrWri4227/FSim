---
phase: 10-targeting-pod-precision-weapons
verified: "2026-12-22T23:56:27Z"
status: human_needed
score: "7/7 automated requirement paths"
covered_digest: "v4:sha256:fd42fd3730d2288e601f7d1a2424a74444b97087b5da8d0d4b923dc35792b314"
covered_files:
  - .planning/phases/10-targeting-pod-precision-weapons/10-01-PLAN.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-01-SUMMARY.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-02-PLAN.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-02-SUMMARY.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-03-PLAN.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-03-SUMMARY.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-04-PLAN.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-04-SUMMARY.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-05-PLAN.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-05-SUMMARY.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-06-PLAN.md
  - .planning/phases/10-targeting-pod-precision-weapons/10-06-SUMMARY.md
  - src/renderer/App.ts
  - src/renderer/FlightSession.pod.test.ts
  - src/renderer/FlightSession.ts
  - src/renderer/avionics/TargetingPod.test.ts
  - src/renderer/battlefield/Marks.test.ts
  - src/renderer/battlefield/Marks.ts
  - src/renderer/cockpit/A10CDisplays.test.ts
  - src/renderer/cockpit/CockpitController.ts
  - src/renderer/cockpit/MFDPages/MaverickPage.ts
  - src/renderer/cockpit/MFDRenderer.ts
  - src/renderer/combat/CombatEvents.ts
  - src/renderer/data/hardpoints/a10c_hardpoints.ts
  - src/renderer/data/hardpoints/presets.test.ts
  - src/renderer/data/hardpoints/presets.ts
  - src/renderer/data/weapons/agm65.ts
  - src/renderer/data/weapons/catalog.ts
  - src/renderer/data/weapons/fuelTanks.ts
  - src/renderer/data/weapons/groundStores.test.ts
  - src/renderer/data/weapons/groundStores.ts
  - src/renderer/data/weapons/netStores.ts
  - src/renderer/data/weapons/racks.test.ts
  - src/renderer/data/weapons/racks.ts
  - src/renderer/data/weapons/stationLoadout.ts
  - src/renderer/entities/Aircraft.ts
  - src/renderer/entities/EntityManager.teams.test.ts
  - src/renderer/entities/NetworkAircraft.ts
  - src/renderer/entities/PlayerAircraft.ts
  - src/renderer/persistence/Settings.ts
  - src/renderer/physics/MassProperties.ts
  - src/renderer/scene/PlaceholderMeshes.ts
  - src/renderer/scene/PodCamera.ts
  - src/renderer/scene/hardpointFit.test.ts
  - src/renderer/types/aircraft.ts
  - src/renderer/types/weapons.ts
  - src/renderer/ui/HUDElements/AimingAids.ts
  - src/renderer/ui/HUDElements/AttackCues.ts
  - src/renderer/ui/LoadoutScreen.test.ts
  - src/renderer/ui/LoadoutScreen.ts
  - src/renderer/ui/MultiplayerLobbyScreen.ts
  - src/renderer/weapons/AirToGroundRelease.ts
  - src/renderer/weapons/MaverickSeeker.test.ts
  - src/renderer/weapons/MaverickSeeker.ts
  - src/renderer/weapons/MissileModels.ts
  - src/renderer/weapons/a10Weapons.test.ts
  - src/renderer/weapons/laserGuidance.test.ts
  - src/shared/registry/ids.ts
human_verification:
  - test: "Pod controls and input handoff"
    expected: "In the desktop simulator, drag, release, zoom, and recenter the pod picture. Confirm that leaving pod control restores mouse look and stick behavior. Check physical controller input."
    why_human: "Requires desktop simulator or physical controls."
  - test: "Brief replay and task change"
    expected: "Edit the display code and replay the brief. Confirm the edit persists during replay and a newly assigned task supplies its own initial value. Check kneeboard readability."
    why_human: "Requires desktop simulator or physical controls."
  - test: "Guided-store game cues"
    expected: "Run the two game fixtures and compare displayed source and outcome in cockpit and external views. Check HUD readability in bright and dark scenes."
    why_human: "Requires desktop simulator or physical controls."
  - test: "Three game seeker presentations"
    expected: "Cycle the three variants in the simulator fixture. Check picture and status readability in bright and dark scenes. Confirm the left page restores and the right RWR stays visible."
    why_human: "Requires desktop simulator or physical controls."
  - test: "Rack appearance and reload"
    expected: "Inspect clearance of game rack models in external view and compare a partially depleted station before and after reloading. The no-pod message was observed separately."
    why_human: "Requires desktop simulator or physical controls."
---

# Phase 10 verification

All six plans are implemented. Full CI at `fa9c44b` passed typecheck, lint, and 1,915 tests across 161 files, with one existing skip. The production build passed. This run also covers regression tests from prior phases.

| Requirements | Verified production path | Evidence |
|---|---|---|
| WPN-03, WPN-04 | Game-only variant selection drives shared readiness and refusal cues, the cockpit seeker page, and release. | `MaverickSeeker.test.ts`, `AGMGuidance.test.ts`, `A10CDisplays.test.ts` |
| WPN-07, WPN-09 | The guided-store fixtures verify the game's mark and briefing-coordinate behaviors and release state. | `a10Weapons.test.ts`, `laserGuidance.test.ts` |
| WPN-10, WPN-11 | Pod controls and brief data reach game track and display state; mismatched game marks are refused. | `TargetingPod.test.ts`, `InputManager.test.ts`, `PilotPreferences.test.ts`, `Marks.test.ts`, `Brief.test.ts`, `MaverickSeeker.test.ts` |
| WPN-12 | All 11 game stations use shared inventory validation, a removable pod, four selectable presets, and persisted rack counts. | `racks.test.ts`, `groundStores.test.ts`, `hardpointFit.test.ts`, `presets.test.ts`, `LoadoutScreen.test.ts`, `EntityManager.teams.test.ts` |

Free Flight verified that previewing and closing presets preserved the equipped selection, Apply updated it, and the game loaded and persisted the chosen rack count. The cockpit showed `NO POD FITTED` with the Air-to-air preset. Two seeker presentations rendered in the dusk fixture, the prior page returned, and the right RWR remained visible.

Plan 10-04 uses the user's requested simplified game rules and the existing projectile implementation. Station limits and rack values are game balance data. The lobby uses the same loadout validation, and the roadmap schedules live A-10 lobby entry in Phase 13.

The defensive audit and code review findings were addressed by `fa9c44b`. The remaining interactive checks are recorded in [10-UAT.md](10-UAT.md).
