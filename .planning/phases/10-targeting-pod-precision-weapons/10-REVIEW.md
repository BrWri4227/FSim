---
phase: 10-targeting-pod-precision-weapons
reviewed: 2026-12-22T20:00:15Z
depth: standard
files_reviewed: 33
files_reviewed_list:
    - src/renderer/App.ts
    - src/renderer/FlightSession.ts
    - src/renderer/battlefield/Marks.ts
    - src/renderer/cockpit/CockpitController.ts
    - src/renderer/cockpit/MFDPages/MaverickPage.ts
    - src/renderer/cockpit/MFDRenderer.ts
    - src/renderer/combat/CombatEvents.ts
    - src/renderer/data/hardpoints/a10c_hardpoints.ts
    - src/renderer/data/hardpoints/presets.ts
    - src/renderer/data/weapons/agm65.ts
    - src/renderer/data/weapons/catalog.ts
    - src/renderer/data/weapons/fuelTanks.ts
    - src/renderer/data/weapons/groundStores.ts
    - src/renderer/data/weapons/netStores.ts
    - src/renderer/data/weapons/racks.ts
    - src/renderer/data/weapons/stationLoadout.ts
    - src/renderer/entities/Aircraft.ts
    - src/renderer/entities/NetworkAircraft.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/persistence/Settings.ts
    - src/renderer/physics/MassProperties.ts
    - src/renderer/scene/PlaceholderMeshes.ts
    - src/renderer/scene/PodCamera.ts
    - src/renderer/types/aircraft.ts
    - src/renderer/types/weapons.ts
    - src/renderer/ui/HUDElements/AimingAids.ts
    - src/renderer/ui/HUDElements/AttackCues.ts
    - src/renderer/ui/LoadoutScreen.ts
    - src/renderer/ui/MultiplayerLobbyScreen.ts
    - src/renderer/weapons/AirToGroundRelease.ts
    - src/renderer/weapons/MaverickSeeker.ts
    - src/renderer/weapons/MissileModels.ts
    - src/shared/registry/ids.ts
findings:
  critical: 2
  warning: 1
  info: 0
  total: 3
  necessity: 0
status: issues_found
---

# Phase 10 code review

Reviewed the production changes in `cde4547..664d78c` for Plans 10-04 through 10-06. The review found two correctness issues and an ambiguous cockpit inventory count.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01 — Peer store rendering accepts an inherited missile model key

**Severity:** BLOCKER
**File:** `src/renderer/weapons/MissileModels.ts:125`
**Issue:** `decodeNetStores` passes unrecognized legacy store IDs to the generic visual path at `src/renderer/data/weapons/netStores.ts:53`. Both missile profile membership checks use `in`, which includes inherited properties on the profile object. The builder can receive a non-profile value and throw when it iterates the expected model bands, interrupting the peer snapshot update. The generic category fallback already provides the desired behavior for unknown IDs.
**Fix:** Use `Object.hasOwn(PROFILES, weaponId)` in `hasMissileModel` and `Object.hasOwn(PROFILES, profileId)` in `getBuilt`. Keep the category fallback and the existing Maverick alias.

### CR-02 — The seeker picture drops a valid pod point track

**Severity:** BLOCKER
**File:** `src/renderer/entities/PlayerAircraft.ts:733`
**Issue:** The player can track a point or a vehicle. Any active track suppresses forward marker selection, but only a valid vehicle is passed to the resolver as `podTrack`. The resolver then reports `BORESIGHT` for an active point track and the camera points ahead. Plan 10-04 decision D-05 calls for the picture to follow an active pod track.
**Fix:** Pass whether the game has an active, unmasked pod track separately from the optional vehicle marker. Use that flag to choose the picture source while retaining the existing refusal when the game has no eligible marker. Cover an active point track in the seeker regression test.

## Warnings

### WR-01 — A variant's seeker page shows combined Maverick ammunition

**Severity:** WARNING
**File:** `src/renderer/cockpit/MFDPages/MaverickPage.ts:39`
**Issue:** The page names a specific selected variant while the `RDY` count includes every Maverick variant. With the Tank killer preset, either three-round variant is shown as having six ready rounds, even though the release control can only spend the selected variant.
**Fix:** Use only stores with the selected weapon ID for the active variant count. Keep the combined count when no variant is selected and for the equipment-availability check.
