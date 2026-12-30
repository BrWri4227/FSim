# Co-op versions of the solo missions

**Why:** friends can dogfight each other today, but only two real missions can be flown together. Every solo mission
that is not practice should be flyable as a team. (The reason is Claude's reading of the request; the scope and the
rules below were approved on 2026-12-30.)

## Scope

| Group | Missions | Work |
| --- | --- | --- |
| Part 1 | Strike Package, Long Reach, Iron Hand, Valley Shield, Sea Lane, Base Defense, Barrier CAP | This design |
| Part 2 | Open Field, Timber Edge, Depot Ridge (close air support) | `.planning/phases/13.1-*`, 17 plans written, none built |
| Unchanged | Head-On BVR, CAP with Wingman | Already co-op with endless waves |
| Left out | Learn to Fly, Crosswind, Weather Crossing, Traffic Pattern, Ramp Start, Free Flight | Practice |

**Not in scope:** player-versus-player versions, harder ground forces for bigger teams, and seeing other pilots' bombs
and rockets in flight (Part 2 adds that; the damage is already shared).

## Rules

1. **Progress.** Everyone is on the same leg. Any pilot's kill, waypoint or takeoff counts for the team. A late joiner
   starts on the current leg, with earlier wrecks in place.
2. **Ending.** The mission ends for everyone at once. A mission that ends with a landing gives the other pilots
   3 minutes once one has landed and the leg's other objectives are met, and ends sooner once everyone flying is down.
3. **Losing.** Respawns are unlimited, near the current leg. Only the time limit fails a mission.
4. **Difficulty.** Solo enemy numbers for one or two pilots. Each further pilot adds one bandit to every air fight.
5. **Runway starts.** Each pilot has a place of their own on the runway.

## Approaches

- **Chosen: the server keeps the mission's progress.** It already confirms every ground kill and hears of every bandit
  lost. Pilots report only what they alone know: airborne, waypoint reached, landed. Progress survives the loss of
  the player who runs the AI, and a late joiner gets it on joining.
- **Not chosen: the player who runs the AI keeps it.** Less server code, but progress would be lost or guessed when
  that player drops out.
- **Not chosen: every game keeps its own, as now.** Games would disagree about which leg they are on.

## Calls made while writing this up

- The time limit is 45 minutes, the figure in the close air support plan. Strike Package keeps its 15. The host can change it.
- If time runs out during the 3 minute landing window, the mission is a success: the work was done.
- Everyone flies BLUE. The air defences are RED and ignore RED pilots.
- Pilots can launch only once the host has started the match.
- "Pilots" for the extra bandits means everyone in the session when the leg begins. The number is fixed for that leg.
- A bandit that crashes counts as destroyed. If the player running the AI drops out, the next one gets only the
  bandits still to be beaten.
- Bandits without a fixed place in the mission start 40 km north of the last waypoint reached or targets destroyed, not
  of the player running the AI. With a pilot up to 40 km further north, they start 40 km north of that pilot.
  Bandits with a fixed place keep it. The height of neither depends on the player running the AI: 3,000 m or higher,
  give or take what the mission sets for them.
- A respawn or late join is in the air, 10 km back toward base from the last waypoint reached: 600 m above ground on
  legs with ground targets, to hide behind terrain, and 3,000 m or higher otherwise. During the takeoff leg it is on the runway.
- An AI wingman stays, as in CAP with Wingman. It does not come back after a handover.
- The end board shows MISSION COMPLETE or MISSION FAILED, with air and ground kills per pilot, and no team score.
- The protocol number stays 3. Every player and any dedicated server must run the same new build.
