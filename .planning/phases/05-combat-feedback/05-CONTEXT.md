# Phase 5 — Combat Feedback

**Gathered:** 2026-12-17
**Status:** Ready for planning

<domain>

## Phase Boundary

Phase 5 covers impact feedback, damage and incoming-fire alerts, kill confirmation, replay review, and wingman and AWACS calls for FSim. FDBK-01 follows the visual-only decision below. FDBK-02 through FDBK-08 follow the roadmap. Multiplayer uses existing wire messages. Phase 13 owns wire changes. Generated voice depends on Phase 8.

</domain>

<decisions>

## Implementation Decisions

### Hit and kill confirmation
- **D-01:** **FDBK-01 change.** Confirm hits from the player’s guns and missiles through impact effects alone. Show a brief spark or flash at the contact point on an airframe. Use no HUD hit marker, target highlight, or dedicated hit-confirmation sound. This supersedes the HUD and audio requirement in FDBK-01 and Phase 5 success criterion 1 for planning. Ground impacts still use dirt or debris under FDBK-06.
- **D-02:** Explosion, kill-feed entry, and spoken “Splash one”.
- **D-03:** Show all kills with killer and victim, and distinguish the player's own kills visually.

### Damage and incoming fire
- **D-04:** Missile warning first. Both cues remain visible. Play damage caution afterward if it still needs attention.
- **D-05:** On acknowledgement. Keep details available on the damage page.
- **D-06:** Mark the most urgent incoming missile and show the total inbound count.
- **D-07:** Severity-based. Smoke for serious damage, fire for critical damage where appropriate.

### Replay review
- **D-08:** Timeline trace and replay overlay at the selected moment.
- **D-09:** Hit bookmarks jump to the lead-up. Show the recorded impact point in the replay view.
- **D-10:** Throughout an engagement whenever a target solution is available, including between shots.
- **D-11:** On by default with a toggle to hide it.

### Wingman and AWACS voice
- **D-12:** Immediate-threat calls can interrupt routine chatter. Routine contact reports and “Splash one” wait their turn.
- **D-13:** Drop stale calls and play the latest applicable update if still relevant.
- **D-14:** Show brief comms text for every spoken call with the speaker and phrase.
- **D-15:** Show comms text and keep the existing kill-confirmation cue. Add generated speech when the Phase 8 clips are available.

### Planning details

Choose timings, visual geometry, missile urgency ranking, and presentation details within these decisions. Preserve the real-time explosion and audio regression coverage for FDBK-04. Coordinate the replay presentation with Phase 4's aiming cues and represent gaps when no target solution is available.

</decisions>

<canonical_refs>

## Canonical References

Read these before planning or implementing.

- `.planning/ROADMAP.md` — Phase 5 scope, Phase 8 voice dependency, Phase 13 wire ownership.
- `.planning/REQUIREMENTS.md` — FDBK-01 through FDBK-08. Apply D-01 to the existing FDBK-01 wording.
- `.planning/PROJECT.md` — Dogfight readability, realism, and release constraints.
- `.planning/phases/04-aiming-aids/04-CONTEXT.md` — Target solution and loss behavior.
- `src/renderer/combat/CombatEvents.ts` and `src/renderer/ui/combatFeedback.ts` — Combat event contracts and feedback routing.
- `src/renderer/ui/HUDElements/KillFeed.ts` and `src/renderer/ui/HUDElements/DamagePanel.ts` — Existing kill feed and damage details.
- `src/renderer/mission/Replay.ts` and `src/renderer/ui/ReplayViewer.ts` — Existing replay data and timeline controls.
- `src/renderer/avionics/RWR.ts` and `src/renderer/avionics/AWACS.ts` — Existing threat and contact sources.
- `src/renderer/audio/AudioManager.ts` and `src/renderer/scene/DamageVisuals.ts` — Existing alert audio and damage effects.
- `src/renderer/scene/ExplosionEffect.realtime.test.ts` — Explosion timing regression coverage.

</canonical_refs>

<code_context>

## Existing Code Insights

- The combat feedback subscriber already routes confirmed local air hits to HUD, audio, stats, and replay. Move presentation to impact effects under D-01 and preserve the confirmed-hit stats and replay paths.
- Solo kill presentation uses combat events. Live multiplayer kill presentation uses the server echo, which prevents duplicate announcements on the host. Use existing kill identity data for the wider feed.
- The replay already supports grouped bookmarks and jumping into the lead-up. Build impact-point and aim-error review around the existing timeline.
- A shared HUD slot and existing cockpit and external HUDs give the planner a place to coordinate warnings across views. The current damage panel and damage visuals are starting points for acknowledgement and severity presentation.

</code_context>

<specifics>

## Specific Call Text

Use “Splash one” for player kill confirmation once generated speech is available. “Bandit, nose” is a Phase 5 AWACS example from the roadmap.

</specifics>

<deferred>

## Deferred Ideas

None.

</deferred>

