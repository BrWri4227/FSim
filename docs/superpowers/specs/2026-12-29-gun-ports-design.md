# F-22 gun door and F/A-18 gun port

**Why:** the F-22's cannon sits behind a door on the right shoulder that opens to fire; the F/A-18 C/E fires
through a fixed opening on top of the nose. Both were drawn as a small dark lump.

**Approach (approved 2026-12-29):** cut the opening out of the finished skin when a jet is built and move the
door each frame, like gear and control surfaces. Not chosen: baking it in Blender (every change needs a re-export for the same
look), or a moving door on the Hornet (the real jet has none).

- F-22: the cut-out piece of skin is the door. Opens in 0.1 s, closes 0.3 s after the last round. Shut when empty or safe.
- F/A-18 C/E: a fixed recessed port with a blast trough, behind the radome.
- Player and AI jets. Rounds never wait for the door. Remote players' guns are not sent, so their doors stay shut.
