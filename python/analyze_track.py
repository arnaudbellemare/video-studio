#!/usr/bin/env python3
"""Beat grid and drop of an uploaded track.

usage: analyze_track.py IN.(wav|mp3|...) -> JSON on stdout:
  {"duration", "bpm", "beats": [seconds...], "drop": seconds, "dropBeat": index}

Tempo: autocorrelation of a spectral-flux onset envelope between 70 and 180 BPM
(folded into 90-150). Phase: the grid offset with the most onset energy. Drop: the
beat where one bar of low end (< 120 Hz) jumps over the bar before and stays up,
snapped to the strongest low-band onset, then refined in 20 ms windows of
low-passed energy (the grid alone can be off). Needs ffmpeg to decode audio.
"""

from __future__ import annotations

import json
import subprocess
import sys

import numpy as np

SR = 22_050
HOP = 256


def load(path: str) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def main() -> None:
    x = load(sys.argv[1])
    frames = 1 + (len(x) - 2048) // HOP
    window = np.hanning(2048)
    spec = np.abs(np.stack([np.fft.rfft(x[i * HOP : i * HOP + 2048] * window) for i in range(frames)]))
    flux = np.maximum(0, np.diff(np.log1p(spec), axis=0)).sum(axis=1)
    flux = np.concatenate([[0], flux])
    flux = (flux - flux.mean()) / (flux.std() + 1e-9)
    fps = SR / HOP
    # Low-band onsets (kicks, bass, booms) sit on the beat; hats often sit off it.
    bins = np.fft.rfftfreq(2048, 1 / SR)
    low_flux = np.maximum(0, np.diff(np.log1p(spec[:, bins < 200]), axis=0)).sum(axis=1)
    low_flux = np.concatenate([[0], low_flux])
    low_flux = (low_flux - low_flux.mean()) / (low_flux.std() + 1e-9)

    lags = np.arange(int(fps * 60 / 180), int(fps * 60 / 70) + 1)
    ac = np.array([np.dot(flux[:-lag], flux[lag:]) / (len(flux) - lag) for lag in lags])
    bpm = 60 * fps / lags[int(np.argmax(ac))]
    while bpm < 90:
        bpm *= 2
    while bpm > 150:
        bpm /= 2

    # Refine tempo and phase together: the grid whose beats land on the most
    # onset energy (linear interpolation between envelope frames).
    positions = np.arange(len(flux))
    def grid_score(period: float, offset: float) -> float:
        points = np.arange(offset, len(flux) - 1, period)
        return float(np.interp(points, positions, flux).mean())
    best = (-np.inf, bpm, 0.0)
    for candidate in np.arange(bpm * 0.96, bpm * 1.04, 0.05):
        period = fps * 60 / candidate
        for offset in np.arange(0, period, 0.25):
            score = grid_score(period, offset)
            if score > best[0]:
                best = (score, candidate, offset)
    _, bpm, offset = best
    if abs(bpm - round(bpm)) < 0.6:  # produced music is almost always a whole BPM
        bpm = float(round(bpm))
    period = fps * 60 / bpm
    # Phase from the low band, so offbeat hats cannot pull the grid half a beat.
    offset = max(np.arange(0, period, 0.25), key=lambda o: float(np.interp(np.arange(o, len(low_flux) - 1, period), positions, low_flux).mean()))
    # An STFT frame's time is its window's centre, not its start.
    first = offset / fps + 1024 / SR
    beat = 60 / bpm
    beats = np.arange(first, len(x) / SR, beat)

    freqs = np.fft.rfftfreq(2048, 1 / SR)
    low = spec[:, freqs < 120].sum(axis=1)
    frame_of = lambda t: min(len(low) - 1, max(0, int(t * fps - 1024 / HOP)))  # noqa: E731
    mean = lambda a, b: low[frame_of(beats[a]) : max(frame_of(beats[a]) + 1, frame_of(beats[b]))].mean() + 1e-6  # noqa: E731
    best, drop_beat = -np.inf, 0
    # The drop: the beat where one bar of low end jumps over the bar before and
    # stays up through the next bar (a riser or snare roll does not).
    for i in range(4, len(beats) - 8):
        rise = np.log(mean(i, i + 4) / mean(i - 4, i)) + 0.5 * np.log(mean(i + 4, i + 8) / mean(i - 4, i))
        if rise > best:
            best, drop_beat = rise, i
    # Snap to the beat with the strongest low-band onset within a bar of it.
    near = range(max(0, drop_beat - 4), min(len(beats), drop_beat + 5))
    drop_beat = max(near, key=lambda b: low_flux[max(0, frame_of(beats[b]) - 1) : frame_of(beats[b]) + 3].max())
    # Never trust the grid alone: find the exact jump in low-passed energy in
    # 20 ms windows within 0.3 s of the grid's drop beat.
    lowpassed = np.fft.irfft(np.fft.rfft(x) * (np.fft.rfftfreq(len(x), 1 / SR) < 150), len(x))
    grid_drop = float(beats[drop_beat])
    win = int(0.02 * SR)
    times = np.arange(max(0.0, grid_drop - 0.3), grid_drop + 0.3, 0.02)
    level = np.array([10 * np.log10((lowpassed[int(t * SR) : int(t * SR) + win] ** 2).mean() + 1e-12) for t in times])
    jumps = np.diff(level)
    drop = float(times[int(np.argmax(jumps)) + 1]) if len(jumps) else grid_drop
    print(json.dumps({"duration": round(len(x) / SR, 3), "bpm": round(float(bpm), 2), "beats": [round(float(b), 3) for b in beats], "drop": round(drop, 3), "gridDrop": round(grid_drop, 3), "dropBeat": int(drop_beat)}))


if __name__ == "__main__":
    main()
