#!/usr/bin/env python3
"""Cut a reel to a reference timeline.

usage: assemble.py edl.json picks.json tracks-dir out.mp4

edl.json   : the reference's slots, text and strobe frames (format in SKILL.md). Optional "grade": an ffmpeg
             filter chain applied to every shot (default: light film grain and vignette).
picks.json : {"s01": {"src": "<file or http(s) mp4>", "in": 12.3, "speed": 1.0, "hflip": false, "extra": "<filters>"}}
             one entry per "shot" slot; transition slots reuse the pick of the slot named in "into".
             A still image: {"src": "<jpg/png>", "still": true, "zoom": [z0, z1], "center": [cx, cy] (0-1),
             "rotate": [deg0, deg1], "mono": true} moves a camera over the image across the slot.
tracks-dir : output of build_tracks.py: diff.mp4 (difference-blend text) and over/%04d.png (normal-blend text).
Each slot becomes an exact number of frames, so cuts land on the reference's frames. Fails unless the
output decodes to exactly duration x fps frames.
"""
import json
import os
import re
import subprocess
import sys

edl_path, picks_path, tracks_dir, out_path = sys.argv[1:5]
edl = json.load(open(edl_path))
picks = json.load(open(picks_path))
FPS, W, H = edl["fps"], edl["width"], edl["height"]
work = os.path.join(os.path.dirname(os.path.abspath(out_path)), "segments")
os.makedirs(work, exist_ok=True)

FIT = f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1"
GRADE = edl.get("grade", "eq=contrast=1.06:saturation=0.92,noise=alls=7:allf=t+u,vignette=PI/5")


def frames(slot):
    return round(slot["end"] * FPS) - round(slot["start"] * FPS)


def run(args):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f"ffmpeg failed: {' '.join(args)}\n{r.stderr}")


def source_args(pick, lead=0.0):
    start = max(0.0, pick["in"] - lead)
    return ["-ss", f"{start:.3f}", "-i", pick["src"]]


def shot_filter(pick, extra=""):
    speed = pick.get("speed", 1.0)
    chain = [f"setpts=PTS/{speed}" if speed != 1.0 else None, "hflip" if pick.get("hflip") else None,
             f"fps={FPS}", FIT, extra or None, GRADE, "format=yuv420p"]
    return ",".join(c for c in chain if c)


def encode(inputs, vf, n, out):
    run([*inputs, "-an", "-vf", vf, "-frames:v", str(n), "-r", str(FPS), "-c:v", "libx264", "-crf", "14",
         "-preset", "veryfast", "-pix_fmt", "yuv420p", out])


segments = []
for i, slot in enumerate(edl["slots"]):
    n = frames(slot)
    out = os.path.join(work, f"{i:02d}_{slot['id']}.mp4")
    kind = slot["kind"]
    dur = n / FPS
    if kind == "shot" and picks[slot["id"]].get("still"):
        pick = picks[slot["id"]]
        z0, z1 = pick.get("zoom", [1.0, 1.1])
        cx, cy = pick.get("center", [0.5, 0.5])
        r0, r1 = pick.get("rotate", [0, 0])
        move = (f"scale=1920:-2,zoompan=z='{z0}+({z1}-{z0})*on/{n}':x='iw*{cx}-iw/zoom/2':y='ih*{cy}-ih/zoom/2'"
                f":d={n}:s={W}x{H}:fps={FPS},rotate=a='({r0}+({r1}-({r0}))*n/{n})*PI/180':fillcolor=black,setsar=1")
        chain = [move, "hue=s=0" if pick.get("mono") else None, pick.get("extra"), GRADE, "format=yuv420p"]
        encode(["-loop", "1", "-i", pick["src"]], ",".join(c for c in chain if c), n, out)
    elif kind == "shot":
        pick = picks[slot["id"]]
        encode(source_args(pick), shot_filter(pick, pick.get("extra", "")), n, out)
    elif kind == "white":
        encode(["-f", "lavfi", "-i", f"color=c=0xF4F2EE:s={W}x{H}:r={FPS}"],
               f"noise=alls=5:allf=t,format=yuv420p", n, out)
    elif kind == "black":
        encode(["-f", "lavfi", "-i", f"color=c=0x0B0B0C:s={W}x{H}:r={FPS}"],
               f"noise=alls=5:allf=t,format=yuv420p", n, out)
    elif kind == "wipe_in":
        # White sheet smeared sideways, the next shot showing through only as dark streaks; hard cut after.
        pick = picks[slot["into"]]
        encode(source_args(pick, lead=dur),
               shot_filter(pick, "gblur=sigma=60:sigmaV=1.5,eq=brightness=0.45:contrast=1.6"), n, out)
    elif kind == "streak":
        # Light streaks on black: the next shot, crushed and smeared horizontally.
        pick = picks[slot["into"]]
        encode(source_args(pick, lead=dur),
               shot_filter(pick, "gblur=sigma=70:sigmaV=0.6,eq=brightness=-0.25:contrast=2.2"), n, out)
    elif kind == "glitch":
        # Dark, blocky smear of the next shot.
        pick = picks[slot["into"]]
        encode(source_args(pick, lead=dur),
               shot_filter(pick, f"scale={W // 10}:{H // 10}:flags=neighbor,scale={W}:{H}:flags=neighbor,"
                                 "gblur=sigma=25:sigmaV=0.5,curves=all='0/0 0.75/0.04 1/0.45'"), n, out)
    else:
        raise SystemExit(f"unknown slot kind {kind}")
    segments.append(out)
    print(f"{slot['id']:>4} {kind:<8} {n:3d}f  {slot['start']:6.3f}-{slot['end']:6.3f}", flush=True)

# Segments are decoded and joined with the concat filter: stream-copy joining of separately encoded
# segments lost frames on decode. Difference-blend text: white/yellow over dark, inverted over bright.
# Every input goes onto one 1/FPS clock (settb + setpts=N) so the blend pairs frame n with frame n;
# with mixed timebases, rounding made it reuse the previous text frame.
total = round(edl["duration"] * FPS)
inputs = [a for s in segments for a in ("-i", s)] + ["-i", os.path.join(tracks_dir, "diff.mp4"),
                                                      "-framerate", str(FPS), "-i", os.path.join(tracks_dir, "over", "%04d.png")]
k = len(segments)
graph = ("".join(f"[{i}:v]" for i in range(k)) + f"concat=n={k}:v=1:a=0,settb=1/{FPS},setpts=N,format=gbrp[a];"
         f"[{k}:v]settb=1/{FPS},setpts=N,format=gbrp[b];[a][b]blend=all_mode=difference[d];"
         # Normal-blend text (e.g. a coloured word) on top, one RGBA frame per reel frame.
         f"[{k + 1}:v]settb=1/{FPS},setpts=N,format=rgba[o];[d][o]overlay=format=auto")
inverts = edl.get("invert_frames", [])
if inverts:
    # Whole-frame inversion strobe, text included, as in the reference.
    graph += ",negate=enable='" + "+".join(f"eq(n,{f})" for f in inverts) + "'"
graph += ",format=yuv420p[v]"
run([*inputs, "-filter_complex", graph, "-map", "[v]", "-frames:v", str(total), "-r", str(FPS),
     "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out_path])
got = subprocess.run(["ffmpeg", "-hide_banner", "-i", out_path, "-f", "null", "-"], capture_output=True, text=True).stderr
frames_out = int(re.findall(r"frame=\s*(\d+)", got)[-1])
if frames_out != total:
    raise SystemExit(f"output has {frames_out} frames, expected {total}")
print("wrote", out_path)
