// What customers pay: the provider's own price for each kind of scene times the multiplier, in
// whole credits; the director billed at its cost times the multiplier, capped; and the OpenRouter
// video provider (submit, poll, authenticated download, reported cost).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { run, settings } from "../pipeline/env.ts";
import { falPrices, GenerationError, providerFromEnv, type VideoProvider } from "../pipeline/generate.ts";
import { chooseVideoModel, fetchOpenRouterVideoPrices, listedPrices, openRouterVideoProvider, recastPieces } from "../pipeline/openrouter-video.ts";
import { balance, type CreditConfig, creditsForUsd, grant } from "../server/credits.ts";
import { openDb } from "../server/db.ts";
import { authenticate } from "../server/keys.ts";
import { addMedia } from "../server/library.ts";
import { recastCredits, sceneCredits } from "../server/pricing.ts";
import { sceneBuilder, singingOn } from "../server/reelplan.ts";
import { Studio, StudioError } from "../server/service.ts";

const config: CreditConfig = { packs: [], perSecond: 25, centsPerCredit: 1, multiplier: 1.5 };
const fal = { prices: falPrices("768P") } as VideoProvider;
const openrouter = { prices: { clip: 0.13, reference: 0.13, referenceImage: 0.04 } } as VideoProvider;

test("a scene costs the provider's price for its kind, times 1.5, rounded up to a credit", () => {
  assert.equal(sceneCredits({ seconds: 6 }, fal, config), 54, "plain 6 s on fal at 768P: $0.36 x 1.5");
  assert.equal(sceneCredits({ seconds: 6, lipSync: true }, fal, config), 72, "lip-synced: $0.48 x 1.5");
  assert.equal(sceneCredits({ seconds: 6, with: ["MAYA", "RICO"], image: "media:x" }, openrouter, config), 135, "cast on OpenRouter: $0.78 + 3 pictures x $0.04, x 1.5");
  assert.equal(sceneCredits({ seconds: 6 }, null, config), 150, "no published prices: the flat rate");
  assert.equal(creditsForUsd(0.0001, config), 1, "any cost is at least one credit");
  assert.equal(creditsForUsd(0.36, { ...config, multiplier: 2 }), 72);
});

test("a recast costs the recast model's price at its resolution, plus lip-fix when mouths are re-synced, times 1.5", () => {
  assert.equal(recastCredits({ seconds: 10, resolution: "768P" }, fal, config), 450, "10 s at 768P: $3.00 x 1.5");
  assert.equal(recastCredits({ seconds: 10, resolution: "1080P" }, fal, config), 675, "10 s at 1080P: $4.50 x 1.5");
  assert.equal(recastCredits({ seconds: 10, resolution: "1080P", lipFix: true }, fal, config), 780, "plus lip-fix: $0.70 x 1.5");
  assert.equal(recastCredits({ seconds: 30, resolution: "768P" }, fal, config), 1350, "the longest recast");
});

test("plans only suggest singing the server can make, so a vocal part on OpenRouter gets a shot instead", () => {
  const openrouterOnly = { name: "openrouter", model: "m", durations: [5], clip: async () => {}, reference: async () => {}, referenceAudio: false } as unknown as VideoProvider;
  const withFal = { ...openrouterOnly, lipSync: async () => {} } as unknown as VideoProvider;
  assert.deepEqual(singingOn(openrouterOnly), { picture: false, cast: false });
  assert.deepEqual(singingOn(withFal), { picture: true, cast: false }, "fal lip-sync for pictures; the cast still cannot sing");
  assert.deepEqual(singingOn(null), { picture: true, cast: true }, "a planning-only server quotes either");
  const singsByLink = { ...openrouterOnly, referenceAudio: true, referenceAudioNeedsLinks: true } as unknown as VideoProvider;
  assert.deepEqual([singingOn(singsByLink, true).cast, singingOn(singsByLink, false).cast], [true, false], "a cast sings on OpenRouter only when the slice can be fetched by link");
  const cast = [{ name: "MUSE", image: "media:med_0000000000000001" }];
  const muse = sceneBuilder([], cast, "at a festival", singingOn(openrouterOnly))(0, 5, "MUSE dances, the camera circling.", true, 4);
  assert.deepEqual([muse.lipSync, muse.singer, muse.prompt], [undefined, undefined, "MUSE dances, the camera circling. at a festival"], "a vocal part becomes a shot");
  const picture = sceneBuilder(["media:med_0000000000000002"], [], "", singingOn(openrouterOnly))(0, 5, "The subject jumps.", true);
  assert.equal(picture.lipSync, undefined);
  assert.equal(sceneBuilder(["media:med_0000000000000002"], [], "", singingOn(withFal))(0, 5, "The subject jumps.", true).lipSync, true, "with a lip-sync model it still sings");
});

test("the multiplier never lets customers pay less than the model costs", () => {
  const saved = process.env.STUDIO_PRICE_MULTIPLIER;
  process.env.STUDIO_PRICE_MULTIPLIER = "0.9";
  try {
    assert.throws(() => new Studio(openDb(path.join(os.tmpdir(), `mult-${Date.now()}`)), { dataDir: path.join(os.tmpdir(), `mult-${Date.now()}`), publicUrl: "http://127.0.0.1:1", previewsPerHour: 1, urlTtlSeconds: 60, videoProvider: null }), /at least 1/);
  } finally {
    if (saved === undefined) delete process.env.STUDIO_PRICE_MULTIPLIER; else process.env.STUDIO_PRICE_MULTIPLIER = saved;
  }
});

/** A fake OpenRouter video API: one job that is pending once, then completes (or fails). */
function fakeOpenRouter(outcome: "completed" | "failed") {
  const calls: { url: string; method: string; auth: string | null; body: Record<string, unknown> | null }[] = [];
  let polls = 0;
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method ?? "GET", auth: headers.get("authorization"), body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith("/api/v1/videos") && init?.method === "POST") return Response.json({ id: "gen-vid-1-abc", polling_url: "/api/v1/videos/gen-vid-1-abc", status: "pending" }, { status: 202 });
    if (url.endsWith("/api/v1/videos/gen-vid-1-abc")) {
      polls += 1;
      if (polls === 1) return Response.json({ id: "gen-vid-1-abc", status: "in_progress" });
      return outcome === "completed"
        ? Response.json({ id: "gen-vid-1-abc", status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/gen-vid-1-abc/content?index=0"], usage: { cost: 0.78 } })
        : Response.json({ id: "gen-vid-1-abc", status: "failed", error: "Content policy violation" });
    }
    if (url.includes("/content")) return new Response(new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]), { headers: { "content-type": "video/mp4" } });
    if (url.endsWith("/api/v1/videos/models")) return Response.json({ data: [{ id: "minimax/hailuo-3", pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } }] });
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
  return { calls, fetcher };
}

test("the OpenRouter video provider submits, polls the relative URL, downloads with the key, and reports the cost", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "orvideo-"));
  try {
    await writeFile(path.join(dir, "still.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const { calls, fetcher } = fakeOpenRouter("completed");
    const provider = openRouterVideoProvider({ key: "sk-or", fetcher, pollMs: 1 });
    const out = path.join(dir, "clip.mp4");
    const result = await provider.clip({ imageFile: path.join(dir, "still.jpg"), imageUrl: null, prompt: "the cat jumps", seconds: 6 }, out);
    assert.deepEqual(result, { costUsd: 0.78 });
    assert.ok(existsSync(out) && readFileSync(out).length === 8, "the video is downloaded before success");
    const submit = calls.find((c) => c.method === "POST");
    assert.equal(submit?.body?.model, "minimax/hailuo-3");
    assert.deepEqual([submit?.body?.resolution, submit?.body?.duration, submit?.body?.generate_audio], ["2K", 6, false]);
    assert.deepEqual((submit?.body?.frame_images as { frame_type: string; image_url: { url: string } }[]).map((f) => [f.frame_type, f.image_url.url.slice(0, 23)]), [["first_frame", "data:image/jpeg;base64,"]]);
    assert.ok(calls.every((c) => c.url.endsWith("/models") || c.auth === "Bearer sk-or"), "every job call carries the key, the download too");
    assert.ok(calls.some((c) => c.url === "https://openrouter.ai/api/v1/videos/gen-vid-1-abc"), "the relative polling URL is resolved against openrouter.ai");

    await assert.rejects(provider.reference!({ images: [{ file: path.join(dir, "still.jpg"), url: "https://studio.example/cast-0" }], audio: { file: "x.wav", url: null }, prompt: "MAYA sings", seconds: 6, aspect: "9:16" }, out), (e: unknown) => e instanceof GenerationError && e.permanent, "a cast cannot sing through OpenRouter");
    // With audio references on, a singing cast scene sends its song slice as an https audio_url after the pictures.
    const singing = fakeOpenRouter("completed");
    const singer = openRouterVideoProvider({ key: "sk-or", fetcher: singing.fetcher, pollMs: 1, audioReferences: true });
    assert.deepEqual([singer.referenceAudio, singer.referenceAudioNeedsLinks], [true, true]);
    await singer.reference!({ images: [{ file: path.join(dir, "still.jpg"), url: "https://studio.example/cast-0" }], audio: { file: "x.wav", url: "https://studio.example/audio-0" }, prompt: "Image 1 is MUSE.\nMUSE sings Audio 1", seconds: 6, aspect: "9:16" }, out);
    const sung = singing.calls.find((c) => c.method === "POST")?.body?.input_references as { type: string; image_url?: { url: string }; audio_url?: { url: string } }[];
    assert.deepEqual(sung.map((r) => [r.type, r.image_url?.url ?? r.audio_url?.url]), [["image_url", "https://studio.example/cast-0"], ["audio_url", "https://studio.example/audio-0"]]);
    await assert.rejects(singer.reference!({ images: [{ file: path.join(dir, "still.jpg"), url: null }], audio: { file: "x.wav", url: null }, prompt: "MUSE sings", seconds: 6, aspect: "9:16" }, out), (e: unknown) => e instanceof GenerationError && e.permanent && /https/.test(e.message), "no public link for the slice, no submit");
    const failing = openRouterVideoProvider({ key: "sk-or", fetcher: fakeOpenRouter("failed").fetcher, pollMs: 1 });
    await assert.rejects(failing.clip({ imageFile: path.join(dir, "still.jpg"), imageUrl: "https://studio.example/still", prompt: "x", seconds: 5 }, out), (e: unknown) => e instanceof GenerationError && e.permanent && /Content policy/.test(e.message));
    assert.deepEqual(await fetchOpenRouterVideoPrices("minimax/hailuo-3", fetcher), { clip: 0.13, reference: 0.13, referenceImage: 0.04 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the studio picks the newest listed Hailuo that can make a reel, at its highest resolution", () => {
  const reelReady = { supported_frame_images: ["first_frame", "last_frame"], supported_aspect_ratios: ["21:9", "16:9", "1:1", "9:16"], supported_durations: [5, 6, 7, 8, 9, 10, 11, 12], pricing_skus: { duration_seconds: "0.13", reference_images: "0.04" } };
  const listing = [
    { id: "minimax/hailuo-3", created: 1785366648, supported_resolutions: ["2K"], ...reelReady },
    { id: "minimax/hailuo-3-max", created: 1788313310, supported_resolutions: ["768p", "480p"], ...reelReady, pricing_skus: { duration_seconds: "0.08" } },
    { id: "minimax/hailuo-2.3", created: 1776702740, supported_resolutions: ["1080p"], ...reelReady, supported_aspect_ratios: ["16:9"] },
    { id: "google/veo-9", created: 1799999999, supported_resolutions: ["4K"], ...reelReady },
  ];
  assert.deepEqual(chooseVideoModel(listing), { id: "minimax/hailuo-3", resolution: "2K" }, "H3 Max takes no reference pictures, 2.3 only 16:9, and another family is not trusted untested");
  const newer = { id: "minimax/hailuo-3.5", created: 1795000000, supported_resolutions: ["1080p", "4K", "720p"], ...reelReady };
  assert.deepEqual(chooseVideoModel([...listing, newer]), { id: "minimax/hailuo-3.5", resolution: "4K" }, "a newer Hailuo that can make a reel is used, at its best resolution");
  assert.equal(chooseVideoModel([listing[1], listing[2]]), null, "nothing qualifies: keep what the provider has");
  assert.deepEqual(listedPrices({ id: "x", pricing_skus: { duration_seconds: "0.1", duration_seconds_4k: "0.2", reference_images: "0.05" } }, "4K"), { clip: 0.2, reference: 0.2, referenceImage: 0.05 }, "priced at the chosen resolution");
});

test("without a pinned model the OpenRouter provider switches to the listing's pick and its prices", async () => {
  const listing = { data: [{ id: "minimax/hailuo-3.5", created: 2, supported_resolutions: ["4K"], supported_frame_images: ["first_frame"], supported_aspect_ratios: ["9:16", "16:9", "1:1"], supported_durations: [5, 6, 7, 8, 9, 10], pricing_skus: { duration_seconds_4k: "0.2", reference_images: "0.05" } }] };
  const fetcher = (async (url: string | URL | Request) => String(url).endsWith("/api/v1/videos/models") ? Response.json(listing) : new Response("unexpected", { status: 500 })) as typeof fetch;
  const auto = openRouterVideoProvider({ key: "sk-or", fetcher, refreshMs: 0 });
  await auto.ready;
  assert.deepEqual([auto.model, auto.referenceModel, auto.prices?.clip, auto.prices?.referenceImage], ["minimax/hailuo-3.5", "minimax/hailuo-3.5", 0.2, 0.05]);
  const pinned = openRouterVideoProvider({ key: "sk-or", fetcher, refreshMs: 0, model: "minimax/hailuo-3" });
  await pinned.ready;
  assert.equal(pinned.model, "minimax/hailuo-3", "an operator's pin is kept");
});

test("a recast is edited in pieces of at most 15 s that end where the video already cuts", () => {
  assert.deepEqual(recastPieces(20, [9.63]), [[0, 9.63], [9.63, 20]], "one seam, on the shot cut");
  assert.deepEqual(recastPieces(12, [4, 8]), [[0, 12]], "short enough for one call");
  assert.deepEqual(recastPieces(30, []), [[0, 15], [15, 30]], "an unbroken take is split at the limit");
  assert.deepEqual(recastPieces(30, [9.6, 21.4, 29.7]), [[0, 9.6], [9.6, 21.4], [21.4, 30]], "a cut a breath from the end is not used");
  assert.ok(recastPieces(29.4, [14.9]).every(([a, b]) => b - a >= 1 && b - a <= 15));
});

test("OpenRouter recasts with FLUX Video Edit: each piece sent as a video reference with the character described, joined over the source's sound", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "orrecast-"));
  try {
    const source = path.join(dir, "source.mp4");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=270x480:rate=30:duration=20", "-f", "lavfi", "-i", "sine=frequency=330:duration=20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", source]);
    const posts: Record<string, unknown>[] = [];
    // Pieces are published as https links (here, a map); the fake model hands back the piece behind the link.
    const published = new Map<string, Buffer>();
    const publish = (file: string, name: string) => { const url = `https://studio.test/${name}`; published.set(url, readFileSync(file)); return url; };
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/videos") && init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return Response.json({ id: `gen-${posts.length}`, polling_url: `/api/v1/videos/gen-${posts.length}`, status: "pending" }, { status: 202 });
      }
      const job = /\/api\/v1\/videos\/(gen-\d+)(\/content)?/.exec(url);
      if (job && !job[2]) return Response.json({ id: job[1], status: "completed", usage: { cost: 0.3 } });
      if (job) {
        const sent = (posts[Number(job[1].slice(4)) - 1].input_references as { video_url: { url: string } }[])[0].video_url.url;
        return new Response(new Uint8Array(published.get(sent) as Buffer), { headers: { "content-type": "video/mp4" } });
      }
      if (url.endsWith("/api/v1/videos/models")) return Response.json({ data: [] });
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch;
    const provider = openRouterVideoProvider({ key: "sk-or", fetcher, pollMs: 1 });
    assert.deepEqual([provider.recastModel, provider.recastPictures, provider.recastLipFix, provider.recastNeedsLinks], ["black-forest-labs/flux-video-edit", false, false, true]);
    const out = path.join(dir, "out.mp4");
    const request = { video: { file: source, url: null }, people: [], prompt: "a fluffy cream plush mascot with two black dot eyes.", resolution: "768P" as const, lipFix: null, seconds: 20, cuts: [9.63], publish };
    const result = await provider.recast!(request, out);
    assert.equal(posts.length, 2, "two pieces, split on the shot cut");
    for (const body of posts) {
      assert.equal(body.model, "black-forest-labs/flux-video-edit");
      const refs = body.input_references as { type: string; video_url: { url: string } }[];
      assert.deepEqual([refs.length, refs[0].type], [1, "video_url"]);
      assert.match(refs[0].video_url.url, /^https:\/\/studio\.test\/recast-piece-\d\.mp4$/, "OpenRouter only takes https links for video");
      assert.match(String(body.prompt), /^Replace the person in this video with a fluffy cream plush mascot with two black dot eyes\. Keep their exact body motion/);
      assert.equal(body.resolution, undefined, "Hailuo's settings are not sent to the edit model");
    }
    assert.equal((result as { costUsd: number }).costUsd, 0.6, "both pieces' cost");
    const joined = await pcmLength(out);
    assert.ok(Math.abs(joined - 20) < 0.15, `the joined recast keeps the source's length and sound (${joined} s of audio)`);
    await assert.rejects(provider.recast!({ ...request, prompt: null }, out), (e: unknown) => e instanceof GenerationError && e.permanent, "no description, no recast");
    await assert.rejects(provider.recast!({ ...request, publish: () => null }, out), (e: unknown) => e instanceof GenerationError && e.permanent && /https/.test(e.message), "no public link, no submit");
    await assert.rejects(provider.recast!({ ...request, lipFix: { file: source, url: null } }, out), (e: unknown) => e instanceof GenerationError && e.permanent && /fal/.test(e.message));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a recast on an engine that cannot see photos needs a description of the new character", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "pricing-"));
  try {
    const provider = { name: "openrouter", model: "m", durations: [5], prices: { clip: 0.13, recast: { "768P": 0.03, "1080P": 0.03 } }, clip: async () => {}, recast: async () => {}, recastPictures: false, recastLipFix: false } as unknown as VideoProvider;
    const studio = new Studio(openDb(dataDir), { dataDir, publicUrl: "http://127.0.0.1:1", previewsPerHour: 1, urlTtlSeconds: 60, videoProvider: provider, credits: config, chat: { model: "none", perHour: 0, call: null } });
    const { apiKey } = studio.signup("recaster@example.com", "127.0.0.1");
    const key = authenticate(studio.db, apiKey)!;
    studio.acceptRights(key, studio.rights(key).version, "127.0.0.1");
    const pic = path.join(dataDir, "p.jpg"), clip = path.join(dataDir, "v.mp4");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:size=320x240", "-frames:v", "1", pic]);
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=270x480:rate=30:duration=6", "-pix_fmt", "yuv420p", clip]);
    const image = addMedia(studio.db, dataDir, key.id, "upload", pic).ref, video = addMedia(studio.db, dataDir, key.id, "upload", clip).ref;
    const consent = studio.consentToRecast(key, { video, version: (studio.studio(key).recast as { consent: { version: string } }).consent.version }, "127.0.0.1");
    const plan = (prompt: string | null, lipFix = false) => ({ title: "t", aspect: "9:16", song: null, scenes: [{ prompt: "same video, new people", seconds: 6, cut: 6 }], recast: { video, start: 0, people: [{ name: "MUSE", image }], resolution: "768P", lipFix, sound: "none", prompt, consent: consent.version } });
    assert.throws(() => studio.slopQuote(key, plan(null)), (e: unknown) => e instanceof StudioError && /describe the new character/.test(e.message));
    assert.equal(studio.slopQuote(key, plan("a fluffy cream plush mascot")).job.credits, 27, "6 s at $0.03 x 1.5");
    assert.equal(studio.studio(key).recast.pictures, false, "the page is told to ask for a description");
    // An engine that fetches the video by link cannot work from a studio with no public https address: refused before any spend.
    (provider as { recastNeedsLinks?: boolean }).recastNeedsLinks = true;
    assert.throws(() => studio.slopQuote(key, plan("a fluffy cream plush mascot")), (e: unknown) => e instanceof StudioError && /public https address/.test(e.message));
    assert.equal(studio.studio(key).recast.available, false);
    // A local studio behind a tunnel: models get links on the tunnel, the page keeps its own address.
    const tunnelled = new Studio(studio.db, { dataDir, publicUrl: "http://127.0.0.1:1", modelLinkUrl: "https://studio.example:8443", previewsPerHour: 1, urlTtlSeconds: 60, videoProvider: provider, credits: config, chat: { model: "none", perHour: 0, call: null } });
    assert.equal(tunnelled.studio(key).recast.available, true);
    assert.equal(tunnelled.slopQuote(key, plan("a fluffy cream plush mascot")).job.credits, 27, "quotes once models can fetch the video");
    assert.ok(tunnelled.studio(key).media.every((m) => m.url.startsWith("http://127.0.0.1:1/")), "the page's own links stay local");
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("a cast sings through the reference model on a server with no lip-sync model; a lone picture cannot", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "pricing-"));
  try {
    const provider = { name: "openrouter", model: "m", durations: [5, 6], prices: { clip: 0.13, reference: 0.13 }, clip: async () => {}, reference: async () => {}, referenceAudio: true } as unknown as VideoProvider;
    const studio = new Studio(openDb(dataDir), { dataDir, publicUrl: "http://127.0.0.1:1", previewsPerHour: 1, urlTtlSeconds: 60, videoProvider: provider, credits: config, chat: { model: "none", perHour: 0, call: null } });
    const { apiKey } = studio.signup("singer@example.com", "127.0.0.1");
    const key = authenticate(studio.db, apiKey)!;
    const pic = path.join(dataDir, "p.jpg"), song = path.join(dataDir, "s.wav");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:size=320x240", "-frames:v", "1", pic]);
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=duration=8", song]);
    const image = addMedia(studio.db, dataDir, key.id, "upload", pic).ref, audio = addMedia(studio.db, dataDir, key.id, "upload", song).ref;
    const plan = (scene: Record<string, unknown>) => ({ title: "t", aspect: "9:16", song: audio, cast: [{ name: "MUSE", image }], scenes: [{ prompt: "MUSE sings", seconds: 6, lipSync: true, ...scene }] });
    assert.equal(studio.slopQuote(key, plan({ with: ["MUSE"] })).job.status, "quoted", "the cast sings with its song slice as Audio 1");
    assert.throws(() => studio.slopQuote(key, plan({ image })), (e: unknown) => e instanceof StudioError && /lip-sync is not available/.test(e.message), "a picture alone needs the lip-sync model");
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("models get job links ending in the file's extension, and the song slice link resolves to the WAV", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "pricing-"));
  try {
    const sent: { audio: string | null; images: (string | null)[] }[] = [];
    const provider = { name: "openrouter", model: "m", durations: [5, 6], prices: { clip: 0.13, reference: 0.13 }, clip: async () => {}, referenceAudio: true, referenceAudioNeedsLinks: true,
      reference: async (request: { audio: { url: string | null } | null; images: { url: string | null }[]; seconds: number }, outFile: string) => {
        sent.push({ audio: request.audio?.url ?? null, images: request.images.map((im) => im.url) });
        await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=216x384:rate=24:duration=${request.seconds}`, "-pix_fmt", "yuv420p", outFile]);
      } } as unknown as VideoProvider;
    const studio = new Studio(openDb(dataDir), { dataDir, publicUrl: "http://127.0.0.1:1", modelLinkUrl: "https://studio.example:8443", previewsPerHour: 1, urlTtlSeconds: 600, videoProvider: provider, credits: config, chat: { model: "none", perHour: 0, call: null } });
    const { apiKey, account } = studio.signup("ext@example.com", "127.0.0.1") as { apiKey: string; account: { id: string } };
    const key = authenticate(studio.db, apiKey)!;
    studio.acceptRights(key, studio.rights(key).version, "127.0.0.1");
    grant(studio.db, account.id, 1000, "test-grant");
    const pic = path.join(dataDir, "p.jpg"), song = path.join(dataDir, "s.wav");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:size=320x240", "-frames:v", "1", pic]);
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=duration=8", song]);
    const image = addMedia(studio.db, dataDir, key.id, "upload", pic).ref, audio = addMedia(studio.db, dataDir, key.id, "upload", song).ref;
    const { job } = studio.slopQuote(key, { title: "t", aspect: "9:16", song: audio, cast: [{ name: "MUSE", image }], scenes: [{ with: ["MUSE"], prompt: "MUSE sings", seconds: 6, lipSync: true }] });
    studio.slopApprove(key, job.id, job.credits);
    await studio.whenIdle();
    const link = new URL(sent[0].audio as string);
    assert.match(link.pathname, /\/v1\/signed\/slop\/slp_[0-9a-f]{20}\.audio-0\.wav$/, "MiniMax only takes audio links ending in .wav or .mp3");
    assert.match(new URL(sent[0].images[0] as string).pathname, /\.cast-0\.jpg$/);
    const [, , , kind, id] = link.pathname.split("/");
    const found = studio.signedFile(kind, id, link.searchParams.get("exp") ?? "", link.searchParams.get("sig") ?? "");
    assert.equal(found?.type, "audio/wav", "the link resolves to the scene's song slice");
    assert.equal(studio.signedFile(kind, id.replace(/\.wav$/, ".jpg"), link.searchParams.get("exp") ?? "", link.searchParams.get("sig") ?? ""), null, "a wrong extension does not resolve");
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

/** Seconds of audio in a file (decoded with ffmpeg). */
async function pcmLength(file: string): Promise<number> {
  const raw = path.join(path.dirname(file), "len.pcm");
  await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", file, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", raw]);
  return readFileSync(raw).length / 2 / 8000;
}

test("the operator's environment picks the video provider; OpenRouter borrows fal's lip-sync and recast when both keys are set", () => {
  const saved = { ...process.env };
  try {
    for (const k of ["STUDIO_FAL_KEY", "OPENROUTER_API_KEY", "STUDIO_VIDEO_PROVIDER", "STUDIO_VIDEO_PRICES"]) delete process.env[k];
    const quiet = (async () => Response.json({ data: [] })) as unknown as typeof fetch;
    assert.equal(providerFromEnv(quiet), null);
    process.env.OPENROUTER_API_KEY = "sk-or";
    const only = providerFromEnv(quiet) as VideoProvider;
    assert.deepEqual([only.name, Boolean(only.lipSync), only.referenceAudio], ["openrouter", false, false], "OpenRouter alone: no lip-sync");
    process.env.STUDIO_FAL_KEY = "fal-key";
    assert.equal(providerFromEnv(quiet)?.name, "fal", "with both keys, fal unless the operator chooses");
    process.env.STUDIO_VIDEO_PROVIDER = "openrouter";
    const both = providerFromEnv(quiet) as VideoProvider;
    assert.deepEqual([both.name, Boolean(both.lipSync), both.prices?.lipSync], ["openrouter", true, falPrices("768P").lipSync], "OpenRouter video, fal lip-sync and its price");
    assert.deepEqual([Boolean(only.recast), only.recastModel, only.recastPictures], [true, "black-forest-labs/flux-video-edit", false], "OpenRouter alone recasts with its video edit model, from a description");
    assert.deepEqual([both.recastModel, both.recastPictures, both.prices?.recast, both.prices?.lipFix], ["minimax/h3-max/recast", true, falPrices("768P").recast, 0.07], "with fal too, fal's recast model sees the photos, at fal's prices");
  } finally {
    process.env = saved;
  }
});

test("quotes price each scene by kind, and a cast cannot sing where the model takes no audio", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "pricing-"));
  try {
    const provider = { name: "or", model: "m", durations: [5, 6, 7, 8, 9, 10], prices: { clip: 0.13, reference: 0.13, referenceImage: 0.04, lipSync: 0.08 }, referenceAudio: false,
      clip: async () => {}, reference: async () => {}, lipSync: async () => {} } as unknown as VideoProvider;
    const studio = new Studio(openDb(dataDir), { dataDir, publicUrl: "http://127.0.0.1:1", previewsPerHour: 1, urlTtlSeconds: 60, videoProvider: provider, credits: config, chat: { model: "none", perHour: 0, call: null } });
    const { apiKey } = studio.signup("buyer@example.com", "127.0.0.1");
    const key = authenticate(studio.db, apiKey)!;
    const pic = path.join(dataDir, "p.jpg"), song = path.join(dataDir, "s.wav");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:size=320x240", "-frames:v", "1", pic]);
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=duration=8", song]);
    const image = addMedia(studio.db, dataDir, key.id, "upload", pic).ref, audio = addMedia(studio.db, dataDir, key.id, "upload", song).ref;
    const { job } = studio.slopQuote(key, { title: "t", aspect: "9:16", song: audio, cast: [{ name: "MAYA", image }], scenes: [
      { image, prompt: "plain", seconds: 6 }, { image, prompt: "sings", seconds: 6, lipSync: true }, { with: ["MAYA"], prompt: "cast", seconds: 6 },
    ] });
    // 0.78 x 1.5 = 117; 0.48 x 1.5 = 72; (0.78 + 0.04) x 1.5 = 123.
    assert.equal(job.credits, 117 + 72 + 123);
    assert.deepEqual(job.scenes.map((s) => s.redoCredits), [117, 72, 123], "a redo costs the same as the scene");
    assert.throws(() => studio.slopQuote(key, { title: "t", aspect: "9:16", song: audio, cast: [{ name: "MAYA", image }], scenes: [{ with: ["MAYA"], lipSync: true, prompt: "MAYA sings", seconds: 6 }] }), (e: unknown) => e instanceof StudioError && /cannot sing/.test(e.message));
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("director messages cost the model's price times 1.5: OpenRouter's reported cost, or Anthropic's token rates, capped", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "chatbill-"));
  try {
    const reply = (usage: Record<string, unknown>) => ({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", stop_sequence: null, usage }) as never;
    const make = (call: () => unknown, extra: Record<string, unknown>) => {
      const studio = new Studio(openDb(path.join(dataDir, String(Math.random()))), { dataDir: path.join(dataDir, String(Math.random())), publicUrl: "http://127.0.0.1:1", previewsPerHour: 1, urlTtlSeconds: 60, videoProvider: null, credits: config, chat: { model: "x", perHour: 10, call: async () => call() as never, ...extra } });
      const { apiKey, account } = studio.signup("talker@example.com", "127.0.0.1");
      grant(studio.db, account.id, 1000, "test-pack");
      return { studio, key: authenticate(studio.db, apiKey)!, accountId: account.id };
    };
    const or = make(() => reply({ input_tokens: 900, output_tokens: 120, cost: 0.0123 }), { usdPerMTok: null, maxCreditsPerMessage: 25 });
    const a = await or.studio.chat(or.key, { messages: [{ role: "user", text: "hi" }] });
    assert.equal(a.credits, 2, "$0.0123 x 1.5 = 1.85 -> 2 credits");
    assert.equal(balance(or.studio.db, or.accountId), 998);
    const anthropic = make(() => reply({ input_tokens: 10_000, output_tokens: 1_000 }), { usdPerMTok: { input: 4, output: 20 }, maxCreditsPerMessage: 25 });
    assert.equal((await anthropic.studio.chat(anthropic.key, { messages: [{ role: "user", text: "hi" }] })).credits, 9, "(10k x $4 + 1k x $20) / 1M = $0.06 x 1.5 = 9");
    const heavy = make(() => reply({ input_tokens: 400_000, output_tokens: 50_000 }), { usdPerMTok: { input: 4, output: 20 }, maxCreditsPerMessage: 25 });
    assert.equal((await heavy.studio.chat(heavy.key, { messages: [{ role: "user", text: "hi" }] })).credits, 25, "a message never costs more than the cap");
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("each scene shows its price and what it has cost; the operator sees the provider's bill and the margin", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "costs-"));
  try {
    // A provider that reports what each clip cost: $0.06 a second, like fal at 768P.
    const provider = { name: "billing", model: "m", durations: [5, 6, 7, 8, 9, 10], prices: { clip: 0.06 },
      clip: async (r: { seconds: number }, out: string) => {
        await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=216x384:rate=24:duration=${r.seconds}`, "-pix_fmt", "yuv420p", out]);
        return { costUsd: 0.06 * r.seconds };
      } } as unknown as VideoProvider;
    const studio = new Studio(openDb(dataDir), { dataDir, publicUrl: "http://127.0.0.1:1", previewsPerHour: 1, urlTtlSeconds: 60, videoProvider: provider, credits: config, chat: { model: "none", perHour: 0, call: null } });
    const { secret } = await import("../server/keys.ts").then((m) => m.createKey(studio.db, "operator", null));
    const operator = authenticate(studio.db, secret)!;
    const pic = path.join(dataDir, "p.jpg");
    await run(settings().ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:size=320x240", "-frames:v", "1", pic]);
    const image = addMedia(studio.db, dataDir, operator.id, "upload", pic).ref;
    const { job } = studio.slopQuote(operator, { title: "Costs", aspect: "9:16", scenes: [{ image, prompt: "one", seconds: 6 }, { image, prompt: "two", seconds: 10 }] });
    assert.deepEqual(job.scenes.map((s) => s.credits), [54, 90], "each scene's price in the quote: $0.36 and $0.60, x 1.5");
    (await import("../server/rights.ts")).acceptRights(studio.db, operator, (await import("../server/rights.ts")).RIGHTS_VERSION, "127.0.0.1");
    studio.slopApprove(operator, job.id, job.credits);
    await studio.whenIdle();
    studio.slopRedo(operator, job.id, 1, { credits: 54, change: "brighter" });
    await studio.whenIdle();
    const after = studio.slopJob(operator, job.id).job;
    assert.deepEqual(after.scenes.map((s) => s.takes.map((t) => t.credits)), [[54, 54], [90]], "take 1 is the quote share; the redo its own price");
    assert.deepEqual(after.scenes.map((s) => s.spentCredits), [108, 90], "what each scene has cost so far");

    const report = studio.slopCosts(operator, job.id);
    assert.deepEqual(report.scenes.map((s) => [s.credits, s.chargedUsd, s.providerCostUsd, s.marginUsd]), [[108, 1.08, 0.72, 0.36], [90, 0.9, 0.6, 0.3]]);
    assert.deepEqual([report.totals.credits, report.totals.chargedUsd, report.totals.providerCostUsd, report.totals.marginUsd], [198, 1.98, 1.32, 0.66]);
    const customer = studio.signup("someone@example.com", "127.0.0.1");
    assert.throws(() => studio.slopCosts(authenticate(studio.db, customer.apiKey)!, job.id), (e: unknown) => e instanceof StudioError && e.status === 403, "customers never see the studio's costs");
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
