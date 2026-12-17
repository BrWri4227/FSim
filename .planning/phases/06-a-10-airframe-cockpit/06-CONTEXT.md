# Phase 6 — A-10 Airframe & Cockpit

Gathered 2026-12-17. Ready for planning.

<domain>

## Phase boundary

Add a selectable A-10C to existing single-player scenarios. The roadmap calls for a flight model checked against published performance, a real-scale procedural exterior with animated gear and control surfaces, a modeled cockpit and working in-game threat warnings and countermeasures.

</domain>

<decisions>

## Implementation decisions

### Cockpit fidelity

- **D-01:** Recognizable layout with main gauges and both displays readable at default zoom.
- **D-02:** Clickable display buttons plus existing keyboard controls for changing pages.
- **D-03:** Recognizable switch groups and panel shapes with finest detail on main panel.
- **D-04:** Lightly worn with subtle scuffs, crisp labels and clear display glass.

### MFD behavior

- **D-05:** Keep page selectable with NO POD FITTED or NO MAVERICK LOADED.
- **D-06:** Stores/status left and RWR right every scenario.
- **D-07:** When cycling an MFD, skip the page currently open on the opposite MFD.
- **D-08:** Preserve both page selections.

### Radar-free scenarios

- **D-09:** Adapt affected lines, preserve objective, mention AWACS only where provided.
- **D-10:** Brief NO ONBOARD RADAR once per press, no repeat on hold.
- **D-11:** Show No onboard radar beside selectable A-10C when scenario briefing references radar.
- **D-12:** Adapt the clause, retaining relevant guidance. Final wave. Su-57 pair. Watch the AWACS calls.

### Threat cues and controls

- **D-13:** Add a dedicated always-visible cockpit RWR showing the same threat picture as the RWR page. Preserve both MFD selections during warnings.
- **D-14:** Keep RWR on the right MFD at startup. The dedicated RWR is independent of the two-MFD page rotation.
- **D-15:** Show remaining flare and chaff counts beside the dedicated RWR at default zoom and on stores/status.
- **D-16:** Use a display-only readout and the existing flare and chaff key bindings.
- **D-17:** Turn each empty supply count amber in both locations. Keep a nonempty supply in its normal color.
</decisions>

<canonical_refs>

## Canonical references

- `.planning/ROADMAP.md` defines Phase 6 and its acceptance criteria.
- `.planning/REQUIREMENTS.md` defines A10-01, A10-02, A10-03, A10-05 and CAS-08.
- `.planning/PROJECT.md` establishes the procedural model and simulator conventions.
- `.planning/phases/05-combat-feedback/05-CONTEXT.md` records warning priorities.

</canonical_refs>

<code_context>

## Existing code

- `src/renderer/aircraftmodels/core/DetailedCockpit.ts` and `src/renderer/aircraftmodels/core/AirframeKit.ts` supply shared procedural model components.
- `src/renderer/cockpit/MFDRenderer.ts` and `src/renderer/cockpit/MFDPages/StoresPage.ts` are integration points for page selection and stores presentation.
- `src/renderer/avionics/RWR.ts` supplies the threat picture for both RWR displays.
- `src/renderer/mission/scenarios.ts` contains aircraft-dependent briefing and wave-message integration points.

</code_context>

<specifics>

## Player-facing text

Use `NO POD FITTED`, `NO MAVERICK LOADED`, and `NO ONBOARD RADAR` for their respective states. Example empty count: `FLARE 0`. The picker label is `No onboard radar`.

</specifics>

<deferred>

## Deferred ideas

None raised.

</deferred>
