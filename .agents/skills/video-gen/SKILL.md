---
name: video-gen
description: Make marketing graphics and short looping videos (PNG stills, MP4 animations) for social posts, launches, and decks. Use when the user asks for a graphic, diagram, illustration, or animated video to go with a tweet or post, or wants to re-render an existing one. Routes to per-style sub-guides; today that is isometric technical diagrams. For a narrated or music-led product film, use a studio template instead (`node bin/studio.ts templates`).
argument-hint: "[what the graphic should show, or a post to illustrate]"
---

# Video gen

Graphics and short videos for posts. Each visual style is a sub-skill: a folder
here with a `GUIDE.md` and the code that renders it. Read the root of this file
for the shared workflow, then the guide for the style you need.

Adapted from the `video-gen` skill in
[gofixpoint/agent-plugins](https://github.com/gofixpoint/agent-plugins/tree/main/skills/video-gen)
(MIT, see `THIRD_PARTY_NOTICES.md`). Their capture script was not public, so
`isometric/capture.ts` is our own.

**Usage:** `/video-gen [what to show]`

## Sub-skills

| Style | Guide | What it makes | Example |
| --- | --- | --- | --- |
| Isometric technical diagram | [`isometric/GUIDE.md`](isometric/GUIDE.md) | Line-art machines on a machined plate, network drawn in the accent color, drafting or blueprint titles. Stills plus a looping build-up video. | `isometric/examples/agents_across_clouds.py` |

Other video tooling in this repo, not wrapped as sub-skills:

- **Studio templates** (`templates/<id>.ts`, listed by `node bin/studio.ts templates`):
  voiced, music-led and one-take films rendered by Remotion, plus `shader-launch`
  drawn by the fframes engine. See `README.md`.
- **`capture_app`** (`server/capture.ts`): records a running web app as
  screenshots and a paced screen recording.

To add a style: create `<style>/GUIDE.md` plus its code and an `examples/`
folder, then add a row above.

## Workflow

1. **Plan before drawing.** If the user shares a reference image, describe how
   you'll build it and which variants you'll try, and confirm before rendering.
   Borrow the reference's feel, not its signature elements such as corner
   captions or a distinctive layout.
2. **Iterate in `scratch/<slug>/`** (gitignored). Render, `Read` every PNG, fix
   overlaps and clipped text, then show the user 3 to 5 variants side by side.
3. **Check facts on the graphic.** Labels are claims. Verify product details
   against the product's own docs or code before engraving them, and drop any
   label nothing confirms. No third-party logos or brand marks; name providers
   in plain text.
4. **Animate last**, once a still is picked. Preview at low frame rate before
   the full render (see below).
5. **Ship finals to `out/video-gen/<slug>/`** (gitignored) and hand them to the
   user. Every shipped asset needs a generator under
   `<style>/examples/<slug>.py` that reproduces it, committed, so it can be
   re-rendered or tweaked later.

On-screen copy has no em-dashes.

## Shared video pipeline

Animations are HTML pages driven only by CSS animations.
[`isometric/capture.ts`](isometric/capture.ts) pauses every animation on the
page and sets each one to the frame's time by hand, so frames are exact no
matter how slow screenshots are. SMIL, JS timers, and `requestAnimationFrame`
loops won't be stepped. It needs `npm install` in this repo (for
`playwright-core`) and network access for Google Fonts.

- **Browser:** both `render.sh` and `capture.ts` default to the installed Google
  Chrome. `CHROME=<path>` overrides it.
- **Preview first:** `FPS=4 SCALE=1 SECONDS=<n> node .agents/skills/video-gen/isometric/capture.ts <file-url> <out.mp4>`
  takes seconds. Tile frames with ffmpeg's `select` and `tile` filters, e.g.
  `ffmpeg -i in.mp4 -vf "select='eq(n\,0)+eq(n\,4)+eq(n\,10)+eq(n\,39)',scale=960:540,tile=2x2" -fps_mode vfr -frames:v 1 tiles.png`.
  This ffmpeg build has no `drawtext`, and ImageMagick isn't installed.
- **Final:** `render.sh video` captures at `SCALE=2 FPS=60` (4K), then
  downscales to 1080p with lanczos. Hairlines stay crisper than capturing at
  1080p. The example's 10 s loop took about 2 minutes on an Apple M4
  (2026-10-23) and came out at 1.1 MB. Run it in the background.
- **Loops:** fade everything except persistent elements (titles) into the card
  color over the last 5% so the restart is clean.
