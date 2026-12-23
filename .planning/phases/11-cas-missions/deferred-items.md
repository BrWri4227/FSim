# Phase 11 deferred items

- **`tools/radio-smoke/brief.cjs` no longer runs (from 11-01).** It clicks the `CAS Brief (Development)` card, which 11-01 removed from the mission list as its plan directs. It needs a card with voiced lines: Open Field has none until 11-04 generates them. Repoint it then, or with the packaged checks in 11-09. Not run, so the failure is read from the code, not observed.
  **Resolved in 11-09:** it now flies Open Field through the briefing and loadout screens, and its checks passed against the local package on 2026-12-23.
- **A fighter with no stores gets two stores on one station (found in 11-07, pre-existing).** `PlayerAircraft.applyDefaultLoadout` takes the first IR and first radar stations separately, so on the F-16 both lists include `W2`, which gets an AIM-9X and an AIM-120B (one mesh, two records). Rearming restores that list as it is. Fixing it would change respawn and training loads.
