#!/usr/bin/env python3
"""Score how closely edits follow a reference reel's timeline.

usage: compare.py edl.json reference.mp4 name=video.mp4 [name=video.mp4 ...]

For the reference and each video:
  frames  decoded frame count, against the edl's duration x fps
  cuts    the edl's slot boundaries where the video visibly cuts (scene-score peak within +/-1 frame)
A cut placed exactly on the right frame still scores a miss when the two shots look alike (dark into
dark, one banknote into another); the reference's own score shows how many boundaries are soft.
"""
import json
import re
import subprocess
import sys

edl = json.load(open(sys.argv[1]))
ref = sys.argv[2]
videos = [("reference", ref)] + [tuple(a.split("=", 1)) for a in sys.argv[3:]]
FPS = edl["fps"]
expected = round(edl["duration"] * FPS)


def decoded_frames(path):
    err = subprocess.run(["ffmpeg", "-hide_banner", "-i", path, "-map", "0:v:0", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    return int(re.findall(r"frame=\s*(\d+)", err)[-1])


def cut_frames(path, threshold=0.2):
    out = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", path, "-vf",
                          "select='gte(scene,0)',metadata=print:file=-", "-f", "null", "-"],
                         capture_output=True, text=True).stdout
    s = [float(x) for x in re.findall(r"scene_score=([0-9.]+)", out)]
    return {i for i, v in enumerate(s) if v > threshold and v >= max(s[max(0, i - 2):i + 3])}


boundaries = sorted({round(s["start"] * FPS) for s in edl["slots"]} - {0})
print(f"{len(boundaries)} slot boundaries, {expected} frames expected")
for name, path in videos:
    cuts = cut_frames(path)
    hit = [b for b in boundaries if {b - 1, b, b + 1} & cuts]
    missed = ", ".join(f"{b / FPS:.2f}" for b in boundaries if b not in hit) or "none"
    n = decoded_frames(path)
    flag = "" if n == expected else f"  <-- expected {expected}"
    print(f"  {name:<10} frames {n}{flag}; cuts at {len(hit)}/{len(boundaries)} boundaries; missed {missed}")
