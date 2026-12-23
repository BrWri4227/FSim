"""Regenerate the shipped radio clips and their manifest from catalog.json and
cas11.json. catalog.json also holds the voices and model hashes.

Authoring tool only: the game plays the committed WAV files and never runs this.
Run from any directory with the pinned environment (see README.md):

    tools/tts/.venv/Scripts/python.exe -I tools/tts/generate.py
"""
import hashlib
import json
import math
import sys
import wave
from pathlib import Path

import numpy as np
import onnxruntime
from kokoro_onnx import Kokoro

TOOL = Path(__file__).resolve().parent
ROOT = TOOL.parents[1]
MODELS = TOOL / "models"
CLIPS = ROOT / "src/renderer/public/sounds/radio"
MANIFEST = ROOT / "src/renderer/audio/radioManifest.json"
# Clips added beside catalog.json: the same clip schema, the same voices.
EXTRA_CATALOGS = ["cas11.json"]

# Light radio treatment: band limit, gentle saturation, level match. Deliberately
# mild and without added noise, so grid digits and call signs stay intelligible.
HIGHPASS_HZ = 300
LOWPASS_HZ = 3600
DRIVE = 1.6
TARGET_RMS = 10 ** (-18 / 20)
PEAK_CEILING = 10 ** (-2 / 20)
EDGE_PAD_SEC = 0.025


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def verify_models(expected):
    for name, want in expected.items():
        path = MODELS / name
        if not path.is_file():
            sys.exit(f"Missing model file {path}. See tools/tts/README.md.")
        got = sha256(path)
        if got != want:
            sys.exit(f"SHA-256 mismatch for {name}: expected {want}, got {got}")


def biquad(samples, rate, cutoff, kind):
    """Second-order Butterworth section (RBJ cookbook coefficients)."""
    w = 2 * math.pi * cutoff / rate
    alpha = math.sin(w) / math.sqrt(2)
    cos = math.cos(w)
    if kind == "highpass":
        b0 = b2 = (1 + cos) / 2
        b1 = -(1 + cos)
    else:
        b0 = b2 = (1 - cos) / 2
        b1 = 1 - cos
    a0, a1, a2 = 1 + alpha, -2 * cos, 1 - alpha
    out = np.empty_like(samples)
    x1 = x2 = y1 = y2 = 0.0
    for i, x in enumerate(samples.tolist()):
        y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
        out[i] = y
        x2, x1, y2, y1 = x1, x, y1, y
    return out


def trim(samples, rate):
    loud = np.flatnonzero(np.abs(samples) > 0.01 * np.abs(samples).max())
    pad = int(EDGE_PAD_SEC * rate)
    body = samples[loud[0]:loud[-1] + 1]
    fade = min(len(body) // 2, int(0.005 * rate))
    ramp = np.linspace(0, 1, fade)
    body = body.copy()
    body[:fade] *= ramp
    body[-fade:] *= ramp[::-1]
    return np.concatenate([np.zeros(pad), body, np.zeros(pad)])


def radio(samples, rate):
    x = np.asarray(samples, dtype=np.float64)
    x = x / max(np.abs(x).max(), 1e-9)
    x = biquad(biquad(x, rate, HIGHPASS_HZ, "highpass"), rate, LOWPASS_HZ, "lowpass")
    x = np.tanh(DRIVE * x) / math.tanh(DRIVE)
    x = trim(x, rate)
    rms = math.sqrt(float(np.mean(x * x)))
    gain = min(TARGET_RMS / rms, PEAK_CEILING / np.abs(x).max())
    return x * gain


def write_wav(path, samples, rate):
    pcm = np.round(samples * 32767).astype("<i2")
    with wave.open(str(path), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(rate)
        out.writeframes(pcm.tobytes())


def synthesize(spoken, voice):
    """The model draws random noise. Seeding before each new session makes a clip
    depend only on its own inputs, so regenerating leaves unchanged lines alone."""
    onnxruntime.set_seed(0)
    kokoro = Kokoro(str(MODELS / "kokoro-v1.0.onnx"), str(MODELS / "voices-v1.0.bin"))
    return kokoro.create(spoken, voice=voice["voice"], speed=voice["speed"], lang=voice["lang"])


def read_json(name):
    return json.loads((TOOL / name).read_text(encoding="utf-8"))


def main():
    catalog = read_json("catalog.json")
    clips = catalog["clips"] + [clip for name in EXTRA_CATALOGS for clip in read_json(name)["clips"]]
    ids = [clip["id"] for clip in clips]
    repeated = sorted({i for i in ids if ids.count(i) > 1})
    if repeated:
        sys.exit(f"Duplicate clip ids across the catalogs: {', '.join(repeated)}")
    verify_models(catalog["models"])

    CLIPS.mkdir(parents=True, exist_ok=True)
    entries = []
    sample_rate = None
    for clip in clips:
        voice = catalog["voices"][clip["speaker"]]
        audio, rate = synthesize(clip["spoken"], voice)
        sample_rate = rate
        samples = radio(audio, rate)
        file = f"{clip['id']}.wav"
        write_wav(CLIPS / file, samples, rate)
        entries.append({
            "id": clip["id"],
            "speaker": clip["speaker"],
            "voice": voice["voice"],
            "phrase": clip["phrase"],
            "spoken": clip["spoken"],
            "file": file,
            "durationSec": round(len(samples) / rate, 3),
            "sha256": sha256(CLIPS / file),
        })
        print(f"{clip['id']:24s} {voice['voice']:12s} {entries[-1]['durationSec']:6.3f}s")

    keep = {entry["file"] for entry in entries}
    for stale in CLIPS.glob("*.wav"):
        if stale.name not in keep:
            stale.unlink()

    manifest = {
        "version": 1,
        "sampleRate": sample_rate,
        "directory": "radio/",
        "source": {
            "model": "Kokoro-82M (ONNX export)",
            "release": catalog["release"],
            "models": catalog["models"],
        },
        "clips": entries,
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
