// A song's words, as on slop.cc: transcribed through OpenRouter (POST /api/v1/audio/transcriptions, `openai/whisper-1`,
// verbose_json with word timestamps; https://openrouter.ai/docs/guides/overview/multimodal/stt), for a few credits the
// person approves. The browser sends the song in pieces (16 kHz mono 16-bit WAV, at most CHUNK_SECONDS each); the
// paid length bounds what can be sent, a failure refunds once, and the words can be corrected for free.
import { z } from "zod";
import type { Key } from "./auth.ts";
import { balance } from "./credits.ts";
import { type Env, HttpError, now } from "./env.ts";
import { ownMedia } from "./media.ts";

export const CHUNK_SECONDS = 120;
export const MAX_SONG_SECONDS = 600;
const MODEL = "openai/whisper-1";
const RATE = 16_000;
/** A piece may run this much over CHUNK_SECONDS (rounding where the browser cuts). */
const SLACK_SECONDS = 0.5;
const STALE_MINUTES = 30;

export type LyricWord = { text: string; start: number; end: number };

/** Credits for transcribing `seconds` of song: OpenRouter's per-minute price times the multiplier, at least 1. */
export function lyricsCredits(env: Env, seconds: number): number {
  const usdPerMinute = Number(env.LYRICS_USD_PER_MINUTE ?? 0.006);
  const usd = (Math.min(seconds, MAX_SONG_SECONDS) / 60) * usdPerMinute * Number(env.PRICE_MULTIPLIER);
  return Math.max(1, Math.ceil((usd * 100) / Number(env.CENTS_PER_CREDIT) - 1e-9));
}

type Row = { media_id: string; key_id: string; account_id: string | null; status: "running" | "ready" | "failed"; seconds: number; chunks: number; credits: number; words_json: string | null; language: string | null; cost_usd: number | null; error: string | null; created_at: string; edited_at: string | null };

const refOf = (row: Pick<Row, "media_id" | "created_at">) => `lyrics:${row.media_id}:${row.created_at}`;

async function row(env: Env, key: Key, mediaId: string): Promise<Row | null> {
  return env.DB.prepare("SELECT * FROM lyrics WHERE media_id = ? AND key_id = ?").bind(mediaId, key.id).first<Row>();
}

async function view(env: Env, r: Row | null, seconds: number | null) {
  if (!r) return { status: "none" as const, credits: seconds ? lyricsCredits(env, seconds) : null, words: null, language: null, chunks: null, done: 0 };
  const done = await env.DB.prepare("SELECT COUNT(*) AS n FROM lyrics_chunks WHERE media_id = ? AND words_json <> 'null'").bind(r.media_id).first<{ n: number }>();
  return { status: r.status, credits: r.credits, words: r.words_json ? (JSON.parse(r.words_json) as LyricWord[]) : null, language: r.language, chunks: r.chunks, chunkSeconds: CHUNK_SECONDS, done: Number(done?.n ?? 0), error: r.error, edited: Boolean(r.edited_at) };
}

/** A song's words and state, or the price of finding them (`?seconds=` the song's length). */
export async function getLyrics(env: Env, key: Key, ref: string, seconds: number | null) {
  const media = await ownMedia(env, key, ref, "audio");
  return view(env, await row(env, key, media.id), seconds && seconds > 0 ? Math.min(seconds, MAX_SONG_SECONDS) : null);
}

/** The words of a song a reel uses, when they are ready (for the planner and the director). */
export async function readyWords(env: Env, key: Key, ref: string): Promise<LyricWord[] | null> {
  const id = /^media:(med_[0-9a-f]{16})$/.exec(ref)?.[1];
  if (!id) return null;
  const r = await env.DB.prepare("SELECT words_json FROM lyrics WHERE media_id = ? AND key_id = ? AND status = 'ready'").bind(id, key.id).first<{ words_json: string | null }>();
  return r?.words_json ? (JSON.parse(r.words_json) as LyricWord[]) : null;
}

const startSchema = z.object({ seconds: z.number().min(1).max(MAX_SONG_SECONDS), credits: z.number().int() }).strict();

/** The person's yes to the exact price: charges it and opens the song for its pieces. Asking again changes nothing. */
export async function startLyrics(env: Env, key: Key, ref: string, input: unknown) {
  const media = await ownMedia(env, key, ref, "audio");
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", `body must be { seconds (1-${MAX_SONG_SECONDS}), credits }`);
  const existing = await row(env, key, media.id);
  if (existing && existing.status !== "failed") return view(env, existing, null);
  const price = lyricsCredits(env, parsed.data.seconds);
  if (parsed.data.credits !== price) throw new HttpError(409, "quote_changed", `finding the words costs ${price} credits`, { credits: price });
  if (!key.accountId) throw new HttpError(403, "no_account", "this key has no credit account");
  const at = now();
  const fresh = { media_id: media.id, created_at: at };
  const [spent] = await env.DB.batch([
    // Spent only while no other start of this song's words is running or done, so a double click pays once.
    env.DB.prepare(
      `INSERT INTO credit_events (account_id, delta, reason, ref, created_at)
       SELECT ?1, ?2, 'spend', ?3, ?4 WHERE (SELECT COALESCE(SUM(delta), 0) FROM credit_events WHERE account_id = ?1) >= ?5
         AND NOT EXISTS (SELECT 1 FROM lyrics WHERE media_id = ?6 AND status <> 'failed')`,
    ).bind(key.accountId, -price, refOf(fresh), at, price, media.id),
    env.DB.prepare("DELETE FROM lyrics_chunks WHERE media_id = ? AND EXISTS (SELECT 1 FROM credit_events WHERE reason = 'spend' AND ref = ?)").bind(media.id, refOf(fresh)),
    env.DB.prepare(`INSERT INTO lyrics (media_id, key_id, account_id, status, seconds, chunks, credits, model, created_at) SELECT ?, ?, ?, 'running', ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM credit_events WHERE reason = 'spend' AND ref = ?)
       ON CONFLICT (media_id) DO UPDATE SET status = 'running', seconds = excluded.seconds, chunks = excluded.chunks, credits = excluded.credits, words_json = NULL, language = NULL, cost_usd = NULL, error = NULL, edited_at = NULL, created_at = excluded.created_at, finished_at = NULL`)
      .bind(media.id, key.id, key.accountId, parsed.data.seconds, Math.ceil(parsed.data.seconds / CHUNK_SECONDS), price, MODEL, at, refOf(fresh)),
  ]);
  if (spent.meta.changes !== 1) {
    const started = await row(env, key, media.id);
    if (started && started.status !== "failed") return view(env, started, null);
    const have = await balance(env, key.accountId);
    throw new HttpError(402, "insufficient_credits", `this needs ${price} credits and the balance is ${have}`, { balance: have, needed: price });
  }
  return view(env, await row(env, key, media.id), null);
}

/** Fails a running transcription and refunds it, once (the refund's ref is unique; only a failed row refunds). */
async function failLyrics(env: Env, r: Row, reason: string) {
  const statements = [env.DB.prepare("UPDATE lyrics SET status = 'failed', error = ?, finished_at = ? WHERE media_id = ? AND status = 'running' AND created_at = ?").bind(reason.slice(0, 500), now(), r.media_id, r.created_at)];
  if (r.account_id) {
    statements.push(env.DB.prepare(
      `INSERT OR IGNORE INTO credit_events (account_id, delta, reason, ref, created_at)
       SELECT ?1, ?2, 'refund', ?3, ?4 WHERE ?2 > 0 AND EXISTS (SELECT 1 FROM lyrics WHERE media_id = ?5 AND status = 'failed' AND created_at = ?6)`,
    ).bind(r.account_id, r.credits, refOf(r), now(), r.media_id, r.created_at));
  }
  await env.DB.batch(statements);
}

/** The WAV a piece must be: 16 kHz, mono, 16-bit PCM, at most CHUNK_SECONDS. Returns its seconds. */
function checkPiece(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4));
  if (bytes.length < 44 || text(0) !== "RIFF" || text(8) !== "WAVE" || text(12) !== "fmt ") throw new HttpError(400, "invalid_audio", "a piece must be a WAV file");
  if (view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1 || view.getUint32(24, true) !== RATE || view.getUint16(34, true) !== 16) throw new HttpError(400, "invalid_audio", "a piece must be 16 kHz mono 16-bit PCM");
  const seconds = (bytes.length - 44) / (RATE * 2);
  if (seconds > CHUNK_SECONDS + SLACK_SECONDS) throw new HttpError(413, "piece_too_long", `a piece is at most ${CHUNK_SECONDS} s`);
  return seconds;
}

const base64 = (bytes: Uint8Array) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};

/** One piece transcribed at OpenRouter; its words moved to the song's clock. */
async function transcribe(env: Env, bytes: Uint8Array, offset: number): Promise<{ words: LyricWord[]; language: string | null; cost: number | null }> {
  if (!env.OPENROUTER_API_KEY) throw new HttpError(503, "lyrics_unavailable", "finding words is not configured on this server");
  const target = new URL(`${env.OPENROUTER_BASE}/api/v1/audio/transcriptions`);
  const response = await fetch(target, {
    method: "POST",
    redirect: "manual",
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json", "X-Title": "slopacc" },
    body: JSON.stringify({ model: MODEL, input_audio: { data: base64(bytes), format: "wav" }, response_format: "verbose_json", timestamp_granularities: ["word"] }),
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null);
  if (!response) throw new HttpError(502, "lyrics_failed", "the transcription service could not be reached");
  const body = (await response.json().catch(() => null)) as { words?: { word?: string; start?: number; end?: number }[]; language?: string; usage?: { cost?: number } } | null;
  if (!response.ok || !body) throw new HttpError(502, "lyrics_failed", `the transcription service answered ${response.status}`);
  const words = (body.words ?? [])
    .filter((w) => typeof w.word === "string" && w.word.trim() && Number.isFinite(w.start) && Number.isFinite(w.end))
    .map((w) => ({ text: (w.word as string).trim(), start: Math.round(((w.start as number) + offset) * 1000) / 1000, end: Math.round(((w.end as number) + offset) * 1000) / 1000 }));
  return { words, language: typeof body.language === "string" ? body.language : null, cost: typeof body.usage?.cost === "number" ? body.usage.cost : null };
}

/** Takes piece `n` of a paid song (sent again, it is not paid for again); the last piece makes the words ready. */
export async function putPiece(env: Env, key: Key, ref: string, n: number, bytes: Uint8Array) {
  const media = await ownMedia(env, key, ref, "audio");
  const r = await row(env, key, media.id);
  if (!r || r.status !== "running") throw new HttpError(409, "not_running", "approve finding the words first");
  if (!Number.isInteger(n) || n < 0 || n >= r.chunks) throw new HttpError(400, "invalid_piece", `this song has pieces 0 to ${r.chunks - 1}`);
  const seconds = checkPiece(bytes);
  // The paid length bounds the audio: the last piece holds only what is left.
  if (seconds > Math.min(CHUNK_SECONDS, r.seconds - n * CHUNK_SECONDS) + SLACK_SECONDS) throw new HttpError(413, "piece_too_long", "this piece is longer than the song you paid for");
  // The piece is claimed before it is transcribed (words_json 'null' until the words arrive), so the same piece sent
  // many times at once is transcribed, and paid for at the provider, once.
  const claimed = await env.DB.prepare("INSERT OR IGNORE INTO lyrics_chunks (media_id, n, words_json, language, cost_usd, at) VALUES (?, ?, 'null', NULL, NULL, ?)").bind(media.id, n, now()).run();
  if (claimed.meta.changes === 1) {
    let heard: Awaited<ReturnType<typeof transcribe>>;
    try {
      heard = await transcribe(env, bytes, n * CHUNK_SECONDS);
    } catch (error) {
      await env.DB.prepare("DELETE FROM lyrics_chunks WHERE media_id = ? AND n = ? AND words_json = 'null'").bind(media.id, n).run();
      await failLyrics(env, r, error instanceof Error ? error.message : String(error));
      throw error;
    }
    await env.DB.prepare("UPDATE lyrics_chunks SET words_json = ?, language = ?, cost_usd = ?, at = ? WHERE media_id = ? AND n = ?").bind(JSON.stringify(heard.words), heard.language, heard.cost, now(), media.id, n).run();
  }
  const pieces = (await env.DB.prepare("SELECT words_json, language, cost_usd FROM lyrics_chunks WHERE media_id = ? AND words_json <> 'null' ORDER BY n").bind(media.id).all<{ words_json: string; language: string | null; cost_usd: number | null }>()).results;
  if (pieces.length === r.chunks) {
    const words = pieces.flatMap((p) => JSON.parse(p.words_json) as LyricWord[]);
    const costs = pieces.map((p) => p.cost_usd).filter((c): c is number => c !== null);
    await env.DB.prepare("UPDATE lyrics SET status = 'ready', words_json = ?, language = ?, cost_usd = ?, finished_at = ? WHERE media_id = ? AND status = 'running'")
      .bind(JSON.stringify(words), pieces.find((p) => p.language)?.language ?? null, costs.length ? Math.round(costs.reduce((a, b) => a + b, 0) * 1e6) / 1e6 : null, now(), media.id).run();
  }
  return view(env, await row(env, key, media.id), null);
}

const editSchema = z.object({ words: z.array(z.object({ text: z.string().trim().min(1).max(60), start: z.number().min(0).max(MAX_SONG_SECONDS + 10), end: z.number().min(0).max(MAX_SONG_SECONDS + 10) }).strict()).max(20_000) }).strict();

/** The person's corrections (free): the words, each with its time. */
export async function editLyrics(env: Env, key: Key, ref: string, input: unknown) {
  const media = await ownMedia(env, key, ref, "audio");
  const r = await row(env, key, media.id);
  if (!r || r.status !== "ready") throw new HttpError(409, "not_ready", "the words can be edited once they are found");
  const parsed = editSchema.safeParse(input);
  if (!parsed.success || parsed.data.words.some((w) => w.end < w.start)) throw new HttpError(400, "invalid_request", "body must be { words: [{ text, start, end }] } with end >= start");
  const words = [...parsed.data.words].sort((a, b) => a.start - b.start);
  await env.DB.prepare("UPDATE lyrics SET words_json = ?, edited_at = ? WHERE media_id = ?").bind(JSON.stringify(words), now(), media.id).run();
  return view(env, await row(env, key, media.id), null);
}

/** Transcriptions left running (the tab closed) are failed and refunded. */
export async function sweepLyrics(env: Env, limit = 10): Promise<number> {
  const before = new Date(Date.now() - STALE_MINUTES * 60_000).toISOString();
  const stale = (await env.DB.prepare("SELECT * FROM lyrics WHERE status = 'running' AND created_at < ? ORDER BY created_at LIMIT ?").bind(before, limit).all<Row>()).results;
  for (const r of stale) await failLyrics(env, r, "the song's pieces did not all arrive");
  return stale.length;
}

/** The words sung over each scene: those that start within it, on the song's clock. */
export function sceneLines(words: readonly LyricWord[], songStart: number, lengths: readonly number[]): (string | null)[] {
  let at = songStart;
  return lengths.map((length) => {
    const from = at, to = at + length;
    at = to;
    const line = words.filter((w) => w.start >= from && w.start < to).map((w) => w.text).join(" ").replace(/\s+([,.!?;:])/g, "$1").trim();
    return line ? line.slice(0, 300) : null;
  });
}
