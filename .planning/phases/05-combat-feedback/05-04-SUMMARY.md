---
phase: 05-combat-feedback
plan: "04"
requirements-completed: [FDBK-07]
---

# 05-04 Replay review

Hit bookmarks preserve individual timed impact positions within the retained burst data. Replay displays these positions at the recorded moment and keeps the existing lead-up jump. Frames with a target solution record horizontal and vertical aim offsets. The timeline breaks at track loss or target changes, and the selected-frame overlay starts enabled. Both additions tolerate older recordings with missing fields.

Integrated verification covered the hit-feedback, radio and damage changes from the preceding waves. With two Vitest workers, typecheck and lint passed and all 1,374 tests across 129 files passed. The production build passed. Default parallelism previously caused a timeout in the countermeasures suite. Test timeouts were preserved.

Live solo, host/guest and replay visual acceptance remain pending. Plan 05-05 remains pending for Phase 8 offline assets.

## Task Commits

1. **Task 1: 05-04 implementation** - `6e8faf4` (feat)
