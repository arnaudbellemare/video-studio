// OpenRouter's video API for the Worker: the model is picked from the public listing (the newest Hailuo that
// can make a reel, shared with the Node studio), jobs are submitted with the key the browser never sees, and
// finished clips are fetched (with the key) so they can be copied into R2.
import { chooseVideoModel, type ListedVideoModel, listedPrices } from "../../pipeline/video-models.ts";
import type { VideoPrices } from "../../pipeline/types.ts";
import { type Env, HttpError } from "./env.ts";

/** A video model and its prices. Picker models (models.ts) also say what they can do: no reference pictures, which
 *  reel shapes and clip lengths; the default Hailuo takes references and every shape and length a plan allows. */
export type VideoModel = { id: string; resolution: string; prices: VideoPrices; references?: boolean; aspects?: string[]; durations?: number[]; name?: string; note?: string };
export type VideoJob = { id: string; polling_url?: string; status: string; error?: string | null; unsigned_urls?: string[]; usage?: { cost?: number | null } };

const FALLBACK: VideoModel = { id: "minimax/hailuo-3", resolution: "2K", prices: { clip: 0.13, reference: 0.13, referenceImage: 0.04 } };
const LISTING_MS = 6 * 3600_000;
const RETRY_LISTING_MS = 5 * 60_000;
/** How long each call to OpenRouter may take; the download covers streaming a whole clip. */
const TIMEOUT_MS = { submit: 30_000, check: 15_000, download: 120_000 };
let cached: { at: number; model: VideoModel; ok: boolean } | null = null;

/** The model and prices reels are made with, from the listing (re-read every 6 hours, per Worker instance). */
export async function videoModel(env: Env): Promise<VideoModel> {
  if (cached && Date.now() - cached.at < (cached.ok ? LISTING_MS : RETRY_LISTING_MS)) return cached.model;
  // When the listing cannot be read, the last good model stays (and the listing is retried soon).
  let model = cached?.model ?? FALLBACK;
  let ok = false;
  try {
    const response = await fetch(`${env.OPENROUTER_BASE}/api/v1/videos/models`, { signal: AbortSignal.timeout(10_000) });
    const listed = response.ok ? (((await response.json()) as { data?: ListedVideoModel[] }).data ?? []) : [];
    const pick = chooseVideoModel(listed);
    if (pick) {
      model = { id: pick.id, resolution: pick.resolution, prices: listedPrices(listed.find((m) => m.id === pick.id), pick.resolution) ?? FALLBACK.prices };
      ok = true;
    }
  } catch {
    // The listing being down never blocks quotes: the last known model is used.
  }
  cached = { at: Date.now(), model, ok };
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
  const response = await fetch(`${env.OPENROUTER_BASE}/api/v1/videos`, { method: "POST", headers: { ...auth(env), "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS.submit) });
  if (!response.ok) throw await failure(response, "the submit");
  return (await response.json()) as VideoJob;
}

export async function checkVideo(env: Env, job: { id: string; poll_url: string | null }): Promise<VideoJob> {
  const url = new URL(job.poll_url ?? `/api/v1/videos/${job.id}`, env.OPENROUTER_BASE);
  if (url.origin !== new URL(env.OPENROUTER_BASE).origin) throw new HttpError(502, "provider_error", "the job's status link is not on OpenRouter");
  const response = await fetch(url, { headers: auth(env), signal: AbortSignal.timeout(TIMEOUT_MS.check) });
  if (!response.ok) throw await failure(response, "a status check");
  return (await response.json()) as VideoJob;
}

/** The finished clip's bytes (the stored copy expires, so it is copied into R2 straight away). */
export async function downloadVideo(env: Env, job: VideoJob): Promise<Response> {
  // The key only ever goes to OpenRouter itself, never to a storage host a job's links may point at: such a
  // link is tried without it, then OpenRouter's own content route with it.
  const own = (url: string) => new URL(url).origin === new URL(env.OPENROUTER_BASE).origin;
  const link = job.unsigned_urls?.[0];
  if (link && !own(link)) {
    const direct = await fetch(link, { signal: AbortSignal.timeout(TIMEOUT_MS.download) }).catch(() => null);
    if (direct?.ok && direct.body) return direct;
  }
  const target = link && own(link) ? link : `${env.OPENROUTER_BASE}/api/v1/videos/${job.id}/content?index=0`;
  const response = await fetch(target, { headers: auth(env), signal: AbortSignal.timeout(TIMEOUT_MS.download) });
  if (!response.ok || !response.body) throw await failure(response, "the download");
  return response;
}
