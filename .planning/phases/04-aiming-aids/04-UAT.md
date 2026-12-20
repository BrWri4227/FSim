---
status: testing
phase: 04-aiming-aids
source: [04-VERIFICATION.md]
started: "2026-12-20T19:54:22+00:00"
updated: "2026-12-20T19:54:22+00:00"
---

## Current Test

number: 1
name: Projectile pipper, funnel, and range states in both views
expected: |
  Fly a crossing 1v1 with tracers visible. In cockpit and chase, put the fixed centre reticle on the pipper and hold the trigger briefly. The tracers converge on the tracked opponent rather than the current line of sight. During closure, FAR, IN, and PK are distinguishable by shape as well as color. Combined mode shows rails that fit the actual target wingspan; pipper-only hides only the rails. Switching view does not change target, range state, or solution.
awaiting: user response

## Tests

### 1. Projectile pipper, funnel, and range states in both views
expected: Fly a crossing 1v1 with tracers visible. In cockpit and chase, put the fixed centre reticle on the pipper and hold the trigger briefly. The tracers converge on the tracked opponent rather than the current line of sight. During closure, FAR, IN, and PK are distinguishable by shape as well as color. Combined mode shows rails that fit the actual target wingspan; pipper-only hides only the rails. Switching view does not change target, range state, or solution.
result: [pending]

### 2. Auto-acquire, target/lead edge cues, and track loss
expected: Approach two opponents inside visual range without cycling radar lock. The nearest opponent inside the boresight cone acquires and remains stable. Move the target off screen while the predicted lead is on screen, then reverse the geometry: the TGT direction chevron and LEAD edge indicator remain unmistakably different. Defeat or lose the active opponent. All target-dependent cues disappear immediately, the fixed centre reticle remains, and both views show `NO TRACK` briefly and then clear it.
result: [pending]

### 3. Sight-mode rebind and persistence
expected: Press F3 once and hold it; the picture changes once, not repeatedly. Rebind the action to another valid free key and repeat. Restart the application and start another mission. The last selected mode returns. Restore F3 if desired.
result: [pending]

### 4. Padlock toggle, hold, cycle, and automatic break
expected: With two eligible opponents, use KeyM toggle, F4 hold/release, and F5 cycle in cockpit and chase. Cycling wraps predictably and never changes radar STT or homing-projectile release track. Losing/defeating the selected target releases the camera immediately. Auto-acquire resumes when another opponent enters the boresight cone.
result: [pending]

### 5. Exact release-refusal reasons
expected: In either view, produce each condition deliberately: fire without a usable lock, fire with a known target outside the selected homing projectile range, fire after exhausting compatible loadout items, and fire with master arm safe/wrong release mode. Observe exact messages `NO LOCK`, `OUT OF RANGE`, `NO STORES`, and `WRONG MODE`, one sound/message per trigger edge, no loadout item expenditure, and the same text in cockpit and chase.
result: [pending]

## Summary

total: 5
passed: 0
issues: 0
pending: 5
skipped: 0
blocked: 0

## Gaps
