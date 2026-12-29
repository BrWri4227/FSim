# FSim Sound Files

Drop your audio files here. The game will automatically load them and replace the
synthesized placeholders. Any missing file silently falls back to synthesis.

## Required filenames (WAV or MP3, any sample rate)

| Filename              | What it plays                                              |
|-----------------------|------------------------------------------------------------|
| `engine_idle.wav`     | Jet engine core — looped, pitch follows spooled RPM        |
| `engine_ab.wav`       | Afterburner roar — looped layer, faded in with AB thrust   |
| `engine_whine.wav`    | Turbine whine — looped, pitched per aircraft and by RPM    |
| `explosion.wav`       | Close detonation one-shot                                  |
| `explosion_far.wav`   | Distant detonation boom — crossfaded in past ~500 m        |
| `engine_flameout.wav` | Engine wind-down / compressor stall one-shot               |
| `gun_20mm.wav`        | M61A1 Vulcan, 100 rounds/s — looped while firing (script-generated) |
| `gun_30mm.wav`        | GSh-30-1, 30 rounds/s — looped while firing (script-generated) |
| `gun_20mm_tail.wav`   | Vulcan echo and barrel spin-down on trigger release (script-gen) |
| `gun_30mm_tail.wav`   | GSh-30-1 echo on trigger release (script-gen)              |
| `gun_gau8.wav`        | A-10C GAU-8 spin-up followed by sustained fire. Loops from 0.698 s |
| `gun_gau8_tail.wav`   | A-10C GAU-8 release one-shot                               |
| `ir_growl_cold.wav`   | AIM-9 / R-73 seeker acquiring — looped                     |
| `ir_growl_hot.wav`    | AIM-9 / R-73 seeker locked — looped                        |
| `rwr_search.wav`      | Single RWR search ping                                     |
| `rwr_track.wav`       | Single RWR track ping (plays faster than search)           |
| `rwr_lock.wav`        | RWR continuous STT lock tone — looped                      |
| `missile_launch.wav`  | Missile motor ignition one-shot                            |
| `pitbull.wav`         | "Pitbull" callout when ARH missile goes active             |
| `pull_up.wav`         | GPWS "pull up" voice warning                               |
| `pull_up_urgent.wav`  | GPWS "pull up pull up" urgent warning                      |

## Regenerating the synthesized sounds

Real recordings and their sources are listed in `CREDITS.md`.

`node scripts/generate-sounds.cjs` synthesizes any missing WAV. The fighter cannon
files (`gun_20mm*.wav`, `gun_30mm*.wav`) are in that script's `REGENERATE` set, so
they are rebuilt every run. Retune them with the `M61A1` / `GSH301` presets in
`scripts/cannon-sounds.cjs`. To use a real recording instead, drop it in with the
same name and remove it from `REGENERATE`.

`AudioManager` relies on a round starting at every multiple of 1/100 s (20 mm) or
1/30 s (30 mm): it opens the loop on a random round and, on release, switches to
the `*_tail` file on a round boundary. Both guns are muffled in the cockpit view.

## Free sources for realistic military aircraft sounds

- **Freesound.org** — search "F-16 engine", "jet cannon", "missile launch", "radar warning receiver"
  - Many CC0 / Attribution licensed recordings
  - https://freesound.org

- **ZapSplat** — royalty-free sound effects including aviation
  - https://www.zapsplat.com

- **DCS World community** — DCS forum users occasionally share RWR tones and cockpit sounds
  - Search the ED forums for "RWR sounds pack"

- **MSFS / X-Plane community** — some aircraft sound packs are redistributable

## Tips

- WAV files at 44.1 kHz or 48 kHz work best; the Web Audio API resamples automatically.
- Looped sounds (engine, growl, gun, rwr_lock) should loop cleanly — trim silence at start/end.
- Mono is fine for all sounds; stereo is supported but not required.
- The engine follows the flight model's spooled thrust, not the throttle lever, and each
  aircraft has a profile in `src/renderer/audio/AircraftAudio.ts` (`ENGINE_SOUND_PROFILES`):
  pitch, single/twin, turbine whine and afterburner weight. Retune per type there.
- Core loop `playbackRate` is `pitch × (0.8 idle → 1.2 military)`, so record/use the engine
  at a neutral mid-throttle pitch for best results. Twin-engine types play two detuned copies.
- Wind rush, high-alpha buffet and the afterburner light-off thump are synthesized; no files needed.
- Explosions are attenuated, low-passed and delayed (speed of sound, capped at 2.5 s) by distance.
