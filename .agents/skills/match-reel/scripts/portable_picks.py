#!/usr/bin/env python3
"""Rewrite picks that point at locally cut clips into source URLs and source times, for keeping with a report.

usage: portable_picks.py picks.json out.json segs.txt [segs.txt ...]

segs.txt lines are cut_sources.sh input (name|url|start_s|duration_s); a clip is <dir>/<name>/clip.mp4.
Still picks keep their own "url" field if they have one; otherwise their file name is kept as "local_name".
"""
import json
import os
import sys

picks = json.load(open(sys.argv[1]))
segs = {}
for path in sys.argv[3:]:
    for line in open(path):
        if line.strip():
            name, url, start, _ = line.strip().split("|")
            segs[name] = (url, float(start))

out = {}
for slot, pick in sorted(picks.items()):
    if pick.get("still"):
        entry = {k: v for k, v in pick.items() if k != "src"}
        entry.setdefault("local_name", os.path.basename(pick["src"]))
    else:
        name = os.path.basename(os.path.dirname(pick["src"]))
        if name not in segs:
            sys.exit(f"{slot}: {pick['src']} is not a cut_sources.sh clip listed in the segs files")
        url, start = segs[name]
        entry = {"source": name, "url": url, "source_time_s": round(start + pick["in"], 3), "clip_in_s": pick["in"]}
        entry.update({k: v for k, v in pick.items() if k not in ("src", "in")})
    out[slot] = entry
json.dump(out, open(sys.argv[2], "w"), indent=1)
print(f"{len(out)} picks -> {sys.argv[2]}")
