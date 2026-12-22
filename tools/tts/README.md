# Radio voice clips (offline authoring)

`generate.py` turns `catalog.json` into the WAV files under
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
npx vitest run src/renderer/audio/RadioVoice.test.ts
```

To change a line, edit `catalog.json`: `phrase` is the comms text, `spoken` is
what the voice is given ("niner", "fife"). Voice IDs are under `voices`. The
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

A 9-line's comms text, spoken form and clip ids come from
`src/renderer/mission/cas/Brief.ts`. After changing a tasking, copy its `phrase`
and `spoken` values into `catalog.json` and regenerate; `Brief.test.ts` fails
until the three agree. The kneeboard restrictions and remarks are not spoken.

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
node tools/radio-smoke/run.cjs            # drives the packaged game, prints evidence
node tools/radio-smoke/brief.cjs          # flies the development 9-line, muted, and checks its order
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
