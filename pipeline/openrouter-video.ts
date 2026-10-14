// Hailuo 3 (and other video models) through OpenRouter's asynchronous video API
// (https://openrouter.ai/docs/guides/overview/multimodal/video-generation.md, openapi.json, read 2026-10-14):
//   POST /api/v1/videos -> 202 { id, polling_url, status } ; GET polling_url until completed|failed|cancelled|expired ;
//   GET /api/v1/videos/{id}/content?index=0 (bearer) streams the MP4. The completed job reports usage.cost in USD.
// A first frame goes in frame_images, cast pictures in input_references. OpenRouter documents no audio input for
// Hailuo 3, so this provider has no lip-sync and its cast scenes cannot sing.
//   OPENROUTER_API_KEY   STUDIO_OPENROUTER_VIDEO_MODEL (default minimax/hailuo-3; 2K only, 5–15 s)
import { createWriteStream } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { GenerationError, pricesFromEnv, type VideoPrices, type VideoProvider } from "./generate.ts";

const BASE = "https://openrouter.ai";
const MAX_BYTES = 300 * 1024 * 1024;

type Job = { id: string; polling_url?: string; status: string; error?: string | null; unsigned_urls?: string[]; usage?: { cost?: number | null } };

/** OpenRouter's listed price for Hailuo 3 (videos/models pricing_skus, 2026-10-14): $0.13 per second, $0.04 per reference image. */
export const OPENROUTER_HAILUO3_PRICES: VideoPrices = { clip: 0.13, reference: 0.13, referenceImage: 0.04 };

/**
 * The model's current prices from GET /api/v1/videos/models (no key needed): `duration_seconds` per second and
 * `reference_images` per picture. Null when the model is not listed or has no per-second price.
 */
export async function fetchOpenRouterVideoPrices(model: string, fetcher: typeof fetch = fetch): Promise<VideoPrices | null> {
  const response = await fetcher(`${BASE}/api/v1/videos/models`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) return null;
  const body = (await response.json()) as { data?: { id: string; pricing_skus?: Record<string, string> }[] };
  const skus = body.data?.find((m) => m.id === model)?.pricing_skus;
  const perSecond = Number(skus?.duration_seconds);
  if (!(perSecond > 0)) return null;
  const perImage = Number(skus?.reference_images);
  return { clip: perSecond, reference: perSecond, ...(perImage > 0 ? { referenceImage: perImage } : {}) };
}

export function openRouterVideoProvider({ key, model = "minimax/hailuo-3", fetcher = fetch, pollMs = 5000, timeoutMs = 20 * 60_000 }: { key: string; model?: string; fetcher?: typeof fetch; pollMs?: number; timeoutMs?: number }): VideoProvider {
  const auth = { authorization: `Bearer ${key}` };
  const fail = async (response: Response, what: string) => {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    const message = body?.error?.message ?? `OpenRouter answered ${response.status} to ${what}`;
    // Bad input, refusals and an empty wallet will not get better by retrying.
    throw new GenerationError(message, response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429);
  };
  const imageUrl = async (file: string, url: string | null) => url ?? `data:image/jpeg;base64,${(await readFile(file)).toString("base64")}`;

  const generate = async (input: Record<string, unknown>, outFile: string, signal?: AbortSignal) => {
    const submitted = await fetcher(`${BASE}/api/v1/videos`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ model, resolution: "2K", generate_audio: false, ...input }), signal });
    if (!submitted.ok) await fail(submitted, "the submit");
    let job = (await submitted.json()) as Job;
    const poll = new URL(job.polling_url ?? `/api/v1/videos/${job.id}`, BASE).toString();
    const deadline = Date.now() + timeoutMs;
    while (job.status !== "completed") {
      if (["failed", "cancelled", "expired"].includes(job.status)) throw new GenerationError(job.error || `the video job ${job.status}`, job.status !== "expired");
      if (signal?.aborted) throw new GenerationError("cancelled", true);
      if (Date.now() > deadline) throw new GenerationError(`no video after ${Math.round(timeoutMs / 60_000)} minutes`);
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      const polled = await fetcher(poll, { headers: auth, signal });
      if (!polled.ok) await fail(polled, "a status check");
      job = (await polled.json()) as Job;
    }
    // The stored copy expires; download it before the job reports success. Its links need the bearer.
    const content = await fetcher(job.unsigned_urls?.[0] ?? `${BASE}/api/v1/videos/${job.id}/content?index=0`, { headers: auth, signal });
    if (!content.ok || !content.body) await fail(content, "the download");
    let seen = 0;
    const capped = Readable.fromWeb(content.body as import("node:stream/web").ReadableStream).map((chunk: Buffer) => {
      seen += chunk.length;
      if (seen > MAX_BYTES) throw new GenerationError("the video is over 300 MB", true);
      return chunk;
    });
    await pipeline(capped, createWriteStream(outFile)).catch(async (error) => { await rm(outFile, { force: true }); throw error; });
    return { costUsd: typeof job.usage?.cost === "number" ? job.usage.cost : null };
  };

  const provider: VideoProvider = {
    name: "openrouter",
    model,
    durations: [5, 6, 7, 8, 9, 10],
    prices: pricesFromEnv(OPENROUTER_HAILUO3_PRICES),
    clip: async (request, outFile, signal) => generate({
      prompt: request.prompt, duration: request.seconds,
      frame_images: [{ type: "image_url", image_url: { url: await imageUrl(request.imageFile, request.imageUrl) }, frame_type: "first_frame" }],
    }, outFile, signal),
    referenceModel: model,
    referenceAudio: false,
    reference: async (request, outFile, signal) => {
      if (request.audio) throw new GenerationError("singing with a cast is not available through OpenRouter (no audio input for this model)", true);
      return generate({
        prompt: request.prompt, duration: request.seconds, aspect_ratio: request.aspect,
        input_references: await Promise.all(request.images.map(async (im) => ({ type: "image_url", image_url: { url: await imageUrl(im.file, im.url) } }))),
      }, outFile, signal);
    },
  };
  // Prices follow OpenRouter's live listing unless the operator pinned them.
  if (!process.env.STUDIO_VIDEO_PRICES) void fetchOpenRouterVideoPrices(model, fetcher).then((live) => { if (live) provider.prices = live; }).catch(() => null);
  return provider;
}
