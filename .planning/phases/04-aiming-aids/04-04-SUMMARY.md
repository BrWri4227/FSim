---
phase: 04-aiming-aids
plan: "04"
status: complete
key-files:
  created:
    - src/renderer/camera/CameraManager.test.ts
  modified:
    - src/renderer/camera/CameraManager.ts
    - src/renderer/FlightSession.ts
    - src/renderer/weapons/AimingPicture.ts
requirements-completed: [AIM-04, AIM-05]
---

# 04-04 Visual acquisition controls and padlock lifecycle

F4 holds padlock and F5 cycles the ordered visual contact list. The existing KeyM toggle composes with hold. Both cameras follow the same active visual target and clear their targets on loss. The session's padlock path reads visual contacts without writing radar state.

The initial targeted pass covered 26 tests. A second pass covered 17 tests including the new two-camera target-release test. TypeScript passed.

## Self-Check: PASSED
