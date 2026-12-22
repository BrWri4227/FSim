---
phase: 05
slug: combat-feedback
status: partial
nyquist_compliant: false
wave_0_complete: false
---

# Phase 5 validation

| Plan | Requirements | Targeted verification |
| --- | --- | --- |
| 05-01 | FDBK-01, FDBK-06 | `npx vitest run src/renderer/ui/combatFeedback.test.ts src/renderer/scene/ImpactPresentation.test.ts` |
| 05-02 | FDBK-03, FDBK-04 | `npx vitest run src/renderer/FlightSession.test.ts src/renderer/ui/combatFeedback.test.ts src/renderer/scene/AircraftExplosion.test.ts src/renderer/scene/ExplosionEffect.realtime.test.ts src/renderer/audio/AudioManager.test.ts` |
| 05-03 | FDBK-02, FDBK-05 | `npx vitest run src/renderer/FlightSession.test.ts src/renderer/audio/AudioManager.test.ts src/renderer/scene/DamageVisuals.test.ts` |
| 05-04 | FDBK-07 | `npx vitest run src/renderer/mission/ReplayMarks.test.ts src/renderer/FlightSession.test.ts` |
| 05-05 | FDBK-08, FDBK-03 | `npx vitest run src/renderer/FlightSession.test.ts src/renderer/audio/AudioManager.test.ts` |

## Execution results

Plans 05-01 through 05-04 passed typecheck, lint, 1,374 tests and the production build on the phase branch. FDBK-01 uses visual-only contact effects. Live solo, host/guest and replay checks remain pending. Plan 05-05 is implemented; see 05-05-SUMMARY.md. Listening to it in a sortie remains pending.

## Live acceptance after implementation

- In a solo engagement, land guns and a missile on an airframe and fire a miss and a terrain impact. Observe contact sparks or flash and terrain dirt or debris. Check that confirmed hits produce no HUD marker, target highlight, or dedicated confirmation sound. Preserve ordinary impact and explosion audio.
- Observe player, wingman and AI kills, then repeat with host and guest. Check one attributable row per observed death, own-kill styling, one player kill cue, and real-time explosion and audio under uneven frame cadence.
- Take damage while two missiles are inbound. Confirm both warning types remain visible, missile audio wins, the HUD shows one urgent marker plus count, acknowledgement clears warning text, and details remain in the damage page. Check RWR, tracers, smoke and fire in applicable solo and multiplayer situations, and check threat cleanup after defeat.
- Scrub across hits and track loss. Check lead-up jump, impact-point placement, a trace between shots, gaps without solutions, default-on overlay with toggle, and legacy replay behavior.
- Before Phase 8, check text plus existing kill cue. After Phase 8, test the packaged build with an urgent interrupt, routine queue and a superseded contact. Compare displayed speaker and phrase to playback, including player Splash one and AWACS. Exercise missing-clips fallback and session reset.
- Run `npm run ci` and `npm run build` after integrating the executable waves, then again after integrating voice. Record run results in execution summaries.

