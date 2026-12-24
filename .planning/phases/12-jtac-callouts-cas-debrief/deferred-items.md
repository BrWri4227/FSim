# Phase 12 deferred items

- `src/renderer/network/LethalHits.integration.test.ts`, "a remote player takes the same damage as an AI from the same missile", fails on the Phase 12 base (`e6e9fcb`, before any Phase 12 change). Phase 13 plan 13-05 fixes it in `a739271` on `gsd/phase-13-multiplayer-integration`. Phase 12 leaves it alone.
- `formatTime` in `persistence/PersonalBest.ts` rounds the seconds after splitting off the minutes, so 419.97 s prints as "6:60.0". Found in 12-16; it predates Phase 12 and also shows on the CAS best line.
