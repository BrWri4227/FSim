# Feature Research

**Domain:** Desktop combat flight sim (realism-first). Milestone adds (1) a fair 1v1 guns dogfight vs AI and (2) the A-10 Warthog with full close air support (static ground battlefield, JTAC 9-line CAS missions).
**Researched:** 2026-12-16
**Confidence:** MEDIUM overall. Dogfight and A-10 feature expectations: HIGH (well-established sim conventions plus existing code inspected). 9-line structure: HIGH (cross-checked across several doctrine-derived sources). Exact brevity wording for marks, corrections and BDA: MEDIUM (training knowledge plus partial web confirmation; the multi-service brevity code manual was not retrieved). AI difficulty parameter values: LOW-MEDIUM (no authoritative published tables exist; values below are design recommendations, not facts).

## Existing foundations (do not rebuild)

Inspected in the repo so requirements target the real gaps:

- `src/renderer/weapons/GunSight.ts` already has a lead-computing gunsight (`solveGunLead`, FAR/IN/PK tiers). The aiming-aid work is mostly about visibility, funnel/range cues and padlock, not a new solver.
- `src/renderer/ai/behaviors/WVREngage.ts` and `BVREngage.ts` exist. The work is making WVR commit and adding skill parameters, not a new AI architecture.
- `src/renderer/data/groundTargets/catalog.ts`, `AGM-65` data, and a targeting pod exist in "basic" form.
- Known blockers (CONCERNS.md): missiles tunnel (closest-approach fallback is dead code), gun rounds tunnel, one missile hit never kills, AIM-120 silent launch refusal, explosions 3-7x too fast, no damage feedback, MP death drops player from the match. These are Track 1 table stakes by definition.
- The A-10 has no radar. The existing A/A-A/G radar toggle and radar MFD page do not apply. Acquisition is eyeball, targeting pod (TGP), Maverick seeker and JTAC marks.

---

## Feature Landscape

Complexity key: LOW (under a day, localised), MEDIUM (multi-file, a few days), HIGH (new subsystem or cross-cutting, a week or more).

---

### 1. Dogfight hit registration and damage

#### Table stakes

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Swept (continuous) gun-round collision | A round that visually passes through a jet and does nothing is the number one "this sim is broken" signal. Closure at 400-600 m/s plus 1000 m/s rounds tunnels any per-frame point test. | MEDIUM | Test the segment prev-pos to cur-pos against the target in the target's own moving frame (relative motion), not against a stale point. Sub-step on frame spikes. Hitbox must not be inflated to hide the bug. Build against a generic "hit volume provider" so ground targets reuse it (A-10 GAU-8 depends on this). |
| Proximity-fuse closest-approach for missiles | Missiles that fly through a target are the second top complaint. Real AAMs detonate at closest approach, not on contact. | MEDIUM | Solve time of closest approach analytically per step: `t* = -(r.v)/\|v\|^2` clamped to `[0,dt]`, detonate if miss distance is under the fuze radius. Revive the dead-code fallback in `MissileSystem.ts`. Unit-test at 1500 m/s closure. |
| Distance-based missile lethality (Pk vs miss distance) | Direct hits and near-misses must differ; a solid hit must be able to kill in one shot. | LOW-MEDIUM | Lethality curve by warhead (`Warhead.ts` exists). Design target: solid AAM hit is a kill with high probability, falling off with miss distance. Real lethal radii are of order metres to low tens of metres; tune to feel, note in data file. |
| Cumulative gun damage that kills | Players expect a sustained, well-aimed burst to down a fighter and a snapshot to hurt but not kill. | MEDIUM | Design heuristic (not published fact): about 1-1.5 s of M61 (100 rounds/s) on target with plausible hit fraction kills a fighter-class airframe; 0.2-0.3 s damages. Damage per round by calibre/filler (HEI vs API). Tune with a headless engagement test. |
| Shooter velocity inheritance, gravity and drag on rounds | Tracers must behave like real ballistics or lead cues are wrong. | LOW | Likely partly present via `Ballistics.ts`; verify. |
| Pooled round rendering | Per-round Mesh allocation stutters at GAU-8 rates (about 65 rounds/s plus). | MEDIUM | `InstancedMesh` pool. Required before the GAU-8, not optional. |
| Damage state on the aircraft (not just HP) | Minimum believable: wing/tail/engine zones, fire and smoke, degraded control, then death. | MEDIUM-HIGH | Per-zone hit volumes feed the existing damage model; keep it to 4-6 zones. |
| Death/respawn flow works (free flight and MP) | Dying must not freeze the session. | MEDIUM | Existing P0 bugs; prerequisite for any feedback work being meaningful. |

#### Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Subsystem damage effects (engine loss, fuel leak trail, control-surface loss, hydraulic degradation) | Hits have consequences beyond a health bar; wounded fights get interesting. | HIGH | Wants flight-model hooks (asymmetric thrust, reduced roll authority). Do after core registration works. |
| A-10 survivability (titanium tub, redundant systems, one-engine flight, manual reversion) | The Warthog's identity; lets it fly low into AAA. | MEDIUM | Cheap version is a high HP multiplier plus engine-out flight; full reversion is the HIGH version. |
| Gun recoil and A-10 gun-gas effects (GAU-8 recoil force, offset gun) | Realism-first identity. | LOW-MEDIUM | Apply recoil force to flight model; gun-gas engine flameout is optional/skip. |
| Server-validated MP hit pipeline with lag tolerance | Fair MP hits. | HIGH | `GameServer.ts` already range/team-checks; extend rather than rewrite. Deferred beyond 1v1-vs-AI bar. |

#### Anti-features

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Oversized hitboxes or "bullet magnetism" to hide tunnelling | Quick way to make hits feel good | Breaks the realism-first identity, makes misses feel unfair, hides the real bug | Fix with swept collision, keep tight volumes |
| Arcade one-hit gun kills | "Satisfying" | Removes guns-fight skill expression and BFM value | Cumulative damage with clear feedback |
| Invulnerable/regenerating AI | Easier tuning | Breaks the "winnable and losable on skill" core value | Same damage rules for AI and player |

---

### 2. Dogfight AI (WVR)

#### Table stakes

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| AI commits to a turning fight inside visual range | Core value of the milestone: it must not wander or extend forever. | MEDIUM | State machine with hysteresis (commit timer, no flip-flop each frame): NEUTRAL, OFFENSIVE, DEFENSIVE, with energy and geometry (angle-off, aspect, range, closure) as inputs. |
| Pursuit selection: lead, pure, lag | Basic BFM. Lead pursuit to close and gun, lag to avoid overshoot, pure as fallback. | MEDIUM | Choose by range vs turn radius; inside roughly 1.5 turn radii go lag/vertical to avoid overshooting. |
| Gun employment discipline | AI that sprays at 3 km or never fires is both unfair and unreadable. | LOW-MEDIUM | Fire only when lead solution within an angular tolerance and range under the effective envelope; bursts, not continuous holds. Reuse `solveGunLead`. |
| Defensive reaction (break turn, jink, extend and re-engage) | A bandit that ignores being on its six is the "dumb AI" tell. | MEDIUM | Trigger on a six-o'clock threat (gun solution or missile launch); existing `EvadeMissile` covers missiles. |
| AI flies the same flight model, same limits as the player | "Fair" and "skill not physics" both depend on it. | (existing) | Verify AI goes through the same control laws and G limiter. Known sim complaint: AI bleeding less energy than the player. Add a test: AI cannot exceed the player's sustained turn rate for that airframe. |
| Selectable difficulty tiers (rookie to ace) | Explicitly in scope. | MEDIUM | Parameter profile, see "AI difficulty knobs" below. UI: scenario/mission-select dropdown, stored in Settings. |
| Terrain avoidance during the merge | AI must not auto-crash and hand free kills. | (existing) | `TerrainAvoidance.ts` exists; ensure it does not cancel commit behaviour. |

#### AI difficulty knobs (standard in the genre)

Public sims (DCS "Average/Good/High/Excellent", IL-2 and Falcon-style skill ladders) mostly scale skill; documented complaints (DCS forums, IL-2 forums) are that lower tiers still feel too strong because the *AI flight model* retains energy better than the player. Hence the rule: tiers change **inputs and decisions**, never airframe performance. No authoritative per-tier value tables are published anywhere; the values below are recommended starting points to tune by playtest. LOW-MEDIUM confidence.

| Knob | What it does | Rookie | Ace | Notes |
|------|--------------|--------|-----|-------|
| Reaction time | Delay between a stimulus (player manoeuvre, threat onset) and the AI's response | about 0.8-1.5 s | about 0.1-0.25 s | Implement as a delayed/low-passed observation of the target state, plus jitter. Most important single knob. |
| Perception / awareness | Detection range, field of view, rear-hemisphere blind cone, lose-sight timeout | Cannot see a target in the rear cone beyond short range; forgets target after about 3-5 s out of sight | Near-omniscient within visual range, re-acquires fast | A distinction from forum feedback worth keeping: "knowing a plane is there" differs from "reacting to it". |
| G tolerance / G discipline | Sustained G the AI pilot will command, onset rate, optional fatigue | Caps at about 5 g, relaxes turns early | Uses full airframe/limiter envelope | A pilot-command cap, not a physics change. The integral G limiter still applies. Optional G-fatigue meter = differentiator. |
| Aim error | Angular noise and lead-estimation error on the trigger solution | about 10-25 mrad noise, lead factor about 0.5-0.8 | about 2-4 mrad, lead factor about 1.0 | Observed in sims: AI under-leads turning targets; model that as a lead-accuracy factor. |
| Fire discipline | Max firing range, burst length, tolerance cone to open fire | Opens fire loosely, long wasteful bursts | Tight cone, short accurate bursts | Also controls "feels fair" ammo behaviour. |
| BFM repertoire | Which manoeuvres are allowed | Pure/lead pursuit and level turns only | Lag, high/low yo-yo, vertical, scissors, defensive breaks | Gate behaviours by tier rather than writing separate AIs. |
| Energy management | Whether AI protects airspeed, avoids bleeding energy in the merge | Ignores energy | Trades turns for energy deliberately | Skill gating, not cheating. |
| Aggression / commit threshold | Willingness to press the fight vs extend or disengage | Defensive/hesitant, extends early | Presses advantages, re-merges quickly | The directly-requested "commits to turning fights" lives here. |
| Defensive skill | Missile break timing, countermeasure use, jink quality | Late or none | Timely and correct | Reuse `EvadeMissile` with a timing parameter. |
| Mistake rate | Probability of a bad decision per decision window | Higher | Near zero | Gives rookies visible, exploitable errors (readability). |

#### Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Distinct AI "personalities" (aggressive/cautious) beyond the tier ladder | Replayability | LOW | Same knobs, different presets. |
| AI scissors / rolling scissors / vertical fight competence | Reads as a real dogfighter | HIGH | Do after pursuit and commit work; ace tier only. |
| Wingman WVR engagement support (sort, engage, call "Fox 2", "Splash one") | Immersion | MEDIUM | Existing wingman behaviours; extend only if cheap. |

#### Anti-features

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Difficulty that buffs AI airframe performance, HP, or hit chance | Easy way to make "hard" | Directly violates "skill, not physics"; players detect and resent cheating | Skill parameters only; optional separate "handicap" toggle later |
| Perfect-information AI (sees through terrain, knows player intent) | Simple to code | Feels like cheating; breaks fairness | Perception model with delay and blind zones |
| Rubber-band difficulty that adapts to player losses | "Keeps it fun" | Hides the player's actual skill and breaks "winnable and losable on skill" | Fixed tiers, player picks |

---

### 3. Aiming aids

#### Table stakes

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Lead-computing gunsight pipper (LCOS) | Standard on every modern fighter HUD; needed for any fair guns fight. | LOW (exists) | `GunSight.ts`. Verify it renders in every cockpit/HUD and in chase view; validate against the new ballistic fixes. |
| Gun range readout and in-range cue | Pilots need to know if a burst can connect. | LOW | Existing FAR/IN/PK tiers; surface as range tick, colour or "IN RANGE" cue. |
| Target designator box / bracket on the bandit | Locating a tiny dot in a 1080p render is the "spotting problem" of all flight sims. | LOW-MEDIUM | Include off-screen direction arrow and an optional visual-ID bracket. |
| Auto-acquire dogfight mode (nearest bandit in boresight) | Matches real dogfight override modes; removes lock-on fumbling in a guns fight. | LOW-MEDIUM | Already partly there ("unlocked bandit gets a pipper inside range and cone"); make it explicit and documented. |
| Padlock (camera locks on target) | The question names it and every modern sim offers it (TrackIR-less players depend on it). | MEDIUM | Camera manager hook; cycle target, break lock on distance or when target goes behind aircraft. Make it a toggle plus a hold. |
| Launch rejection messages ("NO LOCK", "OUT OF RANGE", "NO STORES", "WRONG MODE") | Silent refusal (AIM-120 today) reads as a bug. | LOW | Message layer on top of existing rules (`missileLockRules.test.ts`). |

#### Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Funnel / EEGS-style gunsight with wingspan ranging | Real-world fidelity and a readable range cue without radar | MEDIUM | Funnel width from target span vs range; falls out of `solveGunLead` outputs. Pair with realism-first direction. |
| Assist level setting (Off / Standard / Full) independent from AI difficulty | Lets new players enjoy it without touching AI skill | LOW | Keep orthogonal to AI tiers (aids are player UI, tiers are the opponent). |
| Shot-quality coaching in the debrief (e.g., "shots outside effective range", "average lead error") | Teaches guns skill | MEDIUM | Needs per-shot telemetry; good debrief material. |

#### Anti-features

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Aim-assist that bends bullets toward the target | Easy hits | Hits that should not land violate "fair and readable" and realism | Make the existing pipper and funnel clear; assists are visual only |
| Auto-fire when the pipper is on target | Convenience | Removes trigger skill; conflicts with gun discipline modelling | None needed |

---

### 4. Combat feedback

#### Table stakes

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Hit marker/cue when your rounds or missile hit | Without it a hit is indistinguishable from a miss at 800 m. | LOW | HUD flash/tick plus audio ping. |
| Damage indication to the player (master caution, warning text, smoke/fire visual, HUD/MFD damage page) | CONCERNS.md: "Pilots cannot tell when they are hit." | MEDIUM | Damage MFD page or HUD text plus audio. |
| Kill confirmation ("splash" call, kill feed entry, explosion) | Closure of the fight loop. | LOW-MEDIUM | MP kill feed exists server-side but not in the client HUD; surface it. |
| Explosions and debris at correct speed | Explosions 3-7x too fast is a known bug. | LOW | Fix timing/pitch in `AudioManager.ts` and the effects. |
| Incoming-fire cues (RWR, missile warning, inbound-missile HUD marker, gun-tracer visibility) | Readability: "player can tell what is happening". | MEDIUM | Inbound-missile markers are broken in MP; fix there too. |
| Impact effects on ground/airframe (sparks, flash, dirt kick-up) | Visual confirmation of hits, especially for the GAU-8 vs ground. | MEDIUM | Particle pool; tied to the swept-hit work. |

#### Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Replay with hit/impact overlay | Review fights; the replay system exists | MEDIUM | Marks hit points and aim error over time. |
| Wingman/AWACS callouts ("Splash one", "Bandit, nose") | Immersion | LOW-MEDIUM | Use the same generated-audio pattern as JTAC voice. |

#### Anti-features

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Floating damage numbers | Common in arcade titles | Wrong tone for a realism-first sim | Use smoke, fire, warnings, audio |
| Full-screen red vignette on every hit | Easy "you got hit" cue | Obscures the fight you are trying to read | Subtle cockpit shake/audio plus warning |

---

### 5. A-10 airframe and weapons

Published-figure reference points for the flight-model data (Wikipedia/manufacturer-class figures; verify exact numbers in stack research and match against `PerformanceEnvelope.test.ts`): wingspan about 17.5 m, length about 16.3 m, max take-off weight about 23,000 kg, two TF34-GE-100 engines of about 40 kN each, never-exceed speed about 450 kt, typical attack speeds 250-350 kt, G limit about +7.3 clean. MEDIUM confidence; confirm before encoding.

#### Table stakes

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Flyable A-10 matching published performance (low speed, slow roll, big wing, high drag with stores, twin high-bypass engines with Mach-aware thrust lapse) | Realism-first identity | MEDIUM-HIGH | Needs every coordinated table (drag shape, turn-rate table, hardpoints, cockpit); FA-18E already broke CI by omission. New aircraft are a known fragile area. |
| Exterior model and modelled cockpit | Parity with the ten existing jets | HIGH | Procedural via `AirframeKit.ts`; cockpit is the largest single art cost. |
| GAU-8/A Avenger 30 mm | The defining weapon; expected by every A-10 player | MEDIUM | About 1,174 rounds, nominal about 3,900 spm (A-10C offers selectable low/high rates, about 2,100/4,200: verify), muzzle velocity about 1,000 m/s class, combat mix of API and HEI (about 4:1), spin-up delay of about half a second, strong recoil. Needs swept hits, pooled rounds, ground hit effects. |
| AGM-65 Maverick on correct pylons, with TV/IR seeker view | Standard A-10 anti-armour weapon; user wants the laser-lock path | MEDIUM-HIGH | Existing AGM-65 data is "basic". Needs seeker view (render-to-texture or synthetic), slave to TGP, boresight, lock, launch. AGM-65E (laser Maverick) variant locks the JTAC spot by code. |
| Unguided bombs with CCIP | Basic A-10 ground attack (Mk-82 class, Mk-84 class, cluster) | MEDIUM | `BombSystem.ts` exists. CCIP = continuously computed impact point cue on the HUD; includes dive-angle and release-altitude effects, fall-time ballistics, fuze arming. |
| CCRP (computed release point) with steering/release cue | Named in the milestone | MEDIUM | Needs a designated target point (TGP or JTAC mark); outputs steering line and time-to-release; auto-release on the cue is the "AUTO" mode. Depends on target designation. |
| Hardpoint and stores loadout for the A-10 (11 stations) | Weapons on correct hardpoints is in scope | MEDIUM | `data/hardpoints/*.ts` and loadout screen; get the station numbers right against published A-10C stores charts (not verified here: needs a quick check during the phase). |
| Targeting pod (TGP) view with designation and laser | Required for laser/IR-spot, CCRP, and designate-and-slave workflows | HIGH | A "pod" exists in avionics. Needs a sensor camera render pass; share the same utility with the Maverick page. Biggest rendering risk in the track. |
| HUD/cockpit symbology for the A-10 (gun cross, CCIP pipper, steering line, TD box, release cue) | Ground attack unusable without it | MEDIUM | New HUD profile; avoid further bloating `HUD.ts` (use `HUDElements/`). |
| A-10 air-to-air minimum: guns plus AIM-9 | PROJECT.md requires A-10 selectable in air-to-air scenarios | LOW-MEDIUM | No radar. Aim-9 heat seeker plus gun only; confirm scenarios degrade gracefully without radar. |
| RWR and countermeasures on the A-10 | Core to surviving AAA/SAM | LOW (existing) | Wire existing RWR/CMDS to the A-10 profile. |

#### Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Laser-guided bombs (GBU-12 class) that guide onto the JTAC/pod laser spot | Ties the laser-mark feature to a weapon and rewards correct code usage | MEDIUM | Laser spot model is needed anyway for Maverick lock. |
| GPS-guided bombs (JDAM class) using coordinates from the 9-line | "Coordinates" mark type becomes a weapon input, not just text | MEDIUM-HIGH | Needs a target-coordinate entry or auto-steerpoint path. |
| Hydra-70 rockets (HE and WP marking rockets) | Iconic A-10 loadout, cheap (ballistic projectiles) | LOW-MEDIUM | Reuse unguided ballistics. |
| Laser code matching (pod and Maverick must match JTAC code) | Real procedure; creates a meaningful failure mode | LOW-MEDIUM | Code entry on a simple UI field; default prefilled from the 9-line. |
| Cluster munitions with realistic dispersal | Accurate and satisfying vs soft targets | MEDIUM | Defer until bombs and ground damage are solid. |
| Auto-steerpoints from the brief (IP and target pre-loaded) | Removes data entry without removing the planning | LOW-MEDIUM | See JTAC section; effectively table stakes for UX. |

#### Anti-features

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Full CDU keypad data-entry (hand-typing MGRS, laser codes, steerpoints) | Authentic | High cost, low fun, large UI surface for this milestone | Auto-load from the brief; show codes on the kneeboard |
| Full A-10C avionics suite (every MFCD page, CMSP, TAD, IFFCC, UFC) | "Realism" | Enormous scope; the cockpit is already a large art cost | Implement the pages used by the CAS loop (TGP, Maverick, stores/status, RWR) |
| Detailed engine start/hot-start procedures for the A-10 | Authentic | Not part of the CAS value; runway spawn exists | Use existing start flow |

---

### 6. Ground battlefield and air defences

#### Table stakes

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Static ground entities with hit volumes, HP, destroyed states | The target set for the whole track | MEDIUM | New `GroundTarget` entity type (not `Aircraft`). Damage must support attackers from guns, missiles and bombs, with a distinct kill state (burning wreck persists). |
| Tank, armoured vehicle and truck models | Named in scope | MEDIUM | Procedural geometry via existing kit; keep to 3-4 vehicle types and 2-3 air-defence types. |
| Weapon-vs-target damage matrix | A-10 gameplay: guns vs tanks (API from above and from rear), Mavericks vs tanks, bombs vs soft targets | MEDIUM | Armour classes: soft (truck), light armour, heavy armour (HEI rounds barely scratch, API does damage, Maverick kills). Bombs: area damage with falloff by distance. |
| AAA that engages the player | "SAM/AAA that shoot back" | MEDIUM-HIGH | Detection, line-of-sight to player, range envelope, firing with a lead solution plus error that scales with range and target manoeuvre, visible tracers, reaction delay. Radar-directed vs optical variants. |
| SAMs that engage the player | Same | HIGH | Radar and IR SAM types: launch logic, missile flight and guidance (reuse `MissileSystem` kinematics), RWR spike/launch cues, countermeasure interaction (flares vs IR, chaff vs radar). |
| Terrain line-of-sight for ground defences | Low-level and masking tactics are the A-10 identity | MEDIUM | Use `TerrainHeight` queries; coarse sampling is fine. |
| Visible/audible fire effects (tracers, muzzle flash, explosions, smoke columns) | Readability of "who is shooting at me" | MEDIUM | Shared with Track 1 effects. |
| Targets placed and configured from mission data | Required for missions | LOW-MEDIUM | Scenario schema entries (type, position, heading, team, group). |

#### Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Layered air defences (MANPADS plus AAA plus SAM) in mutually supporting clusters | Gives the A-10 pilot real threat avoidance decisions | MEDIUM | Placement templates; the JTAC "threats" remark references them. |
| AAA with proper burst patterns, tracer ratio and realistic miss distance | Looks and feels right | MEDIUM | Tune per type (e.g., 23 mm four-barrel radar-directed vs towed 57 mm). |
| Camouflage/concealment (tanks in tree lines) affecting visual detection | Matches the 9-line "tank platoon in tree line" language | MEDIUM-HIGH | Needs detection range vs contrast; at least ensure targets are findable (see marks). |
| Persistent wrecks/smoke for BDA realism | Makes BDA visible | LOW-MEDIUM | |
| Target decoys/"dummy" targets | Tests the wrong-target logic | LOW | Cheap content, used by JTAC deviation logic. |

#### Anti-features

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Moving convoys and friendly ground troops | CAS "feels alive" | Explicitly deferred (PROJECT.md out-of-scope); big AI and net cost | Static battlefield with an abstract friendly position/zone for Line 8 |
| Perfect-accuracy air defences | Simple to code | Unfair and unreadable; punishes scoring flights | Lead solution with error that scales with range, speed and manoeuvre |
| Fully simulated ground logistics, spawning of reinforcements | Immersion | Scope creep | Scripted mission states |
| Ground units that can be damaged by terrain collision or physics | Realism | Cost without value | Simple HP |

---

### 7. CAS missions

#### Table stakes

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| 3+ distinct authored CAS missions with different target sets and threats | Scope: "new single-player CAS missions" | MEDIUM | Suggested set: (1) light, tanks in the open plus trucks, AAA only; (2) armour in tree line with MANPADS plus AAA, an attack-heading restriction; (3) SAM/AAA-covered depot with minimum-altitude and egress restrictions. Increasing difficulty teaches each part of the 9-line. |
| Mission briefing screen (situation, enemy, friendlies, weather, threats, loadout recommendation) | Standard in the existing mission flow | LOW-MEDIUM | Extend existing mission select/briefing. |
| Air start at or near the IP, as well as runway start | CAS value is in the target area; transit is dull | LOW | Existing scenarios already support spawn variants. |
| Objectives, completion and fail states | Needed for debrief and replay | MEDIUM | Complete when the target set is destroyed (or enough), fail on fratricide, player death, or optional time. |
| Debrief includes CAS outcomes (targets destroyed, deviations, BDA history, weapons used) | The debrief and logbook already exist | LOW-MEDIUM | Extend `sortie stats`. |
| Loadout presets appropriate for CAS | Existing loadout screen has presets | LOW | Presets: guns/Maverick, bomb-heavy, mixed. |
| Replay a brief and the ability to re-read it any time | Voice-only briefs get missed | LOW | See JTAC section. |

#### Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Procedural CAS mission generator (random target type, location, threat, restriction set) | Replayability | HIGH | Requires concatenative voice (see JTAC) or pre-rendering many variants; only worth it once the authored set works. |
| Scored "CAS performance" (restriction compliance, ordnance economy, collateral) | Rewards following the 9-line | MEDIUM | Compatible with the existing debrief and personal best. |
| Re-tasking in flight ("new target, new 9-line") | Dynamic CAS feel | MEDIUM | A mission with 2 sequential tasks; does not require moving units. |

#### Anti-features

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Dynamic campaign with persistent front line | Depth | Far outside this milestone | Authored missions |
| Time-on-target deviation scoring | Realistic | Explicitly out of scope | None |

---

### 8. JTAC 9-line

**Control type context.** Real CAS uses Type 1, 2 or 3 control, the JTAC clearing the attack with "Cleared hot". The project chose **briefing-only**: no check-in, readback or clearance gating, but the JTAC still tells you when you deviate. Therefore omit control-type declaration and "cleared hot"/"in hot" exchanges (note that they would imply a clearance gate).

#### 8.1 The 9-line, authoritative format

Structure confirmed by multiple doctrine-derived sources (JP 3-09.3 family, Marine and Army JTAC training material, community guides). Lines are passed in order, never out of sequence, and non-applicable lines are passed as "N/A". HIGH confidence on the lines; MEDIUM on exact units for this sim.

| Line | Name | Content | Typical spoken form |
|------|------|---------|---------------------|
| 1 | IP / BP | Initial Point (fixed-wing) or Battle Position (helicopters): the pre-briefed start of the attack run | "Line one, IP Bravo" |
| 2 | Heading | Magnetic heading IP to target; optional offset side (left/right) saying which side of the IP-target line the aircraft may manoeuvre on | "Line two, two-seven-zero, offset left" |
| 3 | Distance | IP to target. Fixed-wing: nautical miles to a tenth. Helicopters from a BP: metres | "Line three, eight point zero" |
| 4 | Target elevation | Feet MSL (readback line) | "Line four, one-two-five-zero feet" |
| 5 | Target description | Few words: what, how many, where | "Line five, T-72 platoon in tree line" |
| 6 | Target location | MGRS grid, or lat/long (readback line) | "Line six, Golf Bravo one-two-three four-five-six" |
| 7 | Type of mark / terminal guidance | Smoke, WP, laser with code, IR pointer, talk-on, or none | "Line seven, laser, code one-six-eight-eight" |
| 8 | Location of friendlies | Cardinal direction and distance from the target (metres), plus friendly mark | "Line eight, south, four hundred metres" |
| 9 | Egress | Direction and/or named control point | "Line nine, egress east to Dodge" |

**Remarks** (after Line 9): desired ordnance and quantity, laser-to-target line, threats and suppression, aviation hazards, weather, additional target info, friendly marks.

**Restrictions** (conditions the aircraft must follow, always read back): final attack heading (single heading or sector), geographic/airspace restrictions (attack parallel to a road, stay one side of a hill, airspace coordination areas), danger close, time on target (out of scope here), altitude limits.

**Readback.** Mandatory readback of Lines 4 and 6 plus all restrictions; Line 8 must be known. In the briefing-only design, readback is dropped as an interactive step. Recommended substitution: the kneeboard shows the lines and the JTAC may end with "Advise when ready for mark" (no response required) or simply proceeds on a timer or on distance-to-IP.

Design notes specific to FSim:

- **Coordinates:** the repo has no lat/long/MGRS concept (grep of `src` found none), so the 300 km map needs a map-local grid reference (for example a 100 km square letter pair plus 6 digits, MGRS-style in look) built from game coordinates. Real-world MGRS would only fit if the map is geo-referenced; decide in architecture. Do not invent a mismatching real coordinate system.
- **Units:** keep feet/NM/metres (US doctrine units) to match the cockpit and the 9-line. Heading is magnetic; the sim can treat true = magnetic or define zero variation.
- **Line 8 with no friendlies:** MVP missions can legitimately say "Line eight, none" for early missions; include at least one mission with an abstract friendly position/zone (no moving friendlies per out-of-scope) so the restriction path (danger close, fratricide check) is exercised.

#### 8.2 Brevity phrasebook (recommended, MEDIUM confidence)

Wording below follows US multi-service brevity and JTAC practice; verify the final script against the multi-service brevity code publication (ATP 3-09.32 / MSBC) during the phase. Items marked (V) need verification.

**Delivery frame (briefing-only):**

- Opening: "[Player callsign], [JTAC callsign], CAS brief follows." Then the 9 lines, one per radio transmission/text line, then "Remarks: ..." then "Restrictions: ...".
- No Type 1/2/3 declaration, no "cleared hot". End with a ready/hold cue such as "Advise when at the IP" (optional).

**Target marks:**

| Situation | JTAC call | Notes |
|-----------|-----------|-------|
| Smoke/WP mark inbound | "Mark on the way." then "Mark on top." (or "Smoke on the ground, [colour]") | Mark visible as smoke column or white phosphorus burst on or near the target. The Line 7 colour must match what appears. |
| Aircraft acknowledges mark | (pilot side) "Contact mark" / "Tally smoke" | Optional; player does not have to speak. |
| Mark is offset from target | "From mark: [direction] [distance in metres]." | E.g., "From mark, north one hundred." Standard correction frame. |
| Laser on | "Laser on, code one-six-eight-eight." plus optional "Ten seconds" warning before turning it on | Laser control words: ten seconds (warning), steady/pulse. Ensure the aircraft can set the code. |
| Aircraft sees spot | (pilot) "Spot" | A JTAC may ask "Say spot" (V). Not required. |
| Laser off | "Laser off." | Triggered after impact or on abort. |
| IR pointer (night, NVG) | "IR pointer on." / "Sparkle" (aircraft acknowledging an IR pointer) (V) | Optional; night missions not in scope. |
| Coordinates only | Line 6 provides the grid; no mark. JTAC says "No mark, coordinates only" (V) | Use for GPS weapons and as fallback. |

**Corrections after impacts:**

- Reference points: "From mark" (last mark), "From hits" or "From last impact" (centroid of the previous attack's impacts), or "From reference [named object]".
- Form: "From hits, [direction] [distance in metres]" or "Add/Drop [metres]" and "Left/Right [metres]" for the attacker's frame. Cardinal plus metres is the common standard. Keep to cardinal plus metres in v1.
- Re-attack: "Re-attack. From hits, west one hundred." Abort: "Abort, abort, abort." (aircraft aborts attack and returns to the IP).

**BDA:**

- Format doctrine: Size, Activity, Location, Time, Remarks (SALTR; LOW-MEDIUM confidence: from study-card sources) or, when brief: effects, damage, time. The requirement "BDA always" implies a spoken report after each attack pass and a final BDA at mission end.
- Phrases: "Good effects." (target engaged with the desired result), "Good hits." (impacts on target, damage not fully assessed), "No effect." / "Negative effects." (V), "Target destroyed." Add counts: "Two tanks destroyed, one truck damaged, one tank remaining."
- Include re-attack guidance computed from the remaining target positions relative to the hits: "One tank remaining, from hits, north one-fifty."
- Timing: a BDA arrives a few seconds after the last impact (3-8 s) and again at mission end; do not talk over the player mid-run.

**Deviation callouts (no clearance, so these are interjections):**

| Deviation | Detect when | JTAC call (recommended) |
|-----------|-------------|--------------------------|
| Wrong target (neutral or non-briefed entity) | Ordnance impact or guided lock or CCIP impact point on an entity not in the target set | "Negative, that is not the target. Target is [Line 5 description], [Line 6 reference]. Check fire." |
| Friendly/danger-close violation | Impact within X m of the friendly zone | "Check fire, check fire! Friendlies [direction/distance]." Mission fail for fratricide. |
| Attack heading violation | Track at release or burst start outside the briefed heading sector (tolerance about 10-15 degrees) | "Off restrictions. Final attack heading is [heading]. Abort, abort, abort." Escalate on repeat. |
| Altitude restriction | Altitude AGL at release or inside target area below the briefed minimum (or above a ceiling) | "You are below the minimum altitude, [N] feet." |
| Egress violation | Heading or path after release violates the egress or enters a no-fly/threat sector | "Negative egress. Egress [direction] to [point]." |
| Wrong ordnance | First release or fire uses ordnance not in the remarks' desired set | "That is not the ordnance requested. I requested [guns/Mavericks]." |

Callout rules: one call per deviation type per attack pass, escalation on repetition (warning, then abort), and abort or check-fire calls preempt all queued traffic. Detect before impact where possible (at release or lock) so the JTAC can interject in time rather than after the fact.

Voice style note: ordinary spoken digits ("two-seven-zero", "niner" for 9 in strict radio style), phonetic letters for grid squares, and a consistent callsign pair; keep the cadence short.

#### Table stakes (JTAC)

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| 9-line data model per mission (all nine lines, remarks, restrictions, target set) | Foundation for card, voice, text, deviation logic | MEDIUM | One structured object per mission, authored in mission data; derive speech and text from it so all three channels agree. |
| Kneeboard card with all lines, remarks and restrictions | Explicit requirement; every CAS sim has one | MEDIUM | Toggle key, readable overlay, fills in as lines are delivered. 2D overlay is enough; no need for a 3D kneeboard mesh. |
| On-screen comms text one line at a time | Explicit requirement | LOW-MEDIUM | Timed with voice; configurable speed. |
| Offline-generated voice clips, one per line | Explicit requirement | MEDIUM | Build-time generation (like `scripts/generate-sounds.cjs`), commit generated audio, add a radio-filter post-process (band-pass, light noise, squelch) for believability. |
| Repeat the brief ("say again") on a key | Voice-only information is easy to miss | LOW | Table stakes UX. |
| Mark delivery matching Line 7 (smoke/WP, laser, coordinates) | Explicit requirement | MEDIUM-HIGH | See marks table; needs particle smoke, WP burst, laser spot entity, and a hook into the TGP/Maverick. |
| Pod and Maverick can lock the laser spot (code match) | Explicit requirement | MEDIUM | Laser spot entity with code; sensor LST mode. |
| Deviation detection and callouts: wrong target, restrictions, wrong ordnance | Explicit requirement | MEDIUM-HIGH | Evaluate at release/lock/burst; needs weapon-impact events and target-set membership. |
| BDA after each pass and at mission end | Explicit requirement | MEDIUM | Computed from target state deltas; includes remaining target locations for re-attack corrections. |
| Radio queue with priority and debounce | Avoid overlapping voices and spam | LOW-MEDIUM | Single JTAC channel; abort/check fire preempt. |
| Map-local grid reference helper (6-digit style) | Required for Line 6, plus a way to find the target | MEDIUM | Also expose on the map and HUD to avoid blind guesswork. |

#### Differentiators (JTAC)

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Brief shown on the map: IP, ingress line, offset side, target area, friendly zone, egress, restriction sectors | Turns the text into a planning picture | MEDIUM | High value-for-effort: makes the briefing usable. |
| Auto-steerpoints for IP and target | Removes keypad drudgery while keeping the plan | LOW-MEDIUM | |
| Corrections computed from real impact points ("from hits, north 100") | Feels like an actual spotter | MEDIUM | Needs impact logging; needs target position vs hits. |
| Restriction compliance scoring and per-attack feedback in debrief | Rewards following the brief | MEDIUM | |
| Modular voice (concatenated numeral/direction clips) enabling procedural briefs | Replayable missions | HIGH | Only if procedural generation is in scope; otherwise pre-render per mission. |
| Smoke colour variety and wind-drifted smoke | Realism | LOW | |
| Time-of-day and weather affecting mark visibility | Realism-first | MEDIUM | Existing time-of-day and weather presets. |

#### Anti-features (JTAC)

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Full clearance procedure (check-in, readback, "in hot", "cleared hot") | Authentic CAS | Explicitly out of scope; adds interaction burden and a gating state machine | Briefing-only with deviation callouts |
| Runtime browser speech (Web Speech API) for JTAC voice | Zero asset cost | Robotic, machine-dependent, nondeterministic | Pre-generated offline clips |
| Player radio menu with free-form comms | Immersion | Large UI and parsing surface | Hotkeys: repeat brief, request BDA/correction |
| Time-on-target and timing deviation callouts | Realism | Explicitly not asked for | None |
| Voice recognition for the player's readbacks | Immersion | Cost and platform risk | None |
| Blocking the attack until the JTAC speaks | "More realistic" | Conflicts with the briefing-only decision | Deviation callouts only |

---

### 9. Multiplayer integration

#### Table stakes

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| A-10 selectable in the lobby and in existing scenarios | PROJECT.md requirement | MEDIUM | Aircraft catalog, loadout, protocol/build compatibility bump so mismatched clients are refused (`PROTOCOL_VERSION`). |
| New weapons (GAU-8, bombs, rockets) replicate (fire events, impacts, damage) | MP parity | MEDIUM-HIGH | Extend `MultiplayerTypes.ts` messages; bump protocol. |
| Ground targets present in MP matches, team-owned and server-tracked | PROJECT.md requirement | HIGH | Follow the existing pattern (host supplies AI state, server range/team-checks hits). Add ground target state (HP, destroyed flag) to snapshots; interpolation not needed (static). |
| Ground defences engage players of the opposing team | Consistency | MEDIUM-HIGH | Server or host decides; keep one authority. |
| Ground kill attribution, scores, kill feed | Existing server scoring; surface in client | MEDIUM | CONCERNS.md: not surfaced in the HUD yet. |
| Respawn into the shared match after death | Prereq for fun MP | MEDIUM | Existing bug. |

#### Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Co-op CAS in MP with a shared JTAC brief per team | Flagship multiplayer experience | HIGH | JTAC brief is per mission in SP; extend later. |
| Human JTAC role | Authentic | HIGH | Out of scope for this milestone. |

#### Anti-features

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Client-authoritative ground-target damage | Easy to implement | Trivial cheating; two sources of truth is already a fragile area | Server range/team validation like AI hits |
| Syncing every tracer round | "Accurate" visuals | Bandwidth; MP message rate limited | Replicate fire start/stop and let clients render tracers |

---

## Feature Dependencies

```
Swept gun-round collision (generic hit-volume provider)
    ├──requires──> Pooled round rendering (rate of fire)
    ├──enables──> Cumulative gun damage / kill feel
    └──enables──> GAU-8 vs ground targets (hit volumes on GroundTarget)

Proximity-fuse closest-approach fix ──enables──> Missile lethality (Pk vs miss) ──enables──> Maverick/SAM damage

Hit/damage events (attacker id, victim id, weapon, impact point)
    ├──enables──> Combat feedback (hit marker, damage MFD, kill feed, splash call)
    ├──enables──> Ground damage, BDA and JTAC deviation detection
    └──enables──> MP replication of ground kills

AI flies same flight model + difficulty parameter set
    └──requires──> AI commit state machine (hysteresis) ──enables──> BFM repertoire gating, tiers

LCOS pipper (exists) ──enhanced by──> funnel, padlock, TD box, range cues

GroundTarget entity (HP, hit volumes, classes)
    ├──requires──> Hit-volume provider (above)
    ├──requires──> Weapon-vs-armour damage matrix
    └──enables──> AAA/SAM entities (shoot back) ──requires──> terrain LOS + RWR/CM hooks

Sensor camera render pass (TGP + Maverick seeker)
    ├──requires──> A-10 loadout/hardpoints + Maverick weapon logic
    └──enables──> Laser spot lock (code match), CCRP designation

Laser spot entity (code) ──enables──> Maverick-E lock, GBU-12, pod LST
Mark delivery (smoke/WP/laser/coordinates) ──requires──> JTAC 9-line data model

JTAC 9-line data model
    ├──enables──> Kneeboard card
    ├──enables──> Comms text (timed one line at a time)
    ├──enables──> Voice clips (build-time generation)
    ├──enables──> Map overlay, auto-steerpoints
    └──requires──> Map-local grid reference

Deviation callouts ──requires──> impact/release events + target-set membership + restriction geometry
BDA ──requires──> target state deltas + impact log

Radio queue ──requires──> voice clip pipeline + comms text system

A-10 aircraft data (flight model, hardpoints, turn-rate table, cockpit) ──enables──> A-10 selectable in SP/MP
Protocol/build bump ──requires──> new aircraft/weapons/ground targets enumerated

Moving convoys/friendly troops ──conflicts──> "static battlefield first" scope
Full clearance procedure ──conflicts──> briefing-only decision
```

### Dependency Notes

- **Track 2's GAU-8 depends on Track 1's swept-hit work.** The two tracks are meant to run in parallel; to keep that true, the hit-volume provider interface (anything with hit volumes, HP and an id) must be defined first or early in Track 1 so ground targets plug in later without rework.
- **The hit/damage event is the shared backbone.** Combat feedback, JTAC deviation, BDA and kill feed all consume the same event. Define it once (attacker, victim, weapon type, impact position, damage).
- **Voice, text and card must derive from one data model.** Avoid authoring three copies of the brief.
- **Sensor camera is the single biggest rendering risk.** Build one reusable render-to-texture utility for both TGP and Maverick views.
- **The A-10 aircraft data is a fragile coordinated change.** Update every per-aircraft table and run `npm run ci` (FA-18E precedent).
- **Protocol bump must land with the first MP-visible A-10/ground change**, not at the end, to avoid desyncs among parallel sessions.

---

## MVP Definition

### Launch With (this milestone, v1)

Track 1, done means a 1v1 guns fight vs AI that is fair and readable:

- [ ] Swept gun collision, proximity-fuse closest approach, believable damage and a solid missile hit that kills
- [ ] AI WVR commit state machine with lead/lag/pure pursuit and gun discipline
- [ ] Difficulty tiers (rookie, regular, veteran, ace) implemented as the knob set above
- [ ] Gunsight visibility fixes, TD box, off-screen arrow, auto-acquire, padlock, launch rejection messages
- [ ] Hit marker, damage indication, kill confirmation, explosion timing fix
- [ ] Death/respawn fix (free flight and MP), gamepad/keyboard control fix (blocks testing)

Track 2, done means the CAS loop works end to end:

- [ ] Flyable A-10 with GAU-8, Maverick (including laser lock), unguided bombs with CCIP, CCRP
- [ ] TGP and Maverick seeker view with laser code
- [ ] GroundTarget entity, tanks, trucks, AAA, SAM, with damage matrix and shoot-back
- [ ] Three authored CAS missions
- [ ] JTAC 9-line: data model, kneeboard, one-line-at-a-time text, offline voice, marks (smoke/WP, laser, coordinates)
- [ ] Deviation callouts (wrong target, restrictions, wrong ordnance), BDA always
- [ ] A-10 in lobby and SP scenarios, ground targets in MP matches, protocol bump

### Add After Validation (v1.x)

- [ ] Funnel/EEGS gunsight and assist levels
- [ ] Hydra rockets, laser-guided bombs, JDAM using coordinates
- [ ] Brief map overlay and auto-steerpoints (if not already in v1; these have high value for low cost, so consider promoting)
- [ ] Subsystem damage (engine, hydraulics) and A-10 resilience beyond an HP multiplier
- [ ] CAS performance scoring and shot-quality debrief
- [ ] Layered air-defence templates and decoy targets

### Future Consideration (v2+)

- [ ] Procedural CAS generator with modular voice
- [ ] Moving convoys and friendly troops (explicitly deferred)
- [ ] Co-op CAS in MP with shared JTAC, human JTAC role
- [ ] Night, NVG and IR-pointer missions
- [ ] Scissors/vertical-fight mastery tier behaviours, G-fatigue

---

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Swept gun collision | HIGH | MEDIUM | P1 |
| Proximity fuse closest approach and Pk | HIGH | MEDIUM | P1 |
| Believable damage/kill | HIGH | MEDIUM | P1 |
| AI WVR commit and pursuit | HIGH | MEDIUM | P1 |
| AI difficulty tiers | HIGH | MEDIUM | P1 |
| Hit/damage/kill feedback | HIGH | MEDIUM | P1 |
| Launch rejection messages | MEDIUM | LOW | P1 |
| Padlock, TD box, off-screen arrow | MEDIUM-HIGH | LOW-MEDIUM | P1 |
| Funnel gunsight | MEDIUM | MEDIUM | P2 |
| A-10 flight model, exterior, cockpit | HIGH | HIGH | P1 |
| GAU-8 | HIGH | MEDIUM | P1 |
| Maverick incl. seeker view | HIGH | MEDIUM-HIGH | P1 |
| CCIP/CCRP | HIGH | MEDIUM | P1 |
| TGP view and laser | HIGH | HIGH | P1 |
| GroundTarget entity and damage matrix | HIGH | MEDIUM | P1 |
| AAA/SAM that shoot back | HIGH | MEDIUM-HIGH | P1 |
| Authored CAS missions (3) | HIGH | MEDIUM | P1 |
| 9-line model, kneeboard, text, voice | HIGH | MEDIUM-HIGH | P1 |
| Marks (smoke/WP, laser, coords) | HIGH | MEDIUM-HIGH | P1 |
| Deviation callouts | HIGH | MEDIUM-HIGH | P1 |
| BDA always | HIGH | MEDIUM | P1 |
| MP: A-10 in lobby, ground targets | MEDIUM-HIGH | HIGH | P1 (scope-mandated) |
| Brief map overlay and auto-steerpoints | MEDIUM-HIGH | MEDIUM | P2 (strong promotion candidate) |
| LGB/JDAM, rockets | MEDIUM | MEDIUM | P2 |
| Subsystem damage | MEDIUM | HIGH | P2 |
| Procedural CAS generator | MEDIUM | HIGH | P3 |
| Co-op CAS in MP | MEDIUM | HIGH | P3 |

**Priority key:**
- P1: Must have for this milestone
- P2: Should have, add when possible
- P3: Nice to have, future consideration

---

## Competitor Feature Analysis

Confidence MEDIUM: from general knowledge of the products plus forum evidence found in web searches; specific tier names and internals not verified.

| Feature | DCS World (A-10C and others) | Falcon BMS / IL-2 style sims | Arcade combat (Ace Combat, War Thunder arcade) | Our Approach |
|---------|------------------------------|------------------------------|------------------------------------------------|--------------|
| AI difficulty | Skill ladder (Average/Good/High/Excellent/Random). Complaints that low tiers still feel strong because AI flight models are simplified and retain energy better | Skill ladders; IL-2 forum feedback: AI under-leads, "knowing vs reacting" | Mostly stat/aggression scaling | Parameter-based tiers acting on pilot decisions, same flight model |
| Gun sights | LCOS/EEGS funnel on fighters, gun cross and CCIP-like on A-10 | Similar | Auto-lead cursor on everything | Existing LCOS plus funnel; no bullet magnetism |
| Padlock | Available | Available | Soft lock plus camera assist | Toggle and hold padlock |
| Hit feedback | Subtle; players ask for more | Varies | Heavy hit markers and numbers | Moderate: marker, damage page, audio; no numbers |
| CAS and JTAC | Built-in JTAC/FAC is limited (laser and smoke tasks); the deep 9-line workflow is mostly community scripts (e.g., auto-lase scripts) | Limited | None | Authored 9-line, three-channel delivery, deviation callouts and BDA: this is the differentiator |
| TGP/Maverick | Full-fidelity avionics, steep learning curve | n/a | Simplified lock-on | CAS-loop-only pages; auto-steerpoints; no keypad data entry |
| Ground defences | Detailed SAM/AAA simulation | Detailed | Light | Few types, believable engagement logic, visible threat cues |

## Sources

- JP 3-09.3 (Close Air Support) and Marine/Army JTAC training material, partial content seen through search results and secondary summaries: 9-line structure, remarks and restrictions, readback requirements (Lines 4 and 6 and restrictions), Type 1/2/3 control, abort, re-attack corrections ("From hits"): HIGH-MEDIUM.
  - https://irp.fas.org/doddir/dod/jp3_09_3.pdf (could not be fetched as text; referenced via search)
  - https://www.slideshare.net/slideshow/introductionand-fundamentalsofjointterminalattackcontrol/10578544 (9-line, game plan, restrictions)
  - https://simtuts.com/guides/understanding-9-line-briefs (example read-outs, units, readback)
  - https://www.alssa.mil/News/Article/2633992/less-is-more (2019 JP 3-09.3 revisions)
- Brevity: partially confirmed; laser control words (ten seconds, steady/pulse), "Shack" and "Splash" were seen only on flashcard-type pages with conflicting definitions: LOW. The FM 3-54.10 / ATP 3-09.32 multi-service brevity references were identified but not retrieved. Verify terms flagged (V) before final scripting.
  - https://archive.org/download/MManuals/Fm3-54-10BrevityMultiserviceBrevityCodes.pdf
- AI difficulty and fairness: DCS and IL-2 forum threads (AI energy retention, reaction delay, G-fatigue, aggression scales). Wish-list evidence, not shipped specs: LOW-MEDIUM.
  - https://forum.dcs.world/topic/209202-how-to-nerf-the-ai
  - https://forum.dcs.world/topic/367825-more-realistic-ai-opponents/
  - https://forum.il2sturmovik.com/topic/27945-impressions-of-post-2008-ai/page/2
- Project context read directly: `.planning/PROJECT.md`, `.planning/codebase/CONCERNS.md`; code inspected: `src/renderer/weapons/GunSight.ts`, `src/renderer/ai/behaviors/`, `src/renderer/data/groundTargets/`, `src/renderer/weapons/`: HIGH.
- A-10 and GAU-8 figures: general public reference figures (training knowledge); verify against published sheets in STACK/phase research: MEDIUM.

---
*Feature research for: combat flight sim (dogfight fixes plus A-10 CAS with JTAC 9-line)*
*Researched: 2026-12-16*
