# Phase 6 — A-10 Airframe & Cockpit research

## Cockpit and displays

CockpitController.ts binds the display meshes conditionally and starts the left display on RADAR and the right on EW. MFDRenderer.ts has one fixed page list and an independent index per renderer. Adding an aircraft-specific list alone would still allow duplicate pages. Have the cockpit controller coordinate left/right selection and route bezel clicks and existing FlightSession.ts keyboard actions through the same selection methods. Keep selection at sortie lifetime across camera changes. Preserve current defaults for the existing fleet.

The existing EW renderer already receives the threat picture and both inventory counts. Render the dedicated instrument from the same per-frame state, independently of MFD page ownership. StoresPage currently receives stores, rounds, selected weapon and range data. Pass the countermeasure counts explicitly for the A-10 presentation. Derive empty coloring from each count separately. The fixed page list has FLIR and lacks a Maverick entry. Define equipment availability independently from page eligibility so unavailable pages can explain their state.

## Aircraft and scenario integration

Use the existing procedural exterior and detailed cockpit builders. Check the roster integration through src/renderer/data/aircraft/rosterCompleteness.test.ts. Exercise aircraft selection from the single-player LoadoutScreen through App and into a running sortie. Scenario text in src/renderer/mission/scenarios.ts includes radar assumptions in descriptions, briefings and later wave messages. Select aircraft-aware wording at presentation time so replaying the same scenario with another aircraft retains its original text. Keep objectives and wave triggers stable.

## Validation Architecture

- Verify startup pages, opposite-page skipping including wraparound, absent equipment, and camera round trips at controller level. Exercise both input routes through the live cockpit.
- Compare the dedicated RWR and MFD using the same synthetic game state. Exercise inventory combinations with either or both counts at zero and warnings while both MFDs show other pages.
- For the aircraft picker and scenario text, cover scenarios with and without AWACS and compare the same scenario using an existing radar-equipped aircraft. Exercise press, hold, release and press again for the radar-unavailable cue.
- Use src/renderer/data/aircraft/envelopes.test.ts for descriptor checks and src/renderer/physics/PerformanceEnvelope.test.ts for simulated behavior. A descriptor-only assertion cannot establish actual flight behavior.
- Inspect default-seat readability, bezel hit areas, cockpit finish and external gear and surface animations in the running simulator. Use an actual camera round trip to check both the page labels and their rendered content.

## Open design work

The UI contract should establish the location and usable area of both MFDs, dedicated RWR and inventory readout at default zoom, plus the picker label and transient cue. The interaction decisions are already recorded in 06-CONTEXT.md. This research is based on source inspection. Visual fit and runtime behavior await implementation and verification.
