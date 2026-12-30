# Aircraft carrier: design

Approved 2026-12-29 ("Hornets only", "build the design as described").

**Goal:** launch from and trap aboard a carrier in the F/A-18C and F/A-18E.

**Rules**
- One parked Nimitz-size ship in open water, bow north, deck 19 m above the sea. Solid. Wind down the deck in the mission.
- Launch: `Right Arrow` lowers the launch bar; it hooks up in the box behind a shuttle. Full throttle and the same key fires. At low throttle the same key unhooks. End speed depends on weight.
- Landing: `Enter` moves the tailhook. It takes one of four wires and stops the jet in about 100 m whatever the throttle. Raising the hook lets go. No wire is a bolter. Too low hits the stern.
- HUD shows HOOK and L BAR. Other jets may touch down but have neither.
- Solo mission "Carrier Qualification" plus a carrier approach start in Free Flight. No AI use of the ship.

**Approaches considered:** extending `FIELDS` (rejected: it flattens terrain and draws runways and towers); a moving deck (rejected: every ground check assumes a still world); a separate fixed deck module that the ground-height function consults (chosen).

**Left to the builder:** exact deck shape, tuning, sounds, messages.

## Added later the same day

- **Blast shields** rise behind a catapult once a jet is hooked up, and lower after it launches or unhooks.
- **Wire pull-back:** after the stop, with the throttle back, the wire draws the jet back about 10 m and falls off the hook, with the parking brake set. Full power holds the jet still. Raising the hook lets go sooner. The wire then winds back across the deck.
- **Multiplayer:** each jet sends its hook, launch bar, catapult and wire. Everyone sees them, and one catapult or wire serves one jet at a time. Carrier Qualification is also a co-op mission, with 16 deck spots.
