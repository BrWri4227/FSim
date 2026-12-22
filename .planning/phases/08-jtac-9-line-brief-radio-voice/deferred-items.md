# Phase 8 deferred items

## Deferred Items

- `ScenarioSpawner` offsets are mirrored left to right
  status: resolved
  **What:** `horizontalBasis` returns `rE = -uN`, so a positive `offsetM.right` places a unit to the west when the player heads north. World-anchored missions (for example `DEEP_STRIKE`) therefore spawn their targets on the opposite side of the airbase meridian from waypoints authored with the same sign. Found during 08-02; the development tasking converts for it in `scenarios.ts` (`briefUnit`). Fixing the spawner moves every authored unit, so it needs its own change.
  **Resolved:** positive `right` is now the player's right. No authored sign compensated for the bug except `briefUnit`, whose conversion is gone; its units have not moved. The Long Reach depot, one Iron Hand SA-10 and the Iron Hand tanks were also re-sited because their corrected positions were on steep mountainsides. `ScenarioSpawner.basis.test.ts` covers the frame and the terrain under every authored ground unit.

- `tools/radio-smoke/brief.cjs` can fail on a desktop that is in use
  status: open
  **What:** of three runs on the 08-03 build, one saw line 6 redrawn after a gap of more than 500 ms and one saw its held keys ignored; the third passed all nine checks. The window reported a focus loss in later recordings, and focus loss releases held keys. Neither cause is confirmed.
