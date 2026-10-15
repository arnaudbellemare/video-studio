// OpenRouter's video API for the Worker: the model is picked from the public listing (the newest Hailuo that
// can make a reel, shared with the Node studio), jobs are submitted with the key the browser never sees, and
// finished clips are fetched (with the key) so they can be copied into R2.
import { chooseVideoModel, type ListedVideoModel, listedPrices } from "../../pipeline/video-models.ts";
import type { VideoPrices } from "../../pipeline/types.ts";
import { type Env, HttpError } from "./env.ts";

export type VideoModel = { id: string; resolution: string; prices: VideoPrices };
export type VideoJob = { id: string; polling_url?: string; status: string; error?: string | null; unsigned_urls?: string[]; usage?: { cost?: number | null } };

const FALLBACK: VideoModel = { id: "minimax/hailuo-3", resolution: "2K", prices: { clip: 0.13, reference: 0.13, referenceImage: 0.04 } };
const LISTING_MS = 6 * 3600_000;
let cached: { at: number; model: VideoModel } | null = null;

/** The model and prices reels are made with, from the listing (re-read every 6 hours, per Worker instance). */
export async function videoModel(env: Env): Promise<VideoModel> {
  if (cached && Date.now() - cached.at < LISTING_MS) return cached.model;
  let model = FALLBACK;
  try {
    const response = await fetch(`${env.OPENROUTER_BASE}/api/v1/videos/models`, { signal: AbortSignal.timeout(10_000) });
    const listed = response.ok ? (((await response.json()) as { data?: ListedVideoModel[] }).data ?? []) : [];
    const pick = chooseVideoModel(listed);
    if (pick) model = { id: pick.id, resolution: pick.resolution, prices: listedPrices(listed.find((m) => m.id === pick.id), pick.resolution) ?? FALLBACK.prices };
  } catch {
    // The listing being down never blocks quotes: the last known model is used.
  }
  cached = { at: Date.now(), model };
  return model;
}

const auth = (env: Env) => {
  if (!env.OPENROUTER_API_KEY) throw new HttpError(503, "generation_unavailable", "video generation is not configured on this server");
  return { authorization: `Bearer ${env.OPENROUTER_API_KEY}` };
};

async function failure(response: Response, what: string): Promise<HttpError> {
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return new HttpError(502, "provider_error", body?.error?.message ?? `OpenRouter answered ${response.status} to ${what}`, { status: response.status });
}

export async function submitVideo(env: Env, body: Record<string, unknown>): Promise<VideoJob> {
  const response = await fetch(`${env.OPENROUTER_BASE}/api/v1/videos`, { method: "POST", headers: { ...auth(env), "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw await failure(response, "the submit");
  return (await response.json()) as VideoJob;
}

export async function checkVideo(env: Env, job: { id: string; poll_url: string | null }): Promise<VideoJob> {
  const response = await fetch(new URL(job.poll_url ?? `/api/v1/videos/${job.id}`, env.OPENROUTER_BASE), { headers: auth(env) });
  if (!response.ok) throw await failure(response, "a status check");
  return (await response.json()) as VideoJob;
}

/** The finished clip's bytes (the stored copy expires, so it is copied into R2 straight away). */
export async function downloadVideo(env: Env, job: VideoJob): Promise<Response> {
  const response = await fetch(job.unsigned_urls?.[0] ?? `${env.OPENROUTER_BASE}/api/v1/videos/${job.id}/content?index=0`, { headers: auth(env) });
  if (!response.ok || !response.body) throw await failure(response, "the download");
  return response;
}
