---
phase: 06-a-10-airframe-cockpit
reviewed: 2026-12-17T17:10:00Z
depth: standard
files_reviewed: 55
files_reviewed_list:
  - src/renderer/App.ts
  - src/renderer/FlightSession.ts
  - src/renderer/aircraftmodels/a10c/A10CCockpit.ts
  - src/renderer/aircraftmodels/a10c/A10CExterior.ts
  - src/renderer/aircraftmodels/a10c/A10CExterior.test.ts
  - src/renderer/aircraftmodels/core/AirframeKit.ts
  - src/renderer/aircraftmodels/core/CockpitSimAdapter.ts
  - src/renderer/audio/AircraftAudio.ts
  - src/renderer/audio/AudioManager.ts
  - src/renderer/avionics/FCS.ts
  - src/renderer/cockpit/A10CDisplays.test.ts
  - src/renderer/cockpit/A10CThreatDisplays.test.ts
  - src/renderer/cockpit/CockpitController.ts
  - src/renderer/cockpit/MFDPages/EWPage.ts
  - src/renderer/cockpit/MFDPages/MaverickPage.ts
  - src/renderer/cockpit/MFDPages/StoresPage.ts
  - src/renderer/cockpit/MFDPages/UnavailablePage.ts
  - src/renderer/cockpit/MFDRenderer.ts
  - src/renderer/cockpit/RWRDisplay.ts
  - src/renderer/data/afterburnerProfiles.ts
  - src/renderer/data/aircraft/a10c.ts
  - src/renderer/data/aircraft/catalog.ts
  - src/renderer/data/aircraft/envelopes.ts
  - src/renderer/data/aircraft/envelopes.test.ts
  - src/renderer/data/aircraft/identity.ts
  - src/renderer/data/aircraft/rosterCompleteness.test.ts
  - src/renderer/data/aircraft/turnPerformance.ts
  - src/renderer/data/hardpoints/a10c_hardpoints.ts
  - src/renderer/data/hardpoints/presets.test.ts
  - src/renderer/entities/Aircraft.ts
  - src/renderer/entities/PlayerAircraft.ts
  - src/renderer/mission/ScenarioSpawner.ts
  - src/renderer/mission/a10cScenarios.test.ts
  - src/renderer/mission/scenarios.ts
  - src/renderer/physics/EngineThrust.test.ts
  - src/renderer/physics/FlightModel.ts
  - src/renderer/physics/PerformanceEnvelope.test.ts
  - src/renderer/physics/TurnRateRegression.test.ts
  - src/renderer/scene/AfterburnerEffect.ts
  - src/renderer/scene/AfterburnerEffect.test.ts
  - src/renderer/scene/ControlSurfaces.ts
  - src/renderer/scene/ImpactPresentation.test.ts
  - src/renderer/scene/PlaceholderMeshes.ts
  - src/renderer/scene/PlaceholderMeshes.test.ts
  - src/renderer/scene/hardpointFit.test.ts
  - src/renderer/systems/OverGModel.ts
  - src/renderer/systems/OverGModel.test.ts
  - src/renderer/types/aircraft.ts
  - src/renderer/types/optionalSeams.test.ts
  - src/renderer/ui/HUDElements/ThrottleBar.ts
  - src/renderer/ui/LoadoutScreen.ts
  - src/renderer/ui/MultiplayerLobbyScreen.ts
  - src/shared/network/validation.test.ts
  - src/shared/registry/ids.test.ts
  - src/shared/registry/ids.ts
findings:
  critical: 0
  warning: 5
  info: 5
  total: 10
  necessity: 1
status: issues_found
---

# Phase 6: Code Review Report

**Reviewed:** 2026-12-17T17:10:00Z
**Depth:** standard
**Files Reviewed:** 55
**Status:** issues_found

## Summary

Reviewed the phase 6 diff (`5bc943e..HEAD`) for the new A-10C (`a10c`): flight-model data, the no-afterburner and high-bypass engine paths, the gross-mass G placard, the exterior and cockpit models, the MFD page policy with bezel-key picking, the dedicated RWR screen, the reworded mission text, and the roster and registry changes. `tsc --noEmit -p tsconfig.json` is clean, and the five focused A-10C test files pass (119 tests).

What holds up:
- **No changes leak into the existing jets' flight behaviour.** Every new branch is gated on something no fighter sets: `afterburnerThrottleMin >= 1`, `engineClass === 'HIGH_BYPASS_TURBOFAN'`, `loadFactorLimits` or `airStartSpeedMS`. The fighters keep `DEFAULT_MFD_POLICY`, and F1/F2 still step through the old page list because `opposite` is null.
- **Shared mission data is not mutated.** `scenarioForAircraft` copies the mission, and `applyPlayerSpawn` copies the spawn arrays.
- **The click listener is cleaned up.** FlightSession removes the `mousedown` listener on teardown. `COCKPIT_VIEW_LAYER` is 0, so the bezel raycast is not filtered out by layers.

The problems:
- The server still accepts the new id, so the "single-player only" rule is enforced only by the lobby UI.
- In flight, the jet still has a working radar.
- The FLIR page says no pod is fitted, while the pod works and the Maverick page reports its lock.
- Adding the A-10C changes every existing jet's comparison bars, including in the multiplayer lobby, where the A-10C cannot be picked.
- The cockpit redraws and re-uploads four canvas textures every frame, including a countermeasure readout that rarely changes.

## Narrative Findings (AI reviewer)

## Warnings

### WR-01: The server accepts `a10c`, so "single-player only" is enforced only by the lobby UI

**File:** `src/shared/registry/ids.ts:19`, `src/shared/network/validation.ts:61`, `src/renderer/data/aircraft/catalog.ts:26`
**Issue:** `AIRCRAFT_IDS` now includes `'a10c'`, and its doc comment says "The network accepts exactly these". `isValidProfile` (validation.ts:61, 116) therefore accepts an A-10C join and profile update. The only gate is `MULTIPLAYER_ROSTER`, a client-side list filter, even though catalog.ts:21-25 says "the server's per-match state and the wire protocol have not been taught about it". A modified client, or any future client path that builds a profile from `lastAircraftId`, can put an A-10C into a match. Every peer then resolves it through `getAircraftById` and renders it. `validation.test.ts` and `ids.test.ts` were edited to swap `'a10c'` for `'a10d'` so they keep passing. That hides the change rather than pinning down the intended rule.
**Fix:** Keep the shared registry complete, but add a separate multiplayer allow-list in `src/shared` and validate profiles against it:
```ts
// src/shared/registry/ids.ts
export const MULTIPLAYER_AIRCRAFT_IDS = AIRCRAFT_IDS.filter(id => id !== 'a10c')
export function isMultiplayerAircraftId(v: unknown): v is AircraftId {
  return typeof v === 'string' && (MULTIPLAYER_AIRCRAFT_IDS as readonly string[]).includes(v)
}
// validation.ts:61 and :116 use isMultiplayerAircraftId
```
Derive `MULTIPLAYER_ROSTER` from that list, and add a test that `isValidProfile({ aircraftId: 'a10c' })` is false until MP-01.

### WR-02: The "no radar" jet still has a working radar

**File:** `src/renderer/entities/PlayerAircraft.ts:363-367`, `src/renderer/FlightSession.ts:968-971`
**Issue:** `sensors.radar: false` only blocks the air/ground mode key, which shows NO ONBOARD RADAR. `this.radar.update(...)` still runs every tick for the A-10C. The next-track, lock and unlock keys still reach `this.radar`. The radar lock still feeds `gunSight.update(...)`, the HUD target box and the MFD stores-page launch-range readout (MFDRenderer.ts:178-182, which uses `radar.sttTargetId`). So the player can still get a radar lock on a bandit at long range in a jet whose menu card, mission text and key caption all say it has no radar. 06-05-SUMMARY.md:120 records this as untouched, but it is a gameplay contradiction, not just a wording gap.
**Fix:** Gate the radar on the same capability check in `PlayerAircraft.update`:
```ts
const hasRadar = this.spec.sensors?.radar !== false
if (hasRadar) {
  if (controls.radarAirGroundToggle) this.radar.toggleAirGround()
  this.radar.update(dt, this.state, enemies, false, groundTargets)
  if (controls.radarSelectNext) this.radar.selectNextTrack()
  if (controls.radarLockTarget) this.radar.lockSelectedTarget()
  if (controls.radarUnlock)     this.radar.unlockSTT()
}
```
Move `hasOnboardRadar` out of `mission/scenarios.ts` into a spec/capability module so the entity layer can use it. Also add a test that `radarLockTarget` does nothing in the A-10C.

### WR-03: The FLIR page says NO POD FITTED while the targeting pod works and the Maverick page reports its lock

**File:** `src/renderer/cockpit/CockpitController.ts:78`, `src/renderer/cockpit/MFDPages/MaverickPage.ts:44-46`, `src/renderer/data/aircraft/a10c.ts:129`
**Issue:** The A-10C policy decides whether a pod is fitted from `spec.sensors?.targetingPod === true`, and `a10c.ts` does not set it, so the FLIR page always reads NO POD FITTED. But every `PlayerAircraft` has a working `TargetingPod`: the TGP key toggles it (PlayerAircraft.ts:316-329), the 2D HUD draws its FLIR picture (HUD.ts:629-642), and Mavericks use its lock. The A-10C's own MAVERICK page (MaverickPage.ts:44) shows `TGT LOCKED` from `pod.lockedEntityId`. So one face says the pod is missing while the other reports the pod's lock. 06-03-SUMMARY.md:110 records this, but the player sees two cockpit pages contradict each other.
**Fix:** Either set `sensors: { radar: false, targetingPod: true }` on the A-10C until a pod store exists, or gate `targetingPod.toggle()` / `lockClosest()` and the HUD FLIR inset on the same `sensors.targetingPod` flag so all surfaces agree.

### WR-04: Adding the A-10C changes every existing jet's comparison bars, including in the multiplayer lobby

**File:** `src/renderer/data/aircraft/identity.ts:148-155`, `src/renderer/ui/HandlingCard.ts:14`, `src/renderer/ui/MultiplayerLobbyScreen.ts:827`
**Issue:** `RANGES` min-max normalises each bar over `AIRCRAFT_ROSTER`, which now includes the A-10C. The A-10C sets new extremes:
- Acceleration: 72 kN / 13.8 t ≈ 5.2 N/kg, about half the weakest fighter.
- Turn: reference 18 deg/s, against 26 or more for every fighter.
- Survivability: 360 flares plus chaff, against at most 240 for the fighters.

Because of this, every fighter's ACCEL, TURN and SURV bars change. The weakest fighter's acceleration bar jumps from the 0.08 stub to roughly half, and the spread between fighters shrinks. The multiplayer lobby cards (`deriveAircraftIdentity`, MultiplayerLobbyScreen.ts) use the same `RANGES`, so they are scaled against a jet that cannot be picked there. The handling card's roster comparison (`HandlingCard.ts:14`, `handlingSummary(m, roster)`) shifts in the same way. This breaks the "no-op for existing jets" goal for the player-facing UI.
**Fix:** Normalise against the list being shown. Pass the roster into `deriveAircraftIdentity(spec, roster)` and `handlingCard(spec, roster)`: the loadout screen passes `AIRCRAFT_ROSTER`, and the lobby passes `MULTIPLAYER_ROSTER`. Alternatively, normalise only within the A-10C's class so the fighters' bars stay as they were.

### WR-05: The A-10C cockpit redraws and re-uploads four canvas textures every frame, one of them static

**File:** `src/renderer/cockpit/RWRDisplay.ts:42-47`, `src/renderer/cockpit/CockpitController.ts:344-347`, `src/renderer/cockpit/MFDRenderer.ts:236`
**Issue:** The fighters upload two 256x256 MFD textures per frame. The A-10C uploads four: two MFDs, the 256x242 RWR scope and the 256x172 counts readout. The counts readout (`drawCountermeasureReadout`, 38 px bold text) changes only when a flare or chaff is released, but it is redrawn and `texture.needsUpdate = true` is set every frame, which forces a GPU upload each time. There are also new per-frame allocations: the `equipment` object from the policy closure (CockpitController.ts:344), the `forEach` closure in `drawTabs`, and `new Set(rwr.threats.map(...))` per RWR draw. The RWR draw runs twice per frame now (EW page plus the dedicated scope). This is not a correctness bug. It is flagged because the caller asked for per-frame cost in this code.
**Fix:** Cache the last counts in `RWRDisplay` and skip the redraw and upload when they have not changed:
```ts
if (flareCount !== this.lastFlares || chaffCount !== this.lastChaff) {
  drawCountermeasureReadout(this.counts.ctx, RWR_COUNTS_W, RWR_COUNTS_H, flareCount, chaffCount)
  this.counts.texture.needsUpdate = true
  this.lastFlares = flareCount; this.lastChaff = chaffCount
}
```
Hoist the equipment result into a reused object, and replace `forEach` with a `for` loop in `drawTabs`.

## Info

### IN-01: The multiplayer lobby overwrites the single-player jet choice when it was the A-10C

**File:** `src/renderer/ui/MultiplayerLobbyScreen.ts:122`, `src/renderer/ui/MultiplayerLobbyScreen.ts:1066`
**Issue:** When `lastAircraftId` is `'a10c'`, the lobby falls back to `MULTIPLAYER_ROSTER[0]` (F-22). On launch it saves `lastAircraftId: this.spec.id`, so the next single-player loadout opens on the F-22 instead of the A-10C.
**Fix:** Save a separate `lastMultiplayerAircraftId`, or only write `lastAircraftId` when the user actually picks a card in the lobby (line 838 already does that).

### IN-02: The envelope comment says a 350 kt pull, but the constant is 400 kt

**File:** `src/renderer/data/aircraft/envelopes.ts:190`, `src/renderer/data/aircraft/envelopes.ts:196`
**Issue:** The attacker-class doc says "a 350 kt pull, comfortably inside the envelope", but `ATTACKER_G_PLACARD_CHECK_KTS = 400`. At 400 kt the check is above the A-10C's published 381 kt sea-level level speed, so "comfortably inside" no longer holds.
**Fix:** Make the comment and the constant agree, and state why 400 kt was picked if that value is intended.

### IN-03: The MFD side type is declared twice, and bezel userData is cast without a check

**File:** `src/renderer/aircraftmodels/a10c/A10CCockpit.ts:44`, `src/renderer/cockpit/CockpitController.ts:83`, `src/renderer/cockpit/CockpitController.ts:274`
**Issue:** `MfdSide` (cockpit model) and `MFDSide` (controller) are separate copies of the same union. `pickBezel` casts `hit.object.userData` to `{ mfd: MFDSide; osb: string }` without checking it, so a future cockpit with a different `userData.osb` shape would fail silently.
**Fix:** Export one type (from `CockpitController` or a small `cockpit/bezel.ts`) and import it in `A10CCockpit`. Check that `mfd === 'left' || mfd === 'right'` before calling `pressBezelKey`.

### IN-04: Phantom requirement: `INTERIM_EXTERIOR_STAND_INS` is an empty interim table

**File:** `src/renderer/scene/PlaceholderMeshes.ts:320`
**Category:** necessity
**Issue:** The record is the literal `{}`, and its own comment says "Empty: every roster aircraft now has its own exterior". The `it.skip` branch in `hardpointFit.test.ts` can never run, and the only other use is an assertion that `a10c` is absent. Whether a future aircraft will need it is a judgment call, so this is Info.
**Fix:** Remove the export and the skip branch, or keep it with a note that it is a deliberate seam for the next interim airframe.

### IN-05: Layering: the capability check lives in mission text, and the cockpit model imports cockpit UI code

**File:** `src/renderer/mission/scenarios.ts:773`, `src/renderer/FlightSession.ts:45`, `src/renderer/aircraftmodels/a10c/A10CCockpit.ts:3-4`
**Issue:** `hasOnboardRadar` is an aircraft-capability check, but it is defined in the mission scenarios module and imported by FlightSession for input gating. WR-02 needs it in the entity layer too, which would make entities depend on mission text. Separately, the geometry model `A10CCockpit` imports canvas size and mesh-name constants from `cockpit/RWRDisplay` and `cockpit/MFDPages/EWPage`, so the model depends on the code that draws on it.
**Fix:** Move `hasOnboardRadar` (and later checks such as a pod flag) next to the spec types, for example `data/aircraft/capabilities.ts`. Put the RWR mesh names and canvas sizes in a small shared constants module that both the model and `RWRDisplay` import.

---

_Reviewed: 2026-12-17T17:10:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
