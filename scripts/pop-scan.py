#!/usr/bin/env python3
"""Scan a video for single-frame pops: frame-to-frame change that spikes to more
than 3x its neighbours (a layer flashing in for one frame, a missed z-index).

usage: pop-scan.py VIDEO.mp4 [RATIO=3]
Prints suspicious frames (index, seconds, change, neighbour median); exit 1 if any.
"""

import subprocess
import sys

import numpy as np

path = sys.argv[1]
ratio = float(sys.argv[2]) if len(sys.argv) > 2 else 3.0
probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", path], capture_output=True, text=True, check=True).stdout.strip().strip(",")
num, den = (int(x) for x in probe.split("/"))
fps = num / den
w, h = 240, 136
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", f"scale={w}:{h},format=gray", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
frames = np.frombuffer(raw, dtype=np.uint8).reshape(-1, h, w).astype(np.float32)
diff = np.abs(np.diff(frames, axis=0)).mean(axis=(1, 2))
flagged = []
for i in range(2, len(diff) - 2):
    neighbours = np.median(np.concatenate([diff[i - 2 : i], diff[i + 1 : i + 3]]))
    # A pop is a spike that is not part of a sustained move: large, and far above its neighbours.
    if diff[i] > 1.0 and diff[i] > ratio * max(neighbours, 0.15):
        flagged.append((i + 1, (i + 1) / fps, diff[i], neighbours))
print(f"{len(frames)} frames at {fps:g} fps; {len(flagged)} suspicious")
for index, t, d, n in flagged:
    print(f"  frame {index:5d}  {t:7.3f}s  change {d:6.2f}  neighbours {n:6.2f}")
sys.exit(1 if flagged else 0)
