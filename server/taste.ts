// Taste per account (after Claudia's taste learning, MIT, see THIRD_PARTY_NOTICES.md): a pool of the account's own
// pictures, an A/B feed that never shows the same pair twice, verdicts kept word for word, and a look profile drawn
// from what the person picked. A profile is only applied to their reels once they confirm it, and one account's
// taste never reaches another: every row is keyed by its owner.
//
// The pictures are described by image statistics (palette, contrast, saturation, texture), cached by content hash.
// That stands in for an embedding model, which is the owner's choice to make (and licence-check) later; the cache is
// keyed by model so another one can be added beside it.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { z } from "zod";
import { settings } from "../pipeline/env.ts";
import type { Db } from "./db.ts";
import type { ApiKey } from "./keys.ts";
import { addMedia, resolveMedia } from "./library.ts";
import { ArenaError, channelImages, channelSlug, downloadImage, openToken, sealToken } from "./arena.ts";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const EMBED_MODEL = "imgstats-1";
/** A confirmed verdict on a finished reel counts as this many A/B picks (Claudia: a verdict on a finished piece beats any number of A/B picks). */
export const REEL_WEIGHT = 20;
/** At most this many pictures in one owner's pool (the feed compares pairs, so it grows with the square of this). */
export const POOL_MAX = 1000;
/** At most this many pictures from one Are.na import. */
export const ARENA_IMPORT_MAX = 200;

export class TasteError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function ensureTaste(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS taste_pool (
      owner TEXT NOT NULL, item_id TEXT NOT NULL, source TEXT NOT NULL CHECK (source IN ('upload', 'arena', 'url')),
      media_id TEXT NOT NULL, sha256 TEXT NOT NULL, added_at TEXT NOT NULL,
      PRIMARY KEY (owner, item_id), UNIQUE (owner, sha256)
    );
    CREATE TABLE IF NOT EXISTS taste_embeddings (sha256 TEXT NOT NULL, model TEXT NOT NULL, vector TEXT NOT NULL, PRIMARY KEY (sha256, model));
    CREATE TABLE IF NOT EXISTS taste_served (owner TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (owner, a, b));
    CREATE TABLE IF NOT EXISTS taste_taps (owner TEXT NOT NULL, left_item TEXT NOT NULL, right_item TEXT NOT NULL, pick TEXT NOT NULL CHECK (pick IN ('left', 'right', 'neither')), at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS taste_verdicts (
      owner TEXT NOT NULL, subject_kind TEXT NOT NULL CHECK (subject_kind IN ('rule', 'reel', 'take')), subject_ref TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('confirmed', 'rejected', 'noted')), note_verbatim TEXT NOT NULL, at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS taste_arena (owner TEXT PRIMARY KEY, token_sealed TEXT NOT NULL, connected_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS taste_profiles (owner TEXT NOT NULL, version INTEGER NOT NULL, tokens_json TEXT NOT NULL, look_bible_md TEXT NOT NULL, created_at TEXT NOT NULL, confirmed_at TEXT, PRIMARY KEY (owner, version));
  `);
}

/** Whose taste a key works on: its account, or the key itself when it has none. */
export const tasteOwner = (key: ApiKey) => key.accountId ?? `key:${key.id}`;

const now = () => new Date().toISOString();

/* ---------------- describing a picture ---------------- */

export type ImageStats = { palette: string[]; luma: number; contrast: number; saturation: number; warmth: number; edges: number };

/** 32x32 RGB of a picture, through ffmpeg. */
function thumbnail(file: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", file, "-frames:v", "1", "-vf", "scale=32:32:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const chunks: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.stderr.on("data", (c) => { err += c; });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 && chunks.length ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg could not read the picture: ${err.trim().slice(-200)}`))));
  });
}

/** Palette, brightness, contrast, saturation, warmth and edge density of 32x32 RGB. Pure. */
export function imageStats(rgb: Uint8Array): ImageStats {
  const n = Math.floor(rgb.length / 3);
  const lum = new Float64Array(n);
  let sat = 0, warm = 0;
  const buckets = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    const [r, g, b] = [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
    lum[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    sat += max ? (max - min) / max : 0;
    warm += (r - b) / 255;
    // Four levels a channel, named by the bucket's centre.
    const q = (v: number) => Math.min(3, v >> 6) * 64 + 32;
    const hex = `#${[q(r), q(g), q(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    buckets.set(hex, (buckets.get(hex) ?? 0) + 1);
  }
  const mean = lum.reduce((a, b) => a + b, 0) / n;
  const contrast = Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  let edges = 0;
  for (let y = 0; y < 32; y += 1) for (let x = 1; x < 32; x += 1) edges += Math.abs(lum[y * 32 + x] - lum[y * 32 + x - 1]);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    palette: [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([hex]) => hex),
    luma: round(mean), contrast: round(contrast), saturation: round(sat / n), warmth: round(warm / n), edges: round(edges / (32 * 31)),
  };
}

/** A picture's stats, from the cache when this content was seen before (by anyone: the cache holds no owner). */
async function embed(db: Db, file: string, sha256: string): Promise<{ stats: ImageStats; cached: boolean }> {
  const hit = db.prepare("SELECT vector FROM taste_embeddings WHERE sha256 = ? AND model = ?").get(sha256, EMBED_MODEL) as { vector: string } | undefined;
  if (hit) return { stats: JSON.parse(hit.vector) as ImageStats, cached: true };
  const stats = imageStats(await thumbnail(file));
  db.prepare("INSERT OR IGNORE INTO taste_embeddings (sha256, model, vector) VALUES (?, ?, ?)").run(sha256, EMBED_MODEL, JSON.stringify(stats));
  return { stats, cached: false };
}

/* ---------------- the pool and the feed ---------------- */

const poolSchema = z.object({ media: z.array(z.string().regex(/^media:med_[0-9a-f]{16}$/, "media:med_… references")).min(1).max(100) }).strict();

/** Adds the key's own pictures to its owner's pool (uploads only for now). */
export async function addToPool(db: Db, dataDir: string, key: ApiKey, input: unknown) {
  const parsed = poolSchema.safeParse(input ?? {});
  if (!parsed.success) throw new TasteError(400, "invalid_request", "body must be { media: [media:med_…] }");
  const owner = tasteOwner(key);
  let added = 0, cached = 0;
  for (const ref of parsed.data.media) {
    const file = resolveMedia(db, dataDir, key.id, ref);
    const kind = (db.prepare("SELECT kind FROM media WHERE id = ? AND key_id = ?").get(ref.slice(6), key.id) as { kind: string } | undefined)?.kind;
    if (!file || kind !== "image") throw new TasteError(400, "invalid_media", `${ref} is not one of your pictures`);
    const result = await poolPicture(db, owner, file, ref.slice(6), "upload");
    if (result.cached) cached += 1;
    if (result.added) added += 1;
  }
  return { added, cachedStats: cached, pool: pool(db, owner).length };
}

/** One picture into an owner's pool (once per content), within the pool's cap. */
async function poolPicture(db: Db, owner: string, file: string, mediaId: string, source: "upload" | "arena"): Promise<{ added: boolean; cached: boolean }> {
  const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
  if (db.prepare("SELECT 1 FROM taste_pool WHERE owner = ? AND sha256 = ?").get(owner, sha256)) return { added: false, cached: true };
  if (pool(db, owner).length >= POOL_MAX) throw new TasteError(409, "pool_full", `your taste library holds at most ${POOL_MAX} pictures`);
  const result = await embed(db, file, sha256);
  const inserted = db.prepare("INSERT OR IGNORE INTO taste_pool (owner, item_id, source, media_id, sha256, added_at) VALUES (?, ?, ?, ?, ?, ?)").run(owner, `tst_${randomUUID().slice(0, 8)}`, source, mediaId, sha256, now());
  return { added: Number(inserted.changes) === 1, cached: result.cached };
}

/* ---------------- Are.na ---------------- */

const arenaKeySchema = z.object({ token: z.string().trim().min(8).max(200) }).strict();

/** Keeps the person's own Are.na key, encrypted; it is never shown back. */
export function connectArena(db: Db, key: ApiKey, secret: Buffer, input: unknown) {
  const parsed = arenaKeySchema.safeParse(input ?? {});
  if (!parsed.success) throw new TasteError(400, "invalid_request", "body must be { token }: your Are.na personal access token");
  db.prepare("INSERT INTO taste_arena (owner, token_sealed, connected_at) VALUES (?, ?, ?) ON CONFLICT (owner) DO UPDATE SET token_sealed = excluded.token_sealed, connected_at = excluded.connected_at")
    .run(tasteOwner(key), sealToken(secret, parsed.data.token), now());
  return { arena: { connected: true } };
}

export function disconnectArena(db: Db, key: ApiKey) {
  db.prepare("DELETE FROM taste_arena WHERE owner = ?").run(tasteOwner(key));
  return { arena: { connected: false } };
}

const arenaImportSchema = z.object({ channel: z.string().trim().min(1).max(300), max: z.number().int().min(1).max(ARENA_IMPORT_MAX).optional() }).strict();

/**
 * Imports one Are.na channel's pictures into the key's library and its owner's taste pool, with the owner's key when
 * they connected one. Pictures from anywhere but Are.na's image hosts are skipped.
 */
export async function importArena(db: Db, dataDir: string, key: ApiKey, secret: Buffer, fetcher: typeof fetch, input: unknown) {
  const parsed = arenaImportSchema.safeParse(input ?? {});
  if (!parsed.success) throw new TasteError(400, "invalid_request", `body must be { channel, max? (at most ${ARENA_IMPORT_MAX}) }`);
  const owner = tasteOwner(key);
  try {
    const slug = channelSlug(parsed.data.channel);
    const sealed = (db.prepare("SELECT token_sealed FROM taste_arena WHERE owner = ?").get(owner) as { token_sealed: string } | undefined)?.token_sealed;
    const images = await channelImages(fetcher, slug, sealed ? openToken(secret, sealed) : null, parsed.data.max ?? 100);
    const dir = mkdtempSync(path.join(os.tmpdir(), "arena-"));
    let added = 0, skipped = 0;
    try {
      for (const [i, image] of images.entries()) {
        const file = path.join(dir, `image-${i}`);
        if (!(await downloadImage(fetcher, image.url, file))) { skipped += 1; continue; }
        let media;
        try {
          media = addMedia(db, dataDir, key.id, `arena:${slug}`, file, image.title);
        } catch {
          skipped += 1;
          continue;
        }
        if (media.kind !== "image") { skipped += 1; continue; }
        const stored = resolveMedia(db, dataDir, key.id, media.ref) as string;
        if ((await poolPicture(db, owner, stored, media.id, "arena")).added) added += 1;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return { channel: slug, found: images.length, added, skipped, pool: pool(db, owner).length };
  } catch (error) {
    if (error instanceof ArenaError) throw new TasteError(error.status, error.code, error.message);
    throw error;
  }
}

type PoolItem = { item_id: string; media_id: string; sha256: string };
const pool = (db: Db, owner: string) => db.prepare("SELECT item_id, media_id, sha256 FROM taste_pool WHERE owner = ? ORDER BY added_at, item_id").all(owner) as PoolItem[];

/** The next pair to compare: one never served to this owner before, the least-compared first; null when none is left. */
export function nextPair(db: Db, key: ApiKey): { left: { item: string; media: string }; right: { item: string; media: string } } | null {
  const owner = tasteOwner(key);
  const items = pool(db, owner);
  const served = new Set((db.prepare("SELECT a, b FROM taste_served WHERE owner = ?").all(owner) as { a: string; b: string }[]).map((p) => `${p.a}|${p.b}`));
  const seen = new Map<string, number>();
  for (const pair of served) for (const id of pair.split("|")) seen.set(id, (seen.get(id) ?? 0) + 1);
  let best: [PoolItem, PoolItem] | null = null, bestScore = Infinity;
  for (let i = 0; i < items.length; i += 1) for (let j = i + 1; j < items.length; j += 1) {
    const [a, b] = [items[i].item_id, items[j].item_id].sort();
    if (served.has(`${a}|${b}`)) continue;
    const score = (seen.get(a) ?? 0) + (seen.get(b) ?? 0);
    if (score < bestScore) { best = [items[i], items[j]]; bestScore = score; }
  }
  if (!best) return null;
  const [a, b] = [best[0].item_id, best[1].item_id].sort();
  db.prepare("INSERT INTO taste_served (owner, a, b, at) VALUES (?, ?, ?, ?)").run(owner, a, b, now());
  return { left: { item: best[0].item_id, media: `media:${best[0].media_id}` }, right: { item: best[1].item_id, media: `media:${best[1].media_id}` } };
}

const tapSchema = z.object({ left: z.string(), right: z.string(), pick: z.enum(["left", "right", "neither"]) }).strict();

/** Records a pick on a pair the feed served to this owner. */
export function recordTap(db: Db, key: ApiKey, input: unknown) {
  const parsed = tapSchema.safeParse(input ?? {});
  if (!parsed.success) throw new TasteError(400, "invalid_request", "body must be { left, right, pick: left|right|neither }");
  const owner = tasteOwner(key);
  const [a, b] = [parsed.data.left, parsed.data.right].sort();
  if (!db.prepare("SELECT 1 FROM taste_served WHERE owner = ? AND a = ? AND b = ?").get(owner, a, b)) throw new TasteError(404, "not_served", "that pair was not served to you");
  db.prepare("INSERT INTO taste_taps (owner, left_item, right_item, pick, at) VALUES (?, ?, ?, ?, ?)").run(owner, parsed.data.left, parsed.data.right, parsed.data.pick, now());
  return { recorded: true };
}

/* ---------------- verdicts and the profile ---------------- */

const verdictSchema = z.object({
  subjectKind: z.enum(["rule", "reel", "take"]),
  subjectRef: z.string().min(1).max(120),
  status: z.enum(["confirmed", "rejected", "noted"]),
  note: z.string().max(2000),
}).strict();

/** Keeps a verdict word for word (the note is stored exactly as given). */
export function recordVerdict(db: Db, key: ApiKey, input: unknown) {
  const parsed = verdictSchema.safeParse(input ?? {});
  if (!parsed.success) throw new TasteError(400, "invalid_request", "body must be { subjectKind: rule|reel|take, subjectRef, status: confirmed|rejected|noted, note }");
  const v = parsed.data;
  db.prepare("INSERT INTO taste_verdicts (owner, subject_kind, subject_ref, status, note_verbatim, at) VALUES (?, ?, ?, ?, ?, ?)").run(tasteOwner(key), v.subjectKind, v.subjectRef, v.status, v.note, now());
  return { recorded: true };
}

export type TasteRule = { id: string; text: string; status: "suggested" | "confirmed" | "rejected" };
export type TasteTokens = { palette: string[]; contrast: number; saturation: number; texture: string; type: { family: string }[]; rules: TasteRule[] };

/**
 * Ranks the owner's pool: each A/B pick is +1 to the winner and -1 to the loser; a confirmed verdict on a reel adds
 * REEL_WEIGHT to each pooled picture the reel was made from (a rejected one takes it away).
 */
export function ranking(db: Db, owner: string, picturesOfReel: (reelId: string) => string[]): { item: string; media: string; score: number }[] {
  const items = pool(db, owner);
  const score = new Map(items.map((i) => [i.item_id, 0]));
  for (const t of db.prepare("SELECT left_item, right_item, pick FROM taste_taps WHERE owner = ?").all(owner) as { left_item: string; right_item: string; pick: string }[]) {
    if (t.pick === "neither") continue;
    const [win, lose] = t.pick === "left" ? [t.left_item, t.right_item] : [t.right_item, t.left_item];
    if (score.has(win)) score.set(win, (score.get(win) as number) + 1);
    if (score.has(lose)) score.set(lose, (score.get(lose) as number) - 1);
  }
  const byMedia = new Map(items.map((i) => [i.media_id, i.item_id]));
  for (const v of db.prepare("SELECT subject_ref, status FROM taste_verdicts WHERE owner = ? AND subject_kind = 'reel' AND status <> 'noted'").all(owner) as { subject_ref: string; status: string }[]) {
    for (const media of picturesOfReel(v.subject_ref)) {
      const item = byMedia.get(media.replace(/^media:/, ""));
      if (item) score.set(item, (score.get(item) as number) + (v.status === "confirmed" ? REEL_WEIGHT : -REEL_WEIGHT));
    }
  }
  return items.map((i) => ({ item: i.item_id, media: `media:${i.media_id}`, score: score.get(i.item_id) as number })).sort((a, b) => b.score - a.score || a.item.localeCompare(b.item));
}

/** Tokens and suggested rules from the top half of the ranking (a rule's status comes from its verdicts). */
function tokensFrom(db: Db, owner: string, ranked: { item: string; score: number }[]): TasteTokens {
  const top = ranked.slice(0, Math.max(1, Math.ceil(ranked.length / 2)));
  const stats = top.map((r) => {
    const sha = (db.prepare("SELECT sha256 FROM taste_pool WHERE owner = ? AND item_id = ?").get(owner, r.item) as { sha256: string }).sha256;
    return JSON.parse((db.prepare("SELECT vector FROM taste_embeddings WHERE sha256 = ? AND model = ?").get(sha, EMBED_MODEL) as { vector: string }).vector) as ImageStats;
  });
  const avg = (f: (s: ImageStats) => number) => Math.round((stats.reduce((a, s) => a + f(s), 0) / stats.length) * 1000) / 1000;
  const counts = new Map<string, number>();
  for (const s of stats) for (const [k, hex] of s.palette.entries()) counts.set(hex, (counts.get(hex) ?? 0) + (5 - k));
  const palette = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([hex]) => hex);
  const contrast = avg((s) => s.contrast), saturation = avg((s) => s.saturation), warmth = avg((s) => s.warmth), edges = avg((s) => s.edges);
  const texture = edges > 0.08 ? "detailed" : edges > 0.03 ? "balanced" : "smooth";
  const suggested: { id: string; text: string }[] = [
    contrast >= 0.22 ? { id: "high-contrast", text: "Strong contrast between light and shadow" } : { id: "soft-contrast", text: "Soft, low contrast" },
    saturation >= 0.45 ? { id: "vivid", text: "Vivid, saturated colour" } : saturation <= 0.2 ? { id: "muted", text: "Muted, desaturated colour" } : { id: "natural-colour", text: "Natural colour" },
    warmth >= 0.08 ? { id: "warm", text: "Warm tones" } : warmth <= -0.08 ? { id: "cool", text: "Cool tones" } : { id: "neutral-tone", text: "Neutral tones" },
    { id: `texture-${texture}`, text: `${texture[0].toUpperCase()}${texture.slice(1)} texture` },
  ];
  const ruleVerdicts = new Map((db.prepare("SELECT subject_ref, status FROM taste_verdicts WHERE owner = ? AND subject_kind = 'rule' AND status <> 'noted' ORDER BY at").all(owner) as { subject_ref: string; status: string }[]).map((v) => [v.subject_ref, v.status]));
  return { palette, contrast, saturation, texture, type: [], rules: suggested.map((r) => ({ ...r, status: (ruleVerdicts.get(r.id) as TasteRule["status"] | undefined) ?? "suggested" })) };
}

/** The look as one line a video prompt can carry: the palette and the rules the person has not rejected. */
export function lookLine(tokens: TasteTokens): string {
  const rules = tokens.rules.filter((r) => r.status !== "rejected").map((r) => r.text.toLowerCase());
  return [`${rules.join(", ")}`, tokens.palette.length ? `palette ${tokens.palette.join(" ")}` : null].filter(Boolean).join("; ");
}

function lookBible(tokens: TasteTokens): string {
  return [
    "# Look bible",
    "",
    `Palette: ${tokens.palette.join(", ") || "none yet"}`,
    `Contrast: ${tokens.contrast}  ·  Saturation: ${tokens.saturation}  ·  Texture: ${tokens.texture}`,
    "",
    "## Rules",
    ...tokens.rules.map((r) => `- ${r.text} (${r.status})`),
    "",
    `Applied to reels as: ${lookLine(tokens)}`,
  ].join("\n");
}

/**
 * The owner's profile: drafted again from the pool, picks and verdicts (a new version when anything changed), and the
 * version they confirmed, which is the only one ever applied.
 */
export function profile(db: Db, key: ApiKey, picturesOfReel: (reelId: string) => string[]) {
  const owner = tasteOwner(key);
  const ranked = ranking(db, owner, picturesOfReel);
  const latest = db.prepare("SELECT * FROM taste_profiles WHERE owner = ? ORDER BY version DESC LIMIT 1").get(owner) as Record<string, unknown> | undefined;
  let draft = latest;
  if (ranked.length) {
    const tokens = tokensFrom(db, owner, ranked);
    const json = JSON.stringify(tokens);
    if (!latest || String(latest.tokens_json) !== json) {
      const version = Number(latest?.version ?? 0) + 1;
      db.prepare("INSERT INTO taste_profiles (owner, version, tokens_json, look_bible_md, created_at) VALUES (?, ?, ?, ?, ?)").run(owner, version, json, lookBible(tokens), now());
      draft = db.prepare("SELECT * FROM taste_profiles WHERE owner = ? AND version = ?").get(owner, version) as Record<string, unknown>;
    }
  }
  const confirmed = db.prepare("SELECT * FROM taste_profiles WHERE owner = ? AND confirmed_at IS NOT NULL ORDER BY version DESC LIMIT 1").get(owner) as Record<string, unknown> | undefined;
  const view = (r: Record<string, unknown> | undefined) => r ? { version: Number(r.version), tokens: JSON.parse(String(r.tokens_json)) as TasteTokens, lookBible: String(r.look_bible_md), confirmedAt: r.confirmed_at == null ? null : String(r.confirmed_at) } : null;
  const verdicts = (db.prepare("SELECT subject_kind, subject_ref, status, note_verbatim, at FROM taste_verdicts WHERE owner = ? ORDER BY at, rowid").all(owner) as Record<string, string>[])
    .map((v) => ({ subjectKind: v.subject_kind, subjectRef: v.subject_ref, status: v.status, note: v.note_verbatim, at: v.at }));
  const arena = { connected: Boolean(db.prepare("SELECT 1 FROM taste_arena WHERE owner = ?").get(owner)) };
  return { draft: view(draft), confirmed: view(confirmed), ranking: ranked, pool: ranked.length, poolMax: POOL_MAX, verdicts, arena };
}

/** Confirms a version: from now on reels with `style: "taste"` use it. */
export function confirmProfile(db: Db, key: ApiKey, input: unknown) {
  const parsed = z.object({ version: z.number().int().min(1) }).strict().safeParse(input ?? {});
  if (!parsed.success) throw new TasteError(400, "invalid_request", "body must be { version }");
  const owner = tasteOwner(key);
  const done = db.prepare("UPDATE taste_profiles SET confirmed_at = ? WHERE owner = ? AND version = ?").run(now(), owner, parsed.data.version);
  if (Number(done.changes) !== 1) throw new TasteError(404, "not_found", `you have no profile version ${parsed.data.version}`);
  return { confirmed: parsed.data.version };
}

/** The confirmed look line for this key's owner, or null when nothing is confirmed (then "taste" cannot be used). */
export function confirmedLook(db: Db, key: ApiKey): string | null {
  const row = db.prepare("SELECT tokens_json FROM taste_profiles WHERE owner = ? AND confirmed_at IS NOT NULL ORDER BY version DESC LIMIT 1").get(tasteOwner(key)) as { tokens_json: string } | undefined;
  return row ? lookLine(JSON.parse(row.tokens_json) as TasteTokens) : null;
}
