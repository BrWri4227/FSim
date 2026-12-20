---
phase: 04-aiming-aids
plan: "02"
status: complete
key-files:
  modified:
    - src/renderer/ui/HUD.ts
    - src/renderer/cockpit/GlassHUD.ts
    - src/renderer/weapons/AimingPicture.ts
requirements-completed: [AIM-01, AIM-02, AIM-03, AIM-04, AIM-07]
---

# 04-02 Chase-view parity and target-loss lifecycle

The cockpit and chase HUD consume the same geometry, with separate target and lead edge glyphs. A lost target clears the picture before starting the 1.2-second simulation-time advisory. Reacquisition clears the advisory.

Four focused suites passed 32 tests, including loss, pause, expiry and recovery. TypeScript passed. Visual contrast awaits simulator acceptance.

## Self-Check: PASSED
