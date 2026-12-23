---
status: testing
phase: 13-multiplayer-integration
source: [13-VERIFICATION.md]
started: "2026-12-23T22:12:26Z"
updated: "2026-12-23T22:12:26Z"
---

## Current Test

number: 1
name: A-10C against another player: one picks it in the lobby, the other watches and is then attacked
expected: |
  The jet, its stores and its movement look right; one close missile and one long gun burst both hurt the other player
awaiting: user response

## Tests

### 1. A-10C against another player: one picks it in the lobby, the other watches and is then attacked
expected: The jet, its stores and its movement look right; one close missile and one long gun burst both hurt the other player
result: [pending]

### 2. Play one full Ground War match with an A-10C on each side (give it bombs and Mavericks with "+ Load A/G stores" in the F12 overlay)
expected: Points, length and balance feel right; the air defences of both sides are fair
result: [pending]

### 3. In that match, on the machine that does not run the battlefield, fly into range of enemy air defences
expected: Radar and missile warnings come in time; the missiles and tracers are visible and leave the unit that fires
result: [pending]

### 4. Look at the scoreboard, the kill feed and the end-of-match table after ground kills
expected: The G column and the ground kill lines are correct and readable
result: [pending]

### 5. Get shot down once, then eject once with a bomb still falling
expected: 5-second wait, a fresh jet, the same score; the bomb falls on and counts
result: [pending]

### 6. With three clients on a dedicated server, close the game of the player who runs the battlefield
expected: Notice on both others, about 5 seconds without ground fire, same wrecks, same score; a site keeps only the missiles it had left
result: [pending]

### 7. In another match, let the host go back to the lobby while the others fly
expected: The others fight on; the host can still set up and start the next match
result: [pending]

### 8. Join a Ground War in minute five and compare with another screen
expected: The same wrecks on both
result: [pending]

### 9. Finish a Dogfight, stay on the end screen, and let the host start a Ground War
expected: You are taken back to the lobby and the Ground War works for the others
result: [pending]

### 10. Open the lobby with Ground War selected
expected: Free-for-all is greyed out and its note is clear
result: [pending]

### 11. Join with a game from the older version 0.3.0
expected: It is refused, and the player is told why
result: [pending]

## Summary

total: 11
passed: 0
issues: 0
pending: 11
skipped: 0
blocked: 0

## Gaps
