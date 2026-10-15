// Take reviews: a contact sheet of each take (frames at fixed times, tiled) and a person's or agent's structured
// verdict on it (ok, fix, block) with real notes. Two QA gates come from them: review_present (every take in the
// cut has a review) and safety_scan (none of them is marked fix or block). A missing review is a fail, and an
// empty or placeholder review is refused (rules after Claudia, MIT, see THIRD_PARTY_NOTICES.md).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { run, settings } from "../pipeline/env.ts";
import { fail, type GateResult, pass } from "../pipeline/qa/types.ts";
import type { Db } from "./db.ts";

/** Where the sheet's frames come from: these shares of the take's length. */
const SHEET_AT = [0.1, 0.35, 0.6, 0.85];

export function ensureReviews(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS take_reviews (
      job_id TEXT NOT NULL,
      scene INTEGER NOT NULL,
      take INTEGER NOT NULL,
      verdict TEXT NOT NULL CHECK (verdict IN ('ok', 'fix', 'block')),
      notes TEXT NOT NULL,
      reviewer TEXT NOT NULL,
      sheet_sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (job_id, scene, take)
    );
  `);
}

/** Tiles four frames of the take into one JPEG (a 2x2 sheet) and returns its sha256. */
export async function contactSheet(take: string, seconds: number, out: string): Promise<string> {
  const inputs = SHEET_AT.flatMap((share) => ["-ss", (seconds * share).toFixed(3), "-i", take]);
  const tiles = SHEET_AT.map((_, i) => `[${i}:v]scale=320:-2,setsar=1[f${i}]`).join(";");
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...inputs, "-filter_complex", `${tiles};[f0][f1][f2][f3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[v]`, "-map", "[v]", "-frames:v", "1", "-q:v", "4", out]);
  return createHash("sha256").update(readFileSync(out)).digest("hex");
}

export const sheetSha = (file: string) => (existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : null);

/** Notes that say nothing are refused: a template or a one-word "ok" is not a review. */
const PLACEHOLDER = /^(?:todo|tbd|n\/?a|none|nothing|ok(?:ay)?|lgtm|fine|good|looks good|-+|\.+|x+|review|notes?)$/i;

export const reviewSchema = z.object({
  verdict: z.enum(["ok", "fix", "block"]),
  notes: z.string().trim().min(12, "write what you saw in the sheet (at least a short sentence)").max(2000)
    .refine((n) => !PLACEHOLDER.test(n.replace(/[!.\s]+$/g, "")), "a placeholder is not a review: say what you saw"),
  reviewer: z.string().trim().min(1).max(80).optional(),
}).strict();

export type TakeReview = { scene: number; take: number; verdict: "ok" | "fix" | "block"; notes: string; reviewer: string; sheetSha256: string; createdAt: string };

export function saveReview(db: Db, jobId: string, review: TakeReview) {
  db.prepare("INSERT INTO take_reviews (job_id, scene, take, verdict, notes, reviewer, sheet_sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (job_id, scene, take) DO UPDATE SET verdict = excluded.verdict, notes = excluded.notes, reviewer = excluded.reviewer, sheet_sha256 = excluded.sheet_sha256, created_at = excluded.created_at")
    .run(jobId, review.scene, review.take, review.verdict, review.notes, review.reviewer, review.sheetSha256, review.createdAt);
}

export function reviewsOf(db: Db, jobId: string): TakeReview[] {
  return (db.prepare("SELECT * FROM take_reviews WHERE job_id = ? ORDER BY scene, take").all(jobId) as Record<string, unknown>[]).map((r) => ({
    scene: Number(r.scene), take: Number(r.take), verdict: r.verdict as TakeReview["verdict"], notes: String(r.notes), reviewer: String(r.reviewer), sheetSha256: String(r.sheet_sha256), createdAt: String(r.created_at),
  }));
}

/**
 * The two review gates for the takes in the cut. `inCut` gives each take and its current sheet's sha256; a review
 * made on another sheet (the take changed since) does not count.
 */
export function reviewGates(inCut: readonly { scene: number; take: number; sheet: string | null }[], reviews: readonly TakeReview[]): GateResult[] {
  const found = inCut.map((t) => ({ t, r: reviews.find((r) => r.scene === t.scene && r.take === t.take && t.sheet !== null && r.sheetSha256 === t.sheet) ?? null }));
  const missing = found.filter((f) => !f.r).map(({ t }) => ({ scene: t.scene, take: t.take, note: `scene ${t.scene + 1} take ${t.take} has no review of its current sheet` }));
  const present = missing.length
    ? fail("review_present", `${missing.length} of ${inCut.length} takes in the cut are not reviewed`, { takes: inCut.length, missing: missing.length }, missing)
    : pass("review_present", { takes: inCut.length });
  const flagged = found.filter((f) => f.r && f.r.verdict !== "ok").map(({ t, r }) => ({ scene: t.scene, take: t.take, note: `scene ${t.scene + 1} take ${t.take} is marked ${r?.verdict}: ${r?.notes.slice(0, 160)}` }));
  const safety = missing.length
    ? fail("safety_scan", "not every take in the cut has been reviewed, so the scan is incomplete", { takes: inCut.length, unreviewed: missing.length }, missing)
    : flagged.length
      ? fail("safety_scan", `${flagged.length} take(s) in the cut are marked fix or block`, { takes: inCut.length, flagged: flagged.length }, flagged)
      : pass("safety_scan", { takes: inCut.length });
  return [present, safety];
}
