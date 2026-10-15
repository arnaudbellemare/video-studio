// The reel as an MP4, made in the browser with Mediabunny: every frame is decoded from its clip at the exact
// time, drawn by the same renderer as the preview, and encoded with the song track mixed under it. While it
// encodes, the export measures what the server cannot (it has no ffmpeg): flashes on the frames it drew, and, read
// back from the finished file, its colour tags, frame count and sound. Those measurements go with the reel to
// /finish, where they become QA gates.
import { ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Input, Mp4OutputFormat, Output, Quality, UrlSource, VideoSampleSink } from "mediabunny";
import { FLASH_H, FLASH_W, type FlashCount, flashCounter } from "../../pipeline/qa/flash-core.ts";
import type { TagMeasure } from "../../pipeline/qa/tags-core.ts";
import { renderSongTrack } from "./audio.ts";
import { captionAt, clipLength, OUTPUT_SIZE, type Project, sourceTime, totalLength } from "./project.ts";
import { drawFrame, type FrameSource } from "./render.ts";

const FPS = 30;

export type ExportMeasurements = { flash: FlashCount; tags: TagMeasure | null };
export type ExportResult = { blob: Blob; qa: ExportMeasurements };

/** Luminance (BT.601 weights, like ffmpeg's grey) of the canvas scaled to the flash counter's 96x54. */
function luminance(source: OffscreenCanvas, small: OffscreenCanvasRenderingContext2D): Uint8Array {
  small.drawImage(source, 0, 0, FLASH_W, FLASH_H);
  const rgba = small.getImageData(0, 0, FLASH_W, FLASH_H).data;
  const y = new Uint8Array(FLASH_W * FLASH_H);
  for (let i = 0, p = 0; i < y.length; i += 1, p += 4) y[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
  return y;
}

/** The finished file's tags as the QA gate reads them (WebCodecs colour names match ffprobe's for these). */
async function measureFile(blob: Blob): Promise<TagMeasure | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) return { video: false, frames: null, fps: null, durationS: null, audio: Boolean(await input.getPrimaryAudioTrack()) };
    const colour = await video.getColorSpace();
    const stats = await video.computePacketStats();
    return {
      video: true,
      primaries: colour.primaries ?? undefined,
      transfer: colour.transfer ?? undefined,
      matrix: colour.matrix ?? undefined,
      range: colour.fullRange === undefined || colour.fullRange === null ? undefined : colour.fullRange ? "pc" : "tv",
      frames: stats.packetCount,
      fps: FPS,
      durationS: await video.computeDuration(),
      audio: Boolean(await input.getPrimaryAudioTrack()),
    };
  } catch {
    // A file that cannot be read back is reported unmeasured; the gate then fails with that reason.
    return null;
  } finally {
    input.dispose();
  }
}

export async function exportReel(project: Project, song: AudioBuffer | null, onProgress: (share: number, note: string) => void): Promise<ExportResult> {
  const total = totalLength(project);
  if (total <= 0) throw new Error("add a clip to the timeline first");
  const { width, height } = OUTPUT_SIZE[project.aspect];
  const format = new Mp4OutputFormat();
  const videoCodec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width, height });
  if (!videoCodec) throw new Error("this browser cannot encode video; try Chrome or Edge");
  const audioCodec = project.song && song ? await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs()) : null;

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
  const small = new OffscreenCanvas(FLASH_W, FLASH_H).getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
  const flashes = flashCounter(FPS);
  const output = new Output({ format, target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: videoCodec, quality: new Quality("high") });
  output.addVideoTrack(video, { frameRate: FPS });
  const audio = audioCodec ? new AudioBufferSource({ codec: audioCodec, quality: new Quality("high") }) : null;
  if (audio) output.addAudioTrack(audio);
  await output.start();

  try {
    const frames = Math.round(total * FPS);
    let frameIndex = 0;
    let timelineStart = 0;
    for (const [n, clip] of project.clips.entries()) {
      const length = clipLength(clip);
      const end = Math.min(frames, Math.round((timelineStart + length) * FPS));
      const times: number[] = [];
      for (let f = frameIndex; f < end; f += 1) times.push(sourceTime(clip, f / FPS - timelineStart));
      const input = new Input({ source: new UrlSource(clip.url), formats: ALL_FORMATS });
      let last: VideoFrame | null = null;
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track || !(await track.canDecode())) throw new Error(`clip ${n + 1} cannot be decoded in this browser`);
        const sink = new VideoSampleSink(track);
        for await (const sample of sink.samplesAtTimestamps(times)) {
          // Past a clip's last frame, its last frame holds.
          if (sample) {
            last?.close();
            last = sample.toVideoFrame();
            sample.close();
          }
          const held = last;
          const t = frameIndex / FPS;
          const frame: FrameSource | null = held ? { width: held.displayWidth, height: held.displayHeight, draw: (c, x, y, w, h) => c.drawImage(held, x, y, w, h) } : null;
          drawFrame(ctx, width, height, project, frame, captionAt(project, t)?.text ?? null);
          flashes.push(luminance(canvas, small));
          await video.add(t, 1 / FPS);
          frameIndex += 1;
          if (frameIndex % 15 === 0) onProgress(frameIndex / frames * 0.9, `Frame ${frameIndex} of ${frames}`);
        }
      } finally {
        last?.close();
        input.dispose();
      }
      timelineStart += length;
    }
    if (audio && project.song && song) {
      onProgress(0.92, "Mixing the song");
      await audio.add(await renderSongTrack(project.song, song, total));
    }
    onProgress(0.95, "Finishing the file");
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => undefined);
    throw error;
  }
  const blob = new Blob([(output.target as BufferTarget).buffer as ArrayBuffer], { type: "video/mp4" });
  onProgress(0.98, "Checking the file");
  const tags = await measureFile(blob);
  onProgress(1, "Done");
  return { blob, qa: { flash: flashes.result(), tags } };
}
