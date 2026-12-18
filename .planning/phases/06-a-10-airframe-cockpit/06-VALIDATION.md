---
phase: 06
status: draft
nyquist_compliant: false
wave_0_complete: false
---
# Phase 6 validation strategy

Create new tests in the same execution task as each feature. Start with a failing behavioral assertion, implement the tracer and rerun the focused command in the plan. Each plan lists its test files. Run the complete test suite and production build before phase acceptance.

| Plan | Automated evidence | Simulator acceptance |
|---|---|---|
| 06-01 | data/aircraft/rosterCompleteness.test.ts physics/PerformanceEnvelope.test.ts | A single-player free-flight sortie starts with the selected aircraft identity and flight model. |
| 06-02 | aircraftmodels/a10c/A10CExterior.test.ts | The selected aircraft has a real-scale, recognizable exterior in chase view. |
| 06-03 | cockpit/A10CDisplays.test.ts | Both controls change live pages and camera changes preserve each selection. |
| 06-04 | cockpit/A10CThreatDisplays.test.ts | The separate RWR remains visible while both MFDs show other pages. |
| 06-05 | mission/a10cScenarios.test.ts | Existing single-player objectives remain playable with a radar-free aircraft. |

At default seat zoom, check both displays, dedicated RWR, labels, count colors, and clickable bezels. Confirm selection survives camera changes. Inspect gear and surfaces from outside. Verify briefing and late-wave text in the same sortie. Record simulator results separately from automated checks.

