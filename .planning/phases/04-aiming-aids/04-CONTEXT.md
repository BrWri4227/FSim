# Phase 4: Aiming Aids - Context

**Gathered:** 2026-12-17
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver the roadmap's seven aiming-aid requirements (AIM-01 through AIM-07): a lead pipper consistent with simulated projectile motion in cockpit and chase views, selectable wingspan funnel, three aim range states, target box and off-screen direction cue, dogfight boresight auto-acquire, padlock controls and loss handling, and a clear reason for each refused release.
</domain>

<decisions>
## Implementation Decisions

### Gunsight modes and range cues
- **D-01:** Default to the combined lead pipper and EEGS-style funnel. Offer a pipper-only mode.
- **D-02:** Provide a rebindable in-flight sight-mode switch and persist the selected mode.
- **D-03:** Distinguish out of range, in range, and best range (PK tier) using shape and color. Use compact labels when needed for clarity.
- **D-04:** Use modeled wingspan from the tracked aircraft automatically.
- **D-05:** On active track loss, clear the target-dependent gunsight cues, keep the fixed centre reticle, and display `NO TRACK`.
- **D-06:** Display `NO TRACK` briefly after the loss of an active track. Leave the fixed centre reticle visible after the label clears.
- **D-07:** Use a distinct edge indicator for the off-screen lead point, visually distinct from the target direction arrow and the on-screen pipper.
- **D-08:** Match the cockpit gunsight information in chase view, including the selected sight mode, range state, track-loss cue, and off-screen lead indicator. Adapt their placement to the chase camera.

### Planner discretion

Use the roadmap requirements and existing simulator conventions to shape auto-acquire priority, padlock controls, target marker presentation, and release refusal feedback. Choose the cue geometry, brief track-loss duration, and default key or button binding during planning.
</decisions>

<canonical_refs>
## Canonical References

Read these before planning or implementing.

- `.planning/ROADMAP.md` — Phase 4 scope, dependency, and success criteria.
- `.planning/REQUIREMENTS.md` — AIM-01 through AIM-07.
- `.planning/PROJECT.md` — Dogfight readability, realism, and release constraints.
- `src/renderer/cockpit/GlassHUD.ts` — Existing cockpit pipper, range tier, and wingspan funnel.
- `src/renderer/ui/HUD.ts` — Existing external HUD gunsight rendering.
</canonical_refs>

<code_context>
## Existing Code Insights

- `src/renderer/cockpit/GlassHUD.ts` and `src/renderer/ui/HUD.ts` already draw aiming cues. The cockpit HUD reads the player's gunsight solution and takes the tracked aircraft's wingspan from its spec.
- `src/renderer/input/InputManager.ts` and `src/renderer/persistence/Settings.ts` provide the existing controls and preferences paths.
- `src/renderer/FlightSession.ts` resolves the padlock target and passes it to `src/renderer/camera/CameraManager.ts`.
- `src/renderer/ui/combatFeedback.ts` already routes release refusal events to a shared HUD slot and sound cue.
</code_context>

<specifics>
## Specific Ideas

Use the exact text `NO TRACK` for the brief track-loss cue.
</specifics>

<deferred>
## Deferred Ideas

None.
</deferred>
