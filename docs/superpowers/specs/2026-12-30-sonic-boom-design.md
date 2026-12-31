# Sonic boom: vapour cone and sound

**Why:** breaking Mach 1 should look like the Navy flyby photos. The old cone was one thin, nearly opaque, perfectly
round bell, and there was no boom.

**Approach (approved 2026-12-30):** several nested translucent shells per cloud, drawn by one shader. Not chosen: loose
particles (they lose the crisp shock edge) or ray-marched fog (costly, and hard to blend around the jet).

- Clouds: canopy puff, wing sheet, main cone and tail collar. Wider across the wings than tall.
- Sequence: canopy and wing wisps from about Mach 0.93, the full cone snaps in near Mach 1, slides aft, and tears
  away by Mach 1.07. Patches flicker; ragged wisps stream off the back edge.
- Conditions: thick in cloudy weather, faint in clear, damp near the surface, gone up high. G thickens it. Sunlit side brighter.
- Sound: a double crack and rumble when a jet's shock cone sweeps over the listener. A listener riding with their own
  jet hears it once on passing Mach 1, muffled in the cockpit. (A real pilot hears almost nothing; this is for feel.)
- Every jet in the scene makes one. Missiles and bullets do not.
