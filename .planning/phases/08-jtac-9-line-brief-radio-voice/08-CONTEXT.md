# Phase 8 · JTAC 9-Line Brief & Radio Voice

**Gathered** 2026-12-21  
**Status** Ready for planning

<domain>
## Phase Boundary

FSim delivers an in-game development briefing through synchronized voice and comms text, a progressive kneeboard, and map and HUD cues. A single brief model supplies these views. The shared offline voice pipeline also supplies the playback interface and packaged clips that plan 05-05 needs. The brief never gates player controls or releases.

</domain>

<decisions>
## Implementation Decisions

### Offline voice delivery

- **D-01:** Deliver and verify the reusable offline playback interface, asset manifest, and real packaged wingman, AWACS, and player “Splash one” clips as Phase 8’s first milestone. Make the verified interface and assets available to plan 05-05 while the rest of Phase 8 is in development.
- **D-02:** Use the established offline generation requirement from JTAC-05. At the 05-05 handoff, confirm that the real clips can be discovered and played in a packaged build. Carry forward Phase 5’s speaker and phrase text, immediate-threat priority, stale-call expiry, and text fallback for unavailable clips.

### Interruptions and replay

- **D-03:** An urgent call interrupts the brief. After the urgent call, restart the interrupted brief line from its beginning and then continue in order.
- **D-04:** “Say Again” replays the full brief starting at line 1.

### Kneeboard and navigation cues

- **D-05:** At tasking start, display the brief’s map and HUD cues and load the IP and target steerpoints.
- **D-06:** Reveal kneeboard lines as they are delivered.

### Voices and radio sound

- **D-07:** Give JTAC, wingman, and AWACS clearly distinct voices.
- **D-08:** Apply a light radio effect that keeps grid digits and call signs intelligible.

</decisions>

<canonical_refs>
## Canonical References

Downstream agents must read these before planning or implementing.

- `.planning/ROADMAP.md` — Phase 8 scope and the Phase 5 voice dependency.
- `.planning/REQUIREMENTS.md` — JTAC-01 through JTAC-07, JTAC-15, JTAC-16, FDBK-08 and FDBK-03.
- `.planning/PROJECT.md` — Offline generated audio and simulator constraints.
- `.planning/phases/05-combat-feedback/05-CONTEXT.md` — Existing combat radio decisions, especially D-12 through D-15.
- `.planning/phases/05-combat-feedback/05-05-PLAN.md` — Consumer contract and packaged playback acceptance criteria.

</canonical_refs>

<code_context>
## Existing Code Insights

- `src/renderer/ui/CombatRadio.ts` provides existing combat comms text queuing, keyed replacement and expiry.
- `src/renderer/audio/AudioManager.ts` is the existing renderer audio integration point. `scripts/generate-sounds.cjs` is the local precedent for generating audio offline.
- `src/renderer/FlightSession.ts` connects the simulator’s flight systems and feedback. Review existing comms and audio wiring before adding a shared playback path.
- `package.json` defines the desktop packaging paths. Verify asset discovery from the packaged renderer.

</code_context>

<deferred>
## Deferred Ideas

None raised.

</deferred>
