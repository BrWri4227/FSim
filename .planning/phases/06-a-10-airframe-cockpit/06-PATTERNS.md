# Phase 6 implementation patterns

| Feature | Existing reference | Reuse |
|---|---|---|
| Aircraft catalog and envelope | src/renderer/data/aircraft/f15c.ts and src/renderer/physics/PerformanceEnvelope.test.ts | Follow catalog registration and test actual simulated behavior. |
| Exterior factory | src/renderer/scene/PlaceholderMeshes.ts | Register an aircraft builder at the same selection point. |
| Cockpit and pages | src/renderer/cockpit/CockpitController.ts and src/renderer/cockpit/MFDRenderer.ts | Keep aircraft-specific page policy at the paired-display boundary. |
| Scenario text | src/renderer/mission/scenarios.ts | Apply capability-aware text when presenting a scenario. |

