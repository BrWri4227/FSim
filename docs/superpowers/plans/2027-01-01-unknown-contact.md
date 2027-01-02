# Scramble: Unknown Contact Implementation Plan

**Goal:** a solo and co-op mission from cold start to landing with a contact procedure and a chase.
**Architecture:** new objective kinds on the existing legs (`coopMissions.ts`, `CoopMission`, `MissionTracker`); the
unknown is one AI that outlives a leg, kept by `FlightSession.updateUnknown`.
**Spec:** `docs/superpowers/specs/2027-01-01-unknown-contact-design.md`

- [x] **1. Contact steps.** `mission/contactSteps.ts`: `ContactSteps.update(type, sample): boolean`, `hint`. Tests: each step
  needs 500 m; wing rock needs both sides; no flares left falls back to holding; a new step starts from nothing.
- [x] **2. Rules.** Kinds `intercept`, `hail`, `wing_rock`, `signal_flares`; `CoopLeg.fixed`; the scenario; server table equality test.
- [x] **3. The unknown.** `ai/behaviors/Unknown.ts`: `UNKNOWN_LOITER`, `UNKNOWN_RUN`. Tests fly the real model: stays on the
  loop; runs fast and low without hitting the ground; never fires.
- [x] **4. Session.** Keep one unknown alive, lock weapons, HUD bearing and range, parking spots, cold start for everyone.
- [x] **5. Integration.** Real server and clients: whole mission, late join, change of AI owner, crash before clearance.

## Review Focus

- AI owner leaves during the chase: one unknown, near where it was, not two and not none.
- Kill confirmed while the server has not yet moved on: no second unknown.
- Late joiner's weapons follow the leg, and his jet is running, not cold.
- Respawn in the scramble: cold again, in a free spot.
- Rematch: no unknown left over, weapons locked again.
