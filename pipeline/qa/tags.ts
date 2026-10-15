// The master-tags gate: the file declares the colour target (primaries, transfer, matrix, range), its video frame
// count matches its duration at its frame rate, and it has a sound track. Reads tags with ffprobe; a probe that
// cannot run is a fail.
import { probe, QaToolError, rate } from "./probe.ts";
import { tagsVerdict } from "./tags-core.ts";
import { type ColourTarget, fail, type GateResult, QA } from "./types.ts";

export async function masterTagsGate(file: string, target: ColourTarget = QA.colour, ffprobe?: string): Promise<GateResult> {
  try {
    const info = await probe(file, ffprobe);
    const video = info.streams.find((s) => s.codec_type === "video");
    const duration = Number(video?.duration ?? info.format.duration);
    const frames = Number(video?.nb_frames);
    return tagsVerdict({
      video: Boolean(video),
      primaries: video?.color_primaries, transfer: video?.color_transfer, matrix: video?.color_space, range: video?.color_range,
      frames: Number.isFinite(frames) ? frames : null,
      fps: rate(video?.avg_frame_rate) ?? rate(video?.r_frame_rate),
      durationS: Number.isFinite(duration) && duration > 0 ? duration : null,
      audio: info.streams.some((s) => s.codec_type === "audio"),
    }, target);
  } catch (error) {
    return fail("master_tags", error instanceof QaToolError ? error.message : `the tag check could not run: ${String(error)}`);
  }
}
