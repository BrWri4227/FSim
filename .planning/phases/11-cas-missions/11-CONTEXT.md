# Phase 11: CAS Missions - Context

**Gathered:** 2026-12-21
**Status:** Ready for planning (execution waits for Phases 8 and 10)

<domain>
## Phase Boundary

The player can fly three complete CAS missions. Each is briefed, marked by the JTAC and followed by BDA after every pass, and succeeds or fails by its rules. Requirements: CAS-01, CAS-02, CAS-03, CAS-04, CAS-07, JTAC-08, JTAC-12.

The missions, fixed by the roadmap: (1) armour in open ground with AAA; (2) armour in a tree line with MANPADS/AAA and an attack-heading restriction; (3) a SAM/AAA-defended depot with altitude and egress restrictions.

Wrong-target, restriction and wrong-ordnance callouts, corrections from impacts, the radio priority/debounce rules and the CAS debrief are Phase 12. Multiplayer is Phase 13.

</domain>

<decisions>
## Implementation Decisions

### Mission flow and re-tasking
- **D-01:** A toggle on the CAS briefing screen picks air start near the IP (default) or runway start. There is one mission card per mission.
- **D-02:** The JTAC starts the 9-line on arrival near the IP: a few seconds after an air start, or on coming within range of the IP after a runway start.
- **D-03:** Mission 2 re-tasks the player with a second 9-line. The trigger is destruction of the first target set: damage report, short pause, then a new brief for a target a few kilometres away.
- **D-04:** The mission succeeds as soon as the required targets are destroyed. The final BDA plays, then the debrief. The existing Continue Flying option lets the player go home and land.
- **D-05:** Any jet can fly the CAS missions, with the A-10 preselected and recommended in the briefing.

### Briefing screen
- **D-06:** CAS missions get their own briefing screen between mission select and loadout: situation, threats, weather, recommended loadout, the start toggle, and a small map with the IP, target area and friendlies.
- **D-07:** Each mission preselects one of Phase 10's A-10 presets on the loadout screen. The player can change it.

### Target marks
- **D-08:** Mission 1 uses coloured smoke, mission 2 a laser spot with a code, and mission 3 coordinates only. The mission 2 re-task uses WP.
- **D-09:** The JTAC marks when the player heads in from the IP: "Mark on the way", then "Mark on top".
- **D-10:** If the smoke has faded or the laser is off with targets left, the JTAC re-marks on the player's next run in. A mission must never be left without a usable mark.
- **D-11:** Smoke and WP land up to about 150 m from the target, and the JTAC gives the correction: "From mark, north one hundred." The call is computed from the actual mark and target positions.

### Winning and losing
- **D-12:** Completion needs every briefed target destroyed. Air defences are optional threats and do not count towards completion.
- **D-13:** Friendlies are a few parked vehicles the player can see and hit, inside a zone shown on the map. Mission 1 has none nearby; missions 2 and 3 do.
- **D-14:** Destroying a friendly unit fails the mission. A hit that only damages one draws a check-fire call and the mission continues.
- **D-15:** Running out of weapons leaves the mission open. The player can land at the base, rearm and return.

### Damage reports (BDA)
- **D-16:** A pass ends about 5 seconds after the player's last impact, with no player weapons still in the air. One report per pass.
- **D-17:** A report gives destroyed and remaining targets by type: "Two tanks destroyed, one truck remaining."
- **D-18:** With targets left, the report points to the next one from a burning wreck: "From the smoke, north one hundred." Corrections from missed impacts stay in Phase 12.
- **D-19:** A pass that hits nothing gets "No effect" plus what remains.

### Claude's Discretion
- Mission names, locations, callsigns, wording, weather and time of day (daylight only).
- Exact unit counts, within what one CAS preset can realistically destroy.
- Smoke colours, burn time and drift tuning; laser on/off timing.
- The distances and headings that count as "near the IP" and "heading in".
- How D-15 is triggered at the base and how long it takes.
- BDA reference when no wreck is burning yet, such as after a pass with no kills.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scope and rules
- `.planning/ROADMAP.md` — Phase 11 goal, success criteria and dependencies; Phase 12 boundary; Track Ownership Rules.
- `.planning/REQUIREMENTS.md` — CAS-01 to CAS-04, CAS-07, JTAC-08, JTAC-12.
- `.planning/PROJECT.md` — static battlefield, briefing-only JTAC, offline voice, original content.

### CAS design and pitfalls
- `.planning/research/FEATURES.md` — section 7 (mission set) and section 8 (9-line, mark, correction and BDA phrasing, with items still to verify).
- `.planning/research/ARCHITECTURE.md` — planned `Marks`, `JtacDirector` and brief data shapes; tick order.
- `.planning/research/PITFALLS.md` — bearing direction errors in lines 2, 8 and 9; Pitfall 20 (custom shaders and the log depth buffer); marks as world entities; timers on sim time; BDA only after the destroyed event is final.

### Prior phases
- `.planning/phases/07-ground-battlefield-air-defences/07-SUMMARY.md` — unit types, templates, air-defence tuning.
- `.planning/phases/08-jtac-9-line-brief-radio-voice/08-CONTEXT.md` — brief playback, interruption, kneeboard and steerpoint rules.
- `.planning/phases/09-a10-gun-bombs-rockets/09-SUMMARY.md` — weapons and the WP plume.
- `.planning/phases/10-targeting-pod-precision-weapons/10-CONTEXT.md` — D-10 and D-11 (laser codes), D-13 (JDAM target source), D-14 (presets).

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/renderer/mission/scenarios.ts` — `chainedMission` and `MissionPhase` chain legs with their own spawns, which fits D-03. `VALLEY_SHIELD` is the closest existing mission.
- `src/renderer/mission/airDefenceTemplates.ts` — `layeredDefence` and `column` placement.
- `src/renderer/types/mission.ts` — `ScenarioGroundSpawn` already has `role` (TARGET, THREAT, FRIENDLY, NEUTRAL), `team` and `group`.
- `src/renderer/scene/GroundWrecks.ts` — wrecks burn hard for 45 s, then smoulder with a thin smoke column for the rest of the sortie, so D-18 always has a visible reference after a kill.
- `src/renderer/weapons/RocketSystem.ts` — 60 s WP plume (`WP_MARK_SEC`).
- `src/renderer/physics/WeatherState.ts` — `windNEDAt` for smoke drift.
- `src/renderer/scene/Forest.ts` — existing trees; check whether a tree line can be placed for mission 2.
- `FlightSession.continueFlying()` and `canContinue` — D-04.

### Established Patterns
- `MissionTracker` latches objectives and evaluates per phase.
- Deterministic ground ids come from scenario, phase and index.
- `mission/cas/**` and `battlefield/**` belong to Track 2. No wire-file edits before Phase 13.

### Integration Points and gaps
- `spawnGroundTargets` in `ScenarioSpawner.ts` copies `team` and `group` but drops `role`. D-12 and D-14 need it.
- `destroy_ground` objectives compare a total ground-kill count, so killing an air-defence unit or a friendly would count towards completion. D-12 needs an objective tied to the briefed targets.
- `EntityManager.despawnGround` always emits `friendlyToLocal: false` and counts every unit as a kill. D-14 needs friendlies handled there.
- `LoseCondition` has no fratricide case, and lose conditions must be checked before wins.
- The unit catalog has only Russian-made types. D-13 needs a friendly vehicle or a reuse decision.
- No rearming exists: `scenarios.ts` states there is none between legs. D-15 is new work and the largest addition here.
- `ScenarioDescriptor.playerSpawn` holds a single start. D-01 needs a second one.
- `App.ts` goes from mission select straight to loadout. D-06 inserts a screen.
- BDA and mark calls need new voice clips through Phase 8's offline pipeline, including numbers, unit types and directions.

### Dependencies to confirm when they land
- Phase 8: brief model fields, the trigger to start a brief late (D-02), and replacing one brief with a second (D-03).
- Phase 10: the coded laser-spot model that a JTAC laser must feed, and the preset ids used by D-07.

</code_context>

<specifics>
## Specific Ideas

- Calls the user approved: "Mark on the way", "Mark on top", "From mark, north one hundred", "Two tanks destroyed, one truck remaining", "From the smoke, north one hundred", "No effect".

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 11-CAS Missions*
*Context gathered: 2026-12-21*
