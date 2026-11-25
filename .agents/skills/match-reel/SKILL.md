---
name: match-reel
description: Rebuild a reference reel cut for cut with other footage. It copies the reference's cut points, transitions, on-screen words and their look, frame for frame, then cuts the user's clips (or public-domain footage) into that timeline and measures the result against the reference. Use when someone sends a reel or video and says "make one like this", "match this edit", "same cuts and captions with my clips", "copy the timing of this reel", or wants a Gorg-style "your footage, their edit" version.
argument-hint: "[reference video file or URL] [your clips, or 'public domain']"
---

# Match a reel

Given a reference reel, rebuild its **edit** with different footage: the same cut points, transitions, and on-screen
text, with the same timing, font, size, colour and blend mode, and the same strobes and counters. Every slot is rendered
to an exact frame count, so cuts land on the reference's frames by construction. The work is measuring the reference
precisely and choosing footage that rhymes with each shot.

**Never put the reference's own footage in the deliverable.** It is used only for the dry run (step 5) and for
comparison videos.

Requirements: `ffmpeg` and `ffprobe` (no `drawtext`/libass needed), `swift` (Xcode command line tools; text is drawn
with AppKit), `python3` (standard library only), and optionally `tesseract` for first-pass OCR. The scripts are in
`scripts/`; run them with `python3 -I` / `bash`. In zsh, put a command held in a variable inside `bash -c`, because zsh
does not word-split `$B args`.

## Workflow

Work in a scratch folder, one per reel. Call the reference `ref.mp4`.

1. **Probe.** Run `breakdown.py probe ref.mp4` for size, fps, frame count and audio. The edl uses the reference's own
   size and fps.
2. **Shots.** Run `breakdown.py cuts ref.mp4` (scene-score peaks) and
   `breakdown.py sheet ref.mp4 sheet.png --fps 10 --cols 10`. In the sheet, tile *k* is frame *3k* at 30 fps; one row
   is 1 s.
   - Read the sheet: each shot's subject, framing, motion, colour or B&W, day or night.
   - Peaks inside one shot (a whip, a flash) are transitions or sub-cuts. Model them as their own slots when they
     read on screen: `white`, `black`, `streak`, `glitch`, `wipe_in`.
3. **Text.** Run `breakdown.py band ref.mp4 band.png --y <top of text> --h <height>`. It tiles every frame's text
   band, 10 per row, so tile index = frame number. Write down each word's first and last frame.
   - **Blend mode:**
     - text that turns dark or bluish over bright footage is a **difference** blend;
     - text that keeps its colour everywhere is **normal**;
     - a whole frame turning negative is a strobe (`invert_frames`).
   - **Style:** run `breakdown.py measure ref.mp4 --frame N --box x0,y0,x1,y1 --text white` (or `--text R,G,B`) on
     a clean frame of each style. It gives extent, centre and colour.
   - Counters and per-frame numbers are just texts one or two frames long. Copy each value from the band.
4. **Write `edl.json`** (format below), then calibrate the text:
   - Run `build_tracks.py edl.json tracks`.
   - Run `breakdown.py measure-png tracks/glyphs/t000.png` and compare it with the reference measurement.
   - Adjust `size`, `kern` and `center_y` until extents agree within 2–3 px. A wide word wants `kern`, not size.
5. **Dry run.**
   - Run `breakdown.py selfpicks edl.json ref.mp4 > self.json`, then `assemble.py edl.json self.json tracks self.mp4`.
   - Look at frames with text. With the difference blend, our text over the reference's own text should cancel to a
     thin outline. A doubled or offset word means the style or frames are off. Fix that before choosing any footage.
6. **Footage.** The user's clips come first: Gorg-style, their footage and the reference's edit. If there are none, or
   the user asks for it, use public-domain sources (below).
   - Cut only the needed moments with `cut_sources.sh segs.txt <dir>`. Lines are `name|url|start_s|duration_s`. It
     seeks remotely and never downloads a whole film.
   - Run `breakdown.py strips sheet.png <dir>/a/clip.mp4[:step] ...` and choose an in-point per shot slot.
   - Prefer a shot that rhymes with the original: same subject role, shape, brightness and direction of motion.
   - Write `picks.json` (format below).
7. **Assemble and measure.**
   - Run `assemble.py edl.json picks.json tracks ours.mp4`. It refuses output that isn't exactly duration × fps frames.
   - Run `compare.py edl.json ref.mp4 ours=ours.mp4 [other=their-version.mp4]`.
   - A missed boundary is usually two look-alike shots (dark into dark). Fix it only if it reads badly on screen.
   - Review key frames at full size: text legibility, transitions too bright or too dark, title cards, slates, logos.
8. **Deliver.**
   - Run `side_by_side.sh out.mp4 "Reference|ref.mp4" "Ours|ours.mp4"`.
   - Write a short README with the results table, what was substituted, what was not reproduced, and each source's
     licence basis. Use `portable_picks.py` for picks that name URLs and source times instead of local clip paths.

## `edl.json`

```json
{
  "reference": {"url": "https://…/ref.mp4", "note": "where it came from"},
  "fps": 30, "width": 480, "height": 360, "duration": 8.0,
  "grade": "eq=contrast=1.06:saturation=0.92,noise=alls=7:allf=t+u,vignette=PI/5",
  "styles": {"word": {"font": "Helvetica-Bold", "size": 62, "kern": 1.3, "rgb": [240, 241, 245], "center_y": 179}},
  "texts": [{"text": "NEVER", "start_f": 33, "end_f": 48, "style": "word", "blend": "difference"}],
  "invert_frames": [183, 185],
  "slots": [{"id": "sh01", "start": 0.0, "end": 0.5, "kind": "shot", "subject": "man by car at night"},
            {"id": "t1", "start": 0.7, "end": 0.8333, "kind": "white"},
            {"id": "t2", "start": 3.7667, "end": 3.9333, "kind": "streak", "into": "sh08"}]
}
```

- `texts`: `end_f` is exclusive and `blend` defaults to `difference`. `center_y` centres the cap height, measured from the top.
- `slots`: times in seconds on frame multiples (`frame / fps`, 4 decimals). Kinds:
  - `shot` takes a pick;
  - `white` and `black` are flat frames with grain;
  - `streak`, `glitch` and `wipe_in` are built from the shot named in `into`, starting just before its in-point.
- `grade` is optional and applies to every shot.

## `picks.json`

```json
{"sh01": {"src": "clips/nightmare_a/clip.mp4", "in": 3.0},
 "sh05": {"src": "clips/turbofan/clip.mp4", "in": 5.0, "extra": "rotate=a=t*5:fillcolor=black"},
 "sh04": {"src": "stills/usd50.jpg", "still": true, "mono": true, "zoom": [1.9, 2.1], "center": [0.42, 0.5], "rotate": [-6, -3]}}
```

`in` is seconds into `src`, which can be a local file or an http(s) mp4. `extra` is an ffmpeg filter chain applied
after framing, for a spin, a tint or a darkening. A still gets a camera move: `zoom` from one value to the other,
around `center`, while it rotates.

## Public-domain footage

- **NASA Image and Video Library** (US-government work): `https://images-api.nasa.gov/search?q=…&media_type=video`.
  - Short historic terms work ("saturn v", "apollo pre-launch"); natural phrases often return nothing.
  - Assets are at `/asset/<nasa_id>`; URL-encode the spaces. Use `~mobile` or `~small`.
- **Internet Archive, Prelinger collection**:
  `advancedsearch.php?q=collection%3Aprelinger+AND+description%3A(<terms>)&sort[]=downloads+desc&output=json`.
  - Search the description, not the title. File lists are at `/metadata/<id>`; prefer `_512kb.mp4` or `_3mb.mp4`.
  - Description timecodes don't map to file seconds.
  - Some items carry a `publicdomain` licence, others only "no known copyright restrictions". Record which.
- **Wikimedia Commons**: only pages that state Public Domain or CC0, for example `PD-USGov-money` banknote scans.
  Check the wikitext for "No permission since" tags. Batch API calls, because rapid calls get HTTP 429.
- Grab single frames by seeking (`ffmpeg -ss T -i URL -frames:v 1`). An `fps` filter on a remote file streams all of it.
- **Leave out:**
  - recognisable public figures where the reel implies endorsement (a money or product reel);
  - material with hate symbols (the 1936 Olympics film shows flags in its first minutes);
  - slates, title cards and burned-in logos.
- No source has everything: night campfires, a photographic eye, modern lifestyle footage. Say what was substituted.
  Modern "lifestyle" reels really need the user's own clips.

## Gotchas (each one cost a rerun)

- **Never join separately encoded segments with `-c copy`.** ffprobe counted 330 frames while ffmpeg decoded 242.
  `assemble.py` decodes and uses the concat filter.
- **One clock for every blended stream.** With microsecond and 1/15360 timebases mixed, the blend reused the previous
  text frame (a counter showed stale values). Use `settb=1/fps,setpts=N` on every input; the scripts do.
- **Build text tracks frame by frame.** `build_tracks.py` links one PNG per frame. A concat list with durations drifted a
  frame at boundaries.
- **`zoompan` changes the sample aspect ratio,** so concat refuses the segment. Stills get `setsar=1`.
- **Difference-blend text over mid-grey footage goes muddy.** That is faithful to the reference's mechanism. If
  legibility matters more, put darker footage under the words or ask before adding a box.
- **A brightness offset can't make a glitch dark enough over a white fireball.** Crush it with `curves`.
- **Low-contrast cuts read as misses in `compare.py`.** Check the reference's own score first; soft boundaries exist there too.

## Worked examples

`examples/` holds the cut lists and portable picks from the first runs (2026-11-25). The full write-up is in
`claudedocs/gorg-replica-2026-11-25/`.

| Reference | What it is | Visible cuts at the reference's boundaries |
| --- | --- | --- |
| `discovery-montage.edl.json` (gorg.ai "The reel", 11 s) | 30-shot archival montage, small yellow italic captions with a difference blend | ours 37/39, Gorg's 33/39, reference 37/39 |
| `money-reel.edl.json` (gorg.ai `ig-ref.mp4`, 8 s) | bold one-word captions, banknotes, orange "okay." with an inversion strobe, dollar counter | ours 14/18, Gorg's 11/18, reference 18/18 |
