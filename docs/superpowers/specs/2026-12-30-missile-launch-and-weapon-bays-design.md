# Staged missile launches and opening weapon bays

**Why:** missiles left the jet at full motor and +120 m/s, their exhaust cone pointed sideways, and the F-22, F-35A and Su-57 fired through closed bellies.

## What it does
- **Rail** (heat-seekers, Mavericks, wingtip AMRAAMs): the motor lights on the rail and the missile slides off forward.
- **Ejected** (other radar missiles): pushed down, unpowered and unguided for 0.4 s, then flash, smoke burst and boost.
- The old 120 m/s kick is spread over the first half second of burn, so range stays about the same. Surface launches are unchanged.
- The trigger opens only the bay that holds the missile. It leaves once the doors are open (0.4 s), and they shut about 1 s after the last shot. A pull cannot be cancelled; losing or jettisoning the store does cancel it.
- Heat-seekers in a bay swing out on their rail before firing.
- AI jets use the same path. Multiplayer sends which bays are open and each missile's motor clock, both optional fields.

## Approaches considered
- **Doors open on the trigger (chosen):** closest to the real jets, at the cost of a 0.4 s delay.
- Open on weapon selection: no delay, but the doors hang open for most of a fight.
- Visual only: no delay, but missiles pass through half-open doors.

## Not included
Open bays do not change drag or radar signature.
