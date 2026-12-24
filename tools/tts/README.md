# Radio voice clips (offline authoring)

`generate.py` turns `catalog.json` and `cas11.json` into the WAV files under
`src/renderer/public/sounds/radio/` and into `src/renderer/audio/radioManifest.json`.
Both outputs are committed. The game and the npm build never run Python, load a
model or download anything.

## Set up (Windows x64, Python 3.12)

```sh
py -3.12 -m venv tools/tts/.venv
tools/tts/.venv/Scripts/python.exe -m pip install -r tools/tts/requirements.txt
mkdir -p tools/tts/models
base=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1
curl -L -o tools/tts/models/kokoro-v1.0.onnx $base/kokoro-v1.0.onnx   # about 326 MB
curl -L -o tools/tts/models/voices-v1.0.bin $base/voices-v1.0.bin     # about 28 MB
```

The venv and the model files are git-ignored. `generate.py` refuses to run unless
both model files match the SHA-256 recorded in `catalog.json`.

## Regenerate

```sh
tools/tts/.venv/Scripts/python.exe -I tools/tts/generate.py
npx vitest run RadioVoice Brief CasRadio
```

To change a line, edit `catalog.json`, or `cas11.json` for a CAS mission:
`phrase` is the comms text, `spoken` is what the voice is given ("niner",
"fife"). Both files use the same clip entries, and an id may appear only once
across them. Voice IDs and model hashes are in `catalog.json`. The
radio treatment (300 to 3600 Hz band, mild saturation, level match, no added
noise) is at the top of `generate.py`.

## Calls and clips

| Call | Comms text | Clips | Priority |
| --- | --- | --- | --- |
| Wingman shot, kill | `<callsign>: Fox 2`, `Guns`, `Splash one` | `wingman.fox2`, `wingman.guns`, `wingman.splash_one` | routine |
| Wingman lost | `<callsign>: Hit, ejecting!`, `Going down!` | `wingman.hit_ejecting`, `wingman.going_down` | urgent |
| Player kill | `<callsign>: Splash one` | `player.splash_one` | routine |
| AWACS contact | `AWACS: Bandit, BRA <bbb> for <nm>, angels <kft>` | `awacs.bandit_bra`, `awacs.digit_0` to `digit_9`, `awacs.for`, `awacs.angels` | urgent within 2 nm; keyed `awacs-contact` |
| AWACS missile | `AWACS: Incoming missile` | `awacs.incoming_missile` | urgent |
| Roadmap example (no caller yet) | `AWACS: Bandit, nose` | `awacs.bandit_nose` | caller's choice |
| Voice check only | fictional JTAC line | `jtac.sample` | caller's choice |
| JTAC 9-line, development tasking | `Axe 21: Line <n>. ...` | `jtac.brief_dev_line1` to `line9` | routine |
| JTAC 9-line, Open Field | `Axe 21: Line <n>. ...` | `jtac.brief_open_field_line1` to `line9` | routine |
| JTAC 9-line, Timber Edge | `Axe 21: Line <n>. ...` | `jtac.brief_timber_edge_line1` to `line9` | routine |
| JTAC 9-line, Timber Edge second tasking | `Axe 21: Line <n>. ...` | `jtac.brief_timber_column_line1` to `line9` | routine |
| JTAC 9-line, Depot Ridge | `Axe 21: Line <n>. ...` | `jtac.brief_depot_ridge_line1` to `line9` | routine |
| JTAC check fire | `Axe 21: Check fire, check fire, friendlies` | `jtac.check_fire` | checkfire |
| JTAC near miss of the friendlies | `Axe 21: Check fire! Friendlies <direction>, <distance>.`, where they are from the briefed target | `jtac.checkfire_friendlies`, the directions, the distances of the wrong-target call | checkfire |
| JTAC mark on its way | `Axe 21: Mark on the way` | `jtac.mark_on_the_way` | routine |
| JTAC mark down | `Axe 21: Mark on top. From mark, <direction> <distance>` | `jtac.mark_on_top`, `jtac.from_mark`, `jtac.dir_north` to `dir_north_west` (8), `jtac.m_50` to `m_500` in steps of 50 | routine |
| JTAC attack mistakes | `Axe 21: [Abort, abort, abort.] <reasons>.`, the reasons in the order off heading, below minimum, above maximum, restricted area, wrong ordnance, wrong target | `jtac.abort`; `jtac.why_heading`, `why_min`, `why_max`, `why_sector`, `why_ordnance` and `why_target`, each as `_mid` for a reason with another after it and `_end` for the last | urgent; abort when a mistake is repeated |
| JTAC wrong target | `Axe 21: Negative, wrong target. From that vehicle, target is <direction> <distance>.` for a held lock; `Negative! You are hitting the wrong target.` leads for a hit on its own; after other reasons or an abort the direction follows the reason | `jtac.wrong_lock`, `wrong_hit`, `from_vehicle`, the directions, `jtac.m_50` to `m_500`, `m_600` to `m_900` in steps of 100, `m_1000` to `m_9000` in steps of 1000 | urgent; abort for a repeated hit |
| JTAC damage report | `Axe 21: [No effect \| Damage only \| No targets destroyed.] [From hits, <direction> <distance>.] <n> <type> destroyed, <n> <type> remaining. [From the smoke, <direction> <distance>]`, with one reference at most | `jtac.no_effect`, `damage_only`, `no_targets_destroyed`, `count_1` to `count_6`, `unit_tank`, `unit_tanks`, `unit_truck`, `unit_trucks`, `unit_shelter`, `unit_shelters`, `destroyed`, `remaining`, `no_targets_remaining`, `from_smoke`; for a correction `jtac.from_hits`, the directions and the distances of the wrong-target call | routine |

A 9-line's comms text, spoken form and clip ids come from
`src/renderer/mission/cas/Brief.ts`; the short CAS calls are put together from
the parts in `src/renderer/mission/cas/CasCalls.ts`, and the calls about how an
attack is flown from those in `JtacCalls.ts`. After changing any of them, copy
the `phrase` and `spoken` values into the catalog and regenerate;
`Brief.test.ts`, `CasRadio.test.ts` and `JtacCalls.test.ts` fail until they agree. The kneeboard restrictions and remarks are not spoken.

Text-only or partial variants:

- Callsigns are shown but not spoken: the audio is the phrase after the colon,
  so any wingman or player callsign works.
- An AWACS contact whose bearing, range or altitude is not a whole number from
  0 to 999 (a negative altitude, say) plays no audio and shows the full line.
- A call whose clip is missing or will not decode shows its text and holds the
  channel for three seconds.
- Tower and ground replies (`towerReply`) still use the browser's speech
  synthesis. They are not part of this catalog.

## Check a package

```sh
npm run build && npm run dist:win
node scripts/verify-radio-package.cjs release/win-unpacked
node tools/radio-smoke/run.cjs            # plays every clip in the packaged game, muted, prints evidence
node tools/radio-smoke/brief.cjs          # flies Open Field's 9-line, muted, and checks its order
node tools/radio-smoke/combat.cjs         # flies CAP with Wingman, muted, and checks the combat calls
tools/radio-smoke/listen.cmd              # same game with buttons, for listening
```

## Provenance and licences

| Component | Version | Source | Licence |
| --- | --- | --- | --- |
| Kokoro-82M model and voices | v1.0 weights, release `model-files-v1.1` | https://huggingface.co/hexgrad/Kokoro-82M , ONNX export from https://github.com/thewh1teagle/kokoro-onnx | Apache-2.0 (model card) |
| kokoro-onnx | 0.6.1 | https://github.com/thewh1teagle/kokoro-onnx | MIT |
| espeakng-loader | 0.2.4 | https://github.com/thewh1teagle/espeakng-loader | MIT (repository; the wheel declares none) |
| eSpeak NG (bundled inside espeakng-loader) | as shipped in 0.2.4 | https://github.com/espeak-ng/espeak-ng | GPL-3.0 |
| phonemizer | 3.6.0 | https://github.com/bootphon/phonemizer | GPL-3.0-or-later |
| onnxruntime | 1.32.0 | https://github.com/microsoft/onnxruntime | MIT |
| numpy | 2.5.5 | https://numpy.org | BSD-3-Clause and others (see its metadata) |
| protobuf, joblib, cloudpickle | see requirements.txt | PyPI | BSD-3-Clause |
| attrs, dlinfo | see requirements.txt | PyPI | MIT |
| flatbuffers | 26.12.11 | PyPI | Apache-2.0 |
| packaging | 26.4 | PyPI | Apache-2.0 or BSD-2-Clause |
| typing_extensions | 4.16.0 | PyPI | PSF-2.0 |

Only the generated WAV files ship with the game. The GPL components are tools
that run on the author's machine; no part of them is distributed with FSim.
