// Sound stage: the films' original generators (python/) synthesize music and
// effects from cue times that each template derives from the timeline.
import { spawn } from "node:child_process";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run, settings } from "./env.ts";

export type SoundJob = {
  /** Output name; films read it as audio[name]. */
  name: string;
  /** Generator script in python/. */
  script: string;
  /** Arguments after the output path. */
  args: (string | number)[];
  /** loudnorm target; omit to keep the generator's own level. */
  loudnorm?: { I: number; TP: number; LRA: number };
  /** Some generators take their output path last or as a JSON config; default: first argument. */
  outputFirst?: boolean;
};

export async function synthesize(job: SoundJob, workDir: string): Promise<string> {
  const env = settings();
  const raw = path.join(workDir, `${job.name}-raw.wav`);
  const out = path.join(workDir, `${job.name}.wav`);
  const args = job.args.map(String);
  const target = job.loudnorm ? raw : out;
  const argv = job.outputFirst === false ? [...args, target] : [target, ...args];
  await run(env.python, [path.join(env.root, "python", job.script), ...argv], {}, path.join(env.root, "python"));
  if (job.loudnorm) await loudnorm(raw, out, job.loudnorm);
  return out;
}

/** Two-pass EBU R128 normalization: measure, then apply linearly with the measured values. */
export async function loudnorm(input: string, output: string, target: { I: number; TP: number; LRA: number }): Promise<void> {
  const { ffmpeg } = settings();
  const { I, TP, LRA } = target;
  const measured = await new Promise<string>((resolve, reject) => {
    const child = spawn(ffmpeg, ["-hide_banner", "-nostats", "-i", input, "-af", `loudnorm=I=${I}:TP=${TP}:LRA=${LRA}:print_format=json`, "-f", "null", "-"]);
    let err = "";
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(err) : reject(new Error(`loudnorm measure exited ${code}`))));
  });
  const m = JSON.parse(measured.slice(measured.lastIndexOf("{"), measured.lastIndexOf("}") + 1)) as Record<string, string>;
  // Linear gain is only possible when the target range covers the input's; sparse sound
  // design (strikes, SFX over silence) has a wide range, and dynamic mode would lift its
  // tails and silences. Widen the range so the second pass stays a plain gain change.
  const lra = Math.min(50, Math.max(LRA, Math.ceil(Number(m.input_lra)) + 1));
  const second = `loudnorm=I=${I}:TP=${TP}:LRA=${lra}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-af", second, "-ar", "48000", output]);
}

/** Integrated loudness (LUFS) and true peak (dBTP) of a file's audio; null when it has no audible audio. */
export async function measureLoudness(input: string): Promise<{ I: number; TP: number } | null> {
  const { ffmpeg } = settings();
  const err = await new Promise<string>((resolve, reject) => {
    const child = spawn(ffmpeg, ["-hide_banner", "-nostats", "-i", input, "-vn", "-af", "loudnorm=print_format=json", "-f", "null", "-"]);
    let text = "";
    child.stderr.on("data", (chunk) => { text += chunk; });
    child.on("error", reject);
    child.on("close", () => resolve(text));
  });
  const open = err.lastIndexOf("{"), close = err.lastIndexOf("}");
  if (open < 0 || close < open) return null;
  const m = JSON.parse(err.slice(open, close + 1)) as Record<string, string>;
  const I = Number(m.input_i), TP = Number(m.input_tp);
  return Number.isFinite(I) && Number.isFinite(TP) ? { I, TP } : null;
}

/**
 * Masters a finished video's soundtrack to the delivery loudness (default -14 LUFS,
 * -1 dBTP) with plain gain, so every template ships at the same level. When the gain
 * would push peaks past the ceiling, a transparent peak limiter catches them; the
 * voice's own dynamics are never compressed. Limiting can lower the measured loudness
 * (a loud transient can dominate R128's gated blocks), so the audio is re-measured and
 * the total gain corrected and re-applied to the original, up to five passes, in float WAV; the video stream is
 * copied untouched and the audio encoded once.
 */
export async function masterVideo(video: string, target = { I: -14, TP: -1 }): Promise<{ before: number; gain: number } | null> {
  const first = await measureLoudness(video);
  if (!first) return null;
  // A mix can arrive on the target loudness with peaks still over the ceiling (a take's
  // soundtrack is normalised before mastering); both must be in spec to skip the work.
  const inSpec = (m: { I: number; TP: number }) => Math.abs(target.I - m.I) < 0.2 && m.TP <= target.TP;
  if (inSpec(first)) return { before: first.I, gain: 0 };
  const { ffmpeg } = settings();
  const dir = await mkdtemp(path.join(tmpdir(), "master-"));
  try {
    const original = path.join(dir, "original.wav");
    await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", video, "-vn", "-c:a", "pcm_f32le", original]);
    let current = original;
    let measured = first;
    // Every pass renders the ORIGINAL with the total gain and one limiter, then corrects the
    // total by what is still missing. Re-limiting an already limited pass instead gives a
    // little loudness back each time, and very dynamic audio never reached the target.
    // A pass that limits hard gives loudness back, so the total gain is corrected from the
    // original each pass. But loudness is not always reachable under the ceiling: with
    // sparse hard transients, past a point more gain only means more limiting. So the loop
    // keeps pushing only while the gain still pays (at least 0.35 dB of loudness per dB),
    // and keeps the pass closest to the target.
    let total = target.I - first.I;
    let best = { file: original, level: first };
    let previous: { total: number; I: number } | null = null;
    for (let pass = 1; pass <= 5; pass += 1) {
      if (inSpec(measured)) break;
      const filters = [`volume=${total.toFixed(2)}dB`];
      // Limit at 4x oversampling so inter-sample peaks are caught too (at 48 kHz a limited
      // transient still read -0.6 dBTP), half a dB under the ceiling for the AAC encode.
      if (first.TP + total > target.TP) filters.push("aresample=192000", `alimiter=limit=${Math.pow(10, (target.TP - 0.5) / 20).toFixed(4)}:attack=1:release=60:level=0`, "aresample=48000");
      const next = path.join(dir, `pass-${pass}.wav`);
      await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", original, "-af", filters.join(","), "-c:a", "pcm_f32le", next]);
      measured = (await measureLoudness(next)) ?? measured;
      if (best.file === original || Math.abs(target.I - measured.I) < Math.abs(target.I - best.level.I)) best = { file: next, level: measured };
      if (previous && total !== previous.total && (measured.I - previous.I) / (total - previous.total) < 0.35) break;
      previous = { total, I: measured.I };
      total += target.I - measured.I;
    }
    current = best.file;
    measured = best.level;
    const tmp = video.replace(/\.mp4$/, ".master.mp4");
    await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", video, "-i", current, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart", tmp]);
    await rename(tmp, video);
    return { before: first.I, gain: +(measured.I - first.I).toFixed(2) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
