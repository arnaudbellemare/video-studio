// Generated video: a still plus a prompt becomes a short clip through a hosted model,
// and a job's clips are cut together over the customer's song.
//   STUDIO_FAL_KEY         fal.ai API key (generation is off without it)
//   STUDIO_FAL_MODEL       fal endpoint id (default minimax/h3/image-to-video, MiniMax Hailuo 3)
//   STUDIO_FAL_RESOLUTION  480P | 768P | 2K | 4K (default 768P)
//   STUDIO_FAL_REFERENCE_MODEL  fal endpoint for scenes with a named cast (default minimax/h3/reference-to-video:
//     up to 9 reference images cited in the prompt as "Image 1", "Image 2"…, and audio clips as "Audio 1")
//   STUDIO_FAL_LIPSYNC_MODEL  fal endpoint for singing scenes (default minimax/h3-max/lip-sync/image-to-video:
//     a picture plus at least 5 s of audio, mouth synced to it, output as long as the audio; no text prompt)
//   STUDIO_FAL_RECAST_MODEL  fal endpoint for recasting a video (default minimax/h3-max/recast: a 5–30 s
//     video plus one photo per new person, left to right; same motion, camera and sound, new people)
//   STUDIO_FAL_LIPFIX_MODEL  fal endpoint that re-syncs mouths to an audio track (default veed/lipsync/v2)
// fal's queue API (https://fal.ai/docs/documentation/model-apis/inference/queue): POST the
// input to queue.fal.run/<id>, poll the returned status_url, then GET the returned
// response_url. The returned URLs are used as given, never rebuilt from the id.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fetchToFile } from "./fetch.ts";
import { openRouterVideoProvider } from "./openrouter-video.ts";
import { run, settings } from "./env.ts";

import { type Aspect, type RecastResolution, type VideoPrices } from "./types.ts";
export { ASPECTS, RECAST_RESOLUTIONS, type Aspect, type RecastResolution, type VideoPrices } from "./types.ts";
export const CANVAS: Record<Aspect, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
};

/** Clip lengths when the server has no video model configured (planning and quotes still work): Hailuo 3's 5–10 s. */
export const DEFAULT_DURATIONS: readonly number[] = [5, 6, 7, 8, 9, 10];

export type ClipRequest = {
  /** The still, already cropped to the job's aspect (the model follows the image's shape). */
  imageFile: string;
  /** A public https URL of the same still, when the server has one; otherwise it is sent inline. */
  imageUrl: string | null;
  prompt: string;
  seconds: number;
};

export type LipSyncRequest = {
  imageFile: string;
  imageUrl: string | null;
  /** The scene's slice of the song: as long as the clip, starting where the scene starts in the song. */
  audioFile: string;
  audioUrl: string | null;
  seconds: number;
};

export type ReferenceRequest = {
  /** Reference images in the order the prompt cites them ("Image 1" is the first). */
  images: { file: string; url: string | null }[];
  /** A clip the prompt cites as "Audio 1" (the scene's slice of the song when someone sings it). */
  audio: { file: string; url: string | null } | null;
  /** The compiled prompt: the cast bindings, then the scene's own direction. */
  prompt: string;
  seconds: number;
  aspect: Aspect;
};


export type RecastRequest = {
  /** The source video, already trimmed to the part being recast (5–30 s, no single shot over 15 s). */
  video: { file: string; url: string | null };
  /** One photo per new person, in the order they appear in the source from left to right. */
  people: { file: string; url: string | null }[];
  prompt: string | null;
  resolution: RecastResolution;
  /** When set, mouths are re-synced to this audio after recasting (the source's sound, or a new song's slice). */
  lipFix: { file: string; url: string | null } | null;
  /** Length of the trimmed video, and where its shots cut (seconds from its start), for engines that edit it in pieces. */
  seconds: number;
  cuts: number[];
  /** Puts a file the engine made (a piece of the video) where the model can fetch it: its public https link, or null when there is none. */
  publish?: (file: string, name: string) => string | null;
};


/** What one generation actually cost, when the provider reports it (kept per take, to check the margin). */
export type GenerationResult = { costUsd?: number | null };

export type VideoProvider = {
  name: string;
  model: string;
  /** The provider's own prices; customers pay these times STUDIO_PRICE_MULTIPLIER. */
  prices?: VideoPrices;
  /** Clip lengths the provider is asked for, in seconds. */
  durations: readonly number[];
  /** Generates one clip and writes it to `outFile`. */
  clip: (request: ClipRequest, outFile: string, signal?: AbortSignal) => Promise<GenerationResult | void>;
  /** The model behind lipSync, when the provider has one. */
  lipSyncModel?: string;
  /** A clip of the picture performing the audio slice (mouth synced to it), written to `outFile`. */
  lipSync?: (request: LipSyncRequest, outFile: string, signal?: AbortSignal) => Promise<GenerationResult | void>;
  /** The model behind reference, when the provider has one. */
  referenceModel?: string;
  /** A clip that keeps the referenced cast consistent (and can perform a cited audio clip), written to `outFile`. */
  reference?: (request: ReferenceRequest, outFile: string, signal?: AbortSignal) => Promise<GenerationResult | void>;
  /** False when the reference model cannot take a song slice (a cast cannot sing on this provider). */
  referenceAudio?: boolean;
  /** True when the song slice must reach the model as a public https link (the studio needs a public address to sing). */
  referenceAudioNeedsLinks?: boolean;
  /** The model behind recast, when the provider has one. */
  recastModel?: string;
  /** The same video with new people (same motion, camera and sound), optionally lip-fixed, written to `outFile`. */
  recast?: (request: RecastRequest, outFile: string, signal?: AbortSignal) => Promise<GenerationResult | void>;
  /** False when the recast model cannot see photos: the new character comes from the prompt's description alone. */
  recastPictures?: boolean;
  /** False when this server cannot lip-fix a recast. */
  recastLipFix?: boolean;
  /** True when the recast model fetches the video itself, so the studio needs a public https address. */
  recastNeedsLinks?: boolean;
  /** Settles once the provider has read its live model listing (prices, and the chosen model where it picks one). */
  ready?: Promise<void>;
};

export class GenerationError extends Error {
  /** A provider refusal or bad input: retrying the same request will not help. */
  permanent: boolean;
  constructor(message: string, permanent = false) {
    super(message);
    this.permanent = permanent;
  }
}

type FalSubmit = { request_id: string; status_url: string; response_url: string };
type FalStatus = { status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED"; error?: string | null; error_type?: string | null };

/** A fal error body as one line: validation errors carry a `detail` list, infrastructure errors a string. */
function falMessage(body: unknown, status: number): { message: string; permanent: boolean } {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { msg?: string; type?: string };
    return { message: `${first.type ?? "error"}: ${first.msg ?? "rejected"}`, permanent: status === 422 || status === 400 };
  }
  if (typeof detail === "string") return { message: detail, permanent: status === 401 || status === 403 || status === 422 };
  return { message: `fal answered ${status}`, permanent: status >= 400 && status < 500 && status !== 429 };
}

/**
 * fal's published prices for Hailuo 3, per second (fal model pages, read 2026-10-14):
 * image-to-video and reference-to-video 480P $0.05, 768P $0.06, 2K $0.13, 4K $0.16 (reference: first
 * 5 images free; scenes never send more); H3 Max lip-sync 480P $0.05, 768P $0.08, 1080P $0.16, 2K $0.32;
 * H3 Max recast 768P $0.30, 1080P $0.45 (reference photos included); VEED Lipsync v2 $0.07.
 * Prices change: set STUDIO_VIDEO_PRICES='{"clip":…,"lipSync":…,"reference":…,"recast":{"768P":…,"1080P":…},"lipFix":…}' to override.
 */
export function falPrices(resolution: string): VideoPrices {
  const base: Record<string, number> = { "480P": 0.05, "768P": 0.06, "2K": 0.13, "4K": 0.16 };
  const lip: Record<string, number> = { "480P": 0.05, "768P": 0.08, "1080P": 0.16, "2K": 0.32, "4K": 0.32 };
  const clip = base[resolution] ?? base["768P"];
  return { clip, reference: clip, lipSync: lip[resolution] ?? lip["768P"], recast: { "768P": 0.3, "1080P": 0.45 }, lipFix: 0.07 };
}

/** STUDIO_VIDEO_PRICES, when the operator sets it. */
export function pricesFromEnv(fallback: VideoPrices): VideoPrices {
  if (!process.env.STUDIO_VIDEO_PRICES) return fallback;
  const parsed = JSON.parse(process.env.STUDIO_VIDEO_PRICES) as Partial<VideoPrices>;
  if (!(Number(parsed.clip) > 0)) throw new Error("STUDIO_VIDEO_PRICES needs at least a positive clip price in USD per second");
  return { ...fallback, ...parsed };
}

const inline = async (file: string, type: string) => `data:${type};base64,${(await readFile(file)).toString("base64")}`;

export function falProvider({ key, model = "minimax/h3/image-to-video", lipSyncModel = "minimax/h3-max/lip-sync/image-to-video", referenceModel = "minimax/h3/reference-to-video", recastModel = "minimax/h3-max/recast", lipFixModel = "veed/lipsync/v2", resolution = "768P", fetcher = fetch, pollMs = 3000, timeoutMs = 15 * 60_000 }: { key: string; model?: string; lipSyncModel?: string; referenceModel?: string; recastModel?: string; lipFixModel?: string; resolution?: string; fetcher?: typeof fetch; pollMs?: number; timeoutMs?: number }): VideoProvider {
  const headers = { authorization: `Key ${key}`, "content-type": "application/json" };
  const call = async <T>(url: string, init: RequestInit): Promise<T> => {
    const response = await fetcher(url, { ...init, headers });
    const body = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
      const { message, permanent } = falMessage(body, response.status);
      throw new GenerationError(message, permanent);
    }
    return body as T;
  };
  /**
   * Puts a local file on fal's CDN and returns its URL, for files too big to send inline (a source video).
   * The flow is the one @fal-ai/client 1.10.1 uses: POST rest.fal.ai/storage/upload/initiate, then PUT the bytes.
   */
  const upload = async (file: string, type: string, signal?: AbortSignal): Promise<string> => {
    const target = await call<{ upload_url: string; file_url: string }>("https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3", { method: "POST", body: JSON.stringify({ content_type: type, file_name: path.basename(file) }), signal });
    const put = await fetcher(target.upload_url, { method: "PUT", body: await readFile(file), headers: { "content-type": type }, signal });
    if (!put.ok) throw new GenerationError(`fal storage answered ${put.status} to the upload`);
    return target.file_url;
  };
  /** Submits to fal's queue, waits for the result, and returns the output video's URL (fal's links expire: download it soon). */
  const submit = async (endpoint: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<string> => {
    const submitted = await call<FalSubmit>(`https://queue.fal.run/${endpoint}`, { method: "POST", body: JSON.stringify(input), signal });
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (signal?.aborted) throw new GenerationError("cancelled", true);
      if (Date.now() > deadline) throw new GenerationError(`no clip after ${Math.round(timeoutMs / 60_000)} minutes`);
      const status = await call<FalStatus>(submitted.status_url, { method: "GET", signal });
      if (status.status === "COMPLETED") {
        if (status.error) throw new GenerationError(`${status.error_type ?? "error"}: ${status.error}`, status.error_type === "content_policy_violation");
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    const result = await call<{ video?: { url?: string } }>(submitted.response_url, { method: "GET", signal });
    const url = result.video?.url;
    if (!url) throw new GenerationError("the model returned no video", true);
    return url;
  };
  /** Submits, waits, and downloads the clip before reporting success. */
  const generate = async (endpoint: string, input: Record<string, unknown>, outFile: string, signal?: AbortSignal) => {
    await fetchToFile(await submit(endpoint, input, signal), outFile, { maxBytes: 300 * 1024 * 1024, timeoutMs: 120_000 });
  };
  return {
    name: "fal",
    model,
    prices: pricesFromEnv(falPrices(resolution)),
    // Hailuo 3 takes whole seconds from 5 to 15; capped at 10 so a scene never runs long. A scene
    // is generated at the shortest length covering its cut, so little credit goes to trimmed frames.
    durations: DEFAULT_DURATIONS,
    clip: async (request, outFile, signal) => {
      const imageUrl = request.imageUrl ?? (await inline(request.imageFile, "image/jpeg"));
      await generate(model, { prompt: request.prompt, image_url: imageUrl, duration: request.seconds, resolution, enable_safety_checker: true }, outFile, signal);
    },
    referenceModel,
    reference: async (request, outFile, signal) => {
      const images = await Promise.all(request.images.map((image) => image.url ?? inline(image.file, "image/jpeg")));
      const audio = request.audio ? [request.audio.url ?? (await inline(request.audio.file, "audio/wav"))] : [];
      await generate(referenceModel, {
        prompt: request.prompt, duration: request.seconds, resolution, aspect_ratio: request.aspect,
        reference_image_urls: images, ...(audio.length ? { reference_audio_urls: audio } : {}), enable_safety_checker: true,
      }, outFile, signal);
    },
    lipSyncModel,
    lipSync: async (request, outFile, signal) => {
      const imageUrl = request.imageUrl ?? (await inline(request.imageFile, "image/jpeg"));
      const audioUrl = request.audioUrl ?? (await inline(request.audioFile, "audio/wav"));
      // Transcription guides the mouth through sung words; the output runs as long as the audio.
      await generate(lipSyncModel, { image_url: imageUrl, audio_url: audioUrl, resolution: resolution === "4K" ? "2K" : resolution, enable_transcription: true, enable_safety_checker: true }, outFile, signal);
    },
    recastModel,
    recast: async (request, outFile, signal) => {
      const videoUrl = request.video.url ?? (await upload(request.video.file, "video/mp4", signal));
      const people = await Promise.all(request.people.map((image) => image.url ?? inline(image.file, "image/jpeg")));
      const recast = await submit(recastModel, {
        video_url: videoUrl, reference_image_urls: people, resolution: request.resolution, enable_safety_checker: true,
        ...(request.prompt ? { prompt: request.prompt } : {}),
      }, signal);
      if (!request.lipFix) {
        await fetchToFile(recast, outFile, { maxBytes: 300 * 1024 * 1024, timeoutMs: 120_000 });
        return;
      }
      // The recast video goes straight from fal's CDN to the lip-sync model, with the audio mouths should follow.
      const audioUrl = request.lipFix.url ?? (await upload(request.lipFix.file, "audio/wav", signal));
      await generate(lipFixModel, { video_url: recast, audio_url: audioUrl }, outFile, signal);
    },
  };
}

/**
 * The video provider from the operator's environment:
 *   STUDIO_VIDEO_PROVIDER=fal|openrouter (default: fal when STUDIO_FAL_KEY is set, else OpenRouter when OPENROUTER_API_KEY is)
 * OpenRouter documents no audio input for Hailuo 3, so lip-sync and singing cast scenes come from fal when its key
 * is also set, and are refused at the quote otherwise. Recasting uses fal's recast model when fal is set, else
 * OpenRouter's FLUX Video Edit (prompt-described character, no photos, no lip-fix).
 */
export function providerFromEnv(fetcher?: typeof fetch): VideoProvider | null {
  const falKey = process.env.STUDIO_FAL_KEY;
  const orKey = process.env.OPENROUTER_API_KEY;
  const fal = falKey ? falProvider({ key: falKey, model: process.env.STUDIO_FAL_MODEL || undefined, lipSyncModel: process.env.STUDIO_FAL_LIPSYNC_MODEL || undefined, referenceModel: process.env.STUDIO_FAL_REFERENCE_MODEL || undefined, recastModel: process.env.STUDIO_FAL_RECAST_MODEL || undefined, lipFixModel: process.env.STUDIO_FAL_LIPFIX_MODEL || undefined, resolution: process.env.STUDIO_FAL_RESOLUTION || undefined, fetcher }) : null;
  const choice = process.env.STUDIO_VIDEO_PROVIDER ?? (fal ? "fal" : orKey ? "openrouter" : "none");
  if (choice === "openrouter" && orKey) {
    const or = openRouterVideoProvider({ key: orKey, model: process.env.STUDIO_OPENROUTER_VIDEO_MODEL || undefined, recastModel: process.env.STUDIO_OPENROUTER_RECAST_MODEL || undefined, audioReferences: process.env.STUDIO_OPENROUTER_AUDIO_REFS === "1", fetcher });
    // With a fal key, recasting uses fal's model made for it (it sees the photos and can lip-fix); otherwise OpenRouter's video edit.
    return fal ? { ...or, lipSync: fal.lipSync, lipSyncModel: fal.lipSyncModel, recast: fal.recast, recastModel: fal.recastModel, recastPictures: true, recastLipFix: true, prices: { ...(or.prices as VideoPrices), lipSync: fal.prices?.lipSync, recast: fal.prices?.recast, lipFix: fal.prices?.lipFix } } : or;
  }
  return choice === "fal" ? fal : null;
}

/** A reference picture for the model: whole (never cropped or stretched), at most 1024 px on its longer side, as JPEG. */
export async function prepareReference(input: string, output: string): Promise<void> {
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-frames:v", "1", "-vf", "scale='min(1024,iw)':'min(1024,ih)':force_original_aspect_ratio=decrease", "-q:v", "3", output]);
}

/** Scales and centre-crops a still to the job's canvas as a JPEG (the clip follows the still's shape). */
export async function prepareStill(input: string, aspect: Aspect, output: string): Promise<void> {
  const { width, height } = CANVAS[aspect];
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-frames:v", "1", "-vf", `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`, "-q:v", "3", output]);
}

/**
 * Cuts the clips together, each held to exactly its scene's length (a short clip holds
 * its last frame), on one 30 fps canvas. The model's own audio is dropped: the song
 * plays from `songStart` (its first downbeat, when cutting on the beat) under the whole
 * cut and fades out at the end, or the cut is silent. A clip with `until` plays only that long; the rest of its scene
 * shows `cover` (its picture, slowly pushed in), or holds the frame at `until` when there is no cover.
 */
export async function assemble({ clips, aspect, song, songStart = 0, output }: { clips: { file: string; seconds: number; from?: number; until?: number; cover?: string }[]; aspect: Aspect; song: string | null; songStart?: number; output: string }): Promise<{ seconds: number }> {
  if (!clips.length) throw new Error("nothing to assemble");
  const { width, height } = CANVAS[aspect];
  const total = clips.reduce((sum, c) => sum + c.seconds, 0);
  const args = ["-hide_banner", "-loglevel", "error", "-y"];
  for (const clip of clips) args.push("-i", clip.file);
  if (song) args.push("-i", song);
  else args.push("-f", "lavfi", "-t", String(total), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");
  const audioIndex = clips.length;
  // Covers come after the sound, one input each (a single frame, pushed in by zoompan).
  const coverIndex = new Map<number, number>();
  for (const [i, clip] of clips.entries()) {
    if (clip.until === undefined || !clip.cover) continue;
    coverIndex.set(i, audioIndex + 1 + coverIndex.size);
    args.push("-i", clip.cover);
  }
  // `from` (sync repair) starts a clip later when its performance runs late, or holds its first frame when it runs early.
  const shift = (from = 0) => from > 0.001 ? `trim=start=${from.toFixed(3)},setpts=PTS-STARTPTS,` : from < -0.001 ? `tpad=start_mode=clone:start_duration=${(-from).toFixed(3)},` : "";
  const fit = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`;
  const video = clips.map((clip, i) => {
    const plays = clip.until === undefined ? clip.seconds : Math.max(0, Math.min(clip.seconds, clip.until));
    const own = `[${i}:v]${fit},fps=30,${shift(clip.from)}tpad=stop_mode=clone:stop_duration=${clip.seconds},trim=duration=${plays.toFixed(3)},setpts=PTS-STARTPTS,format=yuv420p`;
    if (plays >= clip.seconds - 0.001) return `${own}[v${i}]`;
    const rest = clip.seconds - plays;
    const k = coverIndex.get(i);
    if (k === undefined) return `${own},tpad=stop_mode=clone:stop_duration=${rest.toFixed(3)},trim=duration=${clip.seconds},setpts=PTS-STARTPTS[v${i}]`;
    const frames = Math.max(1, Math.round(rest * 30));
    // The picture at twice the size, pushed in by a tenth over the rest of the scene (twice the size keeps it smooth).
    const cover = `[${k}:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='1+0.1*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=30,setsar=1,trim=duration=${rest.toFixed(3)},setpts=PTS-STARTPTS,format=yuv420p`;
    return plays > 0.001 ? `${own}[p${i}];${cover}[c${i}];[p${i}][c${i}]concat=n=2:v=1:a=0[v${i}]` : `${cover}[v${i}]`;
  });
  const fade = Math.min(1.5, total / 4);
  const filter = [
    ...video,
    `${clips.map((_, i) => `[v${i}]`).join("")}concat=n=${clips.length}:v=1:a=0[v]`,
    `[${audioIndex}:a]atrim=${song ? songStart : 0}:${(song ? songStart : 0) + total},asetpts=PTS-STARTPTS,aresample=48000,afade=t=out:st=${(total - fade).toFixed(3)}:d=${fade.toFixed(3)}[a]`,
  ].join(";");
  args.push("-filter_complex", filter, "-map", "[v]", "-map", "[a]", "-t", String(total), "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", output);
  await run(settings().ffmpeg, args);
  return { seconds: total };
}

/**
 * The song from `start` for exactly `seconds` (silence past its end) as 24 kHz mono 16-bit
 * WAV: the audio a lip-synced scene performs, lined up with where that scene sits in the cut.
 */
export async function sliceSong(song: string, start: number, seconds: number, output: string): Promise<void> {
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", start.toFixed(3), "-i", song, "-vn", "-af", `apad=whole_dur=${seconds}`, "-t", String(seconds), "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", output]);
}

/**
 * A song slice with the voice filtered out (two 200 Hz low-passes, as slop.cc does for instrumental windows):
 * the kick and bass keep the beat for the model to move on, but there are no words to lip-sync to.
 */
export async function vocalBed(slice: string, output: string): Promise<void> {
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", slice, "-af", "lowpass=f=200,lowpass=f=200", "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", output]);
}

/** A poster frame one second in (or the first frame of a shorter video). */
export async function posterFrame(video: string, seconds: number, output: string): Promise<void> {
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(Math.min(1, seconds / 2)), "-i", video, "-frames:v", "1", "-q:v", "3", output]);
}

export const clipName = (dir: string, index: number) => path.join(dir, `clip-${String(index).padStart(2, "0")}.mp4`);
