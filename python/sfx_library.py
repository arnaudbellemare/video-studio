#!/usr/bin/env python3
"""Build the built-in sound-effect library from CC0 packs.

usage: sfx_library.py SOURCE_DIR OUT_DIR

Converts every .ogg under SOURCE_DIR (Kenney CC0 packs) to 48 kHz mono WAV in
OUT_DIR and writes OUT_DIR/manifest.json with, per sound: id, file, pack,
license, duration and the measured peak (seconds from the file start), so the
mixer can land each sound's peak exactly on its event.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 48_000


def resample(x: np.ndarray, rate: int) -> np.ndarray:
    if rate == SR:
        return x
    n = int(round(len(x) * SR / rate))
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x)


def peak_time(x: np.ndarray) -> float:
    # Peak of a 5 ms RMS envelope: where the sound hits hardest.
    win = max(1, int(0.005 * SR))
    env = np.sqrt(np.convolve(x**2, np.ones(win) / win, mode="same"))
    return float(np.argmax(env) / SR)


def main() -> None:
    source, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    sounds = []
    for ogg in sorted(source.rglob("*.ogg")):
        pack = ogg.relative_to(source).parts[0]
        audio, rate = sf.read(ogg, always_2d=True)
        mono = resample(audio.mean(axis=1), rate)
        if not np.any(mono):
            continue
        sid = re.sub(r"[^a-z0-9]+", "-", f"{pack.replace('kenney_', '')}-{ogg.stem}".lower()).strip("-")
        wav = out / f"{sid}.wav"
        sf.write(wav, (mono / np.max(np.abs(mono)) * 0.89).astype(np.float32), SR, subtype="PCM_16")
        sounds.append({
            "id": sid,
            "file": wav.name,
            "pack": pack,
            "source": str(ogg.relative_to(source)),
            "license": "CC0-1.0 (Kenney, kenney.nl)",
            "duration": round(len(mono) / SR, 4),
            "peak": round(peak_time(mono), 4),
        })
    (out / "manifest.json").write_text(json.dumps({"sampleRate": SR, "sounds": sounds}, indent=1) + "\n")
    print(f"{len(sounds)} sounds -> {out}")


if __name__ == "__main__":
    main()
