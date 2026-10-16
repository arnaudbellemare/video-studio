// The video model picker: the default (the newest Hailuo, chosen in openrouter.ts) plus a fixed list of other
// OpenRouter models a customer may pick per reel. Prices come from OpenRouter's public listing and go through the
// same sceneCredits formula as the default; nothing about credit math changes. Only Hailuo takes reference
// pictures, so on the others a cast scene opens on its first picture instead, and singing scenes are not offered.
import { clipPricePerSecond, type ListedVideoModel } from "../../pipeline/video-models.ts";
import { type Env, HttpError } from "./env.ts";
import { type VideoModel, videoModel } from "./openrouter.ts";
import { plainPerSecond, sceneCredits } from "./pricing.ts";
import type { SlopScene } from "../../server/prompt.ts";

/** The models offered besides the default, best known first. Seedance is left out until its per-token price can be
 *  turned into a per-second one; models outside OpenRouter (new providers) are never listed here. */
const PICKS: { id: string; name: string; note: string }[] = [
  { id: "kwaivgi/kling-v3.0-pro", name: "Kling 3 Pro", note: "Strong motion and faces" },
  { id: "kwaivgi/kling-v3.0-std", name: "Kling 3", note: "Kling, cheaper" },
  { id: "google/veo-3.1", name: "Veo 3.1", note: "Google's best, priciest" },
  { id: "google/veo-3.1-fast", name: "Veo 3.1 Fast", note: "Google, very realistic" },
  { id: "google/veo-3.1-lite", name: "Veo 3.1 Lite", note: "Google, cheaper" },
  { id: "runway/gen-4.5", name: "Runway Gen-4.5", note: "Cinematic" },
  { id: "alibaba/wan-3.0", name: "Wan 3", note: "Good value" },
  { id: "x-ai/grok-imagine-video-1.5", name: "Grok Imagine 1.5", note: "Fast and loose" },
  { id: "minimax/hailuo-3-max", name: "Hailuo 3 Max", note: "Hailuo without references" },
];

const SHAPES = ["9:16", "16:9", "1:1"];
const RES_ORDER = ["1080p", "768p", "720p", "480p"];
const LISTING_MS = 6 * 3600_000;
let cache: { at: number; models: VideoModel[]; extras: Record<string, number | null> } | null = null;
/** Models used by their own features (recasting, talking avatars), not picks; the spend guard needs their prices. */
const EXTRAS = ["black-forest-labs/flux-video-edit", "heygen/avatar-iv"];

/** A pick from its listing at its best resolution up to 1080p, or null when it is not listed or has no usable price. */
export function pickFromListing(pick: (typeof PICKS)[number], entry: ListedVideoModel | undefined): VideoModel | null {
  if (!entry?.supported_frame_images?.includes("first_frame")) return null;
  const resolution = RES_ORDER.find((r) => entry.supported_resolutions?.some((s) => s.toLowerCase() === r));
  if (!resolution) return null;
  const clip = clipPricePerSecond(entry, resolution);
  const aspects = SHAPES.filter((a) => entry.supported_aspect_ratios?.includes(a));
  const durations = (entry.supported_durations ?? []).filter((d) => d >= 1).sort((a, b) => a - b);
  if (!clip || !aspects.length || !durations.length) return null;
  return { id: pick.id, resolution, prices: { clip }, references: false, aspects, durations, name: pick.name, note: pick.note };
}

async function offered(env: Env): Promise<VideoModel[]> {
  return (await listing(env)).models;
}

async function listing(env: Env): Promise<{ models: VideoModel[]; extras: Record<string, number | null> }> {
  if (cache && Date.now() - cache.at < LISTING_MS) return cache;
  let listed: ListedVideoModel[] = [];
  try {
    const response = await fetch(`${env.OPENROUTER_BASE}/api/v1/videos/models`, { signal: AbortSignal.timeout(10_000) });
    if (response.ok) listed = ((await response.json()) as { data?: ListedVideoModel[] }).data ?? [];
  } catch { /* the listing being down leaves only the default */ }
  const models = PICKS.map((p) => pickFromListing(p, listed.find((m) => m.id === p.id))).filter((m): m is VideoModel => m !== null);
  const extras = Object.fromEntries(EXTRAS.map((id) => [id, clipPricePerSecond(listed.find((m) => m.id === id), "720p")]));
  const fresh = { at: Date.now(), models, extras };
  if (listed.length) cache = fresh;
  return fresh;
}

const asDefault = (m: VideoModel): VideoModel => ({ ...m, references: true, name: m.name ?? "Hailuo (default)", note: m.note ?? "Uses your cast and references" });

/** Every model a customer can pick, the default first, with what each costs per second in credits. */
export async function listModels(env: Env) {
  const all = [asDefault(await videoModel(env)), ...(await offered(env))];
  return {
    models: all.map((m, i) => ({
      id: m.id, name: m.name, note: m.note, default: i === 0, resolution: m.resolution, references: m.references !== false,
      aspects: m.aspects ?? SHAPES, durations: m.durations ?? null, creditsPerSecond: plainPerSecond(env, m),
    })),
  };
}

/** The model a quote runs on: the default when none is named, else one from the list (400 when it is not offered). */
export async function resolveModel(env: Env, id: string | null | undefined): Promise<VideoModel> {
  const fallback = asDefault(await videoModel(env));
  if (!id || id === fallback.id) return fallback;
  const found = (await offered(env)).find((m) => m.id === id);
  if (!found) throw new HttpError(400, "invalid_model", `${id} is not one of this studio's video models`);
  return found;
}

/**
 * The automatic choice for one scene (no model picked): a scene with a cast or a song to sing stays on the default
 * (only it takes reference pictures and hears audio); a scene made from its own picture alone goes to the routable
 * model that makes the reel's shape and costs the person least (its clip length fitted, so a 5 s scene on a 4/6/8 s
 * model is priced at 6 s), then costs us least, and never costs the person more than the default would.
 * Choices are by capability and price only: quality across model families is not measured here.
 * MODEL_ROUTER=off keeps every scene on the default.
 */
const ROUTABLE = ["google/veo-3.1-lite", "google/veo-3.1-fast", "kwaivgi/kling-v3.0-std", "kwaivgi/kling-v3.0-pro"];

export async function routeScene(env: Env, aspect: string, scene: { with?: string[]; lipSync?: boolean; seconds: number }): Promise<VideoModel> {
  const fallback = asDefault(await videoModel(env));
  if ((env.MODEL_ROUTER ?? "").trim().toLowerCase() === "off" || scene.with?.length || scene.lipSync) return fallback;
  const made = (m: VideoModel) => m.durations?.length ? m.durations.find((d) => d >= scene.seconds) ?? null : scene.seconds;
  const theirs = sceneCredits(env, scene as SlopScene, fallback);
  const options = (await offered(env)).flatMap((m) => {
    const seconds = made(m);
    if (!ROUTABLE.includes(m.id) || seconds === null || (m.aspects && !m.aspects.includes(aspect))) return [];
    const credits = sceneCredits(env, { ...(scene as SlopScene), seconds }, m);
    const cost = m.prices.clip * seconds;
    return credits <= theirs && cost < fallback.prices.clip * scene.seconds ? [{ m, credits, cost }] : [];
  });
  options.sort((a, b) => a.credits - b.credits || a.cost - b.cost);
  return options[0]?.m ?? fallback;
}

/** A model's listed prices for the spend guard, whichever model a reel was quoted on; null when unknown. */
export async function pricesOf(env: Env, id: string) {
  const fallback = await videoModel(env).catch(() => null);
  if (fallback && fallback.id === id) return fallback.prices;
  const listed = await listing(env).catch(() => null);
  if (EXTRAS.includes(id)) { const clip = listed?.extras[id]; return clip ? { clip, lipSync: clip } : null; }
  return listed?.models.find((m) => m.id === id)?.prices ?? null;
}

/** Test seam: forget the cached listing. */
export function resetModelCache() { cache = null; }
