#!/usr/bin/env python3
"""Build frame-exact caption tracks from an EDL.

usage: build_tracks.py edl.json out-dir

edl["texts"]: [{"text", "start_f", "end_f" (exclusive), "style": name, "blend": "difference"|"normal"}]
edl["styles"]: {name: {"font", "size", "rgb", "center_y"}}
Writes:
  out-dir/diff.mp4         black frames with text, for blend=difference (every frame of the reel)
  out-dir/over/%04d.png    transparent frames with text, for a normal overlay (every frame of the reel)
"""
import json
import os
import subprocess
import sys

edl = json.load(open(sys.argv[1]))
out = os.path.abspath(sys.argv[2])
here = os.path.dirname(os.path.abspath(__file__))
fps = edl["fps"]
total = round(edl["duration"] * fps)
glyphs = os.path.join(out, "glyphs")
for d in (glyphs, os.path.join(out, "diff"), os.path.join(out, "over")):
    os.makedirs(d, exist_ok=True)

items, diff_at, over_at = [], ["black"] * total, ["clear"] * total
for i, t in enumerate(edl["texts"]):
    style = edl["styles"][t["style"]]
    normal = t.get("blend", "difference") == "normal"
    gid = f"t{i:03d}"
    items.append({"id": gid, "text": t["text"], **style, "bg": "clear" if normal else "black"})
    for f in range(t["start_f"], min(t["end_f"], total)):
        (over_at if normal else diff_at)[f] = gid

spec = os.path.join(out, "spec.json")
json.dump({"width": edl["width"], "height": edl["height"], "items": items}, open(spec, "w"))
subprocess.run(["swift", os.path.join(here, "render_text.swift"), spec, glyphs], check=True, capture_output=True)

for kind, at in (("diff", diff_at), ("over", over_at)):
    for f, gid in enumerate(at):
        link = os.path.join(out, kind, f"{f:04d}.png")
        if os.path.lexists(link):
            os.remove(link)
        os.symlink(os.path.join(glyphs, f"{gid}.png"), link)
subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-framerate", str(fps), "-i",
                os.path.join(out, "diff", "%04d.png"), "-frames:v", str(total), "-c:v", "libx264", "-crf", "10",
                "-pix_fmt", "yuv444p", os.path.join(out, "diff.mp4")], check=True)
print(f"{len(items)} texts, {total} frames -> {out}")
