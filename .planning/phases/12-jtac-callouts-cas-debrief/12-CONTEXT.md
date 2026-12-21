# Phase 12: JTAC Callouts & CAS Debrief - Context

**Gathered:** 2026-12-21
**Status:** Ready for planning (execution waits for Phase 11)

<domain>
## Phase Boundary

The JTAC reacts to how the player attacks: wrong target, broken restrictions, wrong ordnance, and corrections from real impacts, without spamming. The debrief then scores the sortie. Requirements: JTAC-09, JTAC-10, JTAC-11, JTAC-13, JTAC-14, CAS-05, CAS-06.

The missions, marks, damage reports, friendly-kill failure and damaged-friendly check-fire call are Phase 11. Multiplayer callouts and scoring are Phase 13. Nothing here gates a weapon release (JTAC-07).

</domain>

<decisions>
## Implementation Decisions

### Wrong target and check-fire
- **D-01:** The JTAC warns on a steady weapon or pod lock on a wrong vehicle, and calls again, more strongly, when a weapon hits it. Only a hit counts against the score.
- **D-02:** Attacking a listed air-defence threat is always allowed. It draws no wrong-target call and no penalty, and weapons spent on it do not count against ordnance economy.
- **D-03:** A player weapon landing close to friendly vehicles without damaging any draws a check-fire call with the friendlies' direction and distance ("Check fire! Friendlies south, three hundred."). The mission continues and the debrief counts a danger-close deviation.
- **D-04:** A wrong-target call gives the direction and distance from the vehicle the player locked or hit to the briefed target ("Negative, wrong target. From that vehicle, target is north two hundred."), computed from real positions.

### Restrictions
- **D-05:** For attack heading and altitude, the JTAC gives one early warning when the player is running in on the target outside the limits. It counts as a deviation only if the player releases anyway.
- **D-06:** The margin past a heading or altitude limit depends on the existing AI difficulty setting (Rookie, Regular, Veteran, Ace). Starting values shown to the user: about 20 degrees / 500 ft on Rookie, down to the exact limits on Ace. Tunable.
- **D-07:** Egress is judged only by the restricted area. Any way out is fine as long as the player does not fly through the restricted sector shown on the map. There is no direction check.

### Wrong ordnance
- **D-08:** Using a weapon the remarks did not request on a briefed target draws the call while the player still carries a requested weapon. Once the requested weapons are gone, anything is allowed. The gun counts like any other weapon.
- **D-09:** If the player took off without any requested weapon, each pass with something else counts as wrong ordnance, because it was a loadout choice.

### Corrections and radio traffic
- **D-10:** The correction from impacts is part of the one damage report per pass: "No effect. From hits, north one hundred. Two tanks remaining." There is no separate correction call.
- **D-11:** Repeats escalate in two steps, counted separately for each kind of mistake: a normal call the first time, then "Abort, abort, abort" with the reason from the second time.
- **D-12:** Releasing after an abort call does not stop the weapon or the mission. The debrief lists it as its own, heavier deviation ("Released after abort").
- **D-13:** Several mistakes close together in one pass are spoken as one combined call ("Off heading, below minimum."). Mistakes later in the same pass go to the debrief only.
- **D-14:** Check-fire is never combined. It is its own call and interrupts everything else.

### Debrief and scoring
- **D-15:** The debrief shows one overall letter grade, A to F, plus part scores for restriction compliance, ordnance economy and collateral damage.
- **D-16:** The personal best on a CAS mission is the best grade, with the faster time breaking ties. Other missions keep time only. — **Reversibility:** costly — saved bests are plain seconds per scenario and aircraft, so existing records must still load.
- **D-17:** Ordnance economy compares weapons used with a par set for each mission. At or under par scores full marks.
- **D-18:** The debrief shows a pass-by-pass timeline. Each pass lists its weapons, mistakes and damage report, with a VIEW button that opens the replay at that moment, like the damage inspection section.
- **D-19:** A failed mission is graded F and still shows the full debrief. Collateral covers damaged friendlies, danger-close impacts and wrong-target hits.

### Mission data (decided 2026-12-21, after research)
- **D-20:** Each CAS task gets two parked neutral trucks, 300 to 600 m from the briefed targets, so the wrong-target call can happen in play. They are not targets, threats or friendlies.
- **D-21:** The requested weapons are: Open Field, Maverick or gun; Timber Edge laser task, laser-guided bomb or Maverick; Timber Edge WP re-task, gun or bomb; Depot Ridge, any bomb. The JTAC's remarks must name them.

### Claude's Discretion
- How long a lock must hold before a warning, and the danger-close distance.
- What counts as running in on the target, and hysteresis on every limit.
- Exact margins for Regular and Veteran.
- When the restricted sector starts and stops counting. It must not fire on the way in.
- Whether an exempt weapon use exists for WP rockets fired only to mark.
- Deviation weights, grade thresholds and par values.
- Call wording, how combined calls are assembled from clips, and how JTAC calls share the radio with wingman and AWACS below check-fire and abort.
- Calls about locking neutral vehicles or wrecks. A destroyed briefed target must not draw a wrong-target call.
- What the score does if the player uses Continue Flying after success.
- Whether the grade also appears in the career logbook.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scope and rules
- `.planning/ROADMAP.md` — Phase 12 goal and success criteria; Track Ownership Rules; Phase 13 boundary.
- `.planning/REQUIREMENTS.md` — JTAC-07, JTAC-09 to JTAC-11, JTAC-13, JTAC-14, CAS-05, CAS-06.
- `.planning/PROJECT.md` — briefing-only JTAC, offline voice, no timing callouts.

### Callout design and pitfalls
- `.planning/research/FEATURES.md` — section 8: correction phrasing, deviation table and callout rules. D-07 replaces its egress direction check, and D-10 replaces its separate re-attack call.
- `.planning/research/PITFALLS.md` — Pitfall 13 (misfiring and spamming callouts) and the bearing direction errors.
- `.planning/research/ARCHITECTURE.md` — `AttackRestriction` shape, `AttackAssessor`, `JtacDirector`, tick order.

### Prior phases
- `.planning/phases/08-jtac-9-line-brief-radio-voice/08-CONTEXT.md` — interruption and replay rules, voice and clip pipeline.
- `.planning/phases/10-targeting-pod-precision-weapons/10-CONTEXT.md` — pod tracks and Maverick lock (D-03, D-05, D-06), presets.
- `.planning/phases/11-cas-missions/11-CONTEXT.md` — pass and damage report rules (D-16 to D-19), friendlies (D-13, D-14), optional threats (D-12).
- `.planning/phases/11-cas-missions/11-05-PLAN.md` — how a pass opens and closes and how the report is built.
- `.planning/phases/11-cas-missions/11-06-PLAN.md` — depot restrictions, friendly damage and check-fire.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/renderer/combat/CombatEvents.ts` — typed RELEASE, HIT, IMPACT and DESTROYED events. RELEASE carries the shooter's position and velocity, which gives heading and altitude for D-05.
- `src/renderer/ui/DebriefScreen.ts` — `section` and `panel` helpers, `landingGrade`, and `damageInspection`, whose rows with VIEW buttons are the model for D-18.
- `src/renderer/mission/Replay.ts` — `ReplayMark` kinds for the timeline links.
- `src/renderer/persistence/PersonalBest.ts` — `recordBest`, called from `App.enterDebrief` on solo success.
- `src/renderer/ai/AISkillProfiles.ts` and the persisted `aiSkill` setting — the tiers for D-06, already selectable on the mission select screen.
- `src/renderer/ui/CombatRadio.ts` — today's text radio has only urgent or not urgent, and an urgent call does not clear the queue. Phase 8 supplies the voice playback that D-11 to D-14 build on.

### Established Patterns
- Combat consumers subscribe to the event bus and never call back into weapons.
- `mission/cas/**`, `battlefield/**` and `audio/RadioVoice.ts` belong to Track 2. `GunSystem.ts`, `MissileSystem.ts`, `Settings.ts` and `ui/combatFeedback.ts` belong to Track 1 and need a handoff. No wire-file edits before Phase 13.
- Session systems tick in the ordered block in `FlightSession.ts`.

### Integration Points and gaps
- The gun emits no RELEASE event; only bombs, missiles and rockets do. D-05 and D-08 need a burst-start signal for the gun.
- Gun rounds that hit only terrain emit no IMPACT event today. D-10 needs it for gun misses. Plan 11-02 covers gun pass timing, so check what it lands.
- `SortieStats` counts missiles and gun rounds, not bombs, rockets or use per target. D-17 and D-18 need use per weapon and per pass.
- `FlightResult` has no CAS data, so the pass history must reach the debrief through it.
- The Phase 11 plans build restrictions and egress into the missions but do not clearly name a requested weapon in each mission's remarks, nor a machine-checkable restricted egress sector. D-07 and D-08 need both. Confirm when Phase 11 lands, and add the data here if it is missing.
- Wrong-target calls need ground roles, which Phase 11 plan 11-01 copies onto `GroundTarget`.
- The new calls need clips through the Phase 8 pipeline, including combined fragments, eight directions and distances.

</code_context>

<specifics>
## Specific Ideas

- Calls the user approved: "Check fire! Friendlies south, three hundred.", "Negative, wrong target. From that vehicle, target is north two hundred.", "No effect. From hits, north one hundred. Two tanks remaining.", "Abort, abort, abort" with the reason, "Off heading, below minimum."

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 12-JTAC Callouts & CAS Debrief*
*Context gathered: 2026-12-21*
