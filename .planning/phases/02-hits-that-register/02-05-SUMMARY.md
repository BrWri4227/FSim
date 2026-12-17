---
phase: 02-hits-that-register
plan: "05"
status: complete
requirements-completed: [HIT-09, HIT-10]
---

# Sortie restart and mixed controls

The existing production paths passed the new tests without a restart or input runtime change. The death tests now exercise the actual end timer, one debrief callback and the App restart entry point with a stubbed renderer launch. The connected-pad test proves that releasing the keyboard returns both axes to the pad.

The final review also separated player-credited ground losses from objective progress and connected inbound network damage to the same loss-credit lookup. Final CI passed all 1,362 tests in 125 files and the Electron production build passed. Actual display and connected controller behavior remain pending in UAT.
