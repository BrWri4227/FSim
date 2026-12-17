---
phase: 01-foundations-track-seams
plan: 10
status: complete
requirements-completed: [FND-05, FND-07]
---

# Plan 10 summary

Scenario spawns derive entity IDs from the scenario, group and authored list index. A skipped entry still consumes its position. Debug spawns retain their standalone IDs. The tests exercise fresh sessions, reversed phase order, empty groups, invalid components and catalog-wide group uniqueness.

Aircraft accept optional equipment, control, propulsion, resilience and collision-volume metadata. The adapter honors an explicit volume and retains the 5 m sphere for every existing roster entry. Scenario spawns accept skill and role metadata. Existing mission data continues to spawn the same enemy and ground counts.

The revised briefing contract adds an optional objectiveBriefing to ScenarioDescriptor. It carries a title and ordered story cues referencing existing objective IDs. The typed lantern-festival fixture pairs a story cue with a playable waypoint and the existing briefing string. Every current scenario omits the new field.

Implementation commits: ee9220a, 4925b8b and 430776f. Remote main at 4a47e3b was already an ancestor. CI passed with 125 test files, 1,349 passing tests and four expected failures. Both the Electron and standalone server builds passed. The two tracks can branch from main once these changes merge.
