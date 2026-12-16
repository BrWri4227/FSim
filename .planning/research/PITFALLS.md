# Pitfalls Research

**Domain:** Realism-first combat flight sim (Electron + Three.js 0.165 + TypeScript, fixed 60 Hz tick, LAN multiplayer with server-owned match state). Milestone adds: dogfight hit/damage/AI/aiming/feedback fixes, and an A-10C with GAU-8, bombs/CCIP, static SAM/AAA, JTAC 9-line with offline TTS, and A-10 + ground targets in multiplayer.
**Researched:** 2026-12-16
**Confidence:** MEDIUM-HIGH. Codebase-specific findings (marked CODE) were verified by reading the files in this worktree. Domain findings are from training knowledge of sim/netcode practice. A-10 and GAU-8 numbers were cross-checked with one web search and are flagged where sources disagree. Nothing here was executed: `node_modules` is not installed in this worktree.

**Phase labels used below** (rename to match the roadmap):
P0 Foundations and gate | P1 Hit registration and damage | P2 WVR AI and difficulty | P3 Aiming aids and combat feedback | P4 A-10 airframe, flight model, cockpit | P5 A-10 weapons (GAU-8, bombs/CCIP, Maverick) | P6 Ground battlefield, SAM/AAA | P7 JTAC 9-line and CAS missions | P8 A-10 and ground targets in multiplayer

---

## Critical Pitfalls

### Pitfall 1: Planning fixes from CONCERNS.md as if it were current

**What goes wrong:**
Tasks get written to "fix" bugs that are already fixed, while the real remaining gaps go unplanned. CONCERNS.md quotes the Sep 2026 audit, and the code has moved since. In this worktree:
- `Warhead.ts` already has a swept closest-approach fuse (`checkProximityFuse`), and `MissileSystem` calls it.
- `GunSystem` already tests a swept segment (`prevPos -> positionNED`) and fires `dt / interval` rounds per tick.
- `ExplosionEffect.ts` has a shared per-scene pool stepped once per tick (`stepExplosionPool` in `FlightSession.tick`). The old "3-7x too fast" bug is consistent with N `ExplosionManager` instances each stepping the shared pool, which is exactly what the deprecation note describes.
- `turnPerformance.ts` already contains `fa18e`.

**Why it happens:**
The map was generated from docs and audit text, not from re-running the failing behaviour. Planning docs are also gitignored and local, so nobody diffs them against merged PRs.

**How to avoid:**
Start P1 with a reproduction pass: write the failing test or scripted scenario first, and only then plan the fix. Re-run `npm run ci` once to learn the real red cause (see Pitfall 17). Treat every item in CONCERNS.md "Known Bugs" as "unverified" until a test reproduces it. The real remaining gaps found in code are in Pitfalls 2 and 3.

**Warning signs:**
A plan task whose first step is "implement swept collision". A test that passes before the fix is written.

**Phase to address:** P0/P1 (reproduction harness before any fix).

---

### Pitfall 2: Hit volumes are wrong for the new weapon and target mix (gun vs ground, sphere vs real shapes)

**What goes wrong:**
- CODE: `GunSystem.update(dt, enemies: Aircraft[])` only accepts aircraft. Ground targets (`GroundTarget`) are not hittable by guns at all, so the GAU-8, the A-10's reason to exist, cannot kill a tank until this is changed.
- CODE: the hit test is a single fixed `HIT_RADIUS = 5` m sphere around the target's centre for every airframe. That is too big for a small jet's nose and too small for the A-10's 17.5 m span, and it is wrong for a 3 m tank or a trailer.
- CODE: the segment is tested against the target's position at one instant (post-integration), not in the relative frame. At 600 m/s the target moves ~10 m per tick against a 5 m radius, so the "swept" test is only half swept.
- CODE: `shooterEntityId: 'player'` is hard-coded in `spawnRound`, so AI and AAA rounds are attributed to the player. That corrupts kill credit, friendly fire and multiplayer scoring.
- CODE: the missile ground-target fuse is a point test after integration, gated at 0.6 s arming, not swept. The air proximity fuse sits inside `else if (guidanceTargetPos && guidanceTargetVel)` and `target !== undefined`, so a coasting or unguided round has no fuse.

**Why it happens:**
Each fix was local to the case that was failing (jet vs jet), so the shape and target-type assumptions stayed baked in.

**How to avoid:**
- Introduce one "hittable" abstraction (position, velocity, oriented bounding volume or capsule set, team, entityId, applyHit) that aircraft and ground targets both implement. Guns, missiles, bombs, AAA and SAMs all query it.
- Sweep in the relative frame: subtract target displacement over the tick from the round's segment, then do segment vs OBB/capsule. For small ground targets, use per-spec dimensions from the ground-target catalog.
- Pass `shooterEntityId` into `GunSystem` (constructor or `fire`).
- Add a parametrised test matrix: closure speed 100 to 2000 m/s x lateral offset x tick phase, for round vs jet, round vs tank, missile vs jet, missile vs tank. Assert hit iff the analytical closest approach is inside the volume.

**Warning signs:**
"Hits" that depend on frame order inside `tick`. Tank takes zero damage from a perfectly aimed GAU-8 pass. AI rounds credit the player.

**Phase to address:** P1 (air-air shape and sweep, attribution) then P5/P6 (ground hit volumes).

---

### Pitfall 3: Fixing tunnelling without a deterministic high-closure test harness

**What goes wrong:**
Hit fixes regress silently. Missile and gun systems have a few tests (`Warhead.test.ts`, `NearMiss.test.ts`, `GunSystem.test.ts`, `combatFixes.test.ts`) but they are point cases, and `Math.random()` is called inside the weapon path (`hitZoneFromMissileApproach`, chaff seduction, spawn jitter). Randomised tests flake, so people stop trusting them.

**Why it happens:**
Weapon systems are constructed with real `THREE.Scene`s and tested through `update()` with whatever dt the test picks.

**How to avoid:**
- Inject a seedable RNG (module-level `setRandom()` seam, same style as `setStorageBackend`) and use it in weapons, AI and AAA dispersion. This also makes AI difficulty reproducible.
- Always step in `DT = 1/60` (project test convention) and add one "tunnelling matrix" test (see Pitfall 2).
- Keep the logic as pure functions (`checkProximityFuse` style) so the matrix test does not need a scene.

**Warning signs:**
A test that needs `toBeGreaterThan(0.9)` over many random trials. A fix that "works in the app" but has no test.

**Phase to address:** P0 (RNG seam) then P1 (matrix).

---

### Pitfall 4: Damage tuned by feel, in inconsistent units, with no hits-to-kill table

**What goes wrong:**
CODE: gun hits use a flat `severity = 0.22` for every gun and every round, and missiles use `lethality^2 * 1.15` plus a secondary-fragment loop. Ground targets use a third scale (`lethalRadiusM * 4 * lethality` against `hpMax`). Adding the 30 mm GAU-8 (a PGU-13 HEI round is roughly 1.5 to 2x the mass of a 20 mm projectile's total, and 65 rounds per second) on top of this scale produces either instant kills or a gun that cannot kill anything, and the "winnable and losable" core value breaks.

**Why it happens:**
Tuning knobs are scattered across `GunSystem`, `MissileSystem`, `GroundTarget`, `DamageModel`. There is no single artefact that says "M61 needs about N hits on an F-16 to kill, a missile needs 1".

**How to avoid:**
- Write the target table first: expected hits-to-kill per (weapon, target class, zone) and expected seconds-on-target for a 1v1 guns fight (e.g. a good burst of ~1 s should kill or cripple). Put the numbers in data (`data/weapons`) and assert them in a test ("an F-15C dies to N M61 hits, not N-1").
- Use one severity scale for air targets and a separate, explicit hp scale for ground targets, with armour class (tank vs truck vs SAM) and a weapon-vs-armour multiplier. A-10 realism note: API/HEI against MBT frontal armour is poor, so do not make every tank a one-burst kill (see Pitfall 11).
- Keep "a solid missile hit can kill" as a test: one AIM-9X/AIM-120 inside lethal radius destroys a jet from full health.
- Avoid double counting: the secondary-fragment loop adds severity on top of the primary hit, and the kill threshold must be checked after both.

**Warning signs:**
Retuning severity breaks `DamageModel.test.ts` or `EntityManager.kills.test.ts`. A fix to gun damage changes missile outcomes.

**Phase to address:** P1 (air) and P5/P6 (ground).

---

### Pitfall 5: Per-round network events and trust in client-reported hits at 65 rounds per second

**What goes wrong:**
- CODE: the server allows 150 messages per second per peer (`msgRateLimit` default). A GAU-8 firing at ~65 rounds per second with one `hit` message per round (plus the position stream) will trip the limiter and get hits dropped or the peer penalised.
- CODE: kills are client-authoritative. The server range- and team-checks hits (`AI_HIT_MAX_RANGE_M = 70_500`) but does not simulate movement. Ground targets do not exist on the wire at all (`MultiplayerTypes`, `validation.ts`), so there is no server-side authority over them. Whoever owns the ground-target simulation decides every kill.
- CODE: `validation.ts` has a hard-coded `aircraftIds` set that does not contain `a10`. A client that selects the A-10 will have its join (or `PlayerState`) rejected as malformed, silently ("drops malformed state").

**Why it happens:**
The wire format was designed around one missile or burst event at a time, and the aircraft roster list was duplicated into the validator.

**How to avoid:**
- Aggregate: send hit events per burst or per tick window (`{target, zone, count, firstTick}`), never per round. Apply the `severity` server-side from a table so a client cannot claim "1000 severity".
- Decide ground-target authority explicitly (recommended: the host simulates ground targets and AI, as it already does for AI via `ai-state`; the server validates range/team/rate and broadcasts target destroyed events). Document it as "friends-only trust model" like the existing AI path, not as anti-cheat.
- Derive `aircraftIds` from the catalog (or one shared registry module) so adding `a10` cannot be forgotten.
- Bump `PROTOCOL_VERSION` (currently 2) for every wire change. The build pin (`buildsCompatible`) already rejects different builds, so the version bump matters mainly for dedicated servers that outlive clients.
- Add server tests next to `GameServer.test.ts`: A-10 join, aggregated GAU-8 burst hit, ground-target destroyed event, and a client above the rate limit.

**Warning signs:**
Hits registering in single-player but not in multiplayer. Players "disappearing" on join when picking the A-10. Server logs of rate-limit drops during a gun pass.

**Phase to address:** P8 (design the wire format in P0/P1 so P5 weapons don't hard-code per-round events).

---

### Pitfall 6: Adding the A-10 to `AIRCRAFT_ROSTER` breaks twelve roster-iterating tests, and `PerformanceEnvelope.test.ts` assumes jets

**What goes wrong:**
CODE: 12 test files loop over `AIRCRAFT_ROSTER` (`PerformanceEnvelope`, `TurnRateRegression`, `EngineThrust`, `handling`, `identity`, `presets`, `afterburnerProfiles`, `FCS.landing`, `AircraftAudio`, `DamageVisuals`, `hardpointFit`, `ImpactPresentation`, `pilotText`). For a new id:
- `PUBLISHED_VMAX_HIGH[s.id]!` is `undefined`, so `Math.abs(NaN) < 0.15` fails.
- "sea-level dash is transonic" asserts Mach > 0.95; the A-10 is limited to roughly Mach 0.56 (381 kt class clean at sea level; af.mil lists Mach 0.56 / 420 mph, other references 439 mph). Fails.
- "supercruise only where real" is fine, but "G limiter settles on the placard at 550 kt" cannot apply: 550 kt is far beyond the A-10 never-exceed speed (a single secondary source says 450 kn; verify against the flight manual).
- `sustainedTurnRateRefDegS('a10')` returns undefined, so turn-rate regression throws or skips.
- `afterburnerProfiles` and `presets` assume an afterburner and jet-style stations.
The common mistake is to "make CI green" by special-casing `if (s.id === 'a10') continue` in each test, which removes the guard the project built.

**Why it happens:**
The tests encode "a jet" as the only archetype.

**How to avoid:**
Before adding the A-10, refactor the guard to per-class envelope descriptors in data: published Vmax at altitude, sea-level dash band, speed at which to run the pull-up (a fraction of Vne), afterburner yes/no, sustained-turn band. The A-10 gets its own descriptor with its own bands (so the guard stays meaningful, not skipped). Keep a checklist of every per-aircraft table (see "Looks Done" list) and make one test fail when any table lacks an entry for a roster id (a "roster completeness" test; that is what the FA-18E CI break was).

**Warning signs:**
Any `continue`/`skip` on a roster id in a test. A-10 entering the roster in a commit that touches test files only to exclude it.

**Phase to address:** P0 (descriptor refactor) then P4.

---

### Pitfall 7: Extrapolating the jet flight model to a slow straight-wing, high-bypass attacker

**What goes wrong:**
The flight model (parametric drag/lift builder, Mach thrust lapse, integral G limiter, FCS inside RK4) was tuned for fast jets with afterburners. For the A-10:
- Thrust: two TF34-GE-100 at 9,065 lbf each (about 40.3 kN, af.mil). High-bypass thrust falls with Mach and altitude differently from the low-bypass lapse used for the jets, and there is no afterburner. Using the jet lapse gives wrong climb and wrong sea-level speed.
- Drag: a straight, high-aspect-ratio wing makes induced drag dominant at the slow speeds where the A-10 lives; the parametric builder tuned on swept delta/trapezoid wings will mis-shape lift curve slope, stall (straight wings stall more gradually) and zero-lift drag. Wave drag onset is near Mach 0.6 to 0.7 so any jet transonic bump is irrelevant.
- Mass swings enormously with ordnance and fuel (empty mass is roughly half of max takeoff weight). The G limit and handling must depend on loadout, not be one number; a bomb-laden A-10 does not pull the clean placard.
- Controls: the A-10 is a manual-reversion aircraft with no fly-by-wire. The integral G limiter and FCS laws that make jets safe will make the A-10 feel wrong (too safe) and mask stalls.
- GAU-8 recoil is about 45 kN (reports vary from 40 to 45 kN; roughly one engine's thrust), so a sustained burst visibly decelerates and disturbs the airframe. Ignoring it is a realism miss; applying it carelessly (as a body-axis force at the CG instead of at the muzzle) injects a pitch/yaw moment.
- Everything speed-scaled elsewhere in the sim assumes jets: Autopilot gains, landing aids Vref, GPWS look-ahead, TerrainAvoidance pull-up G, AI takeoff rotation speed, formation speeds, HUD tapes, stall warning.

**Why it happens:**
Data-driven physics hides code assumptions that only appear when data goes outside the training range.

**How to avoid:**
- Source all A-10 numbers from the flight manual or first-party fact sheets, and note any disagreement (published max speed varies by source and configuration).
- Add an A-10 specific envelope: stall speed, Vne, sustained turn at 200-250 kt and low altitude (not 400 kt/10,000 ft as `TurnRateRegression` uses), climb rate, takeoff roll.
- Run the A-10 through the autopilot, GPWS, landing aids, AI takeoff, and terrain avoidance scenarios, not just the envelope test.
- Let the flight model take thrust-lapse "engine class" and "has FBW limiter" as data.
- Apply GAU-8 recoil as a force at the muzzle offset.

**Warning signs:**
A-10 reaches 500 kt in a dive without any warning, or cannot hold 120 kt in a turn. Autopilot oscillates. GPWS never fires at A-10 attack altitudes or fires constantly.

**Phase to address:** P4 (with P0 test refactor).

---

### Pitfall 8: GAU-8 fire rate and per-round allocation (frame spikes, GC, visual effects exhausting)

**What goes wrong:**
CODE: each round allocates a `THREE.Mesh`, calls `scene.add`/`scene.remove`, and `nedToThree` allocates a `Vector3` every tick per round. The GAU-8 runs at 3,900 rpm (65 rounds per second; sources agree on 3,900, and also on the magazine being emptied in about 18 s), so with the existing 5 s round lifetime up to ~325 live meshes, each one an extra draw call, plus ~65 scene graph mutations per second. `O(rounds x enemies)` segment tests per tick grow with AAA and AI.
CODE: the explosion pool has `EXPLOSION_POOL_SIZE = 20`. Gun impacts on ground or armour at 65 per second will evict live explosions and visually nuke the pool; scorch marks also accumulate.
Audio: per-round sound nodes at that rate would flood Web Audio (the existing `AudioManager` stubs `AudioContext` in tests, so a leak will not be caught).
Frame spikes also break the fixed-step loop: the accumulator is capped at 0.1 s per frame, so a slow frame makes the sim run in slow motion (not catch up) and everything feels wrong exactly when the GAU-8 fires.

**Why it happens:**
The M61 (100 rps) was already allocating, and it was only a P2 concern. A tank-buster gun fires for longer and from more shooters.

**How to avoid:**
- Pool rounds in preallocated typed arrays and render them via one `InstancedMesh`/`Points` with log-depth-aware material. Use `Float32Array` ring buffers for position/velocity; no per-round allocation in `update`.
- Show only 1 in N rounds as tracers (the real gun uses sparse tracers in CAS loadouts). The hit test still runs for every round.
- Cap round life by range (5 s at ~1,000 m/s is 5 km, far beyond useful range) and cull rounds that dive below terrain with a cheap check.
- Rate-limit impact visuals (spawn effects at ~10 to 15 per second per shooter and aggregate impact sounds), and use a larger or separate decal/impact pool.
- Use one looped gun-burst audio voice with spin-up and tail, not per-round sounds.
- Reuse scratch vectors instead of `nedToThree` allocations in hot loops.
- Benchmark with a headless test: 60 s of AI and player both firing, assert no per-tick allocation growth and bounded time per tick.

**Warning signs:**
Frame time rising while the trigger is held; GC pauses; memory growth over a long strafing run; explosion visuals blinking out when guns hit.

**Phase to address:** P5 (pool design in P1 if gun code is touched there).

---

### Pitfall 9: Bombs and CCIP that "lie"

**What goes wrong:**
The pipper predicts one impact point and the bomb lands elsewhere. Causes in this stack:
- The HUD solver and `BombSystem` integrate differently (different step size, drag treatment, or Euler vs the shared `stepProjectile`). The gun lead already shares `Ballistics` with the HUD, so reuse that approach and one `releaseBomb()` path for the real bomb.
- Impact is computed against sea level or a flat plane rather than the terrain height at the predicted impact location. CCIP needs an iterative terrain intersection (`getTerrainHeightAtNED`), which is expensive if done per frame per bomb; solve once per frame for the selected stores.
- The bomb inherits aircraft velocity but not release geometry (pylon offset, aircraft pitch and angular rates, ejector velocity), and the mass and drag coefficient are per store (Mk 82 low drag vs high drag or retarded; a CBU differs again).
- Release timing is quantised to 1/60 s (about 2.5 m at 150 m/s: fine) but "ripple" intervals, hold-to-release, and release-on-solution need an explicit state machine rather than ad hoc timers.
- Ground proximity detonation tests a point after integration, so a fast bomb (about 250 m/s is 4 m per tick) passes through a low target: use a swept test against the same hittable volume (Pitfall 2).
- Blast effect uses `lethalRadiusM` as damage radius for every target class with no armour/hardness distinction; one Mk 82 should hurt a truck, SAM and tank differently.
- Fuse arming, impact vs airburst, and dud/safe-release altitude are ignored, which makes low-level releases (the A-10's job) either too safe or arbitrary.

**How to avoid:**
Make the CCIP solver call the same function the bomb system integrates (a pure `predictImpact(state, store, terrain)`), test that "pickle at the pipper lands within X m" for dive angle x speed x store x terrain slope, include wind if the sim has it, and add a self-consistency test for `BombSystem`. Make blast damage a function of (store, target hardness class, distance).

**Warning signs:**
Impact error that grows with dive angle or with release G; bombs that explode in the air above hills; "CCIP is accurate only in level flight".

**Phase to address:** P5.

---

### Pitfall 10: Axis and frame bugs (NED vs Three.js, +z = south, handedness) in every new spatial feature

**What goes wrong:**
The sim is NED; Three.js is Y-up with north on -Z. `nedToThree` maps `[n,e,d]` to `(e, -d, -n)`, so Three's +Z points south. Every new feature that builds geometry by hand can silently mirror:
- A-10 model: the GAU-8 muzzle is offset from the centreline (port side), and the "cannon-muzzle" anchor conversion in `GunSystem` is a hand-written inverse (`[local.x, local.z, -local.y]`). A wrong sign puts rounds on the wrong side.
- Ground target heading to quaternion, SAM launch rail orientation, AAA barrel and tracer direction, bomb release offsets, smoke/WP marker position, pylon offsets.
- JTAC: cardinal directions are the worst case. "Friendlies 300 m south of the target" or "heading 090 from the IP" computed from Three coordinates are reversed: line 2 (heading IP to target), line 8 (friendly direction and distance from target), line 9 (egress) all depend on a single convention. Reversed bearing, or target-to-IP instead of IP-to-target, is the classic 9-line authoring error.
- Quaternion conversions: use `nedQuatToThree`, never re-derive by hand.
- Magnetic vs true heading: the 9-line uses magnetic headings; pick one and state it in the card and the voice.

**How to avoid:**
All world-space logic (JTAC, SAM/AAA geometry, CCIP, hit tests) stays in NED in pure functions with unit tests using non-symmetric fixtures (north-east offsets with distinct signs), and only the render layer calls `nedToThree`. Add a "compass test" for JTAC: target 1 km east of IP gives heading 090 and friendlies south of target means larger N coordinate than the target... whichever the convention is, assert it by number. Review any new hand-written axis swap in code review as a red flag.

**Warning signs:**
Mirror-image model, left/right swapped hit zones, JTAC text that disagrees with the map, smoke that appears across the map from the target.

**Phase to address:** All phases (conventions in P0; JTAC tests in P7).

---

### Pitfall 11: SAM and AAA that are unfair, unrealistic, or free of line-of-sight

**What goes wrong:**
CODE: SAM engagement is by 3D distance only (`samDetectionRangeM` / `samEngagementRangeM`, defaults 50 km and 40 km), with no line of sight, radar horizon, minimum or maximum altitude, clutter or minimum range check. Missiles are launched with the player id hard-coded as the target. For an A-10 flying at 30 to 100 m AGL behind ridgelines, a long-range SAM with no LOS would shoot it through mountains. Reality: terrain masking is the A-10's main defence against radar SAMs and the main reason a CAS mission has a sensible low-level profile.
- AAA is a different weapon class from SAMs: ballistic rounds with predicted lead, dispersion and sometimes airburst, and it is the dominant low-altitude threat. The common failures: hitscan AAA (feels unfair and un-dodgeable); perfect-aim AAA at 4 km; no warning (RWR does not detect AAA; the player must see tracers or hear fire); AAA that fires from tick zero when the scenario spawns.
- Every site running its own acquisition and prediction each tick, and creating a `MissileSystem` or `ExplosionManager` per site, adds up (note the existing `samMissiles` shared system; keep that pattern).
- A-10 survivability (redundant hydraulics, titanium armour around the cockpit and engines, self-sealing tanks) is a damage-model feature, not a larger HP number: ignoring it makes AAA kill the A-10 in one burst or never.
- Another existing assumption: avionics all assume a jet with radar (RWR yes, air-to-air radar no for the A-10). Add per-aircraft capability flags (radar, RWR, pod, CMWS) rather than checking `spec.id`.

**How to avoid:**
Implement a threat envelope per site type (min/max range, min/max altitude, LOS via terrain raycast over `getTerrainHeightAtNED` sampled at 50 to 100 m steps, cached per site-target pair at about 4 to 10 Hz). AAA uses real ballistics (same `stepProjectile`), a predicted-lead solver with seeded dispersion that scales with range, burst-fire discipline, and a difficulty-independent reaction time. Reuse `SPAWN_FIRE_DELAY_SEC`. Stagger site updates across ticks. Provide the player warnings that are physical (tracers, audio, RWR for radar SAMs, "launch" MWS) rather than UI crutches. Test: SAM behind a ridge does not fire; AAA at max range has hit probability below X and near zero beyond its envelope.

**Warning signs:**
Deaths with no visible shooter; SAM kills through terrain; AAA that cannot be survived at constant altitude; frame time scaling with number of sites.

**Phase to address:** P6.

---

### Pitfall 12: JTAC audio pipeline that doesn't ship, doesn't match the text, or doesn't pause

**What goes wrong:**
- Voice, kneeboard and comms text are authored separately and diverge ("voice says 3 nm, card says 4"). The same 9-line data object must generate all three outputs. Clips are keyed by phrase tokens derived from the data, never hand-typed text.
- Combinatorial clip explosion: coordinates, headings, distances and elevations cannot be pre-rendered as whole sentences. A token library (digits, NATO alphabet, compass points, fixed phrases) stitched with consistent pacing is feasible but sounds choppy if gaps are not tuned; whole-sentence clips are natural but only work for fixed text. Decide per line (fixed phrases whole; numerics via digit tokens) and render the audio from the same data in the build step.
- Build step licensing and reproducibility: `scripts/generate-sounds.cjs` is procedural synthesis in plain Node. A TTS engine adds a native or model dependency. Check that the voice and engine licence permits redistribution in a shipped game (OS-provided voices frequently do not), and commit the generated clips (TTS output varies across engine versions) rather than regenerating on CI.
- Packaging: clips must be inside the Electron bundle path that the sandboxed renderer can fetch (asar and `file://` paths differ between `npm run dev` and the packaged `dist:win` build). Test the packaged build, not only dev.
- Playback correctness: Web Audio autoplay rules (needs a user gesture; the sim has one by then), `AudioManager` ducking over a 65 rps gun, and pausing: JTAC audio and "one line at a time" text pacing must stop with `paused` and follow clip duration (read from a manifest) rather than a fixed timer. Time warp (`desk.rate`) must not speed up speech.
- Radio realism: the 9-line is read in a fixed order with readback expectations; JTAC is briefing-only here so do not add a readback requirement, but still keep the standard line numbering and phrasing (1 IP/BP, 2 heading IP to target, 3 distance IP to target in nm, 4 target elevation in feet MSL, 5 target description, 6 target location, 7 type of mark and terminal control, 8 friendlies location, 9 egress; remarks and restrictions follow).

**How to avoid:**
Single source of truth data model -> three renderers; clip manifest with durations; a build script that fails if a referenced clip is missing; a smoke test that loads every manifest entry; verify the packaged build plays voice.

**Warning signs:**
Mission authors edit text in two places; missing clip at runtime logged as silent; JTAC keeps talking while paused.

**Phase to address:** P7 (pipeline decisions at the start of P7; manifest format in P0 if possible).

---

### Pitfall 13: JTAC deviation callouts that misfire or spam

**What goes wrong:**
"Wrong target", "ignored restrictions" and "wrong ordnance" callouts are produced from the physics layer (hits, releases) every tick: one burst of 60 rounds becomes 60 callouts; a hit that kills a decoy also triggers BDA twice; a run-in that crosses the restricted heading by one degree fires immediately; the callout fires when the player was already past the point of decision. False positives destroy trust faster than missing callouts do.
Other traps: no target-role tagging (assigned vs other target vs friendly), no ordnance-suitability table, kill attribution when several shooters are involved, BDA reported before the destroyed event is final (target at 5% hp vs destroyed), and callouts that fire in multiplayer on every client.

**How to avoid:**
Model JTAC as a small state machine fed by coarse events (`targetHit`, `targetDestroyed`, `weaponReleased`, `attackRunStarted`) with per-category cooldown and dedupe keys. Tag every `GroundTarget` with a mission role. Define restrictions as explicit geometric predicates (final attack heading window, minimum altitude, danger-close arc) with hysteresis. Test each callout exactly once for a scripted sequence (e.g. "burst of 60 rounds on the wrong tank produces one wrong-target call"). In multiplayer, only the local player's actions trigger their own JTAC lines.

**Warning signs:**
Repeated callouts during a strafe; callouts after kill; the JTAC contradicting the player's own HUD.

**Phase to address:** P7.

---

### Pitfall 14: WVR AI that wanders, thrashes, or "extends forever"

**What goes wrong:**
CODE: `wvrEngage` is a threshold-switching proportional controller. Observations:
- It ignores `_dt`, has no memory, and switches behaviour on instantaneous thresholds (closing > `EXTEND_CLOSURE_MS` and range < 1800 forces a 25 degree pitch-up; `iasDelta` bands switch to a throttle-cut climb). Near a threshold the aircraft flips between pure pursuit and extend each tick (chattering), which looks like "wandering".
- Pure pursuit with `pitch = el/16`, `roll = az/16` saturates in a tail chase and produces overshoot. There is no pursuit-curve selection (lag/lead/pure) from range and closure, no turn-circle or energy awareness, and no commitment to a turning fight, so an equal-turn-rate tail chase is endless.
- The gun lead uses constant-velocity prediction with no gravity or drag, while the actual round and the player's lead cue use the shared `Ballistics` solver. AI bullets pass behind and below where the AI thought they went, which reads as "AI can't shoot".
- Controller gains (`/16`, clamps) are calibrated for jets. AI flying the A-10, now selectable in air-to-air scenarios, will mis-handle everything.
- Overlay behaviours (TerrainAvoidance, EvadeMissile) take over mid-turn and release back with no hysteresis.

**How to avoid:**
Add commitment states with minimum dwell times (engage / turn fight / extend / re-engage) and exit conditions in terms of energy and angle-off, not single thresholds. Compute the gun solution with the shared ballistic solver. Express controller gains per aircraft as a function of its envelope (available G, roll rate) rather than constants. Test behaviours in closed loop, as `PerformanceEnvelope` does for the airframe: AI vs a scripted target in a 1v1 for N seconds, assert it achieves a gun solution within time T on a turning target and does not exceed M direction reversals per minute (chatter metric). Seed the RNG.

**Warning signs:**
More than a few control sign flips per second; AI flying straight and level for 20+ s while inside 2 km; the AI always "extends" after the first merge.

**Phase to address:** P2.

---

### Pitfall 15: Difficulty tiers that change physics instead of skill

**What goes wrong:**
The shortcut is to scale thrust, G limit, or hit radius per tier ("ace" gets 9.5 G). This violates the stated requirement, makes the envelope test meaningless for AI, and diverges between host and client in multiplayer (AI state comes from the host).

**How to avoid:**
Tiers parameterise perception and decisions only: reaction delay, aim error (angular noise on the lead cue, seeded), maximum fraction of available G used, gun trigger discipline (range, angle, burst length), missile employment and defensive reaction, merge tactics, energy management. Keep the flight model path identical for all tiers and assert it in a test (AI controls feed the same `applyFCSLimits`). Store tier in the mission/scenario and in AI-spawn messages (a multiplayer addition) so host and spectators agree. Playtest tiers by measuring win rate in AI-vs-AI headless runs.

**Warning signs:**
A tier field read inside `FlightModel`, `FCS` or `Aircraft` code.

**Phase to address:** P2.

---

### Pitfall 16: Aiming aids that trivialise the fight or contradict the sim's own ballistics

**What goes wrong:**
A lead cue or "gun funnel" computed with a simpler model than the real rounds is wrong at range and at G, so the aid misleads. An aid that is too strong (auto-aim, large forgiving hit volumes) violates "fair and readable". Padlock/lock-on cameras that rotate the Three camera must respect log-depth and the NED/Three conversion; a padlock that flips as the target crosses the +/-Z seam is a standard mistake.
A-10 specifics: no air-to-air radar to range the target for the gun, so the aid must degrade (manual range stadia or fixed reticle) rather than assume radar range.

**How to avoid:**
Keep one ballistics solver (`physics/Ballistics`) for the round, the HUD lead and the AI. Filter target acceleration conservatively. Show aids as information, not auto-fire. Tier- and difficulty-dependent assistance is a setting. Test that firing at the cue at 600 m with a steady target hits (and at 1.5 km with 3 G target acceleration does not unrealistically hit).

**Warning signs:**
A cue visibly offset from tracer paths; hits at ranges where the real gun cannot.

**Phase to address:** P3.

---

### Pitfall 17: The red CI gate and the "write tests but do not run them" workflow collide

**What goes wrong:**
PROJECT.md says `npm run ci` and `npm run build` must be green when a phase lands, but the planning config says phases write tests without running them and no verifier. Tests written blind and never run are the most common reason a gate stays red: a typo in a test or a type error in a new file is found only at release time, and by then two parallel tracks have both contributed failures that interleave. The current red state is also unexplained (the FA-18E row exists in `turnPerformance.ts`; the cause may have changed). This worktree has no `node_modules`, so nothing can be run here until `npm ci`.

**How to avoid:**
Get to a green baseline in P0 (run `npm ci`, run `npm run ci`, fix what is red, record the result). After that, run `npm run typecheck` and the touched test files at the end of each plan, and the full `npm run ci` once at phase end. This is a small cost relative to a red gate and it is the only way the stated release-gate constraint holds. If the project insists on not running tests, at least keep `tsc --noEmit` per plan.

**Warning signs:**
New test files never executed; CI failures that predate a phase's first commit.

**Phase to address:** P0 (baseline), every phase end.

---

### Pitfall 18: Two parallel tracks and multiple sessions colliding in the same hot files

**What goes wrong:**
`FlightSession.ts` (about 2,100 lines, an order-dependent `tick()`), `EntityManager.ts`, `GameServer.ts`, `MultiplayerTypes.ts`, `validation.ts`, `catalog.ts` and `AudioManager.ts` are touched by both tracks and by unrelated sessions. Symptoms: merge conflicts, two sessions bumping `PROTOCOL_VERSION` to the same number, lists duplicated in several places (the `aircraftIds` set), both tracks adding a system to `tick()` in an order that matters (explosion pool stepping, `player.update` before `entityManager.update`, hit callbacks), and the fix for one track reverting the other.

**How to avoid:**
- Put new systems in new files with a single registration line in `FlightSession` (CAS battlefield manager, JTAC director, AAA system). Resist refactoring `FlightSession` while both tracks are active; if an extraction is wanted, do it as an early serial phase before Track 2 hooks in.
- Replace duplicated lists with registry lookups first (P0).
- Assign ownership of the wire protocol: one session owns `MultiplayerTypes.ts` edits per phase.
- Keep the tick order documented in a comment block and covered by one test that asserts the order of system updates for a scripted frame.
- Because `.planning/` is gitignored, keep roadmap decisions (e.g. "protocol version = 3 is reserved by P8") in the code-adjacent docs that all worktrees see.

**Warning signs:**
Branch diffs touching `FlightSession` in both tracks; a PR that only changes constants in a shared table.

**Phase to address:** P0 (decoupling) and every phase's branching plan.

---

## Moderate Pitfalls

### Pitfall 19: Explosion speed fixed by a constant instead of a cause

**What goes wrong:**
The old bug (effects at 3 to 7 times speed) came from the shared pool being stepped by every system. A new system (AAA, bombs, SAM, JTAC smoke) that constructs `ExplosionManager` and calls its deprecated `update()` re-introduces it, scaled by the number of systems. Multiplying lifetimes by a constant "fixes" it until you add one more shooter. Also check effect timing under pause and `desk.rate` time warp.
**Prevention:** Only `FlightSession.tick` steps the pool; add a test that counts calls per tick (or remove `update()` and the `ExplosionManager` class's step ability). Verify audio timing separately: `AudioManager.ts` may have its own rate problem (the old bug could have been two bugs).
**Phase:** P3.

### Pitfall 20: Custom shaders for smoke, laser and tracers silently clipped by the log depth buffer

**What goes wrong:**
`SceneManager` uses `logarithmicDepthBuffer: true`. A custom `THREE.ShaderMaterial` (JTAC smoke column, laser spot, WP burst, tracer streaks, muzzle blast) renders nothing unless it includes the `logdepthbuf_*` chunks; there is no error. Transparent additive effects also sort after opaque objects regardless of `renderOrder`, so `depthTest: false` makes them paint over the cockpit.
**Prevention:** Copy the working pattern from `ParticleField.ts`; prefer built-in materials (`PointsMaterial`, `SpriteMaterial`) for effects; add a checklist item "visible in-app, not just constructed". When screenshotting, the browser pane must be visible or captures time out; close preview tabs after checks (the game audio keeps playing otherwise).
**Phase:** P3, P5, P6, P7.

### Pitfall 21: Test/verification gaps in the weapon and AI paths

**What goes wrong:**
Most of `src/renderer` has no co-located tests (CONCERNS: renderer simulation systems, multiplayer death/respawn flow). New features added without a behavioural test (the repo style is "regression test named after the bug") regress under the next session.
**Prevention:** Follow TESTING.md conventions: real objects, `DT = 1/60`, `setup()` factory, names stating behaviour and reason. Add the matrix tests of Pitfalls 2, 3, 9, 11, 13, 14 and a server test per new wire message.
**Phase:** every phase.

### Pitfall 22: Kneeboard card and comms text via `innerHTML`

**What goes wrong:**
The UI uses `innerHTML` with inline styles. 9-line data (descriptions, callsigns, coordinates) is mission data; with `innerHTML` a stray `<` breaks layout, and a user-authored mission becomes an injection path in the renderer.
**Prevention:** Build the card with `textContent`/element builders; keep the 9-line formatter a pure function with tests.
**Phase:** P7.

### Pitfall 23: Persisted and mission data not validated

**What goes wrong:**
New settings (difficulty tier, aiming-aid toggles) and logbook entries for the A-10 flow through `Storage.ts` as cast JSON. A stale save with an unknown aircraft id or tier crashes `AIRCRAFT_ROSTER.find(...)!` call sites.
**Prevention:** Validate shape on load (default to a known tier/aircraft); never use `!` on catalog lookups in production code.
**Phase:** P2, P4.

### Pitfall 24: Loadout/hardpoint tables for a heavy-ordnance aircraft

**What goes wrong:**
The A-10 has 11 stations and carries mixed stores (bombs, Mavericks, rocket pods, AIM-9, ECM and targeting pods, tanks). Presets, `hardpointFit.test.ts`, weight-and-balance, drag and the loadout UI assume the jets' 7 to 9 stations. Heavy stores change drag (the parametric builder needs per-store increments), mass and G limit; stations jettison; wing flexure and the pylons' visual offset (hand-rolled axes, Pitfall 10).
**Prevention:** Data-driven station/store tables, per-store drag and mass, and a test that every preset is within weight and G limits.
**Phase:** P4/P5.

### Pitfall 25: Laser/IR marking and Maverick lock on a "spot" entity

**What goes wrong:**
JTAC laser/IR spots are modelled as a special case in each sensor (pod and Maverick) instead of as an entity with position and emission state. The Maverick variant matters: only laser-capable versions track a spot, while imaging IR versions need contrast, so a blanket "Maverick locks laser" is wrong. Spot range, line of sight and turn-off timing are skipped.
**Prevention:** Model the mark as a world entity (`position`, `kind: SMOKE | WP | LASER | IR | COORD`, `active`), expose it to the seeker interface, and parametrise per-missile seeker type in data. Coordinates marking needs no entity but must reach the pod "point-to" function.
**Phase:** P6/P7.

---

## Minor Pitfalls

### Pitfall 26: Gamepad disabling keyboard flight control and launch rejections with no feedback
Fix the input merge rule (merge, do not switch) and surface a reason string for every refused launch (no lock, wrong aspect, no target, empty rail). Add the reason string to the weapons API so JTAC and HUD share it. **Phase:** P3.

### Pitfall 27: Hit-marker, kill-feed and damage-cue spam at high fire rates
Throttle hit markers and hit sounds (about 10 per second), aggregate damage cues per second, and make the damage indicator reflect zones rather than a counter. **Phase:** P3.

### Pitfall 28: Ground-target spawn artifacts
A SAM or AAA site that fires on tick zero (the `SPAWN_FIRE_DELAY_SEC` fix exists for SAMs; AAA, tanks with turrets and any new site type must reuse it) and units spawned at the player's altitude (the constructor clamps to terrain; keep that). **Phase:** P6.

### Pitfall 29: Death in free flight and multiplayer death flows
Existing P0 bugs (frozen state, player dropped from the shared flight). A-10 survivability and AAA make deaths more frequent, so these paths get exercised constantly. **Phase:** P0/P8.

### Pitfall 30: Time warp and pause assumptions
`desk.rate` multiplies the accumulator, and `paused` freezes only some systems. New timers (JTAC speech, AAA cooldown, smoke lifetime) must run on sim time, not wall time. **Phase:** P3, P6, P7.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| `if (id === 'a10') skip` in roster tests | CI green fast | The A-10 envelope is never guarded; copies spread | Never (use per-class descriptors) |
| Per-round `THREE.Mesh` for GAU-8 | Reuses current code | Frame spikes at 65 rps, GC, draw calls | Only for a throwaway prototype; not on main |
| Hit radius constant for all targets | One line | Tanks unhittable, A-10 too fragile or too tanky | Never for ground targets |
| Per-round network hit events | Simple handler | Rate-limit drops and desync at 65 rps | Never; aggregate per tick or burst |
| Hand-typed JTAC voice and text separately | Fast first mission | Divergence; re-recording on every edit | Never |
| Fixed explosion lifetime multiplier | Looks right today | Breaks when system count changes | Never (fix the stepping) |
| Tiers as multipliers on thrust or G | Easy tiers | Violates "skill, not physics"; host/client skew | Never |
| Putting A-10 AAA/SAM logic directly in `EntityManager`/`FlightSession` | No new wiring | More blast radius, conflicts across parallel tracks | Only a one-line hook; logic goes in a new file |
| Skipping seeded RNG | No refactor | Flaky weapon and AI tests | Never past P0 |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| TTS engine (build time) | Using an OS voice that cannot be redistributed; regenerating on CI | Pick a redistributable voice, commit clips, document engine and version |
| Electron packaging | Clips load in dev, fail from asar/`file://` in `dist:win` | Test the packaged build; keep clips in the static assets path the renderer already uses for sounds |
| Web Audio | One node per round, per hit | One looped voice for the gun; pooled one-shots; decode clips once |
| WebSocket server | Per-round messages; trust of client severity | Aggregate; server-side severity table; range/team checks; bump `PROTOCOL_VERSION` |
| `validation.ts` / catalog | Separate hard-coded ids | Generate from the catalog; add a completeness test |
| Three.js log depth buffer | Custom `ShaderMaterial` without `logdepthbuf` chunks | Include the chunks; copy `ParticleField.ts` |
| Terrain height queries | Calling per round per tick per site | Cache LOS by (site, target) at 4 to 10 Hz; sample once per bomb solution |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Round mesh per GAU-8 round | FPS drop while firing, GC spikes | Instanced pool, ring buffers, sparse tracers | About 100+ live rounds (1.5 s of GAU-8 fire) |
| `O(rounds x targets)` hit tests | Tick time grows in CAS scenes | Broad-phase by distance bucket; skip rounds beyond 3 km | About 20 targets x 300 rounds |
| Explosion pool of 20 under gun impacts | Missile blasts vanish | Throttle impact visuals, separate small-impact pool | A single sustained burst on ground |
| LOS raycasts per SAM/AAA per tick | CPU spike with many sites | Stagger, cache, range-gate | About 10 sites |
| AI + player + AAA all with own `GunSystem` + materials | Memory, shader programs | Share geometry and materials (already partly) | Many shooters |
| Fixed-step catch-up (0.1 s cap, up to 6 ticks) | Slow-motion sim after a hitch | Keep per-tick cost bounded; budget test | Any frame over ~16 ms with heavy fire |
| Per-tick `nedToThree` allocations | GC churn | Reuse scratch vectors | Many projectiles |

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Client-reported ground-target kills | A modified client wins CAS missions | Single authority (host or server) for ground targets; server range, rate and role checks; accept as friends-only like AI hits |
| Unbounded hit count per message | Large severity or hit counts cheat | Server clamps per-burst count to fire rate x elapsed time and applies severity from tables |
| Unvalidated aircraft id or loadout from client | Crash or invalid state (A-10 stations) | Validate against the catalog registry in `validation.ts` |
| JTAC text from mission data in `innerHTML` | Renderer injection from a shared mission file | `textContent`; mission schema validation |
| Auto-update unsigned (existing) | Malicious update | Out of scope here, do not worsen: new asset files are inside the same package |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| Deviation callouts on every shot | Player mutes JTAC | Debounce and dedupe; one callout per event class per window |
| JTAC voice and text out of sync | Distrust of the briefing | Text line advances on clip end |
| No cue that the player is being shot by AAA | "Unfair" deaths | Visible tracers, audio direction, damage cue, MWS-style call |
| Hit markers that fire for AAA rounds as for the player's | Confusing feedback | Distinguish `HIT_DEALT` and `HIT_TAKEN`; throttle |
| A-10 handled with jet HUD scales | Unreadable airspeed and slow-speed cues | Per-aircraft tape ranges and stall/approach cues |
| Easy AI that still dogfights perfectly | Tier feels fake | Tiers via reaction time and aim noise; show tier on the briefing |
| Launch rejected silently | Looks like a bug | Reason text for every refusal |

## "Looks Done But Isn't" Checklist

- [ ] **A-10 in roster:** Often missing entries in `turnPerformance`, `afterburnerProfiles`, `identity`, `hardpoints`, `presets`, aircraft audio, cockpit, `validation.ts` `aircraftIds`, `DamageVisuals`, `pilotText` and `controlsReference` -- verify a completeness test fails when any table lacks the id.
- [ ] **GAU-8 hits:** Often hits aircraft only -- verify a burst kills a tank in a test, and that AI/AAA rounds carry their own `shooterEntityId`.
- [ ] **Swept hit detection:** Often swept for the round but not the target -- verify the test matrix at 2000 m/s closure, any tick phase.
- [ ] **Single missile hit kills:** Verify through the full path (fuse -> lethality -> severity -> `DamageModel` -> destroyed event -> kill feed), not just the fuse function.
- [ ] **CCIP:** Often accurate in level flight only -- verify dive angle x speed x terrain slope sweep.
- [ ] **SAM/AAA:** Often fire through terrain -- verify a site behind a ridge stays silent and one with LOS fires.
- [ ] **JTAC voice:** Works in dev, silent in packaged build -- verify `dist:win` output.
- [ ] **JTAC text vs voice vs kneeboard:** verify generated from one data object; test every clip key exists.
- [ ] **JTAC compass:** Verify heading, distance and friendly direction against a non-symmetric fixture.
- [ ] **Multiplayer A-10:** Joins, spawns, damages, is seen by others at the right scale; server still accepts a protocol 3 client and refuses protocol 2.
- [ ] **Ground targets in multiplayer:** Same targets in the same places on every client; destroyed state survives a late join and a reconnect.
- [ ] **Difficulty tiers:** Same flight-model path; seeded runs reproducible.
- [ ] **Explosion speed:** Verify at 30, 60, 144 fps and at `desk.rate` 1 and 4, and that only one `stepExplosionPool` call per tick exists.
- [ ] **`npm run ci` and `npm run build` green:** Run, do not assume (the worktree has no `node_modules`).

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Roster tests bypassed for the A-10 | MEDIUM | Reintroduce descriptors; delete skips; add completeness test |
| Hit model wrong for ground | MEDIUM | Add the hittable interface; migrate guns first, then bombs and missiles |
| Wire format needs per-burst events after shipping per-round | HIGH | Bump protocol, rewrite handler and client emitters; plan for it now |
| JTAC clips mismatch data | MEDIUM | Regenerate from the single data source; add manifest check |
| Per-round meshes shipped | MEDIUM | Swap rendering behind the existing `rounds` array; keep physics untouched |
| Flight-model data wrong (A-10 too fast or slow) | LOW to MEDIUM | Retune from the published table; tighten the descriptor band |
| Parallel-track conflicts | MEDIUM | Extract the contested system into its own file, re-apply both tracks' hunks |
| AI tier changes physics | MEDIUM | Remove tier reads from physics; move to the decision layer |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| 1 Stale CONCERNS | P0/P1 | Each fix has a pre-fix failing test |
| 2 Hit volumes, ground, attribution | P1, P5, P6 | Matrix test; tank dies to GAU-8 in a test |
| 3 Harness and RNG determinism | P0 | Seeded RNG seam; matrix test runs deterministically |
| 4 Damage tuning | P1, P5, P6 | Hits-to-kill table test per weapon |
| 5 Network at 65 rps and trust | P8 (design in P1/P5) | Server tests: aggregated hit, rate-limit, A-10 join |
| 6 Roster tests assume jets | P0, P4 | Roster completeness and per-class envelope test pass with A-10 |
| 7 Flight model extrapolation | P4 | A-10 envelope, autopilot, GPWS, landing, AI takeoff scenarios |
| 8 GAU-8 allocation and effects | P5 | Allocation/tick-budget test; visual pool test |
| 9 Bombs and CCIP | P5 | Pickle-at-pipper sweep test |
| 10 Axis and frame bugs | All; P7 compass | Non-symmetric NED fixtures; visual check of muzzle side |
| 11 SAM/AAA LOS and fairness | P6 | Ridge-masked site test; AAA probability bands |
| 12 JTAC audio pipeline | P7 | Manifest completeness; packaged-build playback |
| 13 JTAC callout misfires | P7 | One callout per event class in scripted runs |
| 14 WVR AI | P2 | Closed-loop 1v1 metrics; chatter bound |
| 15 Tiers change physics | P2 | Test that tier is not read by physics; seeded AI-vs-AI |
| 16 Aiming aids | P3 | Cue-vs-round agreement test |
| 17 Red gate vs no-run workflow | P0 and each phase end | `npm run ci` output recorded per phase |
| 18 Parallel-track conflicts | P0 | Registries, new files, tick-order test |
| 19 Explosion speed | P3 | One step per tick; fps and rate checks |
| 20 Log depth shaders | P3, P5, P6, P7 | Visual in-app check |
| 21 Test gaps | All | New code paths have behaviour tests |
| 22 `innerHTML` JTAC card | P7 | `textContent` builders |
| 23 Unvalidated persisted data | P2, P4 | Unknown ids/tiers fall back |
| 24 Hardpoints and stores | P4/P5 | Preset within weight and G limits |
| 25 Laser/IR spot | P6/P7 | Seeker acquires spot only for compatible missile types |

## Sources

- Codebase read in this worktree (CODE): `src/renderer/weapons/GunSystem.ts`, `Warhead.ts`, `MissileSystem.ts`, `GunRound.ts`; `src/renderer/scene/ExplosionEffect.ts`; `src/renderer/FlightSession.ts` (fixed step, explosion pool step); `src/renderer/entities/EntityManager.ts` (SAM loop), `GroundTarget.ts`; `src/renderer/ai/behaviors/WVREngage.ts`; `src/renderer/physics/PerformanceEnvelope.test.ts`, `TurnRateRegression.test.ts`; `src/renderer/data/aircraft/turnPerformance.ts`; `src/server/GameServer.ts`; `src/shared/network/MultiplayerTypes.ts`, `validation.ts`; `.planning/PROJECT.md`, `.planning/codebase/CONCERNS.md`, `TESTING.md`. Confidence HIGH for what the code does; behaviour not executed.
- Project memory notes on the log depth buffer and visible-pane screenshot constraints (FSim render gotchas).
- [GAU-8 Avenger, Wikipedia](https://en.wikipedia.org/wiki/GAU-8_Avenger) and secondary sources found by search: rate of fire 3,900 rpm (sources agree), API muzzle velocity about 1,010 to 1,036 m/s, recoil 9,000 to 10,000 lbf (sources disagree), spin-up described variously. MEDIUM confidence; take final values from a primary reference.
- [A-10C fact sheet, af.mil](https://www.af.mil/About-Us/Fact-Sheets/Display/Article/104490/a-10c-thunderbolt-ii/): two TF34-GE-100 at 9,065 lbf each; speed listed as 420 mph (Mach 0.56). MEDIUM. Other sources give 439 mph (381 kt) clean at sea level; a 450 kn never-exceed claim came from a single secondary site and is unverified. Load-factor limits were not found in sources; obtain from the flight manual before encoding.
- General domain knowledge (LOW to MEDIUM, not cited): CAS 9-line format and line meanings, CCIP behaviour, AAA vs SAM employment, high-bypass vs low-bypass thrust lapse, straight-wing stall behaviour, Web Audio autoplay policy, TTS redistribution licensing concerns. Treat as hypotheses to confirm during phase research.

---
*Pitfalls research for: realism-first combat flight sim, dogfight fixes and A-10 CAS with JTAC*
*Researched: 2026-12-16*
