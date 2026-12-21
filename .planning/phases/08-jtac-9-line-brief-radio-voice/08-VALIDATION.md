---
phase: "08"
slug: "jtac-9-line-brief-radio-voice"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-21"
---

# Phase 8 · Validation Strategy

Use the existing Vitest setup. Run the targeted tests after each implementation task and `npm run ci` after every wave. Create each new test with the task that adds the behavior.

| Task | Coverage | Verification | Status |
| --- | --- | --- | --- |
| 08-01-01 | JTAC-05, D-01 | `npx vitest run src/renderer/audio/RadioVoice.test.ts` and packaged Splash one smoke | Pass |
| 08-01-02 | JTAC-05, D-01, D-02, D-07, D-08 | `npx vitest run src/renderer/audio/RadioVoice.test.ts` and package manifest verifier | Pass |
| 08-01-03 | JTAC-05, D-01, D-07, D-08 | Local Windows packaging and human listening check | Pass: user replied "Approved" to the ten-check list |
| 08-02-01 | JTAC-01, JTAC-04, JTAC-05, JTAC-07 | `npx vitest run src/renderer/mission/cas/BriefSequencer.test.ts` | Pass |
| 08-02-02 | JTAC-01, JTAC-04 through JTAC-07, D-03, D-04 | `npx vitest run src/renderer/mission/cas/Brief.test.ts src/renderer/mission/cas/BriefSequencer.test.ts src/renderer/input/InputManager.test.ts` | Pass |
| 08-03-01 | JTAC-02, D-05 | `npx vitest run src/renderer/ui/BriefNavigation.test.ts` | Pass |
| 08-03-02 | JTAC-02, JTAC-03, JTAC-15, JTAC-16, D-05, D-06 | `npx vitest run src/renderer/ui/BriefNavigation.test.ts src/renderer/ui/BriefKneeboard.test.ts src/renderer/input/InputManager.test.ts` | Pass |

## Wave 1 handoff to 05-05

Build the Windows app locally with `npm run build` and `npm run dist:win`. Verify the actual package against the catalog. With the packaged renderer offline, listen to the wingman, AWACS and player Splash one clips, plus the JTAC reference sample. Confirm intelligible digits and call signs, distinct voices, synchronization, preemption and text fallback. Record the playback evidence, concrete interface and manifest IDs in `08-01-SUMMARY.md` before declaring the dependency ready.

## Phase acceptance

In the packaged development tasking, confirm the navigation cues and two steerpoints are available at start, hear all nine lines, and compare each against the comms text and kneeboard. Interrupt a line, replay from line 1 and confirm that flight controls remain usable throughout. Start a different tasking or end the session and confirm stale cues and audio clear.

## Validation Audit 2026-12-21

| Metric | Count |
| --- | --- |
| Gaps found | 1 |
| Resolved | 1 |
| Escalated | 0 |

The gap was the session and flight panel wiring (review WR-03), now covered in `BriefSequencer.test.ts` and `FlightDesk.test.ts`. Evidence at `08245d4`: 1729 tests pass, 31 clips verify in the package, and `tools/radio-smoke/brief.cjs` and `run.cjs` pass.

## Manual-only

| Check | Why |
| --- | --- |
| The nine brief clips are intelligible | Needs a person to listen. The user has heard only the 08-01 clips |
