# Phase 5 existing patterns

| Work | Existing path | Reuse |
| --- | --- | --- |
| Confirmed contacts | `src/renderer/ui/combatFeedback.ts`, `src/renderer/scene/ImpactResidue.ts` | Keep local stats and replay separate from material-specific scene effects. |
| Kill and explosion | `src/renderer/FlightSession.ts`, `src/renderer/ui/HUDElements/KillFeed.ts` | Keep the server echo as multiplayer authority. Reuse its own-kill styling and keep visual explosion creation independent of feed events. |
| Damage and threat display | `src/renderer/ui/HUDElements/DamagePanel.ts`, `src/renderer/cockpit/GlassHUD.ts`, `src/renderer/avionics/RWR.ts` | Keep shared alert state session-scoped. Use the existing threat source and rendering conventions in both views. |
| Replay | `src/renderer/mission/Replay.ts`, `src/renderer/ui/ReplayViewer.ts` | Use existing frame and bookmark time, lead-up seek and archive retention. |
| Radio | `src/renderer/avionics/AWACS.ts`, `src/renderer/audio/AudioManager.ts` | Keep actual contact and credited kill producers. Use the existing session caption path and integrate Phase 8 playback when available. |

