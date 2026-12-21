# Sound sources

Real recordings, downloaded 2026-12-07 from Pixabay (https://pixabay.com/sound-effects/).
Pixabay Content License: free to use in a game, no attribution required; the files may
not be redistributed on their own as a sound pack. Most were originally uploaded to
Freesound and re-hosted by Pixabay's `freesound_community` account.

Each file was trimmed, made mono 44.1 kHz, loop-crossfaded where it loops, and
loudness-matched to the file it replaced.

| Game file            | Source (Pixabay page id)                                   | Edit                         |
|----------------------|------------------------------------------------------------|------------------------------|
| `engine_idle.wav`    | "Jet loop 01" — city-jet-loop-01-32474                      | 1–13.5 s, seamless loop      |
| `engine_whine.wav`   | "Idle F-22 Jet Plane" — idle-f-22-jet-plane-33685           | 2–14.5 s, 500 Hz HP, loop    |
| `engine_ab.wav`      | "Afterburner sound" — city-afterburner-sound-78165          | 9–21.5 s (burner lit), loop  |
| `gun_20mm.wav`       | "Gatling Gun Close" — gatling-gun-close-86198               | 1–4 s, loop                  |
| `gun_20mm_tail.wav`  | "Gatling Gun Close" — gatling-gun-close-86198               | 5.55 s → end (burst release) |
| `missile_launch.wav` | "Missile firing fl" — missile-firing-fl-106655              | onset trimmed, fade-out      |
| `explosion.wav`      | "Explosion" — explosion-42132                               | onset trimmed (close blasts) |
| `explosion_far.wav`  | "Large Explosion" — large-explosion-100420                  | onset trimmed (distant boom) |
| `hit.wav`            | "Bullet Hit Metal" — bullet-hit-metal-84818                 | leading silence trimmed      |

## A-10C gun

`gun_gau8.wav` and `gun_gau8_tail.wav` are derived from the
[brrt.ogg edit](https://github.com/SamsterBirdies/pilotable-planes/blob/main/Dogfights/.dev/dogfights/Assets/brrt.ogg)
in SamsterBirdies' Pilotable Planes repository. The repository credits
[A-10 Thunderbolt ("Warthog") 30mm GAU cannon 2](https://freesound.org/s/127729/)
by nicStage under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
FSim downmixed and filtered the clip, trimmed and crossfaded its sustained
section for looping, and faded the release section as a separate sample.

Remaining sounds are synthesized by `scripts/generate-sounds.cjs` or of
earlier, unrecorded origin.
