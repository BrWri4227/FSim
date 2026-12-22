# Phase 10 deferred items

Pre-existing problems found during execution and left alone.

## From 10-03

- **Fixed: unguided bombs went off at the edge of their blast.** Every bomb now detonates on ground
  impact, so a Mk-82 landing on a T-90 destroys it.
- **Bombs in flight freeze after ejection.** `PlayerAircraft.update` returns early once ejected,
  before `bombs.update` (read from the code, not observed in the game).
