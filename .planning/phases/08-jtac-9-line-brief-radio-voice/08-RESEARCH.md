# Phase 8 · Implementation Research

## Shared voice and packaging

- The existing `AudioManager` resolves relative `sounds/` URLs and decodes audio with Web Audio. Electron-builder already unpacks `dist-electron/renderer/sounds/**`. Put generated WAV files beneath `src/renderer/public/sounds/radio/` and prove resolution from the packaged renderer. Keep the manifest in the renderer source tree and bundle it normally. [Electron Vite asset handling](https://electron-vite.org/guide/assets)
- Use Kokoro as an offline authoring tool with pinned dependencies, model revision and voice IDs. Commit the generated audio, asset catalog, and regeneration inputs. Record upstream provenance and applicable notices. Keep Python, model weights and model downloads out of the game and normal npm build. [Kokoro model card](https://huggingface.co/hexgrad/Kokoro-82M)
- `FlightSession.ts` currently sends wingman status, AWACS contact/urgent calls, and local Splash one to `CombatRadio`. Inventory actual call sites and variations before selecting clip IDs. Retain exact text when a dynamic phrase cannot be faithfully assembled. Use the existing scheduler's text semantics as the migration reference. Phase 05-05 owns replacing those production call sites.
- Make the playback lifecycle explicit: each request has a speaker, text and allowlisted clip sequence, plus a priority and optional freshness key/deadline. Start text with actual playback. Return an explicit completed, interrupted, or unavailable result. For unavailable audio, publish the original text once and allow the sequence to advance. Cancel active and pending work on session disposal. Queue ownership must be shared across producers when 05-05 integrates.

## Brief and navigation

Keep authored briefing data separate from UI rendering and derive comms, kneeboard and navigation views from one validated in-game tasking. Reuse existing scenario loading and input mapping. Use a deliberately asymmetric fixture to detect swapped axes. Render authored strings as text. Use a fictional map-local grid and keep mission release/input handling independent of briefing state.

## Validation Architecture

Use existing Vitest and CI scripts. Test the production playback path with injected load/decode failures and a controllable audio clock. Build and validate the Windows package using the real clips. A packaged smoke test and human listening check close the first-wave handoff. The next waves test the nine-line session lifecycle and compare map, HUD, steerpoint and kneeboard views against the same fixture. See `08-VALIDATION.md`.
