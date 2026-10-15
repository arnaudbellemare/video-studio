// Hailuo 3 (and other video models) through OpenRouter's asynchronous video API
// (https://openrouter.ai/docs/guides/overview/multimodal/video-generation.md, openapi.json, read 2026-10-14):
//   POST /api/v1/videos -> 202 { id, polling_url, status } ; GET polling_url until completed|failed|cancelled|expired ;
//   GET /api/v1/videos/{id}/content?index=0 (bearer) streams the MP4. The completed job reports usage.cost in USD.
// A first frame goes in frame_images, cast pictures in input_references. OpenRouter documents no audio input for
// Hailuo 3, so this provider has no lip-sync and its cast scenes cannot sing.
// Recasting uses FLUX Video Edit: a source video (input_references video_url) and a prompt, at most 15 s per call,
// output at the source's length and frame rate (≤720p) with its audio (BFL docs, flux_video_edit.md, read
// 2026-10-14). It takes no reference image, so the new character is described in the prompt.
//   OPENROUTER_API_KEY   STUDIO_OPENROUTER_VIDEO_MODEL (default minimax/hailuo-3; 2K only, 5–15 s)
//   STUDIO_OPENROUTER_RECAST_MODEL (default black-forest-labs/flux-video-edit, $0.03 a second)
//   STUDIO_OPENROUTER_AUDIO_REFS=1  let a cast sing: the scene's song slice goes in input_references as an
//     audio_url (https only), cited as "Audio 1", the way slop.cc's OpenRouter lane sends it. OpenRouter's schema
//     accepts audio references but only says some providers honor them; a live take on 2026-10-14 showed Hailuo 3
//     does (MiniMax checks the link ends in .wav or .mp3).
//   STUDIO_OPENROUTER_AUDIO_INLINE=1  send the slice inside the request as a data URI instead of a link, so a local
//     studio with no public address can sing (whether MiniMax accepts that is what turning it on tests).
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { run, settings } from "./env.ts";
import { GenerationError, pricesFromEnv, type VideoPrices, type VideoProvider } from "./generate.ts";

const BASE = "https://openrouter.ai";
const MAX_BYTES = 300 * 1024 * 1024;

type Job = { id: string; polling_url?: string; status: string; error?: string | null; unsigned_urls?: string[]; usage?: { cost?: number | null } };

/**
 * OpenRouter's listed prices (videos/models pricing_skus, 2026-10-14): Hailuo 3 $0.13 per second and $0.04 per
 * reference image; FLUX Video Edit 3 cents per output second (one resolution, so both recast tiers cost the same).
 */
export const OPENROUTER_HAILUO3_PRICES: VideoPrices = { clip: 0.13, reference: 0.13, referenceImage: 0.04, recast: { "768P": 0.03, "1080P": 0.03 } };

/** FLUX Video Edit's longest input. */
export const RECAST_PIECE_SECONDS = 15;

/**
 * Splits a video into pieces short enough for one edit call: each ends on the last shot cut that fits (so the
 * seams fall where the video already cuts), or at the limit when a shot runs longer. No piece is under a second.
 */
export function recastPieces(seconds: number, cuts: readonly number[], max = RECAST_PIECE_SECONDS): [number, number][] {
  const pieces: [number, number][] = [];
  let start = 0;
  while (seconds - start > 0.01) {
    if (seconds - start <= max) { pieces.push([start, seconds]); break; }
    const fits = cuts.filter((c) => c >= start + 1 && c <= start + max && seconds - c >= 1);
    const end = fits.length ? Math.max(...fits) : Math.min(start + max, seconds - 1);
    pieces.push([start, end]);
    start = end;
  }
  return pieces.map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000]);
}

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

export function openRouterVideoProvider({ key, model = "minimax/hailuo-3", recastModel = "black-forest-labs/flux-video-edit", audioReferences = false, audioInline = false, fetcher = fetch, pollMs = 5000, timeoutMs = 20 * 60_000 }: { key: string; model?: string; recastModel?: string; audioReferences?: boolean; audioInline?: boolean; fetcher?: typeof fetch; pollMs?: number; timeoutMs?: number }): VideoProvider {
  const auth = { authorization: `Bearer ${key}` };
  const fail = async (response: Response, what: string) => {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    const message = body?.error?.message ?? `OpenRouter answered ${response.status} to ${what}`;
    // Bad input, refusals and an empty wallet will not get better by retrying.
    throw new GenerationError(message, response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429);
  };
  const imageUrl = async (file: string, url: string | null) => url ?? `data:image/jpeg;base64,${(await readFile(file)).toString("base64")}`;

  /** `input` is the whole request body after the model (Hailuo's settings are added by its callers). */
  const generate = async (input: Record<string, unknown>, outFile: string, signal?: AbortSignal, useModel = model) => {
    const submitted = await fetcher(`${BASE}/api/v1/videos`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ model: useModel, ...input }), signal });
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
      resolution: "2K", generate_audio: false, prompt: request.prompt, duration: request.seconds,
      frame_images: [{ type: "image_url", image_url: { url: await imageUrl(request.imageFile, request.imageUrl) }, frame_type: "first_frame" }],
    }, outFile, signal),
    referenceModel: model,
    referenceAudio: audioReferences,
    referenceAudioNeedsLinks: !audioInline,
    reference: async (request, outFile, signal) => {
      if (request.audio && !audioReferences) throw new GenerationError("singing with a cast is not turned on for OpenRouter on this server (STUDIO_OPENROUTER_AUDIO_REFS)", true);
      if (request.audio && !request.audio.url && !audioInline) throw new GenerationError("OpenRouter fetches the song slice from an https link, and this studio has no public https address", true);
      const images = await Promise.all(request.images.map(async (im) => ({ type: "image_url", image_url: { url: await imageUrl(im.file, im.url) } })));
      // Images and audio are numbered per type, so the slice is "Audio 1" whatever the number of pictures.
      const audioUrl = request.audio ? (audioInline ? `data:audio/wav;base64,${(await readFile(request.audio.file)).toString("base64")}` : (request.audio.url as string)) : null;
      const audio = audioUrl ? [{ type: "audio_url", audio_url: { url: audioUrl } }] : [];
      return generate({
        resolution: "2K", generate_audio: false, prompt: request.prompt, duration: request.seconds, aspect_ratio: request.aspect,
        input_references: [...images, ...audio],
      }, outFile, signal);
    },
    recastModel,
    recastPictures: false,
    recastLipFix: false,
    // OpenRouter takes the video only as an https link (a data URI is refused at submit).
    recastNeedsLinks: true,
    recast: async (request, outFile, signal) => {
      if (request.lipFix) throw new GenerationError("lip-fix needs the fal video model on this server", true);
      if (!request.prompt) throw new GenerationError("describe the new character: this video edit model cannot see photos", true);
      // Each piece is edited on its own and the pieces are joined; the source's own sound runs under the whole part.
      const prompt = `Replace the person in this video with ${request.prompt.replace(/\.$/, "")}. Keep their exact body motion, gestures, head and mouth movement, timing, camera movement and the background unchanged; keep any on-screen caption text exactly as it is.`;
      const work = await mkdtemp(path.join(os.tmpdir(), "recast-"));
      try {
        const ff = (args: string[]) => run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args]);
        let cost: number | null = 0;
        const edited: string[] = [];
        for (const [k, [from, to]] of recastPieces(request.seconds, request.cuts).entries()) {
          // H.264 at no more than 720p (the model downscales anything larger), sound kept for its own reference.
          const piece = path.join(work, `piece-${k}.mp4`);
          await ff(["-ss", from.toFixed(3), "-i", request.video.file, "-t", (to - from).toFixed(3), "-vf", "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", piece]);
          const url = request.publish?.(piece, `recast-piece-${k}.mp4`) ?? null;
          if (!url) throw new GenerationError("OpenRouter fetches the video from an https link, and this studio has no public https address (STUDIO_PUBLIC_URL)", true);
          const out = path.join(work, `edited-${k}.mp4`);
          const result = await generate({ prompt, input_references: [{ type: "video_url", video_url: { url } }] }, out, signal, recastModel);
          cost = cost !== null && typeof result.costUsd === "number" ? cost + result.costUsd : null;
          edited.push(out);
        }
        const inputs = edited.flatMap((f) => ["-i", f]);
        const joined = edited.map((_, i) => `[${i}:v]setsar=1,fps=30,format=yuv420p[v${i}]`).join(";") + `;${edited.map((_, i) => `[v${i}]`).join("")}concat=n=${edited.length}:v=1:a=0[v]`;
        await ff([...inputs, "-i", request.video.file, "-filter_complex", joined, "-map", "[v]", "-map", `${edited.length}:a:0?`, "-t", String(request.seconds), "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outFile]);
        return { costUsd: cost };
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    },
  };
  // Prices follow OpenRouter's live listing unless the operator pinned them (the recast price stays as listed above).
  if (!process.env.STUDIO_VIDEO_PRICES) void fetchOpenRouterVideoPrices(model, fetcher).then((live) => { if (live) provider.prices = { ...provider.prices, ...live }; }).catch(() => null);
  return provider;
}
