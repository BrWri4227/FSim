# FSim gameplay roadmap

These are proposals for future work, separate from the [audit fixes](audit-9b97f49/README.md). They assume most players use a keyboard and many will play with one friend. Effort is relative to the current code. S means a localized change, M spans a few systems, L needs a new subsystem, and XL changes the game or network architecture.

## Three things to build first

1. **A five-minute first flight.** Let a new player bank through two gates, hold altitude and return to a runway without leaving the cockpit to read the controls. End with a personal best and a one-click retry.
2. **A formation relay for two friends.** One player leads through a short valley course while the other maintains spacing. Swap lead halfway through. Both earn the same score, so helping a new pilot improves the result.
3. **A replay of the last 20 seconds.** Let a pilot scrub through an approach or a missed checkpoint and see their control inputs alongside the flight path. Reuse the same recording for personal-best ghosts later.

Together these give players a reason to learn, a reason to invite someone, and a way to see themselves improve. Start with the first flight and its retry button. It can be playtested before the other two exist.

## Next release · make the aircraft easier to learn

| Priority | Proposal | Effort | First playable version and success check |
|---|---|---|---|
| 1 | Guided first flight | M | Offer Learn to Fly, Free Flight and a skip option on first use. Reuse Free Flight and existing mission objectives. At least four of five new players should finish without outside help. |
| 2 | Keyboard remapping | M | Bind controls by pressing a key, show the actual layout label, warn about duplicates and support undo. Test QWERTY, AZERTY and a compact laptop keyboard after restart. |
| 3 | Precision input option | S | Offer a hold-to-fine-adjust modifier and a small stick-position indicator. Compare altitude overshoot and heading corrections with the existing default, keeping full control travel available. |
| 4 | Quick retry | S | Add Retry Same Setup and Change Aircraft on debrief. Preserve conditions, assists and settings. Repeated attempts should take one click without accumulating duplicate objects. |
| 5 | Legible instruments | M | Offer HUD scale, a dark text outline and team symbols independent of colour. Preview against noon sky, sunset and terrain. Verify readability at 1280×720 and high DPI. |
| 6 | Feedback without headphones | M | Separate engine, radio and warning volumes. Add short optional captions with an urgency hierarchy. Muted players should still notice and identify each flight warning. |
| 7 | Landing scorecard | M | Extend the existing landing summary with centerline offset, touchdown zone and bounce count. Reward a safe go-around. Show one specific improvement for the next attempt. |

## Friends and replayability

| Priority | Proposal | Effort | First playable version and success check |
|---|---|---|---|
| 8 | Formation relay | L | Start with one course, two pilots and visible spacing cues. Score time in formation and smooth handoffs. Have two mixed-skill pairs attempt a second run voluntarily. |
| 9 | One-click rematch | M | Let each player vote to repeat the same setup or change scenario during a short countdown. Preserve sides unless shuffle wins. A disconnected player must not block the vote. |
| 10 | Shared landing challenge | M | Give each pilot two attempts at the same runway in identical weather. Let waiting players watch from the tower and compare approach traces afterward. |
| 11 | Reconnect grace period | L | Save a disconnected pilot’s place and personal score for 60 seconds. Restore one identity only. Tell everyone when the grace period ends. |
| 12 | Private invitations | M | Copy a validated session address with build information. Show a compatibility check before joining. Never include a password in the copied text. Prove it on two home networks. |
| 13 | Shared rescue flight | L | One pilot searches for a stranded crew while the other guides a relief aircraft through bad weather. Give both a useful task and make every objective completable with either seat vacant. |
| 14 | Weekly seeded course | M | Generate a small set of gates and weather from a weekly seed. Store results locally with aircraft, assists and build version. Two pilots using the same build must get the same course. |

## Realism and atmosphere

| Priority | Proposal | Effort | First playable version and success check |
|---|---|---|---|
| 15 | Local flight replay | L | Keep a rolling 20-second buffer of poses, controls and basic instruments. Offer cockpit, chase and fixed runway views after a sortie. Clear recordings by default on exit. |
| 16 | Personal-best ghost | M | Replay a saved course trace as a translucent, non-colliding aircraft. Show split times at gates. Hide the ghost near the cockpit and reject incompatible course versions. |
| 17 | Weather fronts | L | Transition between existing weather presets along a route. Show the forecast before launch. Make the weather depend on location and session time so both clients agree. |
| 18 | Crosswind practice | M | Add a visible windsock, configurable gusts and a repeatable short-final start. Compare drift and touchdown accuracy under calm and gusty presets. |
| 19 | Airfield life | M | Add taxiing service vehicles, optional ground crew calls and a visible runway occupancy cue. Keep background activity outside the player’s path during training. |
| 20 | Aircraft character | M | Give each airframe a short handling card based on measured in-game response and landing behavior. Let players preview the same turn and approach before choosing. |
| 21 | Optional cockpit workload | L | Offer a short preflight flow with clickable checklist items and a skip-to-ready option. The checklist should agree with the actual cockpit state and survive pause/resume. |
| 22 | A short persistent career | L | Link three sorties with weather changes, optional diversions and a final return home. Save between legs, allow retry and unlock cosmetic squadron markings. |

## Reliability work to schedule alongside features

| Priority | Follow-up | Effort | Verification |
|---|---|---|---|
| 23 | Investigate memory growth across retries | M | Repeat the [30-minute audit](audit-9b97f49/stability.md) against a single long flight. Compare retained resources at the same screen. The earlier 33% working-set increase alone does not establish a leak. |
| 24 | Fix Medium bloom and pass disposal | S | Check the actual render-target dimensions after changing quality and resizing. Verify every owned post-processing pass releases its resources on exit. |
| 25 | Prevent held scoreboard after focus loss | S | Hold N, change windows, release N elsewhere and return. Clear any held overlay on focus loss and verify the next press still works. |
| 26 | Show loading wwwwwwwprogress | M | Paint a loading screen before expensive scene construction. Display the selected mission and controls while assets prepare. Track click-to-first-frame time on the same machine. |
| 27 | Test poor connections honestly | M | Add a developer-only reproducible network test with delayed delivery, stalled TCP traffic and reconnects. Capture perceived jumps and shared score agreement alongside timing numbers. |
| 28 | Make host departure predictable | L | Choose and display a co-op policy before launch. Until AI state migration is available, offer a clean restart with the remaining group and explain what was saved. |
| 29 | Private diagnostic export | S | Let the player preview and save a local report of build, scenario, frame percentiles, recent errors and connection quality. Remove names, addresses and secrets. |
| 30 | Server-owned competition | XL | Before public rankings, move match-critical outcomes into a headless simulation. Test with two clients and a late joiner and require identical results at match end. |

## Playtest decision

Run one session with five new keyboard pilots and another with two pairs of friends. Record time to first controlled turn, number of unsolicited retries, time between matches and one moment of confusion per player. Ask which activity they would choose for another ten minutes. Use that answer to choose between expanding the courses, adding the career or polishing formation play.

## Implementation status · 14 December 2026

Built: 1–8, 11, 15, 17–21, 24 and 26. Deferred: 9, 10, 12–14, 16, 22, 23, 25 and 27–30.

| Item | Where it lives | Notes |
|---|---|---|
| 1 Guided first flight | `mission/scenarios.ts` (LEARN), `ui/MainMenuScreen.ts`, `App.startPractice` | First-use menu offers Learn to Fly, Free Flight or skip. Debrief shows personal best (`persistence/PersonalBest.ts`). |
| 2 Keyboard remapping | `input/PilotPreferences.ts`, `ui/PilotOptions.ts` | Press-to-bind, layout labels, duplicate warning, undo, reset. |
| 3 Precision input | `InputManager.precisionHeld`, `HUD.drawStickIndicator` | Right Shift by default. Indicator turns amber while held. |
| 4 Quick retry | `ui/DebriefScreen.ts`, `App.enterDebrief` | Retry Same Setup and Change Aircraft, solo only. |
| 5 Legible instruments | `HUD.resize`, Pilot Settings | HUD scale, dark outline, ◆/◇ team symbols, high-DPI canvas. |
| 6 Feedback without headphones | `AudioManager` buses, `HUD.showCaption` | Engine, radio and warning volumes. Prioritised captions. |
| 7 Landing scorecard | `mission/Practice.ts` (LandingRecord, landingReview) | Centreline, zone, bounces, safe go-arounds, one tip. |
| 8 Formation relay | `shared/network/Formation.ts`, `GameServer`, `FlightSession.practiceLines` | Server-scored. HUD shows gate, lead, spacing, time together. |
| 11 Reconnect grace | `GameServer` reservations, `MultiplayerClient` resume token | 60 s, one identity, everyone told when it closes. |
| 15 Local replay | `mission/Replay.ts`, `ui/ReplayViewer.ts` | 20 s in memory, cockpit/chase/runway views. Nothing saved to disk. |
| 17 Weather fronts | `Practice.routeWeather`, FRONT scenario | Weather depends on position and shared match time. |
| 18 Crosswind practice | CROSSWIND scenario, `Practice.crosswind` | Gust slider on loadout. Existing windsock follows the wind. |
| 19 Airfield life | `scene/AirfieldLife.ts` | Service vehicles stay on the apron behind the stands. RWY occupancy cue. Optional tower calls. |
| 20 Aircraft character | `data/aircraft/handling.ts`, `ui/HandlingCard.ts` | Measured by flying the real flight model. Turn preview against the roster. |
| 21 Cockpit workload | `mission/Checklist.ts`, `ui/PreflightChecklist.ts` | Solo ground starts. Reads live cockpit state, survives pause. |
| 24 Bloom and pass disposal | `postfx/PostFXManager.ts` | Bloom targets follow pixel ratio. Every pass disposed. |
| 26 Loading progress | `ui/LoadingScreen.ts` | Painted before scene construction. Click-to-first-frame time kept in storage (`launchTimes`). |

Cockpit view now also draws the mission panel, waypoint marker and phase banner. Before this, the first-person view showed none of them, so a new pilot could not see the gates.
