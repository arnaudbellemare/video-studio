// OpenRouter's public video model listing: which model can make a reel (chooseVideoModel) and what it costs
// (listedPrices). Pure apart from the listing fetch, so the Node studio and the Cloudflare Worker share it.
import type { VideoPrices } from "./types.ts";

const BASE = "https://openrouter.ai";

/** One entry of GET /api/v1/videos/models (public, no key). */
export type ListedVideoModel = {
  id: string; created?: number; supported_resolutions?: string[] | null; supported_aspect_ratios?: string[] | null;
  supported_durations?: number[] | null; supported_frame_images?: string[] | null; pricing_skus?: Record<string, string> | null;
};

export async function listVideoModels(fetcher: typeof fetch): Promise<ListedVideoModel[]> {
  const response = await fetcher(`${BASE}/api/v1/videos/models`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) return [];
  return ((await response.json()) as { data?: ListedVideoModel[] }).data ?? [];
}

/**
 * A model's prices from its listing, at `resolution` when it is priced per resolution: per second (`duration_seconds`)
 * and per reference picture (`reference_images`). Null when it has no per-second price.
 */
export function listedPrices(entry: ListedVideoModel | undefined, resolution?: string): VideoPrices | null {
  const skus = entry?.pricing_skus ?? {};
  const perSecond = Number((resolution && skus[`duration_seconds_${resolution.toLowerCase()}`]) || skus.duration_seconds);
  if (!(perSecond > 0)) return null;
  const perImage = Number(skus.reference_images);
  return { clip: perSecond, reference: perSecond, ...(perImage > 0 ? { referenceImage: perImage } : {}) };
}

/**
 * The per-second price of a silent clip (we always send generate_audio: false) at `resolution`, in USD, for models
 * whose listing is not in Hailuo's shape: per-resolution, silent-only, image-to-video and per-cent SKUs. Null when
 * no per-second price can be read, e.g. Seedance's per-token pricing, so such a model is never offered.
 */
export function clipPricePerSecond(entry: ListedVideoModel | undefined, resolution: string): number | null {
  const skus = entry?.pricing_skus ?? {};
  const r = resolution.toLowerCase();
  const usd = [`duration_seconds_without_audio_${r}`, `image_to_video_duration_seconds_${r}`, `duration_seconds_${r}`, "duration_seconds_without_audio", "duration_seconds"];
  for (const k of usd) { const v = Number(skus[k]); if (v > 0) return v; }
  const cents = [`cents_per_second_output_${r}`, `cents_per_video_output_second_${r}`, "cents_per_second_output"];
  for (const k of cents) { const v = Number(skus[k]); if (v > 0) return v / 100; }
  return null;
}

/** The model's current prices from GET /api/v1/videos/models, or null when it is not listed or has no per-second price. */
export async function fetchOpenRouterVideoPrices(model: string, fetcher: typeof fetch = fetch): Promise<VideoPrices | null> {
  return listedPrices((await listVideoModels(fetcher)).find((m) => m.id === model));
}

/**
 * Model families the studio's prompts, cast references and audio references are proven on, best first. Within a
 * family the newest listed version that can make a reel wins, so a new Hailuo version is used as soon as OpenRouter
 * lists it. Quality across unrelated families cannot be measured automatically, so another family is only used when
 * it is added here after a test.
 */
export const VIDEO_MODEL_FAMILIES = ["minimax/hailuo-"];
const RESOLUTION_RANK = ["4k", "2k", "1080p", "768p", "720p", "480p"];
const rank = (r: string) => { const i = RESOLUTION_RANK.indexOf(r.toLowerCase()); return i < 0 ? RESOLUTION_RANK.length : i; };

/**
 * The best listed model that can make a reel: it takes a first-frame picture and priced reference pictures (cast
 * scenes), renders every reel shape (9:16, 16:9, 1:1) and every clip length 5–10 s. Returns it at its highest
 * resolution, or null when nothing listed qualifies.
 */
export function chooseVideoModel(models: readonly ListedVideoModel[]): { id: string; resolution: string } | null {
  const fits = (m: ListedVideoModel) =>
    Boolean(m.supported_frame_images?.includes("first_frame")) &&
    Number(m.pricing_skus?.reference_images) > 0 &&
    ["9:16", "16:9", "1:1"].every((a) => m.supported_aspect_ratios?.includes(a)) &&
    [5, 6, 7, 8, 9, 10].every((d) => m.supported_durations?.includes(d)) &&
    Boolean(m.supported_resolutions?.length);
  for (const family of VIDEO_MODEL_FAMILIES) {
    const best = models.filter((m) => m.id.startsWith(family) && fits(m)).sort((a, b) => (b.created ?? 0) - (a.created ?? 0))[0];
    if (!best) continue;
    return { id: best.id, resolution: [...(best.supported_resolutions as string[])].sort((a, b) => rank(a) - rank(b))[0] };
  }
  return null;
}
