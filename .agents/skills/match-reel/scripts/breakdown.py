#!/usr/bin/env python3
"""Read a reference reel: cuts, contact sheets, text bands, text measurements, dry-run picks.

usage:
  breakdown.py probe  ref.mp4                          size, fps, frame count, audio or not
  breakdown.py cuts   ref.mp4 [--min 0.18]             frames where the picture changes (scene-score peaks)
  breakdown.py sheet  ref.mp4 out.png [--fps 10] [--cols 10] [--width 176]
                                                       contact sheet; tile k is frame round(k * 30 / fps)
  breakdown.py band   ref.mp4 out.png --y Y --h H [--cols 10]
                                                       every frame's horizontal band y..y+h, 10 per row:
                                                       tile index = frame number, for pinning words to frames
  breakdown.py strips out.png clip.mp4[:step] ...      one row per clip, a frame every `step` s (default 1)
  breakdown.py measure ref.mp4 --frame N --box x0,y0,x1,y1 --text white|R,G,B
                                                       extent and colour of text pixels in a box
  breakdown.py measure-png glyph.png [--box ...]       extent of opaque or bright pixels in a rendered glyph
  breakdown.py selfpicks edl.json ref.mp4 > picks.json picks that use the reference as its own source (dry run)
"""
import argparse
import json
import re
import subprocess
import sys


def ffmpeg(*args, capture=False):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], capture_output=True)
    if r.returncode != 0:
        sys.exit(r.stderr.decode(errors="replace"))
    return r.stdout if capture else None


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                          "stream=codec_type,width,height,r_frame_rate:format=duration", "-of", "json", path],
                         capture_output=True, text=True, check=True).stdout
    info = json.loads(out)
    video = next(s for s in info["streams"] if s["codec_type"] == "video")
    num, den = (int(x) for x in video["r_frame_rate"].split("/"))
    fps = num / den
    duration = float(info["format"].get("duration", 0))  # stills have none
    frames = int(re.findall(r"frame=\s*(\d+)", subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", path, "-map", "0:v:0", "-f", "null", "-"],
        capture_output=True, text=True).stderr)[-1])
    return {"width": video["width"], "height": video["height"], "fps": fps, "duration": duration,
            "frames": frames, "audio": any(s["codec_type"] == "audio" for s in info["streams"])}


def scene_scores(path):
    out = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", path, "-vf",
                          "select='gte(scene,0)',metadata=print:file=-", "-f", "null", "-"],
                         capture_output=True, text=True).stdout
    return [float(x) for x in re.findall(r"scene_score=([0-9.]+)", out)]


def raw_frame(path, n, w, h):
    return ffmpeg("-i", path, "-vf", f"select=eq(n\\,{n})", "-frames:v", "1", "-f", "rawvideo",
                  "-pix_fmt", "rgba", "-", capture=True)[: w * h * 4]


def extent(buf, w, box, keep):
    x0, y0, x1, y1 = box
    xs, ys, cols = [], [], []
    for y in range(y0, y1):
        row = y * w
        for x in range(x0, x1):
            p = buf[(row + x) * 4:(row + x) * 4 + 4]
            if keep(p):
                xs.append(x)
                ys.append(y)
                cols.append(p[:3])
    if not xs:
        return None
    bright = sorted(cols, key=sum)[-max(1, len(cols) // 5):]
    rgb = [sum(c[i] for c in bright) // len(bright) for i in range(3)]
    return {"x": [min(xs), max(xs)], "y": [min(ys), max(ys)], "w": max(xs) - min(xs) + 1,
            "h": max(ys) - min(ys) + 1, "centre_y": (min(ys) + max(ys)) / 2, "rgb": rgb, "pixels": len(xs)}


def text_test(spec):
    if spec == "white":
        return lambda p: min(p[:3]) > 200 and max(p[:3]) - min(p[:3]) < 40
    r, g, b = (int(v) for v in spec.split(","))
    return lambda p: abs(p[0] - r) + abs(p[1] - g) + abs(p[2] - b) < 90


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("probe"); p.add_argument("ref")
    p = sub.add_parser("cuts"); p.add_argument("ref"); p.add_argument("--min", type=float, default=0.18)
    p = sub.add_parser("sheet"); p.add_argument("ref"); p.add_argument("out")
    p.add_argument("--fps", type=float, default=10); p.add_argument("--cols", type=int, default=10)
    p.add_argument("--width", type=int, default=176)
    p = sub.add_parser("band"); p.add_argument("ref"); p.add_argument("out")
    p.add_argument("--y", type=int, required=True); p.add_argument("--h", type=int, required=True)
    p.add_argument("--cols", type=int, default=10)
    p = sub.add_parser("strips"); p.add_argument("out"); p.add_argument("clips", nargs="+")
    p = sub.add_parser("measure"); p.add_argument("ref"); p.add_argument("--frame", type=int, required=True)
    p.add_argument("--box", required=True); p.add_argument("--text", default="white")
    p = sub.add_parser("measure-png"); p.add_argument("png"); p.add_argument("--box")
    p = sub.add_parser("selfpicks"); p.add_argument("edl"); p.add_argument("ref")
    a = ap.parse_args()

    if a.cmd == "probe":
        print(json.dumps(probe(a.ref), indent=1))
    elif a.cmd == "cuts":
        info = probe(a.ref)
        s = scene_scores(a.ref)
        peaks = [i for i, v in enumerate(s) if v > a.min and v >= max(s[max(0, i - 2):i + 3])]
        for i in peaks:
            print(f"frame {i:4d}  t={i / info['fps']:7.3f}s  score={s[i]:.2f}")
    elif a.cmd == "sheet":
        info = probe(a.ref)
        rows = -(-int(info["frames"] * a.fps / info["fps"] + 1) // a.cols)
        ffmpeg("-i", a.ref, "-vf", f"fps={a.fps},scale={a.width}:-2,tile={a.cols}x{rows}:padding=2:color=white",
               "-frames:v", "1", a.out)
    elif a.cmd == "band":
        info = probe(a.ref)
        rows = -(-info["frames"] // a.cols)
        ffmpeg("-i", a.ref, "-vf", f"crop={info['width']}:{a.h}:0:{a.y},scale=200:-2,"
               f"tile={a.cols}x{rows}:padding=2:color=red", "-frames:v", "1", a.out)
    elif a.cmd == "strips":
        rows = []
        for spec in a.clips:
            clip, _, step = spec.partition(":")
            row = a.out + f".row{len(rows)}.png"
            ffmpeg("-i", clip, "-vf", f"fps=1/{step or 1},scale=96:72:force_original_aspect_ratio=increase,"
                   "crop=96:72,tile=20x1:padding=1:color=white", "-frames:v", "1", row)
            rows.append(row)
        args = [x for r in rows for x in ("-i", r)]
        ffmpeg(*args, "-filter_complex", f"vstack=inputs={len(rows)}" if len(rows) > 1 else "null", a.out)
        for r in rows:
            subprocess.run(["rm", "-f", r])
    elif a.cmd == "measure":
        info = probe(a.ref)
        box = [int(v) for v in a.box.split(",")]
        buf = raw_frame(a.ref, a.frame, info["width"], info["height"])
        print(json.dumps(extent(buf, info["width"], box, text_test(a.text))))
    elif a.cmd == "measure-png":
        info = probe(a.png)
        w, h = info["width"], info["height"]
        box = [int(v) for v in a.box.split(",")] if a.box else [0, 0, w, h]
        buf = ffmpeg("-i", a.png, "-f", "rawvideo", "-pix_fmt", "rgba", "-", capture=True)
        # Glyphs come as black-backed (difference) or transparent (normal) PNGs.
        print(json.dumps(extent(buf, w, box, lambda p: p[3] > 128 and max(p[:3]) > 60)))
    elif a.cmd == "selfpicks":
        edl = json.load(open(a.edl))
        print(json.dumps({s["id"]: {"src": a.ref, "in": s["start"]} for s in edl["slots"] if s["kind"] == "shot"},
                         indent=1))


if __name__ == "__main__":
    main()
