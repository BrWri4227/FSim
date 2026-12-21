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
