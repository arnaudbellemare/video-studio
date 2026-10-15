// The reel as an MP4, made in the browser with Mediabunny: every frame is decoded from its clip at the exact
// time, drawn by the same renderer as the preview, and encoded with the song track mixed under it.
import { ALL_FORMATS, AudioBufferSource, BufferTarget, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Input, Mp4OutputFormat, Output, Quality, UrlSource, VideoSampleSink } from "mediabunny";
import { renderSongTrack } from "./audio.ts";
import { captionAt, clipLength, OUTPUT_SIZE, type Project, totalLength } from "./project.ts";
import { drawFrame, type FrameSource } from "./render.ts";

const FPS = 30;

export async function exportReel(project: Project, song: AudioBuffer | null, onProgress: (share: number, note: string) => void): Promise<Blob> {
  const total = totalLength(project);
  if (total <= 0) throw new Error("add a clip to the timeline first");
  const { width, height } = OUTPUT_SIZE[project.aspect];
  const format = new Mp4OutputFormat();
  const videoCodec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width, height });
  if (!videoCodec) throw new Error("this browser cannot encode video; try Chrome or Edge");
  const audioCodec = project.song && song ? await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs()) : null;

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
  const output = new Output({ format, target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: videoCodec, quality: new Quality("high") });
  output.addVideoTrack(video, { frameRate: FPS });
  const audio = audioCodec ? new AudioBufferSource({ codec: audioCodec, quality: new Quality("high") }) : null;
  if (audio) output.addAudioTrack(audio);
  await output.start();

  const frames = Math.round(total * FPS);
  let frameIndex = 0;
  let timelineStart = 0;
  for (const [n, clip] of project.clips.entries()) {
    const length = clipLength(clip);
    const end = Math.min(frames, Math.round((timelineStart + length) * FPS));
    const times: number[] = [];
    for (let f = frameIndex; f < end; f += 1) times.push(clip.trimIn + (f / FPS - timelineStart));
    const input = new Input({ source: new UrlSource(clip.url), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error(`clip ${n + 1} cannot be decoded in this browser`);
    const sink = new VideoSampleSink(track);
    let last: VideoFrame | null = null;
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
      await video.add(t, 1 / FPS);
      frameIndex += 1;
      if (frameIndex % 15 === 0) onProgress(frameIndex / frames * 0.92, `Frame ${frameIndex} of ${frames}`);
    }
    last?.close();
    input.dispose();
    timelineStart += length;
  }
  if (audio && project.song && song) {
    onProgress(0.94, "Mixing the song");
    await audio.add(await renderSongTrack(project.song, song, total));
  }
  onProgress(0.97, "Finishing the file");
  await output.finalize();
  onProgress(1, "Done");
  return new Blob([(output.target as BufferTarget).buffer as ArrayBuffer], { type: "video/mp4" });
}
