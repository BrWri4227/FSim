# Aircraft Carrier Implementation Plan

**Goal:** Catapult launch and arrested landing for the Hornets on a solid, parked carrier.
**Architecture:** `scene/Carrier.ts` holds the deck data (no three.js). `physics/CarrierOps.ts` steps the catapult, hook and wires over an aircraft state. The rest is thin wiring.
**Spec:** `docs/superpowers/specs/2026-12-29-aircraft-carrier-design.md`

## Constraints
- Other uncommitted work shares this checkout: small edits, no reverts, no commits unless asked.
- Hornets only; the ship never moves; nothing goes into `FIELDS`.

## Review focus
- Firing at low throttle, off the track, or with the jet damaged: must not launch.
- Hook up, or jet right of the landing area: no wire.
- Full throttle in the wires: still stops.
- Respawn or replay mid-stroke or in the wires: state clears.
- Flying low beside or under the deck edge: no snap up to deck height.

## Tasks
1. [ ] Deck surface: `Carrier.ts` + `getTerrainHeightAtNED`; `Carrier.test.ts`.
2. [ ] `CarrierOps.ts` + wiring in `PlayerAircraft`; tests fly a launch and a trap at light and heavy weights.
3. [ ] `structures/carrier.ts`, scenery mount, colliders; structure tests, stern strike test.
4. [ ] Hinged hook and launch bar on the Hornets; model test.
5. [ ] Keys, HUD, captions, sounds, README; input tests.
6. [ ] Mission, Free Flight start, landing success rule; scenario tests.
7. [ ] Full checks, build, look at it in the game.
