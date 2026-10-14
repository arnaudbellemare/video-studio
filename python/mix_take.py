#!/usr/bin/env python3
"""Mix a take film's soundtrack: music plus one sound effect per event.

usage: mix_take.py OUT.wav CONFIG_JSON
CONFIG_JSON (a JSON string or a path to one):
  {"duration": s, "sfxDir": dir, "music": {"path": p, "offset": s, "gain": g} | null,
   "events": [{"at": s, "sound": id, "gain": g}]}
Each effect is placed so its measured peak (sfxDir/manifest.json) lands on `at`.
The music starts `offset` seconds into its file at t = 0 (so its drop can land on
the film's drop). Loudness is normalized afterwards by the pipeline (loudnorm).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 48_000


def read(path: Path) -> np.ndarray:
    audio, rate = sf.read(path, always_2d=True)
    mono = audio.mean(axis=1)
    if rate != SR:
        n = int(round(len(mono) * SR / rate))
        mono = np.interp(np.linspace(0, len(mono) - 1, n), np.arange(len(mono)), mono)
    return mono


def main() -> None:
    out = Path(sys.argv[1])
    arg = sys.argv[2]
    config = json.loads(Path(arg).read_text() if not arg.lstrip().startswith("{") else arg)
    n = int(config["duration"] * SR)
    mix = np.zeros(n)
    music = config.get("music")
    if music:
        track = read(Path(music["path"]))
        start = int(music.get("offset", 0) * SR)
        if start < 0:
            track = np.concatenate([np.zeros(-start), track])
            start = 0
        seg = track[start : start + n]
        fade = min(len(seg), int(1.5 * SR))
        seg = seg.copy()
        seg[len(seg) - fade :] *= np.linspace(1, 0, fade)
        mix[: len(seg)] += seg * music.get("gain", 0.7)
    sfx_dir = Path(config["sfxDir"])
    manifest = {s["id"]: s for s in json.loads((sfx_dir / "manifest.json").read_text())["sounds"]}
    cache: dict[str, np.ndarray] = {}
    for event in config.get("events", []):
        sound = manifest.get(event["sound"])
        if not sound:
            raise SystemExit(f"unknown sound {event['sound']}")
        x = cache.setdefault(sound["id"], read(sfx_dir / sound["file"]))
        i = int(round((event["at"] - sound["peak"]) * SR))
        if i < 0:
            x, i = x[-i:], 0
        m = min(len(x), n - i)
        if m > 0:
            mix[i : i + m] += x[:m] * event.get("gain", 0.5)
    peak = np.max(np.abs(mix)) + 1e-9
    if peak > 0.95:
        mix *= 0.95 / peak
    sf.write(out, np.stack([mix, mix], axis=1).astype(np.float32), SR, subtype="PCM_16")
    print(f"{len(config.get('events', []))} events, music {'on' if music else 'off'} -> {out}")


if __name__ == "__main__":
    main()
