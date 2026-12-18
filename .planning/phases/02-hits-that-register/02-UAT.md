---
status: complete
phase: 02-hits-that-register
source: [02-VERIFICATION.md]
started: "2026-12-17"
updated: "2026-12-17T18:50:06.4565081Z"
---

## Current Test

All tests completed.

## Tests

### 1. Fly a single-player 1v1 and observe damage before aircraft loss
expected: Short and sustained bursts produce distinct results, and damaged aircraft show visible effects and handling changes.
result: pass

### 2. Verify debrief and retry from both Free Flight and a single-player mission
expected: Each death opens one debrief. Retry starts a fresh sortie.
result: pass

### 3. Fly with the keyboard and a connected controller after retry
expected: Held keyboard inputs control their axes. Releasing the keys restores the pad axes without reconnecting.
result: pass

## Summary

total: 3
passed: 3
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

## Deferred Follow-Ups

- Missiles are absent in replay. The replay recorder stores player aircraft frames and event marks, and ReplayViewer has no missile entity playback. Track missile recording and rendering as a separate replay improvement. Debrief and Retry passed.
