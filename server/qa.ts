// QA for finished reels: runs the measurable gates on a cut (cuts on the beat, flashes, master tags), stores the
// report per job revision, and says whether the reel passes. STUDIO_QA_ENFORCE: "off" runs nothing, "warn" (the
// default) records reports without blocking anything, "enforce" is for the coming "final" flag. A gate that cannot
// run fails; an empty report never passes (rules after Claudia, MIT, see THIRD_PARTY_NOTICES.md).
import { cutsOnBeat } from "../pipeline/qa/cuts.ts";
import { flashGate } from "../pipeline/qa/flash.ts";
import { masterTagsGate } from "../pipeline/qa/tags.ts";
import { type GateId, type GateResult, QA, type QaReport, report } from "../pipeline/qa/types.ts";
import type { Db } from "./db.ts";

export type QaMode = "off" | "warn" | "enforce";

export function qaMode(): QaMode {
  const mode = (process.env.STUDIO_QA_ENFORCE ?? "warn").trim().toLowerCase();
  return mode === "off" || mode === "enforce" ? mode : "warn";
}

const numberEnv = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export function ensureQa(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS qa_reports (
      job_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      report_json TEXT NOT NULL,
      pass INTEGER NOT NULL CHECK (pass IN (0, 1)),
      created_at TEXT NOT NULL,
      PRIMARY KEY (job_id, revision)
    );
  `);
}

export type QaInput = {
  jobId: string;
  revision: number;
  /** The finished cut. */
  video: string;
  /** Where scenes change, on the song's clock (the reel's start and end excluded); null for a reel without a song. */
  cuts: number[] | null;
  /** The song's beats; null when the song has no steady pulse (then the cut gate fails, it does not skip). */
  beats: number[] | null;
};

/**
 * Runs every gate that applies to the reel. A reel without a song has no beat to cut on, so that gate is left out.
 * `extra` are gates the caller measured from its own records (lip sync, reviews), added after the file gates.
 */
export async function runQa(input: QaInput, extra: GateResult[] = []): Promise<QaReport> {
  const gates: GateResult[] = [];
  if (input.cuts) gates.push(cutsOnBeat(input.cuts, input.beats ?? [], numberEnv("STUDIO_QA_CUT_TOLERANCE", QA.cutToleranceS)));
  gates.push(await flashGate(input.video, numberEnv("STUDIO_QA_MAX_FLASHES", QA.maxFlashesPerS)));
  gates.push(await masterTagsGate(input.video));
  gates.push(...extra);
  return report(input.jobId, input.revision, gates);
}

export function saveQa(db: Db, r: QaReport) {
  db.prepare("INSERT INTO qa_reports (job_id, revision, report_json, pass, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (job_id, revision) DO UPDATE SET report_json = excluded.report_json, pass = excluded.pass, created_at = excluded.created_at")
    .run(r.jobId, r.revision, JSON.stringify(r), r.pass ? 1 : 0, r.createdAt);
}

export function latestQa(db: Db, jobId: string): QaReport | null {
  const row = db.prepare("SELECT report_json FROM qa_reports WHERE job_id = ? ORDER BY revision DESC LIMIT 1").get(jobId) as { report_json: string } | undefined;
  return row ? (JSON.parse(row.report_json) as QaReport) : null;
}

/** What a reel view shows: whether its newest cut passed, which gates failed, and for which revision. */
export function qaSummary(r: QaReport | null): { pass: boolean; failing: GateId[]; revision: number } | null {
  return r ? { pass: r.pass, failing: r.gates.filter((g) => g.status === "fail").map((g) => g.id), revision: r.revision } : null;
}
