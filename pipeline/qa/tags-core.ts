// The master-tags verdict, pure, from a measurement: the Node gate measures with ffprobe, the browser export with
// Mediabunny. The file declares the colour target, its video frame count matches its duration at its frame rate,
// and it has a sound track.
import { type ColourTarget, fail, type GateResult, type Offender, pass, QA } from "./types.ts";

export type TagMeasure = {
  video: boolean;
  primaries?: string;
  transfer?: string;
  matrix?: string;
  range?: string;
  frames: number | null;
  fps: number | null;
  durationS: number | null;
  audio: boolean;
};

export function tagsVerdict(m: TagMeasure, target: ColourTarget = QA.colour): GateResult {
  if (!m.video) return fail("master_tags", "the file has no video stream");
  const offenders: Offender[] = [];
  const check = (name: string, actual: string | undefined, wanted: string) => {
    if ((actual ?? "unknown") !== wanted) offenders.push({ note: `${name} is ${actual ?? "not set"}, expected ${wanted}` });
  };
  check("colour primaries", m.primaries, target.primaries);
  check("transfer", m.transfer, target.transfer);
  check("matrix", m.matrix, target.matrix);
  check("range", m.range, target.range);
  const expected = m.fps && m.durationS ? Math.round(m.durationS * m.fps) : NaN;
  if (m.frames === null || !Number.isFinite(expected) || Math.abs(m.frames - expected) > QA.fpsTolerance) {
    offenders.push({ note: `${m.frames ?? "unknown"} frames, expected ${Number.isFinite(expected) ? expected : "unknown"} (${m.durationS || "?"} s at ${m.fps ? m.fps.toFixed(3) : "?"} fps)` });
  }
  if (!m.audio) offenders.push({ note: "there is no sound track" });
  const metrics = { audio: m.audio, frames: m.frames ?? -1, fps: m.fps ?? -1, durationS: m.durationS ?? -1 };
  return offenders.length ? fail("master_tags", offenders.map((o) => o.note).join("; "), metrics, offenders) : pass("master_tags", metrics);
}
