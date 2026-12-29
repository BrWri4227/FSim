# Cockpit rebuild

Status: approved 2026-12-29 (approach A)

## Why

All 11 jets shared one tub, seat, canopy frame and dash. Ground showed round the sides
of the dash, dials and secondary screens were blank, the headrest filled the view aft,
and the screens had solid bright backgrounds.

## Approaches

- **A. Rebuild the shared cockpit, then lay out each jet (chosen).** Fixes every fault.
- **B. Fix only the shared faults.** Quicker, but the jets still look alike.
- **C. Model each cockpit in Blender.** Best close up, far more work and download size.

## What changes

- **Shell:** continuous walls and sills that meet the glareshield; no gaps.
- **Seat:** shaped, with a headrest low enough to see the tail over.
- **Canopy frames:** none ahead on the F-16 and F-22; front arch on the F-35, F-15,
  F/A-18 and Russian jets; framed windscreen on the A-10.
- **Dash:** dial-heavy F-15, MiG-29 and Su-27; big screens on the F-22, Su-35 and Su-57;
  one wide screen on the F-35. Recognisable, not exact replicas.
- **Instruments:** dials, keypad and secondary screens show live flight data.
- **Screens:** dark backgrounds, bright symbols.

## What must not change

Head-up display aiming and eye point, controls, flight model, page cycling, and the
A-10's clickable screen keys.

## Done when

Every jet has been looked at from each head angle, by day and night, the frame rate is
no worse than before, and the test suite and build pass.
