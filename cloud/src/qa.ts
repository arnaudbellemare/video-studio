// QA for reels finished on slopacc. The Worker cannot run ffmpeg, so the browser that cut the reel measures what
// only it can see (flashes on the frames it drew, the tags of the file it wrote) and sends the measurements with
// /finish; the Worker turns them into gates with the same thresholds as the Node studio, and checks the cuts against
// the song's stored beat grid itself. Gates that slopacc cannot measure yet fail with that reason: a gate that
// cannot run is never a pass (rules after Claudia, MIT).
import { z } from "zod";
import { cutsOnBeat } from "../../pipeline/qa/cuts.ts";
import { flashVerdict } from "../../pipeline/qa/flash-core.ts";
import { tagsVerdict } from "../../pipeline/qa/tags-core.ts";
import { fail, type GateId, type GateResult, type QaReport, report } from "../../pipeline/qa/types.ts";
import type { SlopPlan } from "../../server/prompt.ts";
import type { Key } from "./auth.ts";
import { type Env, HttpError, now } from "./env.ts";
import { findAnalysis } from "./songs.ts";
import { lipsyncGate } from "../../pipeline/qa/lipsync.ts";

const text = z.string().trim().max(40).optional();
export const measurementsSchema = z.object({
  flash: z.object({
    transitions: z.number().int().min(0),
    flashes: z.array(z.number().min(0)).max(20_000),
    worstPerSecond: z.number().int().min(0),
    worstAt: z.number().min(0).nullable(),
  }).strict().optional(),
  tags: z.object({
    video: z.boolean(), primaries: text, transfer: text, matrix: text, range: text,
    frames: z.number().int().min(0).nullable(), fps: z.number().min(0).max(240).nullable(), durationS: z.number().min(0).max(3600).nullable(), audio: z.boolean(),
  }).strict().optional(),
  /** Each sung scene's sync, measured by the browser: its offset (null when unmeasured) and where its frame holds. */
  sung: z.array(z.object({ scene: z.number().int().min(0).max(100), offset: z.number().min(-1).max(1).nullable(), cutAt: z.number().min(0).max(60).nullable() }).strict()).max(100).optional(),
}).strict();
export type Measurements = z.infer<typeof measurementsSchema>;

export function parseMeasurements(input: unknown): Measurements {
  const parsed = measurementsSchema.safeParse(input ?? {});
  if (!parsed.success) throw new HttpError(400, "invalid_qa", parsed.error.issues.map((i) => `qa.${i.path.join(".")}: ${i.message}`).join("; "));
  return parsed.data;
}

/** Builds the report of a reel from its plan, its song's beat grid and the browser's measurements, and stores it. */
export async function recordQa(env: Env, key: Key, reelId: string, plan: SlopPlan, measured: Measurements): Promise<QaReport> {
  const gates: GateResult[] = [];
  if (plan.song) {
    const lengths = plan.scenes.map((s) => s.cut ?? s.seconds);
    const start = plan.songStart ?? 0;
    const cuts = lengths.slice(0, -1).map((_, i) => start + lengths.slice(0, i + 1).reduce((a, b) => a + b, 0));
    const analysis = await findAnalysis(env, key, plan.song);
    gates.push(cutsOnBeat(cuts, analysis?.profile?.grid.beats ?? []));
  }
  gates.push(measured.flash ? flashVerdict(measured.flash) : fail("flash", "the export did not measure flashes"));
  gates.push(measured.tags ? tagsVerdict(measured.tags) : fail("master_tags", "the export did not measure the file's tags"));
  const singing = plan.scenes.map((s, i) => (s.lipSync ? i : -1)).filter((i) => i >= 0);
  if (singing.length) {
    gates.push(measured.sung
      ? lipsyncGate(singing.map((scene) => {
        const m = measured.sung?.find((x) => x.scene === scene);
        return { scene, take: 1, offset: m?.offset ?? null, cutAt: m?.cutAt ?? null };
      }))
      : fail("lipsync", "the export did not measure the singing scenes' sync"));
  }
  const unreviewed = plan.scenes.map((_, i) => ({ scene: i, note: `scene ${i + 1} has no review` }));
  gates.push(fail("review_present", "takes are not reviewed on slopacc yet", { takes: plan.scenes.length }, unreviewed));
  gates.push(fail("safety_scan", "no take has been reviewed, so the scan is incomplete", { takes: plan.scenes.length }, unreviewed));
  const last = await env.DB.prepare("SELECT MAX(revision) AS n FROM qa_reports WHERE reel_id = ?").bind(reelId).first<{ n: number | null }>();
  const qa = report(reelId, Number(last?.n ?? 0) + 1, gates);
  await env.DB.prepare("INSERT INTO qa_reports (reel_id, revision, report_json, pass, created_at) VALUES (?, ?, ?, ?, ?)").bind(reelId, qa.revision, JSON.stringify(qa), qa.pass ? 1 : 0, now()).run();
  return qa;
}

export async function latestQa(env: Env, reelId: string): Promise<QaReport | null> {
  const row = await env.DB.prepare("SELECT report_json FROM qa_reports WHERE reel_id = ? ORDER BY revision DESC LIMIT 1").bind(reelId).first<{ report_json: string }>();
  return row ? (JSON.parse(row.report_json) as QaReport) : null;
}

export const qaSummary = (r: QaReport | null): { pass: boolean; failing: GateId[]; revision: number } | null =>
  r ? { pass: r.pass, failing: r.gates.filter((g) => g.status === "fail").map((g) => g.id), revision: r.revision } : null;
