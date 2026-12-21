# Phase 10: Targeting Pod & Precision Weapons - Context

**Gathered:** 2026-12-21
**Status:** Ready for planning

<domain>
## Phase Boundary

The player can find, designate and lase targets with the targeting pod, and kill them with Mavericks, laser-guided bombs and JDAMs from a full A-10 loadout. Requirements: WPN-03, WPN-04, WPN-07, WPN-09, WPN-10, WPN-11, WPN-12.

JTAC marks as mission content (smoke, WP, laser spot) are JTAC-08 in Phase 11. This phase builds the coded laser-spot model that sensors and weapons read. Wrong-ordnance and wrong-target callouts are Phase 12. Multiplayer replication is Phase 13.

</domain>

<decisions>
## Implementation Decisions

### Pod handling
- **D-01:** The player slews the pod freely over the ground, and a key also snaps it to the 9-line target or the next visible target. The snap must not reveal targets the pod cannot see.
- **D-02:** A key toggles a pod control mode. While it is on, the mouse or the gamepad right stick slews the pod, and the right stick's normal yaw and throttle inputs pause. The jet keeps flying on the other controls.
- **D-03:** Lock holds the vehicle under the crosshair if there is one, otherwise that point on the ground. Either kind of track can be lased and used as a weapon target.
- **D-04:** When terrain or the jet's own body blocks the view, the pod shows `MASKED`, the laser stops, and the pod keeps pointing at the last spot. The track resumes when the view clears.

### Maverick employment
- **D-05:** The seeker follows the pod's track automatically when there is one. Otherwise it looks along boresight and the player points the jet. There is no source switch and no manual seeker slew.
- **D-06:** The seeker locks by itself once its target is inside range and seeker limits, and the Maverick page and HUD show `LOCK`. Until then launch is refused with a stated reason.
- **D-07:** The A-10 carries three variants: AGM-65D (infrared picture, anti-tank), AGM-65H (TV picture, anti-tank, needs daylight) and AGM-65E (laser, larger warhead).
- **D-08:** Selecting a Maverick switches the left MFD to the Maverick page with the seeker picture. Deselecting it restores the previous page. RWR stays on the right.

### Laser and guided bombs
- **D-09:** A key turns the laser on and off. If it is off while a GBU-12 is falling, it fires by itself for about the last 10 seconds. The player must keep the pod on target.
- **D-10:** The laser code is prefilled from the 9-line. Buttons on the pod page step its digits in flight. Mavericks and bombs follow the pod's code; there are no per-weapon codes.
- **D-11:** On a code mismatch with the JTAC spot, show `NO SPOT` and the code in amber. The weapon does not lock.
- **D-12:** If the laser spot disappears, a falling GBU-12 stops steering and coasts on its current path. If the spot returns in its view in time, it steers again. It does not fly to the last known spot.
- **D-13:** A JDAM uses the 9-line target steerpoint by default. If the player designates a point with the pod, it uses that point instead. The HUD shows which source is loaded.

### Loadout and presets
- **D-14:** The A-10 gets four role presets in place of Dogfight / Balanced / BVR: Tank killer (Mavericks, gun), Bombs (Mk-82, GBU-12, JDAM), Mixed CAS (some of each plus WP rockets) and Air-to-air (AIM-9s and gun). Other jets keep their presets.
- **D-15:** The pod is a removable store on an outer wing station, fitted by default in the CAS presets. Without it the FLIR page shows `NO POD FITTED`.
- **D-16:** Stations carry racks where realistic: triple racks of Mk-82s on suitable stations, up to 3 Mavericks on two inner stations, and 2 AIM-9s on the outer rail. Every round, and the rack, counts for weight and drag. — **Reversibility:** costly — stores are keyed one per hardpoint across release, mass, drag, jettison, models and saved loadouts.
- **D-17:** Each station lists only what it can carry. A running total shows weight against the maximum, and Fly is blocked with the reason when it is exceeded.

### Claude's Discretion
- Pod zoom steps, picture modes and symbology.
- Maverick range, seeker limits and quick follow-up shots.
- Guided bombs reuse the existing CCRP consent and auto-release cue. The JDAM is the 500 lb GBU-38.
- Key and gamepad bindings, checked for conflicts and remappable like the existing ones.
- Exact preset contents, rack placement and per-station limits, within the published 16,000 lb external total. Per-station limits are not public.
- Pod behaviour for the other jets, which have no pod store today. Default: they keep their built-in pod.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scope and rules
- `.planning/ROADMAP.md` — Phase 10 goal, success criteria and dependencies; Track Ownership Rules for shared files.
- `.planning/REQUIREMENTS.md` — WPN-03, -04, -07, -09, -10, -11, -12.
- `.planning/PROJECT.md` — realism, release gate and multiplayer constraints.

### Weapon data and pitfalls
- `.planning/research/STACK.md` — "AGM-65 Maverick" and "Bombs" tables: masses, warheads, seekers, and conflicts such as the AGM-65E weight. External load total.
- `.planning/research/PITFALLS.md` — Pitfall 25 (model the laser spot as a world entity; only laser variants follow it) and the 11-station pitfall just before it.
- `.planning/research/FEATURES.md` — A-10 weapon features and the sensor-camera rendering risk; no keypad data entry.
- `.planning/research/ARCHITECTURE.md` — pod `lockPoint` / `lockMark` and reusing PodCamera for the seeker.

### Prior phases
- `.planning/phases/06-a-10-airframe-cockpit/06-CONTEXT.md` — D-05 to D-08 (MFD page rules), D-14 (RWR on the right).
- `.planning/phases/08-jtac-9-line-brief-radio-voice/08-CONTEXT.md` — D-05: the IP and target steerpoints load at tasking start.
- `.planning/phases/09-a10-gun-bombs-rockets/09-SUMMARY.md` — shipped CCIP/CCRP, bombs and rockets, and what was left for this phase.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/renderer/avionics/TargetingPod.ts` — gimbal, vehicle lock and `designatedNED`. `slew()` exists, but no player control calls it. It has no ground-point track, laser or code.
- `src/renderer/scene/PodCamera.ts` — real 3D white-hot picture with async readback, tied to the pod. The seeker picture can reuse it with its own aim and field of view.
- `src/renderer/battlefield/TerrainLOS.ts` — `hasTerrainLOS` and `LosCache` for D-04 masking.
- `src/renderer/entities/PlayerAircraft.ts` — `ccrpTarget`, `consentCcrp` and `stepCcrp` for guided-bomb release.
- `src/renderer/data/hardpoints/a10c_hardpoints.ts` — all 11 stations exist with provisional weight limits.

### Established Patterns
- Air-to-ground release goes through `src/renderer/weapons/AirToGroundRelease.ts` and returns a stated refusal reason.
- `WEAPON_IDS` in `src/shared/registry/ids.ts` is append-only. Keep `agm65` working for saved loadouts and other jets.
- No wire-file edits before Phase 13.

### Integration Points
- `AirToGroundRelease.ts` picks the nearest target in a cone for both Mavericks and GBU-12s and ignores the pod. D-05 and D-12 replace that.
- `BombSystem.ts` steers a GBU-12 to a fixed point set at release. D-12 needs a live spot.
- `tgpLock` in `PlayerAircraft.ts` uses a 90 degree cone and then cycles all live targets. This conflicts with D-01 and D-03.
- `CockpitController.ts` reads pod-fitted from `spec.sensors.targetingPod`. D-15 needs it read from the loaded stores.
- `presets.ts` builds only air-to-air loads, so all three presets give the A-10 the same one. `LoadoutScreen.ts` and `MultiplayerLobbyScreen.ts` both use it.

### Dependency on Phase 8
- No steerpoint code exists in the renderer yet, and the Phase 8 plans do not mention a laser code. D-10 and D-13 need the 9-line model to carry both. Confirm this when Phase 8 lands. Without a 9-line, use a default code and pod designation.

</code_context>

<specifics>
## Specific Ideas

- Player-facing text: `MASKED`, `LOCK`, `NO SPOT`, `NO POD FITTED`, `NO MAVERICK LOADED`.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 10-Targeting Pod & Precision Weapons*
*Context gathered: 2026-12-21*

## Approved interface decisions

- **Cockpit readability.** Keep the view name and zoom level together in the upper-left corner. Use white text on a translucent dark backing sized to the labels. Hide control hints initially. A tap on Help shows them until another tap hides them.
- **Cockpit camera controls.** Click and drag right to look right. Releasing the mouse leaves the view in place and frees the cursor. Right-stick deflection controls pan speed, with an immediate stop on release. Each wheel notch or controller zoom-button press moves one fixed zoom level. Recenter faces forward and preserves zoom.
- **Preset menu.** Highlight a preset to preview it beside the list. Show the full preset and label differences from the equipped loadout as Added, Removed, or Replaced. Only Apply changes the equipped loadout. After Apply, stay in the menu, mark the preset Equipped, and clear the change labels. Closing immediately discards an unapplied preview.

### Scope of the interface decisions

- **D-18:** The "Cockpit camera controls" rules above (drag, variable-speed right stick with immediate stop, stepped zoom, recenter) apply to the targeting pod picture while pod control mode (D-02) is on. "Recenter faces forward" means the pod returns to boresight and keeps its zoom. Outside pod control mode, mouse look and the right stick's yaw and throttle stay as they are today. No cockpit camera changes in this phase.
