// Song analysis on the Worker. The browser decodes a song and runs songProfile (pipeline/beats-core.ts) on its
// samples; the Worker checks the profile's shape and size and keeps it, one per audio file, so the planner cuts
// on the song's bars without ffmpeg. A profile of null records a song with no steady beat to cut on.
import { z } from "zod";
import type { SongProfile } from "../../pipeline/beats-core.ts";
import type { Key } from "./auth.ts";
import { type Env, HttpError, now } from "./env.ts";
import { ownMedia } from "./media.ts";

/** The longest song a profile may describe (the browser analyses at most the first 10 minutes). */
export const MAX_SONG_SECONDS = 600;
/** A profile body is bigger than the API's usual JSON limit: up to ~1,500 beats and ~400 bars as full doubles. */
export const ANALYSIS_BODY_BYTES = 256 * 1024;

// Times may run a bar past the analysed length (the last bar's end is estimated from the bar before it).
const time = z.number().min(0).max(MAX_SONG_SECONDS + 10);
const unit = z.number().min(0).max(1);
// At most 250 BPM for 10 minutes: 2,500 beats and 625 bars (the analysis folds tempo into 90–150 BPM).
const profileSchema = z.object({
  grid: z.object({
    bpm: z.number().min(40).max(250),
    beats: z.array(time).max(2500),
    downbeats: z.array(time).min(2).max(625),
    duration: z.number().positive().max(MAX_SONG_SECONDS),
    confidence: z.number().min(0).max(1000),
  }),
  bars: z.array(z.object({ start: time, end: time, energy: unit, vocal: unit })).min(1).max(625),
  drop: time.nullable(),
  duration: z.number().positive().max(MAX_SONG_SECONDS),
});

const ms = (t: number) => Math.round(t * 1000) / 1000;

/** The profile checked and rounded to the millisecond (the drop stays equal to its bar's start). */
export function parseProfile(input: unknown): SongProfile {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_analysis", parsed.error.issues.map((i) => `profile.${i.path.join(".")}: ${i.message}`).join("; "));
  const p = parsed.data;
  const profile: SongProfile = {
    grid: { bpm: p.grid.bpm, beats: p.grid.beats.map(ms), downbeats: p.grid.downbeats.map(ms), duration: ms(p.grid.duration), confidence: p.grid.confidence },
    bars: p.bars.map((b) => ({ start: ms(b.start), end: ms(b.end), energy: b.energy, vocal: b.vocal })),
    drop: p.drop === null ? null : ms(p.drop),
    duration: ms(p.duration),
  };
  const fail = (message: string): never => { throw new HttpError(400, "invalid_analysis", message); };
  for (const [i, bar] of profile.bars.entries()) {
    if (!(bar.end > bar.start)) fail(`profile.bars.${i}: a bar must end after it starts`);
    // A 4/4 bar at the slowest tempo the analysis reports is 6 s; a longer one could never fit in a clip.
    if (bar.end - bar.start > 8) fail(`profile.bars.${i}: a bar lasts at most 8 s`);
    if (i && bar.start < profile.bars[i - 1].start) fail(`profile.bars.${i}: bars must be in order`);
    if (bar.end > profile.duration + 10) fail(`profile.bars.${i}: the bar ends past the song`);
  }
  if (profile.drop !== null && !profile.bars.some((b) => b.start === profile.drop)) fail("profile.drop: the drop must be the start of one of the bars");
  return profile;
}

export type SongAnalysis = { media: string; profile: SongProfile | null; createdAt: string };

/** Stores (or replaces) the analysis of one of the key's songs: body { profile } (null: no steady beat). */
export async function saveAnalysis(env: Env, key: Key, mediaId: string, body: unknown): Promise<SongAnalysis> {
  const song = await ownMedia(env, key, mediaId, "audio");
  if (!body || typeof body !== "object" || !("profile" in body)) throw new HttpError(400, "invalid_analysis", "body must be { profile } (the song's profile, or null when it has no steady beat)");
  const raw = (body as { profile: unknown }).profile;
  const profile = raw === null ? null : parseProfile(raw);
  const at = now();
  await env.DB.prepare("INSERT INTO song_analyses (media_id, key_id, profile_json, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (media_id) DO UPDATE SET profile_json = excluded.profile_json, created_at = excluded.created_at")
    .bind(song.id, key.id, JSON.stringify(profile), at).run();
  return { media: `media:${song.id}`, profile, createdAt: at };
}

/** The stored analysis of one of the key's songs, or null when the browser has not sent one yet. */
export async function findAnalysis(env: Env, key: Key, ref: string): Promise<SongAnalysis | null> {
  const song = await ownMedia(env, key, ref, "audio");
  const row = await env.DB.prepare("SELECT profile_json, created_at FROM song_analyses WHERE media_id = ? AND key_id = ?").bind(song.id, key.id).first<{ profile_json: string; created_at: string }>();
  return row ? { media: `media:${song.id}`, profile: JSON.parse(row.profile_json) as SongProfile | null, createdAt: row.created_at } : null;
}

export async function getAnalysis(env: Env, key: Key, mediaId: string): Promise<SongAnalysis> {
  const found = await findAnalysis(env, key, mediaId);
  if (!found) throw new HttpError(404, "not_found", "this song has not been analysed yet");
  return found;
}
