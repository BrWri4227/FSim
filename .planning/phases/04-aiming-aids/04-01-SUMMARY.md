---
phase: 04-aiming-aids
plan: "01"
status: complete
key-files:
  created:
    - src/renderer/weapons/AimingPicture.ts
    - src/renderer/ui/HUDElements/AimingAids.ts
  modified:
    - src/renderer/weapons/GunSight.ts
    - src/renderer/entities/PlayerAircraft.ts
    - src/renderer/cockpit/GlassHUD.ts
requirements-completed: [AIM-01, AIM-02, AIM-03, AIM-04, AIM-07]
---

# 04-01 Canonical aiming picture and cockpit tracer

The player update retains a live visual target and submits it to the existing gunsight solver. Cockpit geometry consumes that solution and uses the target airframe's wingspan for the combined sight rails.

The crossing-target fixture first failed on the absent adapter. All 38 tests across the five focused suites passed after implementation. TypeScript passed for the production changes.

## Self-Check: PASSED
