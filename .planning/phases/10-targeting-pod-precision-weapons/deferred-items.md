# Phase 10 deferred items

Pre-existing problems found during execution and left alone.

## From 10-03

- **Unguided bombs do almost no damage when aimed straight at a vehicle.** `BombSystem.update`
  detonates as soon as a target is inside `lethalRadiusM`, so the bomb goes off at about the 55 m
  edge where the falloff is near zero. Probe with a Mk-82 released onto the predicted impact point:
  T-90 96.9 of 100 hp left, BMP-2 56 of 60, truck 20 of 25. Guided bombs no longer use this branch
  (10-03). The Mk-82 was left unchanged because 10-03 was told to keep it so. Needs a decision.
- **Bombs in flight freeze after ejection.** `PlayerAircraft.update` returns early once ejected,
  before `bombs.update` (read from the code, not observed in the game).
