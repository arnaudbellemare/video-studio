#!/usr/bin/env python3
"""Beat track with a clear drop, built on a template's beat grid.

usage: take_music.py OUT.wav BPM TOTAL_BEATS DROP_BEAT [TAIL_SECONDS]

  beats 0 .. DROP-8     soft filtered chords, a pulse on the offbeats
  DROP-8 .. DROP        hats, a snare roll doubling up, a riser, half a beat of air
  DROP                  kick, clap on 2 and 4, bass on the roots, pluck arpeggios
  TOTAL                 a final chord and a low hit, then the tail
Original synthesis (our own code; no samples). Beat 0 is at t = 0.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

spec = importlib.util.spec_from_file_location("v4", Path(__file__).with_name("generate-company-os-v4-music.py"))
v4 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v4)  # type: ignore[union-attr]
SR = v4.SR
PROGRESSION = ["Am", "F", "C", "G"]


def pad(freqs: list[float], seconds: float) -> np.ndarray:
    t = np.arange(int(seconds * SR)) / SR
    tone = sum(np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t + 0.3) for f in freqs)
    env = np.minimum(1, t / 0.25) * np.minimum(1, (seconds - t) / 0.3).clip(0)
    return tone * env / len(freqs)


def main() -> None:
    out = Path(sys.argv[1])
    bpm, total, drop = float(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
    tail = float(sys.argv[5]) if len(sys.argv) > 5 else 2.0
    beat = 60 / bpm
    at = lambda b: b * beat  # noqa: E731
    n = int((at(total) + tail) * SR)
    music = np.zeros(n)
    drums = np.zeros(n)

    # Build: one chord per bar, low-passed, getting brighter toward the drop.
    for bar in range(0, drop, 4):
        chord = PROGRESSION[(bar // 4) % 4]
        freqs = [v4.note(x) for x in v4.CHORDS[chord][:4]]
        brightness = 900 + 2600 * (bar / max(1, drop))
        v4.place(music, v4.fft_filter(pad(freqs, at(min(4, drop - bar))), high=brightness), at(bar), 0.5)
        for b in range(4):
            if bar + b < drop - 8:
                v4.place(drums, v4.hat(), at(bar + b + 0.5), 0.12)
    for b in range(max(0, drop - 8), drop):
        v4.place(drums, v4.hat(), at(b), 0.16)
        v4.place(drums, v4.hat(), at(b + 0.5), 0.12)
    roll_start = max(0, drop - 4)
    for i in range(16):  # snare roll: quarters, then eighths, then sixteenths
        step = 1 if i < 4 else 0.5 if i < 10 else 0.25
        pos = roll_start + (i if i < 4 else 4 + (i - 4) * 0.5 if i < 10 else 7 + (i - 10) * 0.25) * (4 / 8.5)
        if pos < drop - 0.5:
            v4.place(drums, v4.clap(), at(pos), 0.18 + 0.25 * i / 16)
        del step
    riser = v4.riser(at(4) - 0.5 * beat)
    v4.place(music, riser, at(drop - 4), 0.35)

    # Drop.
    for b in range(drop, total):
        v4.place(drums, v4.kick(), at(b), 0.9)
        v4.place(drums, v4.hat(), at(b + 0.5), 0.16)
        if (b - drop) % 2 == 1:
            v4.place(drums, v4.clap(), at(b), 0.5)
        chord = PROGRESSION[((b - drop) // 4) % 4]
        if (b - drop) % 4 == 0:
            v4.place(music, v4.bass(v4.note(v4.ROOTS[chord])), at(b), 0.55)
            v4.place(music, v4.fft_filter(pad([v4.note(x) for x in v4.CHORDS[chord][:4]], at(4)), high=5000), at(b), 0.35)
        notes = v4.CHORDS[chord][1:5]
        for s in range(2):
            v4.place(music, v4.pluck(v4.note(notes[(2 * (b - drop) + s) % 4]) * 2), at(b + s * 0.5), 0.22)
    v4.place(drums, v4.boom(), at(drop), 0.9)

    # End: final chord and a low hit on the last beat.
    last = PROGRESSION[((total - drop) // 4) % 4] if total > drop else "Am"
    v4.place(music, pad([v4.note(x) for x in v4.CHORDS[last][:4]], tail + beat) * 0.9, at(total), 0.5)
    v4.place(drums, v4.hit(), at(total), 0.6)

    mix = v4.reverb(music) * 0.35 + music + drums
    mix /= np.max(np.abs(mix)) + 1e-9
    sf.write(out, np.stack([mix, mix], axis=1).astype(np.float32) * 0.89, SR, subtype="PCM_16")
    print(f"{bpm:g} BPM, {total} beats, drop on beat {drop} ({at(drop):.3f}s) -> {out}")


if __name__ == "__main__":
    main()
