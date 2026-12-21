# Phase 10: Targeting Pod & Precision Weapons - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md; this log preserves the alternatives considered.

**Date:** 2026-12-21
**Phase:** 10-targeting-pod-precision-weapons
**Areas discussed:** Pod handling, Maverick employment, Laser and guided bombs, Loadout and presets

---

## Pod handling

### How to aim the pod

| Option | Selected |
|--------|----------|
| Slew plus snap | ✓ |
| Free slew only |  |
| Snap between targets only |  |

**User's choice:** Slew plus snap

### What slews the pod

| Option | Selected |
|--------|----------|
| Pod control mode | ✓ |
| Dedicated slew keys |  |
| Full-screen pod view |  |

**User's choice:** Pod control mode (mouse / right stick)

### What lock holds

| Option | Selected |
|--------|----------|
| Vehicle, else ground | ✓ |
| Separate point and area modes |  |
| Vehicles only |  |

**User's choice:** Vehicle, else ground

### View blocked

| Option | Selected |
|--------|----------|
| Hold and resume | ✓ |
| Break the lock |  |
| Ignore blocking |  |

**User's choice:** Hold and resume, MASKED, laser stops

---

## Maverick employment

### Target source

| Option | Selected |
|--------|----------|
| Pod slave or boresight | ✓ |
| Manual seeker slew as well |  |
| Player-chosen source |  |

**User's choice:** Pod slave or boresight (automatic)

### Lock

| Option | Selected |
|--------|----------|
| Auto-lock when in range | ✓ |
| Press to lock, press to fire |  |
| Launch without lock allowed |  |

**User's choice:** Auto-lock when in range; refuse with reason until locked

### Variants

| Option | Selected |
|--------|----------|
| D, H and E | ✓ |
| D and E only |  |
| D, H, E and G |  |

**User's choice:** D, H and E

### Seeker picture

| Option | Selected |
|--------|----------|
| MFD, auto-shown | ✓ |
| MFD, manual |  |
| MFD plus on-screen inset |  |

**User's choice:** MFD, auto-shown on left; previous page restored

---

## Laser and guided bombs

### Lasing

| Option | Selected |
|--------|----------|
| Manual with auto assist | ✓ |
| Fully manual |  |
| Fully automatic |  |

**User's choice:** Manual with auto assist (~last 10 s)

### Laser code

| Option | Selected |
|--------|----------|
| Change in flight, clear warning | ✓ |
| Separate codes per weapon |  |
| Set before flight only |  |

**User's choice:** Change in flight on pod page, weapons follow pod code, amber NO SPOT on mismatch

### Spot lost

| Option | Selected |
|--------|----------|
| Coasts, can recover | ✓ |
| Flies to last spot |  |
| Guidance lost for good |  |

**User's choice:** Coasts, can recover

### JDAM coordinates

| Option | Selected |
|--------|----------|
| 9-line, or pod point | ✓ |
| 9-line only |  |
| Any steerpoint or map click |  |

**User's choice:** 9-line steerpoint, or pod point when designated; HUD shows source

---

## Loadout and presets

### Presets

| Option | Selected |
|--------|----------|
| Four role presets | ✓ |
| Two presets |  |
| Preset per CAS mission |  |

**User's choice:** Four role presets

### Pod station

| Option | Selected |
|--------|----------|
| Yes, removable | ✓ |
| Yes, always fitted |  |
| No, built in |  |

**User's choice:** Yes, removable

### Weapons per station

| Option | Selected |
|--------|----------|
| Racks where realistic | ✓ |
| Doubles and triples for bombs only |  |
| One per station |  |

**User's choice:** Racks where realistic

### Misfit or overweight

| Option | Selected |
|--------|----------|
| Hide misfits, block overweight | ✓ |
| Warn but allow |  |
| Auto-trim fuel |  |

**User's choice:** Hide misfits, block overweight

---

## Claude's Discretion

Pod zoom, picture modes and symbology; Maverick range, seeker limits and follow-up shots; guided-bomb release cue and JDAM size.

## Deferred Ideas

None.

## Interface discussion

| Decision | Selected | Other options discussed |
|---|---|---|
| Persistent labels | View name and zoom | Persistent control legend or fading labels |
| Placement | Together, upper left | Opposite corners or strip below image |
| Contrast | White on translucent dark backing | Outline or cockpit-colored text |
| Help | Tap to toggle | Hold or timed display |
| Mouse pan | Click and drag | Toggle mouse look or edge pan |
| Controller pan | Variable speed, immediate stop | Fixed speed or eased stop |
| Zoom | Fixed steps on both devices | Smooth zoom or hold to repeat |
| Recenter | Face forward and preserve zoom | Reset zoom or offer a hold shortcut |
| Preset browsing | List and adjacent preview | Comparison columns or summary cards |
| Differences | Full preview with labeled changes | Equal emphasis or changes only |
| Apply | Stay open and mark Equipped | Return to previous screen |
| Close with preview | Discard immediately | Ask before closing |

The user approved saving all three areas.
