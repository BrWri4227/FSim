---
phase: 04-aiming-aids
status: secured
asvs_level: 1
security_block_on: high
threats_open: 0
register_authored_at_plan_time: true
---

# Phase 4 security verification

| Threats | Result | Evidence |
| --- | --- | --- |
| T-04-01–03 | Mitigated | The production session supplies the hostile roster. AimingPicture rejects lost contacts, retains by ID, and passes the chosen contact to GunSight. The crossing-target test checks the point consumed by presentation. |
| T-04-04–06 | Mitigated | Both renderers use the same geometry and loss state. Tests check independent edge glyphs, paused timing, expiry, and reacquisition. |
| T-04-07–09 | Mitigated / accepted | Settings allow-list the two modes. Keyboard preference validation and edge tests cover uniqueness and focus loss. The plan accepts local preference repudiation risk. |
| T-04-10–12 | Mitigated | Cycle candidates come from the visual roster. Camera targeting reads the selected contact and has no radar or release mutation path. Tests cover both cameras and clearing on target loss. |
| T-04-13–16 | Mitigated / accepted | PlayerAircraft owns the release decision. The local slot receives one typed refusal per edge. Production-path tests check store retention and local event filtering. No network or serialization paths changed. The plan accepts the local feedback disclosure risk. |
| T-04-SC | Mitigated | The checkout used a copy of existing local dependencies. Package manifests and lockfiles were unchanged, and no packages were fetched or installed. |
