---
phase: 05-combat-feedback
plan: "05"
requirements-completed: []  # FDBK-08 and FDBK-03 need the listening check below.
---

# 05-05 Wingman and AWACS radio

Wingman, AWACS and the player's "Splash one" are now spoken with the Phase 8 clips. They share one `RadioVoice` with the JTAC brief. Text appears when a call goes on the air and stays for at least 3 s, or as long as the call is spoken. The text-only `CombatRadio` queue is gone.

## Behaviour

- Lost-wingman and missile calls cut off routine calls. The interrupted routine call is not repeated.
- "Fox 2", "Guns" and AWACS contacts are dropped if they cannot start within 8 s. "Splash one" waits its turn.
- During a salvo, one waiting "Incoming missile" covers all the later missiles.
- When several bandits appear in one AWACS sweep, only the nearest is called.
- While a multiplayer pilot is away from the window, calls are text only, so no backlog plays on return.
- A missing clip shows its text for 3 s.

## Verification

- Typecheck, lint and the full suite passed: 155 files, 1,751 tests passed and 1 skipped (four workers).
- Production build and unpacked Windows package built; `verify-radio-package.cjs` found all 31 clips intact.
- New `tools/radio-smoke/combat.cjs` passed 10 of 10 checks in the packaged game. AWACS called the scenario's bandits by itself. The other calls were raised through the session's event hooks with the AI frozen.
- `run.cjs` and `brief.cjs` still pass.

**Pending:** a person listening to the calls in a sortie, and a live host/guest match. The packaged checks run muted.

## Deviations

- The kill cue was browser speech saying "Splash" (no `splash.wav` ships). It is now a short tone, because D-15 keeps a cue but the word would talk over the radio. The unused `splash.wav` slot is removed.
- `RadioStart` gained `durationSec`, because an AWACS contact lasts up to about 6 s and captions lasted 3 s.
- Found by the packaged check: with three captions up, the HUD dropped the newest one, so a missile call could be heard but not shown. It now drops the oldest of the lowest priority.
- `awacs.bandit_nose` still has no caller; contacts use the bearing, range and altitude call.
- Tower replies still use browser speech and can overlap the radio.
- The final review was a self-review.
