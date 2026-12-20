---
phase: 05-combat-feedback
plan: "01"
requirements-completed: [FDBK-01, FDBK-06]
---

# 05-01 Visual hit confirmation

Removed the HUD marker and dedicated hit sound from confirmed player gun and missile hits. Kept the existing per-contact cannon and missile effects, terrain effects, statistics and replay path. Existing weapon producers own the visuals.

The focused combat feedback and impact presentation suites passed (41 tests). Live visual acceptance remains pending.

## Task Commits

1. **Task 1: 05-01 implementation** - `2bc2ff5` (feat)
