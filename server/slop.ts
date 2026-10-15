// Slop reels: a customer's pictures, a prompt per scene and an optional song become a
// short music video. A plan is quoted first (free); only a person's approval of the
// exact quoted credit spends anything. Each scene's still goes to the video model,
// the clips are cut together over the song, and the clips also land in the customer's
// media library. A failed job refunds what it did not deliver.
import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { analyzeBeats, type CutPlan, planCuts } from "../pipeline/beats.ts";
import { ensureQa, latestQa, qaMode, qaSummary, runQa, saveQa } from "./qa.ts";
import { contactSheet, ensureReviews, reviewGates, reviewSchema, reviewsOf, saveReview, sheetSha, type TakeReview } from "./review.ts";
import { lipsyncGate } from "../pipeline/qa/lipsync.ts";
import { classifyDecline, CUTAWAY_CHANGE, type DeclineKind, LADDER_STEPS, isDecline, type LadderAttempt, type LadderStep, nextStep, recordAttempt } from "../pipeline/moderation.ts";
import { ladderAuto } from "./moderation.ts";
import { drifted, priceRoseMessage, recastCostUsd, sceneCostUsd, spendGuard, spendKind } from "../pipeline/spend-core.ts";
import { ensureSpend, nextRequestId, recordCall, settleCall, spendOf } from "./spend.ts";
import { auditBoard, type BoardShot, draftBoard } from "../pipeline/mv/board.ts";
import { proposeCovers, sungCoverage } from "../pipeline/mv/coverage.ts";
import { aiDisclosure } from "../pipeline/mv/labels.ts";
import { postingCopy } from "../pipeline/mv/copy.ts";
import { hookWindow, loudnessVerdict } from "../pipeline/mv/master.ts";
import { makeVertical } from "../pipeline/mv/vertical.ts";
import { measureLoudness } from "../pipeline/sound.ts";
import type { GateId, QaReport } from "../pipeline/qa/types.ts";
import { ASPECTS, assemble, clipName, GenerationError, type GenerationResult, posterFrame, prepareReference, prepareStill, RECAST_RESOLUTIONS, type RecastResolution, sliceSong, type Aspect, type VideoProvider, DEFAULT_DURATIONS, vocalBed } from "../pipeline/generate.ts";
import { run, settings } from "../pipeline/env.ts";
import { masterVideo } from "../pipeline/sound.ts";
import { syncCheck } from "../pipeline/sync.ts";
import { sungLine, wordCues } from "../pipeline/lyrics.ts";
import { cachedLyrics, lyricsFor } from "./lyrics.ts";
import { recastCredits, sceneCredits } from "./pricing.ts";
import type { ReelStyle } from "./styles.ts";
import { RECAST_CONSENT_VERSION, recastConsented } from "./rights.ts";
import { type CreditConfig, CreditError, refund, spend } from "./credits.ts";
import { type Db, now } from "./db.ts";
import type { ApiKey } from "./keys.ts";
import { addMedia, getMedia, resolveMedia } from "./library.ts";

const QUOTE_MINUTES = 30;
const PARALLEL_CLIPS = 2;
const MEDIA_REF = /^media:(med_[0-9a-f]{16})$/;
export type SlopStatus = "quoted" | "queued" | "running" | "succeeded" | "failed" | "expired";
export const RECAST_NEEDS_LINKS = "recasting here sends the video to the model as a link, so the studio must run at a public https address (STUDIO_PUBLIC_URL); add a fal key to recast without one";
export * from "./prompt.ts";
import { type CastMember, MAX_RECAST_PEOPLE, MAX_SCENES, MAX_SCENE_REFERENCES, type RecastSpec, RECAST_SECONDS, type SceneContext, type SlopPlan, type SlopScene, castPrompt } from "./prompt.ts";

export type SlopTakeStatus = "queued" | "running" | "succeeded" | "failed";
export type SlopTake = {
  take: number;
  status: SlopTakeStatus;
  /** What the customer asked to change for this take only (added to the scene's prompt). */
  change: string | null;
  lipSync: boolean;
  /** Credit this take cost: take 1 is the scene's share of the approved quote; later takes are redos, refunded when they fail. */
  credits: number;
  selected: boolean;
  error: string | null;
  createdAt: string;
  /** The take's clip, uncut, when it succeeded. */
  url: string | null;
  /** Sync repair applied in the cut: seconds the performance ran late (+) or early (-); null when not measured. */
  syncOffset: number | null;
  /**
   * For a sung take that stops following the song: where it diverges and where the cut leaves it (the last beat or
   * eighth before), in seconds of the scene; the rest of the scene shows its picture. Null when it follows to the end
   * or was not measured.
   */
  sync: { divergence: number; cutAt: number } | null;
  /** When a provider's filter refused this take: what kind of refusal (refunded like any failure). */
  declineKind: DeclineKind | null;
  /** The recovery step that made this take (reword, cutaway), when one did. */
  ladderStep: LadderStep | null;
};
export type SlopJob = {
  id: string;
  title: string;
  status: SlopStatus;
  stage: string | null;
  progress: number;
  credits: number;
  seconds: number;
  aspect: Aspect;
  /** `credits`: the scene's price in the quote. `spentCredits`: everything this scene has cost so far (its quote share plus redos that were not refunded). */
  /** `line`: the plan's, or for a reel planned before lines (or before its song was transcribed) the words sung over the scene's place in the cut. */
  /** `recovery`: when the scene's newest take was refused by a filter, what refused it and the next step the person may take (null when the ladder is spent). */
  scenes: (Omit<SlopScene, "line"> & { line: string | null; imageUrl: string | null; takes: SlopTake[]; selectedTake: number | null; credits: number; spentCredits: number; redoCredits: number; busy: boolean; recovery: { kind: DeclineKind; next: LadderStep | null; credits: number } | null })[];
  song: string | null;
  quoteExpiresAt: string | null;
  createdAt: string;
  finishedAt: string | null;
  error: string | null;
  /** Set when the reel failed because a filter refused a scene (the undelivered scenes were refunded). */
  declineKind: DeclineKind | null;
  video: string | null;
  poster: string | null;
  /** The song's tempo when the cut follows its bars, else null. */
  bpm: number | null;
  /** Where in the song the reel starts (null until planned, or without a song). */
  songStart: number | null;
  /** Length of the finished video (scenes end on bar lines, so it can be shorter than `seconds`). */
  videoSeconds: number | null;
  /** Bumped each time the video is cut again (a new take selected); part of the video's link. */
  revision: number;
  /** A take is being made or the video is being re-cut. */
  busy: boolean;
  /** For a recast reel: the source video, the part recast, and how. */
  recast: { video: string; start: number; seconds: number; people: { name: string; image: string; imageUrl: string }[]; resolution: RecastResolution; lipFix: boolean; sound: RecastSpec["sound"] } | null;
  /** The reel's style, when it has one. */
  style: { id: string; name: string } | null;
  /** The newest cut's QA: whether it passed and which gates failed (null before the first cut is checked). */
  qa: { pass: boolean; failing: GateId[]; revision: number } | null;
};

export class SlopError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** What generating one take gives back: its sync shift, its cost, and where a sung take stops following the song. */
type SceneMade = { offset: number | null; costUsd: number | null; divergence: number | null; cutAt: number | null };

/** A take a provider's filter refused, after any automatic recovery ran. */
export class DeclinedError extends GenerationError {
  kind: DeclineKind;
  constructor(message: string, kind: DeclineKind) {
    super(message, true);
    this.kind = kind;
  }
}

const planSchema = z.object({
  title: z.string().trim().min(1).max(80),
  aspect: z.enum(ASPECTS as [Aspect, ...Aspect[]]),
  song: z.string().regex(MEDIA_REF, "song must be a media:med_… reference").nullable().optional(),
  scenes: z.array(z.object({
    image: z.string().regex(MEDIA_REF, "image must be a media:med_… reference").optional(),
    with: z.array(z.string().trim().min(1).max(40)).max(MAX_SCENE_REFERENCES).optional(),
    singer: z.string().trim().min(1).max(40).optional(),
    prompt: z.string().trim().min(3).max(600),
    seconds: z.number().int(),
    lipSync: z.boolean().optional(),
    cut: z.number().min(1).max(RECAST_SECONDS.max).optional(),
    line: z.string().trim().max(300).optional(),
  }).strict()).min(1).max(MAX_SCENES),
  cast: z.array(z.object({
    name: z.string().trim().min(1).max(40).regex(/^[\p{L}\p{N}][\p{L}\p{N} '’._-]*$/u, "names are letters, numbers, spaces and ' . _ -"),
    image: z.string().regex(MEDIA_REF, "image must be a media:med_… reference"),
    kind: z.enum(["character", "place", "prop", "style"]).optional(),
  }).strict()).max(6).optional(),
  songStart: z.number().min(0).optional(),
  bpm: z.number().min(40).max(250).optional(),
  style: z.string().regex(/^[a-z0-9-]{1,40}$/, "style must be a style id").optional(),
  recast: z.object({
    video: z.string().regex(MEDIA_REF, "video must be a media:med_… reference"),
    start: z.number().min(0),
    people: z.array(z.object({ name: z.string().trim().min(1).max(40), image: z.string().regex(MEDIA_REF, "image must be a media:med_… reference") }).strict()).min(1).max(MAX_RECAST_PEOPLE),
    resolution: z.enum(RECAST_RESOLUTIONS as [RecastResolution, ...RecastResolution[]]),
    lipFix: z.boolean(),
    sound: z.enum(["source", "song", "none"]),
    prompt: z.string().trim().max(600).nullable(),
    consent: z.string(),
    cuts: z.array(z.number().min(0).max(RECAST_SECONDS.max)).max(60).optional(),
  }).strict().optional(),
}).strict();

export type SlopDeps = {
  db: Db;
  dataDir: string;
  credits: CreditConfig;
  provider: VideoProvider | null;
  /** A signed, expiring link to a library file or a job file (`slp_….video`, `.poster`, `.still-N`). */
  signedUrl: (kind: "media" | "slop", id: string) => string;
  /** Whether `modelUrl` links are reachable from the internet (the model can then fetch stills by URL). */
  publicLinks: boolean;
  /** A signed link on the address video models fetch from (default: `signedUrl`). */
  modelUrl?: (kind: "slop", id: string) => string;
  /** The styles a plan may name (styles/*.json). */
  styles?: ReelStyle[];
  /** Rewords a refused prompt keeping its scene and beat (null when it will not); without it nothing is reworded. */
  reword?: (prompt: string, kind: DeclineKind) => Promise<string | null>;
  /** The key owner's confirmed taste look, for plans with `style: "taste"` (null when none is confirmed). */
  tasteLook?: (key: ApiKey) => string | null;
};

export function ensureSlop(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS slop_jobs (
      id TEXT PRIMARY KEY,
      key_id TEXT NOT NULL REFERENCES api_keys(id),
      account_id TEXT,
      title TEXT NOT NULL,
      aspect TEXT NOT NULL,
      plan_json TEXT NOT NULL,
      credits INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('quoted', 'queued', 'running', 'succeeded', 'failed', 'expired')),
      stage TEXT,
      progress REAL NOT NULL DEFAULT 0,
      error TEXT,
      seconds REAL,
      quote_expires_at TEXT,
      created_at TEXT NOT NULL,
      approved_at TEXT,
      started_at TEXT,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS slop_jobs_by_key ON slop_jobs (key_id, created_at);
    CREATE INDEX IF NOT EXISTS slop_jobs_by_status ON slop_jobs (status, created_at);
  `);
  const columns = db.prepare("PRAGMA table_info(slop_jobs)").all() as { name: string }[];
  if (!columns.some((c) => c.name === "bpm")) db.exec("ALTER TABLE slop_jobs ADD COLUMN bpm REAL");
  // Where in the song the cut starts (its first downbeat when cutting on the beat), for editors that re-lay the song.
  if (!columns.some((c) => c.name === "song_start")) db.exec("ALTER TABLE slop_jobs ADD COLUMN song_start REAL");
  // The cut plan ({ songStart, lengths }), fixed once so redone scenes and re-cuts land on the same bar lines.
  if (!columns.some((c) => c.name === "cut_json")) db.exec("ALTER TABLE slop_jobs ADD COLUMN cut_json TEXT");
  if (!columns.some((c) => c.name === "revision")) db.exec("ALTER TABLE slop_jobs ADD COLUMN revision INTEGER NOT NULL DEFAULT 0");
  if (!columns.some((c) => c.name === "recut")) db.exec("ALTER TABLE slop_jobs ADD COLUMN recut INTEGER NOT NULL DEFAULT 0");
  // The moderation ladder: a refused first pass's kind, and each scene's recovery attempts (added columns only).
  if (!columns.some((c) => c.name === "decline_kind")) db.exec("ALTER TABLE slop_jobs ADD COLUMN decline_kind TEXT");
  if (!columns.some((c) => c.name === "ladder_json")) db.exec("ALTER TABLE slop_jobs ADD COLUMN ladder_json TEXT");
  // Each scene's price at quote time, so later price changes never rewrite what a customer was charged.
  if (!columns.some((c) => c.name === "scene_credits_json")) db.exec("ALTER TABLE slop_jobs ADD COLUMN scene_credits_json TEXT");
  // Every generated clip of a scene; the selected one is in the video.
  db.exec(`
    CREATE TABLE IF NOT EXISTS slop_takes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL REFERENCES slop_jobs(id),
      scene INTEGER NOT NULL,
      take INTEGER NOT NULL,
      file TEXT NOT NULL,
      change TEXT,
      lip_sync INTEGER NOT NULL DEFAULT 0,
      credits INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
      error TEXT,
      selected INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      finished_at TEXT,
      UNIQUE (job_id, scene, take)
    );
    CREATE INDEX IF NOT EXISTS slop_takes_by_status ON slop_takes (status, id);
  `);
  // Sync repair: how far a sung take's performance ran late (+) or early (-) against its slice.
  const takeColumns = db.prepare("PRAGMA table_info(slop_takes)").all() as { name: string }[];
  if (!takeColumns.some((c) => c.name === "sync_offset")) db.exec("ALTER TABLE slop_takes ADD COLUMN sync_offset REAL");
  if (!takeColumns.some((c) => c.name === "sync_divergence")) db.exec("ALTER TABLE slop_takes ADD COLUMN sync_divergence REAL");
  if (!takeColumns.some((c) => c.name === "sync_cut_at")) db.exec("ALTER TABLE slop_takes ADD COLUMN sync_cut_at REAL");
  // What the video provider charged for the take, when it says (to compare with what the customer paid).
  if (!takeColumns.some((c) => c.name === "provider_cost_usd")) db.exec("ALTER TABLE slop_takes ADD COLUMN provider_cost_usd REAL");
  // A take a filter refused keeps status 'failed' (refunded the same way) and says what kind of refusal it was;
  // a recovery take records its step, and a reworded take its own scene prompt.
  if (!takeColumns.some((c) => c.name === "decline_kind")) db.exec("ALTER TABLE slop_takes ADD COLUMN decline_kind TEXT");
  if (!takeColumns.some((c) => c.name === "ladder_step")) db.exec("ALTER TABLE slop_takes ADD COLUMN ladder_step TEXT");
  if (!takeColumns.some((c) => c.name === "scene_prompt")) db.exec("ALTER TABLE slop_takes ADD COLUMN scene_prompt TEXT");
}

const redoSchema = z.object({
  credits: z.number().int(),
  change: z.string().trim().max(400).optional(),
  lipSync: z.boolean().optional(),
}).strict();

const boardSchema = z.object({
  shots: z.array(z.object({
    id: z.string().trim().min(1).max(20),
    t0: z.number().min(0).max(3600), t1: z.number().min(0).max(3600), seconds: z.number().min(0).max(60),
    line: z.string().max(300).nullable(), kind: z.enum(["sung", "motion", "still"]),
    plate: z.string().max(80).nullable(), plates: z.array(z.string().max(80)).max(12),
    framing: z.string().max(200), action: z.string().max(600), devices: z.array(z.string().max(80)).max(12),
  }).strict()).min(1).max(MAX_SCENES),
  banned: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
}).strict();

const recoverSchema = z.object({
  step: z.enum(LADDER_STEPS as unknown as [LadderStep, ...LadderStep[]]),
  credits: z.number().int(),
  prompt: z.string().trim().min(3).max(600).optional(),
}).strict();

export class SlopJobs {
  deps: SlopDeps;
  private working = false;
  private idle: Promise<void> = Promise.resolve();

  constructor(deps: SlopDeps) {
    this.deps = deps;
    ensureSlop(deps.db);
    ensureQa(deps.db);
    ensureSpend(deps.db);
    ensureReviews(deps.db);
    // Jobs interrupted by a restart go back to the queue; finished clips on disk are kept.
    deps.db.prepare("UPDATE slop_jobs SET status = 'queued', stage = NULL, started_at = NULL WHERE status = 'running'").run();
    deps.db.prepare("UPDATE slop_takes SET status = 'queued' WHERE status = 'running'").run();
  }

  jobDir(id: string) {
    return path.join(this.deps.dataDir, "slop", id);
  }

  /** Credit for a plan: each scene at its provider price (plain, lip-synced or cast) times the multiplier. */
  price(plan: SlopPlan): number {
    return this.scenePrices(plan).reduce((a, b) => a + b, 0);
  }

  /** The look block of a plan's style, or null when it has none. */
  styleLook(plan: SlopPlan): string | null {
    if (plan.style === "taste") return plan.tasteLook ?? null;
    return plan.style ? (this.deps.styles ?? []).find((s) => s.id === plan.style)?.look ?? null : null;
  }

  scenePrices(plan: SlopPlan): number[] {
    return plan.scenes.map((scene) => this.scenePrice(plan, scene, Boolean(plan.recast ? plan.recast.lipFix : scene.lipSync)));
  }

  /** One scene's price; for a recast reel `lipSync` means re-syncing mouths (lip-fix). */
  private scenePrice(plan: SlopPlan, scene: SlopScene, lipSync: boolean): number {
    if (plan.recast) return recastCredits({ seconds: scene.seconds, resolution: plan.recast.resolution, lipFix: lipSync }, this.deps.provider, this.deps.credits);
    return sceneCredits({ ...scene, lipSync }, this.deps.provider, this.deps.credits);
  }

  /**
   * What a reel cost and earned, scene by scene and take by take: credits charged (quote shares and redos;
   * refunds taken off), their value in dollars, and what the video provider billed where it said.
   * Operator keys only: customers never see the studio's costs.
   */
  costs(key: ApiKey, id: string) {
    if (key.accountId) throw new SlopError(403, "operator_only", "cost reports are for the studio's operator keys");
    const job = this.get(key, id);
    const value = (credits: number) => Math.round(credits * this.deps.credits.centsPerCredit) / 100;
    const rows = this.deps.db.prepare("SELECT scene, take, credits, status, provider_cost_usd FROM slop_takes WHERE job_id = ? ORDER BY scene, take").all(id) as { scene: number; take: number; credits: number; status: string; provider_cost_usd: number | null }[];
    const shares = this.quotedShares(id, job.scenes.length);
    const scenes = job.scenes.map((scene, i) => {
      const takes = rows.filter((t) => Number(t.scene) === i).map((t) => {
        // Take 1 is paid by the scene's quote share; a failed redo was refunded.
        const credits = Number(t.take) === 1 ? shares[i] : t.status === "failed" ? 0 : Number(t.credits);
        return { take: Number(t.take), status: t.status, credits, chargedUsd: value(credits), providerCostUsd: t.provider_cost_usd };
      });
      const credits = takes.reduce((a, t) => a + t.credits, 0);
      const known = takes.filter((t) => t.providerCostUsd !== null);
      const providerCostUsd = known.length ? Math.round(known.reduce((a, t) => a + (t.providerCostUsd as number), 0) * 10000) / 10000 : null;
      return { scene: i + 1, prompt: scene.prompt, seconds: scene.seconds, cut: scene.cut ?? null, kind: job.recast ? "recast" : scene.with?.length ? "cast" : scene.lipSync ? "lip-sync" : "plain", credits, chargedUsd: value(credits), providerCostUsd, marginUsd: providerCostUsd === null ? null : Math.round((value(credits) - providerCostUsd) * 10000) / 10000, takes };
    });
    const credits = scenes.reduce((a, s) => a + s.credits, 0);
    const reported = scenes.filter((s) => s.providerCostUsd !== null);
    const providerCostUsd = reported.length ? Math.round(reported.reduce((a, s) => a + (s.providerCostUsd as number), 0) * 10000) / 10000 : null;
    const refunded = Number((this.deps.db.prepare("SELECT COALESCE(SUM(delta), 0) AS n FROM credit_events WHERE reason = 'refund' AND (ref = ? OR ref LIKE ?)").get(id, `${id}:%`) as { n: number }).n);
    return {
      reel: id, title: job.title, status: job.status, multiplier: this.deps.credits.multiplier,
      scenes,
      totals: { credits, chargedUsd: value(credits), refundedCredits: refunded, providerCostUsd, marginUsd: providerCostUsd === null ? null : Math.round((value(credits) - providerCostUsd) * 10000) / 10000, providerCostKnownFor: `${reported.length} of ${scenes.length} scenes` },
    };
  }

  /**
   * The reel's spend ledger: every paid video call with its listed price before it ran and what the provider said
   * after (null when it said nothing). Operator keys only, like costs.
   */
  spend(key: ApiKey, id: string) {
    if (key.accountId) throw new SlopError(403, "operator_only", "spend reports are for the studio's operator keys");
    this.get(key, id);
    return { reel: id, ...spendOf(this.deps.db, id) };
  }

  /**
   * What a quote is expected to cost the studio at the provider's listed prices, with where the prices came from.
   * Operator keys only: customers see credits, never the studio's costs.
   */
  estimate(key: ApiKey, id: string) {
    if (key.accountId) throw new SlopError(403, "operator_only", "cost estimates are for the studio's operator keys");
    const job = this.get(key, id);
    const plan = JSON.parse(String(this.row(key, id).plan_json)) as SlopPlan;
    const prices = this.deps.provider?.prices;
    const each = plan.scenes.map((scene) => plan.recast ? recastCostUsd(scene.seconds, plan.recast.resolution, plan.recast.lipFix, prices) : sceneCostUsd(scene, Boolean(scene.lipSync), prices));
    const usd = each.every((x) => x !== null) ? Math.round(each.reduce((a: number, b) => a + (b as number), 0) * 10000) / 10000 : null;
    return { reel: id, estimate: { usd, credits: job.credits, scenesUsd: each, priceSource: prices ? `${this.deps.provider?.name} listed prices` : null, pricedAt: now() } };
  }

  /** The pictures a reel of this key was made from (its scenes' and its cast's), for taste verdicts; empty when not its reel. */
  picturesOf(key: ApiKey, id: string): string[] {
    const row = this.deps.db.prepare("SELECT plan_json FROM slop_jobs WHERE id = ? AND key_id = ?").get(id, key.id) as { plan_json: string } | undefined;
    if (!row) return [];
    const plan = JSON.parse(row.plan_json) as SlopPlan;
    return [...new Set([...plan.scenes.map((s) => s.image).filter((x): x is string => Boolean(x)), ...(plan.cast ?? []).map((c) => c.image)])];
  }

  /* ---------------- music-video pipeline (STUDIO_MV_PIPELINE=on) ---------------- */

  private mvReel(key: ApiKey, id: string) {
    if ((process.env.STUDIO_MV_PIPELINE ?? "").trim().toLowerCase() !== "on") throw new SlopError(404, "not_enabled", "the music-video pipeline is off on this studio (STUDIO_MV_PIPELINE=on turns it on)");
    const row = this.row(key, id);
    const plan = JSON.parse(String(row.plan_json)) as SlopPlan;
    const cut = row.cut_json ? (JSON.parse(String(row.cut_json)) as CutPlan) : null;
    return { row, plan, cut };
  }

  /** The song's beats on the reel's clock (null without a song or a grid). */
  private async reelBeats(plan: SlopPlan, keyId: string, songStart: number, total: number): Promise<number[] | null> {
    if (!plan.song) return null;
    const song = resolveMedia(this.deps.db, this.deps.dataDir, keyId, plan.song);
    const grid = song ? await analyzeBeats(song).catch(() => null) : null;
    return grid ? grid.beats.map((b) => Math.round((b - songStart) * 1000) / 1000).filter((b) => b >= -0.001 && b <= total + 0.001) : null;
  }

  /** A board drafted from a planned reel, with its audit and the sung scenes' coverage. Free. */
  async board(key: ApiKey, id: string) {
    const { row, plan, cut } = this.mvReel(key, id);
    if (!cut) throw new SlopError(409, "not_ready", `reel ${id} is not planned on its song yet`);
    const cast = Object.fromEntries((plan.cast ?? []).map((c) => [c.name.toLowerCase(), c.image]));
    const shots = draftBoard(plan.scenes, cut.lengths, this.sceneLines(plan, row), cast);
    const total = cut.lengths.reduce((a, b) => a + b, 0);
    const audit = auditBoard(shots, { beats: await this.reelBeats(plan, String(row.key_id), cut.songStart, total) });
    const sung = (this.deps.db.prepare("SELECT scene, sync_cut_at FROM slop_takes WHERE job_id = ? AND selected = 1 ORDER BY scene").all(id) as { scene: number; sync_cut_at: number | null }[])
      .filter((t) => plan.scenes[Number(t.scene)]?.lipSync)
      .map((t) => ({ scene: Number(t.scene), seconds: cut.lengths[Number(t.scene)], cutAt: t.sync_cut_at == null ? null : Number(t.sync_cut_at) }));
    return { reel: id, shots, audit, coverage: sungCoverage(sung), covers: proposeCovers(sung) };
  }

  /** Audits a board the person (or their agent) edited. Free. */
  async auditBoard(key: ApiKey, id: string, input: unknown) {
    const { row, plan, cut } = this.mvReel(key, id);
    const parsed = boardSchema.safeParse(input ?? {});
    if (!parsed.success) throw new SlopError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".") || "board"}: ${i.message}`).join("; "));
    const shots = parsed.data.shots as BoardShot[];
    const total = Math.max(0, ...shots.map((s) => s.t1));
    const beats = cut ? await this.reelBeats(plan, String(row.key_id), cut.songStart, total) : null;
    return { reel: id, audit: auditBoard(shots, { beats, banned: parsed.data.banned }) };
  }

  /** The tools that made a reel, for its AI label: the models its paid calls ran on, or the studio's own. */
  private reelTools(id: string) {
    const used = this.deps.db.prepare("SELECT DISTINCT provider, model FROM spend_ledger WHERE job_id = ? AND status = 'succeeded'").all(id) as { provider: string; model: string }[];
    return used.length ? used : this.deps.provider ? [{ provider: this.deps.provider.name, model: this.deps.provider.model }] : [];
  }

  /**
   * The vertical cut of a finished reel (1080x1920, the picture laid out again over a blurred fill, at most 60 s) and
   * its checks: loudness, the hook window, the AI label. Free: nothing is generated.
   */
  async vertical(key: ApiKey, id: string) {
    const { row, plan } = this.mvReel(key, id);
    if (row.status !== "succeeded") throw new SlopError(409, "not_ready", `reel ${id} is ${row.status}`);
    const dir = this.jobDir(id);
    const total = Number(row.seconds ?? plan.scenes.reduce((a, s) => a + s.seconds, 0));
    const window = hookWindow(total);
    const next = path.join(dir, "vertical.next.mp4");
    await makeVertical(path.join(dir, "video.mp4"), next, window);
    renameSync(next, path.join(dir, "vertical.mp4"));
    const measured = plan.song ? await measureLoudness(path.join(dir, "vertical.mp4")) : null;
    const loudness = plan.song ? { ...loudnessVerdict(measured), measured } : { pass: true, reason: null, measured: null };
    return {
      reel: id,
      video: this.deps.signedUrl("slop", `${id}.vertical`),
      width: 1080, height: 1920, seconds: window.seconds,
      checks: { loudness, hook: window.short ? { pass: false, reason: `the reel is ${total} s; a hook is 15-60 s` } : { pass: true, reason: null }, captions: { pass: true, reason: null, note: "this reel burns in no captions" } },
      aiDisclosure: aiDisclosure(this.reelTools(id)),
    };
  }

  /** A draft of the post's text (title, premise, the AI line) for the person to edit and post themselves. Never posted. */
  postingCopy(key: ApiKey, id: string) {
    const { plan } = this.mvReel(key, id);
    const disclosure = aiDisclosure(this.reelTools(id));
    return { reel: id, copy: postingCopy({ title: plan.title, firstPrompt: plan.scenes[0]?.prompt ?? null }, disclosure), aiDisclosure: disclosure };
  }

  /** Each scene's share of the approved quote (the frozen per-scene prices, or the total split by seconds for older reels). */
  private quotedShares(id: string, count: number): number[] {
    const r = this.deps.db.prepare("SELECT credits, plan_json, scene_credits_json FROM slop_jobs WHERE id = ?").get(id) as { credits: number; plan_json: string; scene_credits_json: string | null };
    if (r.scene_credits_json) return JSON.parse(r.scene_credits_json) as number[];
    const plan = JSON.parse(r.plan_json) as SlopPlan;
    const total = plan.scenes.reduce((a, s) => a + s.seconds, 0);
    return plan.scenes.slice(0, count).map((s) => Math.round((Number(r.credits) * s.seconds) / total));
  }

  /** Checks a plan against the library and the provider and stores it as a quote. Charges nothing. */
  quote(key: ApiKey, input: unknown): SlopJob {
    const parsed = planSchema.safeParse(input);
    if (!parsed.success) throw new SlopError(400, "invalid_plan", parsed.error.issues.map((i) => `${i.path.join(".") || "plan"}: ${i.message}`).join("; "));
    const plan: SlopPlan = { ...parsed.data, song: parsed.data.song ?? null };
    const durations = this.deps.provider?.durations ?? DEFAULT_DURATIONS;
    const isPicture = (ref: string) => getMedia(this.deps.db, key.id, (MEDIA_REF.exec(ref) as RegExpExecArray)[1])?.kind === "image";
    if (plan.style === "taste") {
      // The owner's confirmed taste, frozen into the quote: a later profile never changes an approved reel.
      const look = this.deps.tasteLook?.(key) ?? null;
      if (!look) throw new SlopError(400, "invalid_plan", "style: taste needs a confirmed taste profile (see /v1/taste/profile)");
      plan.tasteLook = look;
    } else if (plan.style && !(this.deps.styles ?? []).some((s) => s.id === plan.style)) throw new SlopError(400, "invalid_plan", `style: ${plan.style} is not one of this studio's styles (${(this.deps.styles ?? []).map((s) => s.id).join(", ")})`);
    if (plan.recast) this.checkRecast(key, plan, plan.recast, isPicture);
    else this.checkScenes(plan, durations, isPicture);
    if (plan.song) {
      const item = getMedia(this.deps.db, key.id, (MEDIA_REF.exec(plan.song) as RegExpExecArray)[1]);
      if (!item || item.kind !== "audio") throw new SlopError(400, "invalid_plan", `song: ${plan.song} is not one of your songs`);
    }
    const id = `slp_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
    const at = new Date();
    const prices = this.scenePrices(plan);
    this.deps.db.prepare("INSERT INTO slop_jobs (id, key_id, account_id, title, aspect, plan_json, credits, status, quote_expires_at, created_at, scene_credits_json) VALUES (?, ?, ?, ?, ?, ?, ?, 'quoted', ?, ?, ?)")
      .run(id, key.id, key.accountId, plan.title, plan.aspect, JSON.stringify(plan), prices.reduce((a, b) => a + b, 0), new Date(at.getTime() + QUOTE_MINUTES * 60_000).toISOString(), at.toISOString(), JSON.stringify(prices));
    return this.get(key, id);
  }

  /**
   * A recast reel is one scene: the recast part of the video, played whole. Its consent must be on record for
   * this video (ticked by a person on the studio page) and match the version the plan carries.
   */
  private checkRecast(key: ApiKey, plan: SlopPlan, recast: RecastSpec, isPicture: (ref: string) => boolean) {
    const fail = (message: string) => { throw new SlopError(400, "invalid_plan", message); };
    if (plan.scenes.length !== 1 || plan.cast?.length) fail("a recast reel has exactly one scene and no cast");
    const [scene] = plan.scenes;
    if (scene.image || scene.with?.length || scene.lipSync || scene.singer) fail("scenes.0: a recast scene takes no picture, cast or lipSync (use recast.people and recast.lipFix)");
    if (!Number.isInteger(scene.seconds) || scene.seconds < RECAST_SECONDS.min || scene.seconds > RECAST_SECONDS.max) fail(`scenes.0.seconds: a recast is ${RECAST_SECONDS.min}–${RECAST_SECONDS.max} whole seconds`);
    if (scene.cut !== scene.seconds) fail("scenes.0.cut: a recast plays whole (cut = seconds)");
    const video = getMedia(this.deps.db, key.id, (MEDIA_REF.exec(recast.video) as RegExpExecArray)[1]);
    if (!video || video.kind !== "video") fail(`recast.video: ${recast.video} is not one of your videos`);
    for (const [k, person] of recast.people.entries()) if (!isPicture(person.image)) fail(`recast.people.${k}.image: ${person.image} is not one of your pictures`);
    if (this.deps.provider && !this.deps.provider.recast) fail("recasting is not available on this server");
    if (recast.sound === "none" ? plan.song !== null : !plan.song) fail("recast.sound: \"source\" and \"song\" need the plan's song (the video's own sound, or the new song); \"none\" has no song");
    if (recast.lipFix && recast.sound === "none") fail("recast.lipFix: mouths need a sound to follow");
    if (recast.lipFix && this.deps.provider?.recastLipFix === false) fail("recast.lipFix: lip-fix needs the fal video model on this server");
    if (this.deps.provider?.recastNeedsLinks && !this.deps.publicLinks) fail(RECAST_NEEDS_LINKS);
    if (this.deps.provider?.recastPictures === false && (recast.prompt ?? "").length < 10) fail("recast.prompt: this server's recast model cannot see photos, so describe the new character in a sentence");
    if (plan.songStart === undefined ? plan.song !== null : plan.song === null) fail("songStart: give it exactly when the plan has a song");
    if (recast.consent !== RECAST_CONSENT_VERSION || !recastConsented(this.deps.db, key, (video as { id: string }).id)) {
      throw new SlopError(428, "recast_consent_required", "the person must tick the recast consent for this video on the studio page first", { version: RECAST_CONSENT_VERSION, video: recast.video });
    }
  }

  private checkScenes(plan: SlopPlan, durations: readonly number[], isPicture: (ref: string) => boolean) {
    const castNames = new Map<string, CastMember>();
    for (const [k, member] of (plan.cast ?? []).entries()) {
      if (castNames.has(member.name.toLowerCase())) throw new SlopError(400, "invalid_plan", `cast.${k}.name: ${member.name} is listed twice`);
      if (!isPicture(member.image)) throw new SlopError(400, "invalid_plan", `cast.${k}.image: ${member.image} is not one of your pictures`);
      castNames.set(member.name.toLowerCase(), member);
    }
    for (const [i, scene] of plan.scenes.entries()) {
      if (!durations.includes(scene.seconds)) throw new SlopError(400, "invalid_plan", `scenes.${i}.seconds: must be one of ${durations.join(", ")}`);
      const names = scene.with ?? [];
      if (!scene.image && !names.length) throw new SlopError(400, "invalid_plan", `scenes.${i}: give the scene a picture, a cast (with), or both`);
      if (scene.image && !isPicture(scene.image)) throw new SlopError(400, "invalid_plan", `scenes.${i}.image: ${scene.image} is not one of your pictures`);
      const unknown = names.find((n) => !castNames.has(n.toLowerCase()));
      if (unknown) throw new SlopError(400, "invalid_plan", `scenes.${i}.with: ${unknown} is not in the cast`);
      if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new SlopError(400, "invalid_plan", `scenes.${i}.with: a name is listed twice`);
      if (names.length + (scene.image ? 1 : 0) > MAX_SCENE_REFERENCES) throw new SlopError(400, "invalid_plan", `scenes.${i}: at most ${MAX_SCENE_REFERENCES} references per scene (cast plus the scene's picture)`);
      if (scene.singer && !names.some((n) => n.toLowerCase() === scene.singer?.toLowerCase())) throw new SlopError(400, "invalid_plan", `scenes.${i}.singer: ${scene.singer} is not in this scene`);
      if (names.length && this.deps.provider && !this.deps.provider.reference) throw new SlopError(400, "invalid_plan", "scenes with a cast are not available on this server");
      if (names.length && scene.lipSync && this.deps.provider?.referenceAudio === false) throw new SlopError(400, "invalid_plan", `scenes.${i}: a cast cannot sing on this server (its video model takes no audio); drop lipSync or the cast`);
      if (names.length && scene.lipSync && this.deps.provider?.referenceAudioNeedsLinks && !this.deps.publicLinks) throw new SlopError(400, "invalid_plan", `scenes.${i}: a cast sings here only when the studio has a public https address the model can fetch the song from`);
    }
    const timed = plan.scenes.filter((s) => s.cut !== undefined).length;
    if (timed || plan.songStart !== undefined) {
      // A timed plan gives every scene a cut; with a song it also says where in the song it starts.
      if (timed !== plan.scenes.length || (plan.song ? plan.songStart === undefined : plan.songStart !== undefined)) throw new SlopError(400, "invalid_plan", "a timed plan needs a cut for every scene, and songStart exactly when it has a song (plan_reel and plan_from_video make one)");
      const long = plan.scenes.findIndex((s) => (s.cut as number) > s.seconds + 0.001);
      if (long >= 0) throw new SlopError(400, "invalid_plan", `scenes.${long}.cut: a scene cannot play longer than the ${plan.scenes[long].seconds} s generated`);
    }
    if (plan.scenes.some((s) => s.lipSync)) {
      if (!plan.song) throw new SlopError(400, "invalid_plan", "lip-synced scenes need a song to sing");
      // A singing picture needs the lip-sync model; a singing cast sings through the reference model (checked above).
      if (this.deps.provider && !this.deps.provider.lipSync && plan.scenes.some((sc) => sc.lipSync && !sc.with?.length)) throw new SlopError(400, "invalid_plan", "lip-sync is not available on this server");
    }
  }

  /** A person's approval of the exact quoted credit: the only path that spends. */
  approve(key: ApiKey, id: string, credits: unknown): { job: SlopJob; balance: number | null } {
    const row = this.row(key, id);
    if (row.status === "quoted" && Date.parse(String(row.quote_expires_at)) < Date.now()) {
      this.deps.db.prepare("UPDATE slop_jobs SET status = 'expired' WHERE id = ? AND status = 'quoted'").run(id);
      throw new SlopError(410, "quote_expired", "this quote expired; ask for a new one");
    }
    if (row.status !== "quoted") throw new SlopError(409, "not_quoted", `this job is already ${row.status === "expired" ? "expired" : "approved"}`);
    if (credits !== Number(row.credits)) throw new SlopError(409, "quote_changed", `approve exactly the quoted ${row.credits} credits`, { credits: Number(row.credits) });
    if (!this.deps.provider) throw new SlopError(503, "generation_unavailable", "video generation is not configured on this server");
    let balance: number | null = null;
    try {
      // Operator keys have no account and no wallet; their spend shows in usage only.
      if (key.accountId) balance = spend(this.deps.db, key.accountId, Number(row.credits), id);
    } catch (error) {
      if (error instanceof CreditError) throw new SlopError(error.status, error.code, error.message, error.details);
      throw error;
    }
    this.deps.db.prepare("UPDATE slop_jobs SET status = 'queued', approved_at = ?, stage = 'queued' WHERE id = ?").run(now(), id);
    this.kick();
    return { job: this.get(key, id), balance };
  }

  /**
   * Makes a new take of one scene of a finished reel, for exactly that scene's credit (a
   * person's click, like approving a quote). `change` applies to this take only. When the
   * take succeeds it is selected and the reel is cut again; if it fails its credit comes back.
   */
  redo(key: ApiKey, id: string, sceneIndex: number, input: unknown): { job: SlopJob; balance: number | null } {
    const row = this.row(key, id);
    if (row.status !== "succeeded") throw new SlopError(409, "not_ready", `reel ${id} is ${row.status}; scenes can be redone once it is finished`);
    const plan = JSON.parse(String(row.plan_json)) as SlopPlan;
    const scene = plan.scenes[sceneIndex];
    if (!scene) throw new SlopError(404, "not_found", `reel ${id} has no scene ${sceneIndex + 1}`);
    const parsed = redoSchema.safeParse(input ?? {});
    if (!parsed.success) throw new SlopError(400, "invalid_request", "body must be { credits, change?, lipSync? }");
    if (!this.deps.provider) throw new SlopError(503, "generation_unavailable", "video generation is not configured on this server");
    const lipSync = parsed.data.lipSync ?? Boolean(plan.recast ? plan.recast.lipFix : scene.lipSync);
    if (plan.recast) {
      if (!this.deps.provider.recast) throw new SlopError(400, "invalid_request", "recasting is not available on this server");
      if (lipSync && !plan.song) throw new SlopError(400, "invalid_request", "lip-fix needs a sound for mouths to follow");
    } else {
      if (lipSync && (!plan.song || (!this.deps.provider.lipSync && !scene.with?.length))) throw new SlopError(400, "invalid_request", plan.song ? "lip-sync is not available on this server" : "lip-sync needs the reel to have a song");
      if (lipSync && scene.with?.length && this.deps.provider.referenceAudio === false) throw new SlopError(400, "invalid_request", "a cast cannot sing on this server (its video model takes no audio)");
      if (lipSync && scene.with?.length && this.deps.provider.referenceAudioNeedsLinks && !this.deps.publicLinks) throw new SlopError(400, "invalid_request", "a cast sings here only when the studio has a public https address");
    }
    this.ensureTakes(id, plan);
    return this.queueTake(key, id, plan, sceneIndex, { credits: parsed.data.credits, change: parsed.data.change || null, lipSync, scenePrompt: null, ladderStep: null });
  }

  /**
   * Recovers a scene a filter refused, one step of the ladder at a time and only the step it offers next: a reword
   * in the person's own words, or a cutaway (the singer's mouth out of shot). Each is a new take for the scene's
   * redo credit, refunded if it fails. Asking for another picture charges nothing and stops: choosing the picture is
   * the person's. No step alters an image (see pipeline/moderation.ts).
   */
  recover(key: ApiKey, id: string, sceneIndex: number, input: unknown): { job: SlopJob; balance: number | null; needsUser: string | null } {
    const row = this.row(key, id);
    if (row.status !== "succeeded") throw new SlopError(409, "not_ready", `reel ${id} is ${row.status}; a refused scene is recovered once the reel is finished (a reel refused before it finished was refunded; make it again)`);
    const plan = JSON.parse(String(row.plan_json)) as SlopPlan;
    const scene = plan.scenes[sceneIndex];
    if (!scene) throw new SlopError(404, "not_found", `reel ${id} has no scene ${sceneIndex + 1}`);
    const parsed = recoverSchema.safeParse(input ?? {});
    if (!parsed.success) throw new SlopError(400, "invalid_request", "body must be { step, credits, prompt? }");
    if (!this.deps.provider) throw new SlopError(503, "generation_unavailable", "video generation is not configured on this server");
    this.ensureTakes(id, plan);
    const recovery = this.recoveryOf(id, plan, sceneIndex);
    if (!recovery) throw new SlopError(409, "not_declined", `scene ${sceneIndex + 1}'s newest take was not refused by a filter`);
    if (recovery.next !== parsed.data.step) {
      throw new SlopError(409, "step_not_offered", recovery.next ? `the next step for scene ${sceneIndex + 1} is ${recovery.next}` : `scene ${sceneIndex + 1} has no recovery step left`, { next: recovery.next });
    }
    const step = parsed.data.step;
    if (step === "ask_for_other_image") {
      if (parsed.data.credits !== 0) throw new SlopError(409, "quote_changed", "asking for another picture is free", { credits: 0 });
      this.logAttempt(id, sceneIndex, { step, take: 0, declineKind: recovery.kind, prompt: null, provider: this.deps.provider.name, imageSha256: scene.image ?? null, outcome: "needs_user", at: now() }, scene.image ?? null);
      return { job: this.get(key, id), balance: null, needsUser: "Choose another picture for this scene yourself and make the reel again; the studio never changes a picture to get past a filter." };
    }
    if (step === "alt_provider_same_image") throw new SlopError(409, "step_not_offered", "no second video provider is configured on this server");
    if (step === "reword" && !parsed.data.prompt) throw new SlopError(400, "invalid_request", "a reword needs the new scene prompt, in your own words");
    const queued = this.queueTake(key, id, plan, sceneIndex, {
      credits: parsed.data.credits,
      change: step === "cutaway" ? CUTAWAY_CHANGE : null,
      lipSync: recovery.lipSync,
      scenePrompt: step === "reword" ? (parsed.data.prompt as string) : null,
      ladderStep: step,
    });
    return { ...queued, needsUser: null };
  }

  /** The refusal on a scene's newest take and the step the ladder offers next, or null when it was not refused. */
  private recoveryOf(id: string, plan: SlopPlan, sceneIndex: number): { kind: DeclineKind; next: LadderStep | null; lipSync: boolean; credits: number } | null {
    const newest = this.deps.db.prepare("SELECT status, decline_kind, lip_sync FROM slop_takes WHERE job_id = ? AND scene = ? ORDER BY take DESC LIMIT 1").get(id, sceneIndex) as { status: string; decline_kind: string | null; lip_sync: number } | undefined;
    if (!newest || newest.status !== "failed" || !newest.decline_kind) return null;
    const scene = plan.scenes[sceneIndex];
    const kind = newest.decline_kind as DeclineKind;
    const sung = Boolean(newest.lip_sync) || Boolean(scene.lipSync);
    const next = nextStep({ kind, sung, tried: this.ladderOf(id, sceneIndex).map((a) => a.step), altProvider: false });
    // A reword keeps the refused take's own lip-sync choice; a cutaway never sings.
    const lipSync = next === "cutaway" ? false : Boolean(newest.lip_sync);
    return { kind, next, lipSync, credits: this.scenePrice(plan, scene, lipSync) };
  }

  private recoveryView(id: string, plan: SlopPlan, sceneIndex: number): { kind: DeclineKind; next: LadderStep | null; credits: number } | null {
    const r = this.recoveryOf(id, plan, sceneIndex);
    return r ? { kind: r.kind, next: r.next, credits: r.next === "ask_for_other_image" || r.next === null ? 0 : r.credits } : null;
  }

  /** Charges a scene's redo price and queues the take (refunded by runTake if it fails). */
  private queueTake(key: ApiKey, id: string, plan: SlopPlan, sceneIndex: number, t: { credits: number; change: string | null; lipSync: boolean; scenePrompt: string | null; ladderStep: LadderStep | null }): { job: SlopJob; balance: number | null } {
    const scene = plan.scenes[sceneIndex];
    const lipSync = t.lipSync;
    if (this.deps.db.prepare("SELECT 1 FROM slop_takes WHERE job_id = ? AND scene = ? AND status IN ('queued', 'running')").get(id, sceneIndex)) throw new SlopError(409, "busy", `scene ${sceneIndex + 1} already has a take on the way`);
    const price = this.scenePrice(plan, scene, lipSync);
    if (t.credits !== price) throw new SlopError(409, "quote_changed", `redoing scene ${sceneIndex + 1} costs ${price} credits`, { credits: price });
    const take = Number((this.deps.db.prepare("SELECT COALESCE(MAX(take), 0) + 1 AS n FROM slop_takes WHERE job_id = ? AND scene = ?").get(id, sceneIndex) as { n: number }).n);
    let balance: number | null = null;
    try {
      if (key.accountId) balance = spend(this.deps.db, key.accountId, price, takeRef(id, sceneIndex, take));
    } catch (error) {
      if (error instanceof CreditError) throw new SlopError(error.status, error.code, error.message, error.details);
      throw error;
    }
    this.deps.db.prepare("INSERT INTO slop_takes (job_id, scene, take, file, change, lip_sync, credits, status, created_at, scene_prompt, ladder_step) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)")
      .run(id, sceneIndex, take, takeFile(sceneIndex, take), t.change, lipSync ? 1 : 0, price, now(), t.scenePrompt, t.ladderStep);
    this.kick();
    return { job: this.get(key, id), balance };
  }

  /** Puts an earlier (or any finished) take back in the reel and cuts it again. Free. */
  select(key: ApiKey, id: string, sceneIndex: number, take: unknown): { job: SlopJob } {
    const row = this.row(key, id);
    if (row.status !== "succeeded") throw new SlopError(409, "not_ready", `reel ${id} is ${row.status}`);
    const plan = JSON.parse(String(row.plan_json)) as SlopPlan;
    if (!plan.scenes[sceneIndex]) throw new SlopError(404, "not_found", `reel ${id} has no scene ${sceneIndex + 1}`);
    this.ensureTakes(id, plan);
    const found = this.deps.db.prepare("SELECT status FROM slop_takes WHERE job_id = ? AND scene = ? AND take = ?").get(id, sceneIndex, take as number) as { status: string } | undefined;
    if (!Number.isInteger(take) || !found) throw new SlopError(404, "not_found", `scene ${sceneIndex + 1} has no take ${String(take)}`);
    if (found.status !== "succeeded") throw new SlopError(409, "not_ready", `take ${String(take)} is ${found.status}`);
    this.choose(id, sceneIndex, take as number);
    this.deps.db.prepare("UPDATE slop_jobs SET recut = 1, stage = 'cutting again' WHERE id = ?").run(id);
    this.kick();
    return { job: this.get(key, id) };
  }

  get(key: ApiKey, id: string): SlopJob {
    return this.toJob(this.row(key, id));
  }

  list(key: ApiKey, limit = 20): SlopJob[] {
    this.deps.db.prepare("UPDATE slop_jobs SET status = 'expired' WHERE key_id = ? AND status = 'quoted' AND quote_expires_at < ?").run(key.id, now());
    return (this.deps.db.prepare("SELECT * FROM slop_jobs WHERE key_id = ? ORDER BY created_at DESC LIMIT ?").all(key.id, limit) as Record<string, unknown>[]).map((r) => this.toJob(r));
  }

  /**
   * What an editor needs to re-open a finished reel: with a song, the picture without sound
   * (`cut.mp4`, made once) and the song as its own track from where the cut starts in it, so
   * the music stays editable and in sync; without a song, the video as it is.
   */
  async handoff(key: ApiKey, id: string): Promise<{ video: { url: string; name: string }; aspect: Aspect; seconds: number; song: { mediaId: string; name: string; trimStart: number } | null }> {
    const row = this.row(key, id);
    if (row.status !== "succeeded") throw new SlopError(409, "not_ready", `reel ${id} is ${row.status}`);
    const plan = JSON.parse(String(row.plan_json)) as SlopPlan;
    const seconds = Number(row.seconds);
    const name = `${plan.title}.mp4`;
    const songId = plan.song ? (MEDIA_REF.exec(plan.song) as RegExpExecArray)[1] : null;
    const song = songId ? getMedia(this.deps.db, key.id, songId) : null;
    if (!song) return { video: { url: this.deps.signedUrl("slop", `${id}.video`), name }, aspect: plan.aspect, seconds, song: null };
    const cut = path.join(this.jobDir(id), "cut.mp4");
    if (!existsSync(cut)) await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", path.join(this.jobDir(id), "video.mp4"), "-an", "-c:v", "copy", "-movflags", "+faststart", cut]);
    return { video: { url: this.deps.signedUrl("slop", `${id}.cut`), name }, aspect: plan.aspect, seconds, song: { mediaId: song.id, name: song.name, trimStart: Number(row.song_start ?? 0) } };
  }

  /** The file behind a signed job link id (`slp_….video`, `.cut`, `.poster`, `.still-3`, `.audio-3`, `.take-3-2`). */
  file(id: string): { file: string; type: string; name: string } | null {
    const t = /^(slp_[0-9a-f]{20})\.take-(\d{1,2})-(\d{1,3})$/.exec(id);
    if (t) {
      const file = path.join(this.jobDir(t[1]), takeFile(Number(t[2]), Number(t[3])));
      return existsSync(file) ? { file, type: "video/mp4", name: `${t[1]}-scene${Number(t[2]) + 1}-take${t[3]}.mp4` } : null;
    }
    // Links handed to models end in the file's own extension (providers check it); page links have none.
    const m = /^(slp_[0-9a-f]{20})\.(video|cut|vertical|source|poster|sheet-\d{1,2}-\d{1,3}|still-\d{1,2}|audio-\d{1,2}(?:-bed)?|cast-\d|person-\d|recast-piece-\d{1,2})(\.(?:mp4|wav|jpg))?$/.exec(id);
    if (!m) return null;
    const [, job, part, ext] = m;
    if (ext && ext !== `.${partExtension(part)}`) return null;
    const audio = part.startsWith("audio-");
    const movie = partExtension(part) === "mp4";
    const file = path.join(this.jobDir(job), movie ? `${part}.mp4` : part === "poster" ? "poster.jpg" : audio ? `${part}.wav` : `${part}.jpg`);
    // A take's contact sheet: sheet-<scene>-<take>.jpg.
    if (!existsSync(file)) return null;
    return { file, type: movie ? "video/mp4" : audio ? "audio/wav" : "image/jpeg", name: `${job}${part === "video" ? "" : `-${part}`}.${movie ? "mp4" : audio ? "wav" : "jpg"}` };
  }

  resume() {
    this.kick();
  }

  whenIdle(): Promise<void> {
    return this.idle;
  }

  private row(key: ApiKey, id: string): Record<string, unknown> {
    const row = this.deps.db.prepare("SELECT * FROM slop_jobs WHERE id = ? AND key_id = ?").get(id, key.id) as Record<string, unknown> | undefined;
    if (!row) throw new SlopError(404, "not_found", `no job ${id}`);
    return row;
  }

  private toJob(r: Record<string, unknown>): SlopJob {
    const plan = JSON.parse(String(r.plan_json)) as SlopPlan;
    const id = String(r.id);
    const done = r.status === "succeeded";
    if (done) this.ensureTakes(id, plan);
    const takes = done ? (this.deps.db.prepare("SELECT * FROM slop_takes WHERE job_id = ? ORDER BY scene, take").all(id) as Record<string, unknown>[]) : [];
    const revision = Number(r.revision ?? 0);
    // The revision keeps a browser from showing a cached earlier cut.
    const versioned = (url: string) => `${url}&rev=${revision}`;
    const shares = this.quotedShares(id, plan.scenes.length);
    const lines = this.sceneLines(plan, r);
    const scenes = plan.scenes.map((scene, i) => {
      const own = takes.filter((t) => Number(t.scene) === i).map((t): SlopTake => ({
        take: Number(t.take),
        status: t.status as SlopTakeStatus,
        change: t.change == null ? null : String(t.change),
        lipSync: Boolean(t.lip_sync),
        credits: Number(t.take) === 1 ? shares[i] : Number(t.credits),
        selected: Boolean(t.selected),
        error: t.error == null ? null : String(t.error),
        createdAt: String(t.created_at),
        url: t.status === "succeeded" ? this.deps.signedUrl("slop", `${id}.take-${i}-${Number(t.take)}`) : null,
        syncOffset: t.sync_offset == null ? null : Number(t.sync_offset),
        sync: t.sync_divergence == null || t.sync_cut_at == null ? null : { divergence: Number(t.sync_divergence), cutAt: Number(t.sync_cut_at) },
        declineKind: t.decline_kind == null ? null : (String(t.decline_kind) as DeclineKind),
        ladderStep: t.ladder_step == null ? null : (String(t.ladder_step) as LadderStep),
      }));
      return {
        ...scene,
        line: lines[i],
        imageUrl: this.sceneImageUrl(plan, scene),
        takes: own,
        selectedTake: own.find((t) => t.selected)?.take ?? null,
        credits: shares[i],
        spentCredits: (own.length ? 0 : shares[i]) + own.reduce((a, t) => a + (t.status === "failed" ? 0 : t.credits), 0),
        redoCredits: this.scenePrice(plan, scene, Boolean(plan.recast ? plan.recast.lipFix : scene.lipSync)),
        busy: own.some((t) => t.status === "queued" || t.status === "running"),
        recovery: done ? this.recoveryView(id, plan, i) : null,
      };
    });
    return {
      id,
      title: String(r.title),
      status: r.status as SlopStatus,
      stage: r.stage == null ? null : String(r.stage),
      progress: Number(r.progress),
      credits: Number(r.credits),
      seconds: plan.scenes.reduce((sum, s) => sum + s.seconds, 0),
      aspect: plan.aspect,
      scenes,
      song: plan.song,
      quoteExpiresAt: r.status === "quoted" ? String(r.quote_expires_at) : null,
      createdAt: String(r.created_at),
      finishedAt: r.finished_at == null ? null : String(r.finished_at),
      error: r.error == null ? null : String(r.error),
      declineKind: r.decline_kind == null ? null : (String(r.decline_kind) as DeclineKind),
      video: done ? versioned(this.deps.signedUrl("slop", `${id}.video`)) : null,
      poster: done ? versioned(this.deps.signedUrl("slop", `${id}.poster`)) : null,
      bpm: r.bpm == null ? null : Number(r.bpm),
      songStart: r.song_start == null || !plan.song ? null : Number(r.song_start),
      videoSeconds: done && r.seconds != null ? Number(r.seconds) : null,
      revision,
      busy: Boolean(Number(r.recut)) || scenes.some((s) => s.busy),
      style: plan.style ? { id: plan.style, name: plan.style === "taste" ? "Your taste" : (this.deps.styles ?? []).find((s) => s.id === plan.style)?.name ?? plan.style } : null,
      qa: qaSummary(latestQa(this.deps.db, id)),
      recast: plan.recast ? {
        video: plan.recast.video, start: plan.recast.start, seconds: plan.scenes[0].seconds, resolution: plan.recast.resolution, lipFix: plan.recast.lipFix, sound: plan.recast.sound,
        people: plan.recast.people.map((p) => ({ ...p, imageUrl: this.deps.signedUrl("media", (MEDIA_REF.exec(p.image) as RegExpExecArray)[1]) })),
      } : null,
    };
  }

  /**
   * What is sung while each scene plays: the plan's lines, else (when the song is transcribed and the cut
   * is known) the words over each scene's place in the song. Null where nothing is sung.
   */
  private sceneLines(plan: SlopPlan, r: Record<string, unknown>): (string | null)[] {
    if (plan.scenes.some((s) => s.line !== undefined) || !plan.song || plan.recast) return plan.scenes.map((s) => s.line ?? null);
    const cut = r.cut_json ? (JSON.parse(String(r.cut_json)) as CutPlan) : plan.scenes.every((s) => s.cut !== undefined) ? { songStart: plan.songStart ?? 0, lengths: plan.scenes.map((s) => s.cut as number) } : null;
    const words = cut ? cachedLyrics(this.deps.dataDir, (MEDIA_REF.exec(plan.song) as RegExpExecArray)[1]) : null;
    if (!cut || !words) return plan.scenes.map(() => null);
    let at = cut.songStart;
    return cut.lengths.map((length) => { const line = sungLine(words, at, length); at += length; return line; });
  }

  /** The picture that stands for a scene: its own, else its first cast member's (or a recast's first new person). */
  private sceneImageUrl(plan: SlopPlan, scene: SlopScene): string | null {
    const ref = scene.image ?? (plan.cast ?? []).find((c) => c.name.toLowerCase() === scene.with?.[0]?.toLowerCase())?.image ?? plan.recast?.people[0]?.image;
    return ref ? this.deps.signedUrl("media", (MEDIA_REF.exec(ref) as RegExpExecArray)[1]) : null;
  }

  /** A reel finished before takes existed gets take 1 of each scene from the clips on disk. */
  private ensureTakes(id: string, plan: SlopPlan) {
    if (this.deps.db.prepare("SELECT 1 FROM slop_takes WHERE job_id = ? LIMIT 1").get(id)) return;
    const at = now();
    for (const [i, scene] of plan.scenes.entries()) {
      if (existsSync(path.join(this.jobDir(id), takeFile(i, 1)))) {
        this.deps.db.prepare("INSERT OR IGNORE INTO slop_takes (job_id, scene, take, file, lip_sync, credits, status, selected, created_at, finished_at) VALUES (?, ?, 1, ?, ?, 0, 'succeeded', 1, ?, ?)")
          .run(id, i, takeFile(i, 1), scene.lipSync ? 1 : 0, at, at);
      }
    }
  }

  private choose(id: string, sceneIndex: number, take: number) {
    this.deps.db.prepare("UPDATE slop_takes SET selected = CASE WHEN take = ? THEN 1 ELSE 0 END WHERE job_id = ? AND scene = ?").run(take, id, sceneIndex);
  }

  private kick() {
    if (this.working) return;
    this.working = true;
    this.idle = this.drain().finally(() => { this.working = false; });
  }

  /** One worker: new reels first, then redone scenes, then reels waiting to be cut again. */
  private async drain(): Promise<void> {
    for (;;) {
      const job = this.deps.db.prepare("SELECT * FROM slop_jobs WHERE status = 'queued' ORDER BY approved_at LIMIT 1").get() as Record<string, unknown> | undefined;
      if (job) { await this.runJob(job); continue; }
      const take = this.deps.db.prepare("SELECT * FROM slop_takes WHERE status = 'queued' ORDER BY id LIMIT 1").get() as Record<string, unknown> | undefined;
      if (take) { await this.runTake(take); continue; }
      const recut = this.deps.db.prepare("SELECT id FROM slop_jobs WHERE recut = 1 AND status = 'succeeded' LIMIT 1").get() as { id: string } | undefined;
      if (recut) { await this.recut(recut.id); continue; }
      return;
    }
  }

  private progress(id: string, stage: string, progress: number) {
    this.deps.db.prepare("UPDATE slop_jobs SET stage = ?, progress = ? WHERE id = ?").run(stage, progress, id);
  }

  /** What generating any take of this reel needs: the song, the cut plan, and where each scene sits in the song. */
  private async context(job: Record<string, unknown>) {
    const id = String(job.id);
    const keyId = String(job.key_id);
    const plan = JSON.parse(String(job.plan_json)) as SlopPlan;
    const provider = this.deps.provider;
    if (!provider) throw new GenerationError("video generation is not configured on this server", true);
    const song = plan.song ? resolveMedia(this.deps.db, this.deps.dataDir, keyId, plan.song) : null;
    if (plan.song && !song) throw new GenerationError(`the song ${plan.song} is no longer in the library`, true);
    // The cut is planned once, before generating: scenes end on the song's bar lines (a song with
    // no steady pulse, or no song, keeps whole clips), and a lip-synced scene must perform exactly
    // the part of the song it plays over.
    let cut = job.cut_json ? (JSON.parse(String(job.cut_json)) as CutPlan) : null;
    if (!cut && plan.scenes.every((s) => s.cut !== undefined)) {
      // A timed plan (plan_reel, plan_from_video) already chose the window and the cuts.
      cut = { songStart: plan.songStart ?? 0, lengths: plan.scenes.map((s) => s.cut as number), snapped: true };
      this.deps.db.prepare("UPDATE slop_jobs SET bpm = ?, song_start = ?, cut_json = ? WHERE id = ?").run(plan.bpm ?? null, cut.songStart, JSON.stringify(cut), id);
    }
    if (!cut) {
      if (song) this.progress(id, "finding the beat", 0);
      const grid = song ? await analyzeBeats(song).catch(() => null) : null;
      cut = planCuts(grid, plan.scenes.map((s) => s.seconds));
      this.deps.db.prepare("UPDATE slop_jobs SET bpm = ?, song_start = ?, cut_json = ? WHERE id = ?").run(grid?.bpm ?? null, cut.songStart, JSON.stringify(cut), id);
    }
    const plannedCut = cut;
    const songAt = plan.scenes.map((_, i) => plannedCut.songStart + plannedCut.lengths.slice(0, i).reduce((a, b) => a + b, 0));
    // A cast member singing gets their lines cued in the prompt, so the lyrics are worth waiting for.
    const castSings = plan.scenes.some((s) => s.lipSync && s.with?.length);
    const words = song && plan.song && castSings ? await lyricsFor(this.deps.dataDir, (MEDIA_REF.exec(plan.song) as RegExpExecArray)[1], song).catch(() => null) : null;
    return { id, keyId, plan, provider, song, cut: plannedCut, songAt, words, dir: this.jobDir(id) };
  }

  /**
   * Generates one take of one scene into `out` (one retry for transient failures) and adds it to
   * the library. For a sung take it returns how far the performance ran off its song slice.
   */
  private async generateScene(ctx: Awaited<ReturnType<SlopJobs["context"]>>, i: number, out: string, extra: { change: string | null; lipSync: boolean; scenePrompt?: string | null; ladderStep?: LadderStep | null; take?: number; credits?: number }): Promise<SceneMade> {
    const { id, keyId, plan, provider, song, songAt, words, dir } = ctx;
    const scene = plan.scenes[i];
    // A reworded take carries its own scene prompt; everything else about the scene stays as planned.
    const own = extra.scenePrompt ?? null;
    // Set by the branch that has a prompt: the scene's text to reword, and how to rebuild the request from new text.
    let basePrompt: string | null = null;
    let reprompt: ((text: string) => void) | null = null;
    // Model-facing links end in the file's extension: MiniMax refuses an audio link that does not end in .wav or .mp3.
    const link = (part: string) => (this.deps.publicLinks ? (this.deps.modelUrl ?? this.deps.signedUrl)("slop", `${id}.${part}.${partExtension(part)}`) : null);
    let still: string | null = null;
    if (scene.image) {
      const source = resolveMedia(this.deps.db, this.deps.dataDir, keyId, scene.image);
      if (!source) throw new GenerationError(`scene ${i + 1}: the picture ${scene.image} is no longer in the library`, true);
      still = path.join(dir, `still-${i}.jpg`);
      if (!existsSync(still)) await prepareStill(source, plan.aspect, still);
    }
    const imageUrl = link(`still-${i}`);
    let sungTo: string | null = null;
    const slice = async () => {
      if (!song) throw new GenerationError(`scene ${i + 1}: singing needs a song`, true);
      const audioFile = path.join(dir, `audio-${i}.wav`);
      sungTo = audioFile;
      if (!existsSync(audioFile)) await sliceSong(song, songAt[i], scene.seconds, audioFile);
      return { file: audioFile, url: link(`audio-${i}`) };
    };
    let make: () => Promise<GenerationResult | void>;
    const recast = plan.recast;
    if (recast) {
      // The same video with new people; its own sound comes back with it, and lip-fix re-syncs mouths to the reel's sound.
      if (!provider.recast) throw new GenerationError("this server has no model for recasting", true);
      const source = resolveMedia(this.deps.db, this.deps.dataDir, keyId, recast.video);
      if (!source) throw new GenerationError(`the video ${recast.video} is no longer in the library`, true);
      const part = path.join(dir, "source.mp4");
      if (!existsSync(part)) await trimVideo(source, recast.start, scene.seconds, part);
      const people: { file: string; url: string | null }[] = [];
      for (const [k, person] of recast.people.entries()) {
        const photo = resolveMedia(this.deps.db, this.deps.dataDir, keyId, person.image);
        if (!photo) throw new GenerationError(`${person.name}'s photo is no longer in the library`, true);
        const file = path.join(dir, `person-${k}.jpg`);
        if (!existsSync(file)) await prepareReference(photo, file);
        people.push({ file, url: link(`person-${k}`) });
      }
      const recastPrompt = (text: string | null) => [text, extra.change ? `Change for this take: ${extra.change}` : null].filter(Boolean).join("\n") || null;
      const prompt = recastPrompt(own ?? recast.prompt ?? null);
      // Pieces an engine cuts are copied next to the reel's files and served from the studio's signed links.
      const publish = (file: string, name: string) => {
        if (!this.deps.publicLinks || !/^recast-piece-\d{1,2}\.mp4$/.test(name)) return null;
        copyFileSync(file, path.join(dir, name));
        return link(name.replace(/\.mp4$/, ""));
      };
      const request = { video: { file: part, url: link("source") }, people, prompt, resolution: recast.resolution, lipFix: extra.lipSync ? await slice() : null, seconds: scene.seconds, cuts: recast.cuts ?? [], publish };
      basePrompt = own ?? recast.prompt ?? null;
      reprompt = (text) => { request.prompt = recastPrompt(text); };
      const recastRun = provider.recast;
      // The reel's sound is the video's own (or the lip-fixed song): sync repair measures the recast clip against it.
      if (recast.sound === "source" && !extra.lipSync) await slice();
      make = () => recastRun(request, out);
    } else if (scene.with?.length) {
      // A scene with a cast keeps each named reference consistent; it can also sing its slice of the song.
      if (!provider.reference) throw new GenerationError(`scene ${i + 1}: this server has no model for scenes with a cast`, true);
      const images: { file: string; url: string | null }[] = [];
      for (const name of scene.with) {
        const k = (plan.cast ?? []).findIndex((c) => c.name.toLowerCase() === name.toLowerCase());
        const source = k >= 0 ? resolveMedia(this.deps.db, this.deps.dataDir, keyId, (plan.cast as CastMember[])[k].image) : null;
        if (!source) throw new GenerationError(`scene ${i + 1}: ${name}'s picture is no longer in the library`, true);
        const file = path.join(dir, `cast-${k}.jpg`);
        if (!existsSync(file)) await prepareReference(source, file);
        images.push({ file, url: link(`cast-${k}`) });
      }
      if (still) images.push({ file: still, url: imageUrl });
      // Like slop.cc, every cast scene hears its part of the song when the model can take it: the singer's slice when
      // singing, otherwise the slice with the voice filtered out, so motion follows the beat and no mouth sings.
      const canHear = Boolean(song) && provider.referenceAudio !== false && (!provider.referenceAudioNeedsLinks || this.deps.publicLinks);
      const audioKind: SceneContext["audio"] = extra.lipSync ? "sung" : canHear ? "bed" : null;
      let audio: { file: string; url: string | null } | null = null;
      if (audioKind === "sung") audio = await slice();
      if (audioKind === "bed") {
        const full = await slice();
        sungTo = null;
        const bed = path.join(dir, `audio-${i}-bed.wav`);
        if (!existsSync(bed)) await vocalBed(full.file, bed);
        audio = { file: bed, url: link(`audio-${i}-bed`) };
      }
      const cues = audioKind === "sung" && words ? wordCues(words, songAt[i], scene.seconds, scene.singer ?? scene.with[0]) : null;
      const where: SceneContext = { index: i, count: plan.scenes.length, songFrom: song ? songAt[i] : null, plays: ctx.cut.lengths[i] ?? scene.seconds, audio: audioKind, cues, look: this.styleLook(plan) };
      const castFor = (text: string | null) => castPrompt(plan, text ? { ...scene, prompt: text } : scene, extra.change, where);
      const request = { images, audio, prompt: castFor(own), seconds: scene.seconds, aspect: plan.aspect };
      basePrompt = own ?? scene.prompt;
      reprompt = (text) => { request.prompt = castFor(text); };
      const reference = provider.reference;
      make = () => reference(request, out);
    } else if (extra.lipSync) {
      if (!song || !provider.lipSync || !still) throw new GenerationError(`scene ${i + 1}: lip-sync needs a song, a picture and a lip-sync model`, true);
      const audio = await slice();
      const request = { imageFile: still, imageUrl, audioFile: audio.file, audioUrl: audio.url, seconds: scene.seconds };
      const lipSync = provider.lipSync;
      make = () => lipSync(request, out);
    } else {
      // A change applies to this take only; the scene's own prompt stays as written.
      if (!still) throw new GenerationError(`scene ${i + 1}: a scene without a cast needs a picture`, true);
      const look = this.styleLook(plan);
      const clipPrompt = (text: string) => [text, extra.change ? `Change for this take: ${extra.change}` : null, look ? `Look: ${look}` : null].filter(Boolean).join("\n");
      const request = { imageFile: still, imageUrl, prompt: clipPrompt(own ?? scene.prompt), seconds: scene.seconds };
      basePrompt = own ?? scene.prompt;
      reprompt = (text) => { request.prompt = clipPrompt(text); };
      make = () => provider.clip(request, out);
    }
    // Every paid call goes in the spend ledger first, at the listed price, and is settled with what the provider said.
    const kind = spendKind(scene, extra.lipSync, Boolean(recast));
    const estUsd = recast ? recastCostUsd(scene.seconds, recast.resolution, extra.lipSync, provider.prices) : sceneCostUsd(scene, extra.lipSync, provider.prices);
    const credits = extra.credits ?? 0;
    const callModel = recast ? provider.recastModel ?? provider.model : scene.with?.length ? provider.referenceModel ?? provider.model : extra.lipSync ? provider.lipSyncModel ?? provider.model : provider.model;
    const drift = drifted(estUsd, credits, this.deps.credits.centsPerCredit);
    if (drift) console.warn(JSON.stringify({ message: "a paid call costs more than its approved credits are worth", reel: id, scene: i + 1, estUsd, credits }));
    // Refused before anything is paid; the caller refunds the scene as for any failure.
    if (drift && spendGuard(process.env.STUDIO_SPEND_GUARD) === "enforce") throw new GenerationError(priceRoseMessage(i + 1, estUsd as number, credits), true);
    const unpaid = make;
    make = async () => {
      const requestId = nextRequestId(this.deps.db, id, i, extra.take ?? 1);
      const accountId = (this.deps.db.prepare("SELECT account_id FROM slop_jobs WHERE id = ?").get(id) as { account_id: string | null } | undefined)?.account_id ?? null;
      recordCall(this.deps.db, { requestId, accountId, jobId: id, scene: i, take: extra.take ?? 1, provider: provider.name, model: callModel, kind, estUsd, credits, priceSource: provider.prices ? `${provider.name} listed prices` : null, drift }, now());
      try {
        const made = await unpaid();
        settleCall(this.deps.db, requestId, "succeeded", made && typeof made.costUsd === "number" ? made.costUsd : null, now());
        return made;
      } catch (error) {
        settleCall(this.deps.db, requestId, isDecline(classifyDecline(error instanceof Error ? error.message : String(error))) ? "declined" : "failed", null, now());
        throw error;
      }
    };
    let result: GenerationResult | void;
    try {
      result = await make();
    } catch (error) {
      // One retry for transient failures (timeouts, provider 5xx); refusals and bad input fail at once.
      if (!(error instanceof GenerationError && error.permanent)) result = await make();
      else result = await this.recoverRefusal(id, i, error, { sung: extra.lipSync || Boolean(scene.lipSync), basePrompt, reprompt, make, image: scene.image ?? null, take: extra.take ?? 1, also: extra.ladderStep ?? null });
    }
    const costUsd = result && typeof result.costUsd === "number" ? result.costUsd : null;
    addMedia(this.deps.db, this.deps.dataDir, keyId, `generated:${provider.name}:${callModel}`, out, `${plan.title.slice(0, 80)} · scene ${i + 1}.mp4`);
    // Sync repair: a sung clip's own sound shows where its performance sits against the slice, and where it stops
    // following the song (cut on the last beat or eighth before it, on the scene's clock).
    if (!sungTo) return { offset: null, costUsd, divergence: null, cutAt: null };
    const from = songAt[i];
    const beats = song ? ((await analyzeBeats(song).catch(() => null))?.beats ?? []).filter((b) => b >= from && b <= from + scene.seconds).map((b) => b - from) : [];
    const sync = await syncCheck(out, sungTo, beats).catch(() => null);
    return { offset: sync?.offset ?? null, costUsd, divergence: sync?.divergence ?? null, cutAt: sync?.cutAt ?? null };
  }

  /** The sung take's divergence, kept only when the cut has to leave it before the scene ends. */
  private static syncCut(made: SceneMade, seconds: number): { divergence: number | null; cutAt: number | null } {
    return made.divergence !== null && made.cutAt !== null && made.cutAt < seconds - 0.05 ? { divergence: made.divergence, cutAt: made.cutAt } : { divergence: null, cutAt: null };
  }

  /**
   * A refusal from the model: a filter decline gets the ladder's automatic step (only a reword, and only once per
   * scene, under the credit already approved for this take); anything else, or a decline the ladder cannot recover,
   * is thrown as a DeclinedError (or the original error) for the caller to refund. Every attempt is logged.
   */
  private async recoverRefusal(id: string, scene: number, error: GenerationError, how: { sung: boolean; basePrompt: string | null; reprompt: ((text: string) => void) | null; make: () => Promise<GenerationResult | void>; image: string | null; take: number; also: LadderStep | null }): Promise<GenerationResult | void> {
    const kind = classifyDecline(error.message);
    if (!isDecline(kind)) throw error;
    // The step this take itself is (a person's reword or cutaway) counts as tried: it is logged when the take ends.
    const tried = [...this.ladderOf(id, scene).map((a) => a.step), ...(how.also ? [how.also] : [])];
    const step = nextStep({ kind, sung: how.sung, tried, altProvider: false });
    if (step !== "reword" || ladderAuto() !== "reword" || !this.deps.reword || !how.basePrompt || !how.reprompt) throw new DeclinedError(error.message, kind);
    // A chat model that is down never reworded anything: the step stays open for the person to take.
    let reworded: string | null;
    try {
      reworded = await this.deps.reword(how.basePrompt, kind);
    } catch {
      throw new DeclinedError(error.message, kind);
    }
    const attempt = (outcome: LadderAttempt["outcome"]): LadderAttempt => ({ step: "reword", take: how.take, declineKind: kind, prompt: reworded, provider: this.deps.provider?.name ?? "unknown", imageSha256: how.image, outcome, at: now() });
    if (!reworded) {
      this.logAttempt(id, scene, attempt("needs_user"), how.image);
      throw new DeclinedError(error.message, kind);
    }
    how.reprompt(reworded);
    try {
      const result = await how.make();
      this.logAttempt(id, scene, attempt("succeeded"), how.image);
      return result;
    } catch (again) {
      const message = again instanceof Error ? again.message : String(again);
      const againKind = classifyDecline(message);
      this.logAttempt(id, scene, attempt(isDecline(againKind) ? "declined" : "failed"), how.image);
      throw isDecline(againKind) ? new DeclinedError(message, againKind) : again;
    }
  }

  /** A scene's recovery attempts, oldest first. */
  private ladderOf(id: string, scene: number): LadderAttempt[] {
    const row = this.deps.db.prepare("SELECT ladder_json FROM slop_jobs WHERE id = ?").get(id) as { ladder_json: string | null } | undefined;
    const all = row?.ladder_json ? (JSON.parse(row.ladder_json) as Record<string, LadderAttempt[]>) : {};
    return all[String(scene)] ?? [];
  }

  /** Appends an attempt (the rules refuse a repeated step and any image change the person did not choose). */
  private logAttempt(id: string, scene: number, attempt: LadderAttempt, image: string | null) {
    const row = this.deps.db.prepare("SELECT ladder_json FROM slop_jobs WHERE id = ?").get(id) as { ladder_json: string | null };
    const all = row.ladder_json ? (JSON.parse(row.ladder_json) as Record<string, LadderAttempt[]>) : {};
    all[String(scene)] = recordAttempt(all[String(scene)] ?? [], attempt, image);
    this.deps.db.prepare("UPDATE slop_jobs SET ladder_json = ? WHERE id = ?").run(JSON.stringify(all), id);
  }

  /** Cuts the reel from each scene's selected take, over the song, replacing the video only once the new cut is whole. */
  private async cutReel(ctx: Awaited<ReturnType<SlopJobs["context"]>>): Promise<number> {
    const { id, plan, song, cut, dir } = ctx;
    const selected = this.deps.db.prepare("SELECT scene, file, sync_offset, sync_cut_at FROM slop_takes WHERE job_id = ? AND selected = 1").all(id) as { scene: number; file: string; sync_offset: number | null; sync_cut_at: number | null }[];
    const takeOf = (i: number) => selected.find((t) => Number(t.scene) === i);
    const fileOf = (i: number) => path.join(dir, takeOf(i)?.file ?? takeFile(i, 1));
    const fromOf = (i: number) => Number(takeOf(i)?.sync_offset ?? 0);
    // A sung take that stops following the song is left on its cut point; the scene's picture covers the rest.
    const leave = (i: number) => {
      const at = takeOf(i)?.sync_cut_at;
      if (at == null || at >= cut.lengths[i] - 0.05) return {};
      const still = path.join(dir, `still-${i}.jpg`);
      return { until: Number(at), ...(existsSync(still) ? { cover: still } : {}) };
    };
    const next = path.join(dir, "video.next.mp4");
    const { seconds } = await assemble({ clips: plan.scenes.map((_, i) => ({ file: fileOf(i), seconds: cut.lengths[i], from: fromOf(i), ...leave(i) })), aspect: plan.aspect, song, songStart: cut.songStart, output: next });
    if (song) await masterVideo(next);
    await posterFrame(next, seconds, path.join(dir, "poster.next.jpg"));
    renameSync(next, path.join(dir, "video.mp4"));
    renameSync(path.join(dir, "poster.next.jpg"), path.join(dir, "poster.jpg"));
    // The silent cut for Takeframe is remade from the new video on the next hand-off.
    rmSync(path.join(dir, "cut.mp4"), { force: true });
    this.deps.db.prepare("UPDATE slop_jobs SET seconds = ?, revision = revision + 1, recut = 0 WHERE id = ?").run(seconds, id);
    await this.recordQa(id, path.join(dir, "video.mp4"), cut, song);
    return seconds;
  }

  /**
   * QA for the cut just made (STUDIO_QA_ENFORCE "warn" by default: recorded, never blocking). A QA problem is
   * written into the report as failing gates; it never fails the reel itself.
   */
  private async recordQa(id: string, video: string, cut: CutPlan, song: string | null): Promise<QaReport | null> {
    if (qaMode() === "off") return null;
    const row = this.deps.db.prepare("SELECT revision FROM slop_jobs WHERE id = ?").get(id) as { revision: number } | undefined;
    // Scene changes on the song's clock: after each scene but the last.
    const cuts = song ? cut.lengths.slice(0, -1).map((_, i) => cut.songStart + cut.lengths.slice(0, i + 1).reduce((a, b) => a + b, 0)) : null;
    const beats = song ? ((await analyzeBeats(song).catch(() => null))?.beats ?? null) : null;
    const job = this.deps.db.prepare("SELECT plan_json FROM slop_jobs WHERE id = ?").get(id) as { plan_json: string };
    const plan = JSON.parse(job.plan_json) as SlopPlan;
    const inCut = this.deps.db.prepare("SELECT scene, take, file, lip_sync, sync_offset, sync_cut_at FROM slop_takes WHERE job_id = ? AND selected = 1 ORDER BY scene").all(id) as { scene: number; take: number; file: string; lip_sync: number; sync_offset: number | null; sync_cut_at: number | null }[];
    // Each take in the cut gets a contact sheet, so a review can say what it saw.
    const sheets = await Promise.all(inCut.map(async (t) => ({ scene: Number(t.scene), take: Number(t.take), sheet: await this.ensureSheet(id, Number(t.scene), Number(t.take), t.file, plan.scenes[Number(t.scene)]?.seconds ?? 5).catch(() => null) })));
    const extra = [];
    const sung = inCut.filter((t) => Number(t.lip_sync) === 1 || plan.scenes[Number(t.scene)]?.lipSync);
    if (sung.length) extra.push(lipsyncGate(sung.map((t) => ({ scene: Number(t.scene), take: Number(t.take), offset: t.sync_offset, cutAt: t.sync_cut_at }))));
    if (inCut.length) extra.push(...reviewGates(sheets, reviewsOf(this.deps.db, id)));
    const qa = await runQa({ jobId: id, revision: Number(row?.revision ?? 0), video, cuts, beats }, extra);
    saveQa(this.deps.db, qa);
    return qa;
  }

  private sheetFile = (id: string, scene: number, take: number) => path.join(this.jobDir(id), `sheet-${scene}-${take}.jpg`);

  /** The take's contact sheet (made once) and its sha256. */
  private async ensureSheet(id: string, scene: number, take: number, file: string, seconds: number): Promise<string> {
    const out = this.sheetFile(id, scene, take);
    return sheetSha(out) ?? (await contactSheet(path.join(this.jobDir(id), file), seconds, out));
  }

  /** A take's contact sheet: its signed link and sha256 (made on first ask). `scene` counts from 0. */
  async takeSheet(key: ApiKey, id: string, scene: number, take: number): Promise<{ url: string; sha256: string; jpegBase64: string }> {
    const found = this.takeRow(key, id, scene, take);
    const plan = JSON.parse(String(this.row(key, id).plan_json)) as SlopPlan;
    const sha256 = await this.ensureSheet(id, scene, take, found.file, plan.scenes[scene]?.seconds ?? 5);
    return { url: this.deps.signedUrl("slop", `${id}.sheet-${scene}-${take}`), sha256, jpegBase64: readFileSync(this.sheetFile(id, scene, take)).toString("base64") };
  }

  /** Records a structured review of a take's current sheet (refused when empty or a placeholder). `scene` counts from 0. */
  async reviewTake(key: ApiKey, id: string, scene: number, take: number, input: unknown): Promise<{ review: TakeReview }> {
    const parsed = reviewSchema.safeParse(input ?? {});
    if (!parsed.success) throw new SlopError(400, "invalid_review", parsed.error.issues.map((i) => `${i.path.join(".") || "review"}: ${i.message}`).join("; "));
    const { sha256 } = await this.takeSheet(key, id, scene, take);
    const review: TakeReview = { scene, take, verdict: parsed.data.verdict, notes: parsed.data.notes, reviewer: parsed.data.reviewer ?? `key ${key.id}`, sheetSha256: sha256, createdAt: now() };
    saveReview(this.deps.db, id, review);
    return { review };
  }

  private takeRow(key: ApiKey, id: string, scene: number, take: number): { file: string } {
    const row = this.row(key, id);
    if (row.status !== "succeeded") throw new SlopError(409, "not_finished", `reel ${id} is ${row.status}`);
    this.ensureTakes(id, JSON.parse(String(row.plan_json)) as SlopPlan);
    const found = this.deps.db.prepare("SELECT file, status FROM slop_takes WHERE job_id = ? AND scene = ? AND take = ?").get(id, scene, take) as { file: string; status: string } | undefined;
    if (!found || found.status !== "succeeded") throw new SlopError(404, "not_found", `reel ${id} has no finished take ${take} of scene ${scene + 1}`);
    return found;
  }

  /** The newest QA report of one of the key's reels (null before its first cut). */
  qaReport(key: ApiKey, id: string): { qa: QaReport | null; mode: string } {
    this.row(key, id);
    return { qa: latestQa(this.deps.db, id), mode: qaMode() };
  }

  /** Runs QA again on a finished reel's current cut. */
  async rerunQa(key: ApiKey, id: string): Promise<{ qa: QaReport | null; mode: string }> {
    const job = this.row(key, id);
    if (job.status !== "succeeded") throw new SlopError(409, "not_finished", `reel ${id} has no finished cut yet`);
    const plan = JSON.parse(String(job.plan_json)) as SlopPlan;
    const song = plan.song ? resolveMedia(this.deps.db, this.deps.dataDir, String(job.key_id), plan.song) : null;
    const cut = job.cut_json ? (JSON.parse(String(job.cut_json)) as CutPlan) : { songStart: 0, lengths: plan.scenes.map((s) => s.seconds), snapped: false };
    return { qa: await this.recordQa(id, path.join(this.jobDir(id), "video.mp4"), cut, song), mode: qaMode() };
  }

  private async runJob(job: Record<string, unknown>): Promise<void> {
    const id = String(job.id);
    const plan = JSON.parse(String(job.plan_json)) as SlopPlan;
    const dir = this.jobDir(id);
    mkdirSync(dir, { recursive: true });
    this.deps.db.prepare("UPDATE slop_jobs SET status = 'running', started_at = ?, error = NULL WHERE id = ?").run(now(), id);
    const done = new Set<number>();
    let assembling = false;
    try {
      const ctx = await this.context(job);
      const steps = plan.scenes.length + 1;
      for (const [i] of plan.scenes.entries()) if (existsSync(path.join(dir, takeFile(i, 1)))) done.add(i);
      this.progress(id, `scene ${done.size} of ${plan.scenes.length}`, done.size / steps);
      const pending = plan.scenes.map((_, i) => i).filter((i) => !done.has(i));
      let stop = false;
      // A recast's first take is lip-fixed when its plan says so; other scenes sing when theirs does.
      const sings = (i: number) => (plan.recast ? plan.recast.lipFix : Boolean(plan.scenes[i].lipSync));
      const offsets = new Map<number, SceneMade>();
      const shares = this.quotedShares(id, plan.scenes.length);
      const worker = async () => {
        for (let i = pending.shift(); i !== undefined && !stop; i = pending.shift()) {
          offsets.set(i, await this.generateScene(ctx, i, path.join(dir, takeFile(i, 1)), { change: null, lipSync: sings(i), credits: shares[i] }));
          done.add(i);
          this.progress(id, `scene ${done.size} of ${plan.scenes.length}`, done.size / steps);
        }
      };
      // On a failure the other lane finishes its clip in flight (it is paid for) and takes no more.
      const lanes = await Promise.allSettled(Array.from({ length: Math.min(PARALLEL_CLIPS, pending.length) }, () => worker().catch((error) => { stop = true; throw error; })));
      const failed = lanes.find((lane): lane is PromiseRejectedResult => lane.status === "rejected");
      if (failed) throw failed.reason;
      // Each scene's first clip is its take 1, selected.
      const at = now();
      for (const [i] of plan.scenes.entries()) {
        const made = offsets.get(i);
        const cutOf = made ? SlopJobs.syncCut(made, plan.scenes[i].seconds) : { divergence: null, cutAt: null };
        this.deps.db.prepare("INSERT OR IGNORE INTO slop_takes (job_id, scene, take, file, lip_sync, credits, status, selected, created_at, finished_at, sync_offset, provider_cost_usd, sync_divergence, sync_cut_at) VALUES (?, ?, 1, ?, ?, 0, 'succeeded', 1, ?, ?, ?, ?, ?, ?)")
          .run(id, i, takeFile(i, 1), sings(i) ? 1 : 0, at, at, made?.offset ?? null, made?.costUsd ?? null, cutOf.divergence, cutOf.cutAt);
      }
      assembling = true;
      const bpm = (this.deps.db.prepare("SELECT bpm FROM slop_jobs WHERE id = ?").get(id) as { bpm: number | null }).bpm;
      this.progress(id, bpm ? `cutting on the beat (${Math.round(bpm)} BPM)` : "cutting", plan.scenes.length / steps);
      await this.cutReel(ctx);
      this.deps.db.prepare("UPDATE slop_jobs SET status = 'succeeded', stage = 'done', progress = 1, finished_at = ? WHERE id = ?").run(now(), id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const declined = error instanceof DeclinedError ? error.kind : null;
      this.deps.db.prepare("UPDATE slop_jobs SET status = 'failed', error = ?, decline_kind = ?, finished_at = ? WHERE id = ?").run(message.slice(0, 2000), declined, now(), id);
      // Undelivered scenes come back as credit; a failure while cutting (ours) refunds the whole job.
      const accountId = job.account_id == null ? null : String(job.account_id);
      if (accountId) {
        const total = plan.scenes.reduce((sum, s) => sum + s.seconds, 0);
        const undelivered = assembling ? total : plan.scenes.reduce((sum, s, i) => sum + (done.has(i) ? 0 : s.seconds), 0);
        refund(this.deps.db, accountId, Math.round((Number(job.credits) * undelivered) / total), id);
      }
    }
  }

  /** A redone scene: generate the take, select it and cut the reel again; a failed take is refunded. */
  private async runTake(take: Record<string, unknown>): Promise<void> {
    const jobId = String(take.job_id);
    const sceneIndex = Number(take.scene);
    const takeNo = Number(take.take);
    const job = this.deps.db.prepare("SELECT * FROM slop_jobs WHERE id = ?").get(jobId) as Record<string, unknown>;
    const ladderStep = take.ladder_step == null ? null : (String(take.ladder_step) as LadderStep);
    this.deps.db.prepare("UPDATE slop_takes SET status = 'running' WHERE id = ?").run(take.id as number);
    this.progress(jobId, `redoing scene ${sceneIndex + 1}`, Number(job.progress));
    try {
      const ctx = await this.context(job);
      const made = await this.generateScene(ctx, sceneIndex, path.join(ctx.dir, String(take.file)), { change: take.change == null ? null : String(take.change), lipSync: Boolean(take.lip_sync), scenePrompt: take.scene_prompt == null ? null : String(take.scene_prompt), ladderStep, take: takeNo, credits: Number(take.credits) });
      const cutOf = SlopJobs.syncCut(made, ctx.plan.scenes[sceneIndex].seconds);
      this.deps.db.prepare("UPDATE slop_takes SET status = 'succeeded', finished_at = ?, sync_offset = ?, provider_cost_usd = ?, sync_divergence = ?, sync_cut_at = ? WHERE id = ?").run(now(), made.offset, made.costUsd, cutOf.divergence, cutOf.cutAt, take.id as number);
      this.logTakeStep(job, sceneIndex, takeNo, ladderStep, take, "succeeded", null);
      this.choose(jobId, sceneIndex, takeNo);
      this.progress(jobId, "cutting again", Number(job.progress));
      await this.cutReel(ctx);
      this.progress(jobId, "done", 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const generated = (this.deps.db.prepare("SELECT status FROM slop_takes WHERE id = ?").get(take.id as number) as { status: string }).status === "succeeded";
      if (!generated) {
        const declined = error instanceof DeclinedError ? error.kind : null;
        this.deps.db.prepare("UPDATE slop_takes SET status = 'failed', error = ?, decline_kind = ?, finished_at = ? WHERE id = ?").run(message.slice(0, 2000), declined, now(), take.id as number);
        this.logTakeStep(job, sceneIndex, takeNo, ladderStep, take, declined ? "declined" : "failed", declined);
        if (job.account_id != null) refund(this.deps.db, String(job.account_id), Number(take.credits), takeRef(jobId, sceneIndex, takeNo));
        this.progress(jobId, `scene ${sceneIndex + 1} could not be redone`, 1);
      } else {
        // The take exists and is selected; only the re-cut failed, so it is retried later.
        this.deps.db.prepare("UPDATE slop_jobs SET recut = 1, stage = ? WHERE id = ?").run(`could not cut again: ${message.slice(0, 200)}`, jobId);
      }
    }
  }

  /** Logs the outcome of a take that was itself a recovery step the person chose. */
  private logTakeStep(job: Record<string, unknown>, sceneIndex: number, takeNo: number, step: LadderStep | null, take: Record<string, unknown>, outcome: LadderAttempt["outcome"], kind: DeclineKind | null) {
    if (!step) return;
    const plan = JSON.parse(String(job.plan_json)) as SlopPlan;
    const image = plan.scenes[sceneIndex]?.image ?? null;
    const before = this.ladderOf(String(job.id), sceneIndex);
    const refused = kind ?? before.at(-1)?.declineKind ?? (this.deps.db.prepare("SELECT decline_kind FROM slop_takes WHERE job_id = ? AND scene = ? AND take < ? AND decline_kind IS NOT NULL ORDER BY take DESC LIMIT 1").get(String(job.id), sceneIndex, takeNo) as { decline_kind: string } | undefined)?.decline_kind ?? "unknown";
    this.logAttempt(String(job.id), sceneIndex, { step, take: takeNo, declineKind: refused as DeclineKind, prompt: take.scene_prompt == null ? null : String(take.scene_prompt), provider: this.deps.provider?.name ?? "unknown", imageSha256: image, outcome, at: now() }, image);
  }

  /** A reel whose selected takes changed: cut it again (free). */
  private async recut(id: string): Promise<void> {
    const job = this.deps.db.prepare("SELECT * FROM slop_jobs WHERE id = ?").get(id) as Record<string, unknown>;
    try {
      this.progress(id, "cutting again", 1);
      await this.cutReel(await this.context(job));
      this.progress(id, "done", 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.deps.db.prepare("UPDATE slop_jobs SET recut = 0, stage = ? WHERE id = ?").run(`could not cut again: ${message.slice(0, 200)}`, id);
    }
  }
}

/** The part of a video being recast, re-encoded so it starts on a frame and lasts exactly `seconds`, sound kept. */
async function trimVideo(input: string, start: number, seconds: number, output: string): Promise<void> {
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", start.toFixed(3), "-i", input, "-t", String(seconds), "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", output]);
}

/** The file type behind a job file's link name. */
export function partExtension(part: string): "mp4" | "wav" | "jpg" {
  return part.startsWith("audio-") ? "wav" : part === "video" || part === "cut" || part === "vertical" || part === "source" || part.startsWith("recast-piece-") ? "mp4" : "jpg";
}

/** Take 1 keeps the clip name the reel was first made with; later takes are numbered. */
function takeFile(sceneIndex: number, take: number): string {
  const base = path.basename(clipName("", sceneIndex), ".mp4");
  return take === 1 ? `${base}.mp4` : `${base}-t${take}.mp4`;
}

/** The ledger reference of one redone take (its spend and any refund). */
const takeRef = (jobId: string, sceneIndex: number, take: number) => `${jobId}:scene${sceneIndex + 1}:take${take}`;
