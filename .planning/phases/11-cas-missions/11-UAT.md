---
status: testing
phase: 11-cas-missions
source: [11-VERIFICATION.md]
started: "2026-12-23T15:48:49Z"
updated: "2026-12-23T15:48:49Z"
---

## Current Test

number: 1
name: Read the three CAS cards and briefings, using only the keyboard: tab, toggle the start, Enter, Escape
expected: |
  Text reads well; focus is visible; Enter continues and Escape goes back
awaiting: user response

## Tests

### 1. Read the three CAS cards and briefings, using only the keyboard: tab, toggle the start, Enter, Escape
expected: Text reads well; focus is visible; Enter continues and Escape goes back
result: [pending]

### 2. View each briefing, its map and the Depot Ridge RESTRICTIONS box at the smallest and largest window sizes
expected: Labels are readable and do not overlap; the page opens at the top
result: [pending]

### 3. Open each kneeboard and Insert map in flight
expected: Open Field shows "None nearby" and "No restrictions" with no zone; Timber Edge shows the attack-heading wedge and friendlies; Depot Ridge shows altitude, egress and friendlies, all legible
result: [pending]

### 4. Fly each of the three cards from the air start with the recommended load
expected: Line 1 about 3 s after the first frame, no browser voice over it; weather and daylight as briefed; no terrain trap on the run in
result: [pending]

### 5. Fly each card from the runway
expected: Steerpoints, map and card up at once; no JTAC speech until within 3 km of the IP, then line 1 once
result: [pending]

### 6. Change aircraft on a CAS card and fly it
expected: The jet and its loads work; the A-10's saved choices are unchanged afterwards
result: [pending]

### 7. Open Field: find and attack the vehicles
expected: They stand in open ground with the gun behind; the third kill brings the success debrief; the difficulty is the lowest of the three
result: [pending]

### 8. Timber Edge: find the tanks at high and low graphics detail
expected: Findable, with trees behind them; friendlies 700 m west are recognisable
result: [pending]

### 9. Timber Edge: fly both taskings on one Mixed CAS load, under fire
expected: Finishable without rearming; the missile teams and ZSU-23-4 are dangerous but fair
result: [pending]

### 10. Depot Ridge: find the depot under BROKEN cloud from the grid and attack with Bombs, leaving defences alive
expected: Visible, finishable within the load; SA-8 difficulty is the highest of the three
result: [pending]

### 11. Compare friendly orange panels with the zone from the cockpit
expected: Friendlies are told apart from enemy trucks
result: [pending]

### 12. Run in on Open Field; watch the red smoke from 5 to 8 km, by eye and through the pod
expected: Clearly red, drifting with the wind, not hidden by the cockpit; the correction matches where it landed
result: [pending]

### 13. Run in on Timber Edge; enter code 1564 if not preset, use an AGM-65E
expected: The laser is found on a surviving tank and expires after about 60 s
result: [pending]

### 14. On leg two, watch the white WP
expected: Distinct from red smoke, drifting, visible for about 60 s, correction matches
result: [pending]

### 15. Let a mark expire with targets alive, turn out and run in again
expected: A new mark each time; none on the way out
result: [pending]

### 16. Listen to all four briefs, the mark calls, damage reports and check-fire, in the package with the network off
expected: Intelligible, digits and call signs right, joins between clips not jarring, captions match
result: [pending]

### 17. Note when "Mark on the way" is heard
expected: Acceptable between brief lines 7 to 9; if not, the mark should wait for the brief to end
result: [pending]

### 18. Compare a report's "From the smoke" direction and distance with the scene
expected: They match the wreck and the next target; counts and types are right
result: [pending]

### 19. Say Again during a brief; be interrupted by a missile warning
expected: The brief restarts from line 1; an interrupted line is read again; the mark correction is not repeated by Say Again
result: [pending]

### 20. Finish a mission at 1x and at 4x time
expected: The last report is heard whole, then the debrief; nothing speaks after it
result: [pending]

### 21. Start from the runway, take off, return, land and rearm
expected: Tower and ground calls (browser voice), including the rearm call, do not talk over the JTAC. See the note below
result: [pending]

### 22. Damage a friendly without destroying it
expected: One check-fire call; the mission goes on
result: [pending]

### 23. Destroy a friendly
expected: A neutral feed line with no flash, splash call, sound or replay kill mark; wording reads as a casualty; the mission fails
result: [pending]

### 24. Drop a bomb inside the friendly zone that harms nothing
expected: No penalty
result: [pending]

### 25. Die, and separately eject, with a pass open
expected: The report caption is readable; the result is a loss
result: [pending]

### 26. Run out of stores, fly a real approach to Home, stop with brakes held (the A-10 must settle to 1 m/s), move during the countdown, stop again
expected: HUD line readable; cancels on movement; 10 s later the launch stores are on the jet and the same targets remain
result: [pending]

### 27. Continue from the success debrief, fly home and land
expected: Free flight, no second report or victory, no rearming
result: [pending]

### 28. Timber Edge: let the first report finish, then restart the mission
expected: A short pause, new 9-line, map and steerpoints; first results kept; no flight reset; a restart begins at leg one
result: [pending]

### 29. Fire the gun in any mission
expected: Rounds, effects and sounds as before 11-02
result: [pending]

## Summary

total: 29
passed: 0
issues: 0
pending: 29
skipped: 0
blocked: 0

## Gaps
