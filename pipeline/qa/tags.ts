// The master-tags gate: the file declares the colour target (primaries, transfer, matrix, range), its video frame
// count matches its duration at its frame rate, and it has a sound track. Reads tags with ffprobe; a probe that
// cannot run is a fail.
import { probe, QaToolError, rate } from "./probe.ts";
import { type ColourTarget, fail, type GateResult, type Offender, pass, QA } from "./types.ts";

export async function masterTagsGate(file: string, target: ColourTarget = QA.colour, ffprobe?: string): Promise<GateResult> {
  try {
    const info = await probe(file, ffprobe);
    const video = info.streams.find((s) => s.codec_type === "video");
    const audio = info.streams.some((s) => s.codec_type === "audio");
    if (!video) return fail("master_tags", "the file has no video stream");
    const offenders: Offender[] = [];
    const check = (name: string, actual: string | undefined, wanted: string) => {
      if ((actual ?? "unknown") !== wanted) offenders.push({ note: `${name} is ${actual ?? "not set"}, expected ${wanted}` });
    };
    check("colour primaries", video.color_primaries, target.primaries);
    check("transfer", video.color_transfer, target.transfer);
    check("matrix", video.color_space, target.matrix);
    check("range", video.color_range, target.range);
    const fps = rate(video.avg_frame_rate) ?? rate(video.r_frame_rate);
    const frames = Number(video.nb_frames);
    const duration = Number(video.duration ?? info.format.duration);
    const expected = fps && duration ? Math.round(duration * fps) : NaN;
    if (!Number.isFinite(frames) || !Number.isFinite(expected) || Math.abs(frames - expected) > QA.fpsTolerance) {
      offenders.push({ note: `${Number.isFinite(frames) ? frames : "unknown"} frames, expected ${Number.isFinite(expected) ? expected : "unknown"} (${duration || "?"} s at ${fps ? fps.toFixed(3) : "?"} fps)` });
    }
    if (!audio) offenders.push({ note: "there is no sound track" });
    const metrics = { audio, frames: Number.isFinite(frames) ? frames : -1, fps: fps ?? -1, durationS: duration || -1 };
    return offenders.length ? fail("master_tags", offenders.map((o) => o.note).join("; "), metrics, offenders) : pass("master_tags", metrics);
  } catch (error) {
    return fail("master_tags", error instanceof QaToolError ? error.message : `the tag check could not run: ${String(error)}`);
  }
}
