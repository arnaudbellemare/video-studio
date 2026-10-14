# EffectCraft as a post-effects stage: prototype (2026-10-06)

**Status:** the prototype works end to end on one clip. Nothing is wired into `pipeline/`. MVP only.

## What was tested

- **Binary:** the official release asset `effectcraft-cli-0.3.1-macos-universal.zip` from github.com/storytold/effectcraft (MIT OR Apache-2.0). Its SHA-256 `960f5ed5…41add` matches the release `SHA256SUMS.txt`.
- **Location:** unpacked in `/Users/cno/video-studio-labs/effectcraft-cli/`, outside this repo. A shallow source clone (`2fadd14`) sits beside it in `/Users/cno/video-studio-labs/effectcraft/`.
- **Source builds:** they need Rust ≥ 1.95 (workspace `rust-version`). Local `stable` is 1.93; a `1.97.0` toolchain is installed.

Headless pipeline, with no GUI:

```bash
E=effectcraft-cli
$E --empty run \
  file.import '{"paths":["/abs/in.mp4"]}' \
  comp.new '{"name":"Post","width":1920,"height":1080,"frameRate":60,"duration":6}' \
  layer.addItem '{"item":"in.mp4"}' \
  effect.apply '{"effect":"Glow"}' \
  --save-as post.ecproj --json          # 0.12 s
$E --project post.ecproj render --comp Post --out out.mp4 --format h264 --start 0 --end 3 --audio on
```

## Results

- **Output:** 1920×1080, 60 fps, H.264 plus AAC, duration 3.008 s. The glow is visible on the type, and the audio was carried through.
- **Speed:** 3 s rendered in 20.1 s on CPU while a Remotion render ran at the same time, about 6.7× slower than realtime under contention. Not measured: an idle machine, and the `--gpu` backend (`render.backend {backend: gpu}`, `bench --gpu`).
- **Interface:** 654 engine commands (`commands`), an After Effects-style JS object model (`script --eval`), and `mcp` (stdio JSON-RPC).
  - Exports: h264, hevc, av1, prores, webm, png/jpeg/tiff/exr sequences, gif, wav and aiff.

## How it could plug in

The stage would be an optional `post` step in `runRender`, after `masterVideo`:

```
post?: { effects: { name: "Glow" | "Add Grain" | …, params?: {...} }[] }
```

- The step writes a `.ecproj` with `run` and renders it with `render --format h264 --audio on`.
- Keep it to an allow-listed set of effect ids and numeric params. The studio accepts template parameters only, never customer scripts, so never expose `script --eval`.

## Open questions before wiring it in

1. **Quality and colour:**
   - Check that the H.264 colour matches our ffmpeg mastering (BT.709 tags, full or limited range). The motion-blur work showed that Remotion's colour shifts are visible on our flat canvases.
   - Check loudness: the stage must not re-encode the audio away from -14 LUFS. Either pass `--audio off` and remux our mastered track with ffmpeg, or verify the AAC output.
2. **Speed on an idle machine and with `--gpu`.** The Linux server has no GPU; check the CPU path there with the `linux-x86_64` asset.
3. **Maturity:** first commit was 2026-10-01 and the latest release is v0.3.1, with "behavior still differs from After Effects in places". Pin a version and checksum, and re-check before each bump.
4. **Value:** which effects actually improve our films (grain, glow, light leaks, lens/camera shake)? Our motion language is clean, flat UI. Try one A/B on a single template before building the stage.
