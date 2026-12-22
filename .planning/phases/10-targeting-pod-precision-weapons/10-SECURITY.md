---
phase: "10"
slug: targeting-pod-precision-weapons
status: verified
threats_open: 0
asvs_level: 1
created: "2026-12-22"
---

# Phase 10 security verification

The retroactive ASVS Level 1 audit covered saved settings entering loadout and launch, peer data entering the renderer, and asynchronous camera readback. The initial audit reported one blocking issue and one advisory. Both were resolved and checked at `fa9c44b`.

| Threat | Severity | Evidence | Status |
|---|---|---|---|
| P10-DOS-01 Unsupported model identifier interrupts peer rendering | High | `MissileModels.ts` uses own-property catalog checks and retains a safe default model. The model lookup regression passed. | Closed |
| P10-DOS-02 Peer inventory changes retain renderer resources | Medium | `Aircraft.ts` reuses rack meshes and disposes removed peer resources. `PlaceholderMeshes.ts` preserves shared model geometry. The peer rack lifecycle regression passed. | Closed |
| P10-TAMP-01 Invalid saved inventory reaches launch | Medium | `stationLoadout.ts` checks store IDs, fit, counts, and game limits. Solo and lobby launch paths honor its result. | Closed |
| P10-TAMP-02 Saved values become markup | Medium | The loadout screen writes dynamic store labels and reasons through text properties. | Closed |
| P10-DOS-03 Unbounded peer rack counts allocate meshes | Medium | Shared validation bounds the snapshot. `netStores.ts` checks decoded rounds against modeled station capacity. | Closed |
| P10-DOS-04 Stale readback writes into an inactive camera view | Low | `PodCamera.ts` checks disposal and camera generation before publishing any frame. | Closed |

The audit accepted no exceptions. Final CI passed all 1,915 runnable tests.
