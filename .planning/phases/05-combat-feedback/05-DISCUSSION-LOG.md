# Phase 5 — Combat Feedback Discussion Log

**Date:** 2026-12-17  
**Areas discussed:** Hit and kill confirmation, Damage and incoming fire, Replay review, Wingman and AWACS voice

The context file records the decisions for planning.

## Hit and kill confirmation

**How should hit confirmation respond to sustained fire?**

- Options considered — Rate-limited sound and refreshed marker · One cue per burst · Pulse for every hit
- Decision — Visual cue only, with no HUD marker or hit confirmation sound.

**What should serve as visual hit confirmation?**

- Options considered — Impact effects only · Impact effects plus a brief target highlight
- Decision — Impact effects only. Show a brief spark or flash at the impact point on an airframe.

**Which cues should play on a player kill?**

- Options considered — Explosion, feed entry, and spoken Splash one · Explosion and feed entry · Explosion only
- Decision — Explosion, kill-feed entry, and spoken “Splash one”.

**Which other kills belong in the feed?**

- Options considered — All kills · Kills involving the player or their team
- Decision — Show all kills with killer and victim, and distinguish the player's own kills visually.

## Damage and incoming fire

**Which audio wins when missile warning and damage caution overlap?**

- Options considered — Missile warning first · Both immediately
- Decision — Missile warning first. Both cues remain visible. Play damage caution afterward if it still needs attention.

**When does damage warning text clear?**

- Options considered — Acknowledge to clear · Fade automatically · Show while fault persists
- Decision — On acknowledgement. Keep details available on the damage page.

**How should multiple inbound missiles appear?**

- Options considered — All, with most urgent emphasized · Most urgent plus count · All with equal emphasis
- Decision — Mark the most urgent incoming missile and show the total inbound count.

**How should smoke and fire reflect damage?**

- Options considered — Severity-based · Component-based
- Decision — Severity-based. Smoke for serious damage, fire for critical damage where appropriate.

## Replay review

**Where should aim error appear?**

- Options considered — Timeline trace plus overlay · Trace only · Overlay only
- Decision — Timeline trace and replay overlay at the selected moment.

**How should recordings show impact points?**

- Options considered — Bookmark plus impact point · Impact points with existing burst groups · One impact per burst
- Decision — Hit bookmarks jump to the lead-up. Show the recorded impact point in the replay view.

**When should aim error appear?**

- Options considered — When a target solution is available · During firing windows only
- Decision — Throughout an engagement whenever a target solution is available, including between shots.

**What is the overlay default?**

- Options considered — On by default with toggle · Off by default with toggle
- Decision — On by default with a toggle to hide it.

## Wingman and AWACS voice

**Can urgent radio calls interrupt routine chatter?**

- Options considered — Interrupt for immediate threats · Finish the current line first · Play in arrival order
- Decision — Immediate-threat calls can interrupt routine chatter. Routine contact reports and “Splash one” wait their turn.

**What happens to stale queued contact reports?**

- Options considered — Drop stale calls · Play the original call
- Decision — Drop stale calls and play the latest applicable update if still relevant.

**Which spoken calls get comms text?**

- Options considered — Every spoken call · Urgent calls only · Voice alone
- Decision — Show brief comms text for every spoken call with the speaker and phrase.

**What ships before the offline voice clips?**

- Options considered — Comms text and existing kill cue · Existing kill cue until text and voice ship together
- Decision — Show comms text and keep the existing kill-confirmation cue. Add generated speech when the Phase 8 clips are available.

The user approved saving the context and explicitly requested that visual-only hit confirmation be flagged as a change to FDBK-01.

