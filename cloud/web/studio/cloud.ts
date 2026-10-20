// The studio page on slopacc.com. The page was written for the local Node studio, which analysed songs, ran
// scenes and cut the final video itself. Here those jobs move: the Worker keeps records, money and the model
// calls, and this module (window.cloud) answers the page's calls from the Worker's API and does the rest in
// the browser: it analyses songs, starts approved scenes with their slice of the song, follows them, and
// cuts the finished video on the beat with Mediabunny before saving it to the reel.
import { api as workerApi, ApiError, type Media, type Reel, type Studio, uploadFile } from "../api.ts";
import { LOOKS } from "../looks-core.ts";
import { decodeSong, wavSlice } from "../audio.ts";
import { ANALYSIS_RATE, songProfile } from "../../../pipeline/beats-core.ts";
import type { Project } from "../project.ts";

type WorkerReel = Reel;
type Drive = { stage: string; progress: number; error?: string };

const POLL_MS = 5000;
/** Tries of one reel that may stop with an error before it waits for a reload. */
const MAX_STOPS = 3;
const stops = new Map<string, number>();
const media = new Map<string, Media>();
const drives = new Map<string, Drive>();
const running = new Set<string>();
const songs = new Map<string, Promise<AudioBuffer>>();
let onChange: () => void = () => undefined;

const mediaUrl = (ref: string | null | undefined) => (ref ? media.get(ref)?.url ?? null : null);
/** Slices and finished cuts this module uploads; the page's library shows only what people uploaded. */
const isWorkFile = (m: Media) => m.source === "take" || /^(slice|reel)-/.test(m.name);

function song(ref: string, link?: string | null): Promise<AudioBuffer> {
  let decoded = songs.get(ref);
  if (!decoded) {
    const url = mediaUrl(ref) ?? link ?? null;
    if (!url) return Promise.reject(new ApiError(400, "no_song", "the reel's song is not in your files"));
    decoded = fetch(url).then((r) => r.arrayBuffer()).then(decodeSong);
    decoded.catch(() => songs.delete(ref));
    songs.set(ref, decoded);
  }
  return decoded;
}

/** The song's profile (tempo, bars, energy, voice) from its decoded samples, stored on the Worker for planning. */
async function analyse(ref: string, buffer?: AudioBuffer): Promise<void> {
  const id = ref.replace(/^media:/, "");
  try {
    await workerApi("GET", `/v1/media/${id}/analysis`);
    return;
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) throw e;
  }
  const decoded = buffer ?? (await song(ref));
  const seconds = Math.min(decoded.duration, 600);
  const context = new OfflineAudioContext(1, Math.ceil(seconds * ANALYSIS_RATE), ANALYSIS_RATE);
  const source = context.createBufferSource();
  source.buffer = decoded;
  source.connect(context.destination);
  source.start(0, 0, seconds);
  // No steady beat is an answer too (null): the planner then cuts even scenes instead of bars.
  const profile = songProfile((await context.startRendering()).getChannelData(0));
  await workerApi("POST", `/v1/media/${id}/analysis`, { profile });
}

/** A Worker reel in the shape the page was written for (the Node studio's job). */
function toJob(reel: WorkerReel) {
  const drive = drives.get(reel.id);
  const scenes = reel.scenes.map((scene) => {
    const take = scene.take;
    const picture = scene.image ?? reel.cast?.find((c) => c.name.toLowerCase() === scene.with?.[0]?.toLowerCase())?.image;
    return {
      ...scene,
      line: scene.line ?? null,
      imageUrl: mediaUrl(picture),
      takes: take ? [{ take: take.take, status: take.status, change: null, lipSync: Boolean(scene.lipSync), credits: scene.credits, selected: take.status === "succeeded", error: take.error, createdAt: reel.createdAt, url: take.clip, syncOffset: null }] : [],
      selectedTake: take?.status === "succeeded" ? take.take : null,
      spentCredits: take?.status === "failed" ? 0 : scene.credits,
      redoCredits: scene.credits,
      busy: false,
    };
  });
  const done = reel.scenes.filter((s) => s.take?.status === "succeeded").length;
  const failed = reel.scenes.filter((s) => s.take?.status === "failed").length;
  const started = reel.scenes.some((s) => s.take);
  const status = reel.status === "approved" ? (drive?.error && !running.has(reel.id) ? "failed" : started ? "running" : "queued") : reel.status;
  const seconds = reel.scenes.reduce((a, s) => a + s.seconds, 0);
  const cut = (reel.continuesSeconds ?? 0) + reel.scenes.reduce((a, s) => a + (s.cut ?? s.seconds), 0);
  return {
    id: reel.id,
    title: reel.title,
    status,
    stage: reel.status === "approved" ? drive?.stage ?? (started ? `Making scenes: ${done} of ${reel.scenes.length} ready` : "Starting the scenes") : null,
    progress: reel.status === "succeeded" ? 1 : reel.status === "approved" ? drive?.progress ?? (done / Math.max(1, reel.scenes.length)) * 0.85 : 0,
    credits: reel.credits,
    seconds,
    aspect: reel.aspect,
    scenes,
    song: reel.song,
    quoteExpiresAt: reel.quoteExpiresAt,
    createdAt: reel.createdAt,
    finishedAt: reel.finishedAt ?? null,
    error: drive?.error ?? (reel.status === "failed" ? (failed ? "The scenes could not be made. Your credits came back." : "This video could not be made. Your credits came back.") : null),
    video: reel.video,
    poster: scenes.find((s) => s.imageUrl)?.imageUrl ?? null,
    bpm: reel.bpm ?? null,
    songStart: reel.songStart,
    videoSeconds: reel.status === "succeeded" ? Math.round(cut * 10) / 10 : null,
    revision: 0,
    busy: false,
    recast: null,
    style: reel.style ?? null,
    templateId: (reel as WorkerReel & { templateId?: string | null }).templateId ?? null,
    continuesSeconds: reel.continuesSeconds ?? null,
    edit: reel.edit ?? null,
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Where each scene's slice of the song starts: the reel's start plus the cuts before it. */
const sliceStarts = (reel: WorkerReel) => {
  let at = reel.songStart ?? 0;
  return reel.scenes.map((s) => { const from = at; at += s.cut ?? s.seconds; return from; });
};

/**
 * Takes an approved reel to the end: starts every scene not started yet (with its song slice when it has a
 * cast), follows the running ones, then cuts the video and saves it. Safe to call again after a reload: each
 * step looks at what the Worker already has. The Worker's sweep refunds anything left behind.
 */
async function drive(reelId: string): Promise<void> {
  if (running.has(reelId)) return;
  // A reel that stopped with an error is not retried on every refresh for ever: after a few tries it waits for a
  // reload (its error stays on the card; the Worker's sweep refunds what never got made).
  if ((stops.get(reelId) ?? 0) >= MAX_STOPS) return;
  running.add(reelId);
  const set = (d: Drive) => { drives.set(reelId, d); onChange(); };
  try {
    let reel = (await workerApi<{ reel: WorkerReel }>("GET", `/v1/reels/${reelId}`)).reel;
    const starts = sliceStarts(reel);
    for (const [i, scene] of reel.scenes.entries()) {
      if (scene.take) continue;
      set({ stage: `Starting scene ${i + 1} of ${reel.scenes.length}`, progress: 0.02 });
      const cast = (scene.with ?? []).map((name) => reel.cast?.find((c) => c.name.toLowerCase() === name.toLowerCase())?.image).filter((x): x is string => Boolean(x));
      const images = cast.length ? [...cast, ...(scene.image ? [scene.image] : [])] : scene.image ? [scene.image] : [];
      let audio: string | null = null;
      if (cast.length && reel.song) {
        const slice = wavSlice(await song(reel.song, reel.songUrl), starts[i], scene.seconds);
        audio = (await uploadFile(slice, `slice-${reel.id}-${i + 1}.wav`)).ref;
      }
      try {
        await workerApi("POST", `/v1/reels/${reelId}/scenes/${i + 1}/start`, { images, audio });
      } catch (e) {
        if (!(e instanceof ApiError && e.code === "already_started")) throw e;
      }
    }
    for (;;) {
      reel = (await workerApi<{ reel: WorkerReel }>("GET", `/v1/reels/${reelId}`)).reel;
      const pending = reel.scenes.map((s, i) => (s.take?.status === "running" ? i : -1)).filter((i) => i >= 0);
      // While scenes run, the page's own refresh shows their progress.
      if (drives.has(reelId)) { drives.delete(reelId); onChange(); }
      if (!pending.length) break;
      for (const i of pending) {
        try {
          reel = (await workerApi<{ reel: WorkerReel }>("POST", `/v1/reels/${reelId}/scenes/${i + 1}/poll`)).reel;
        } catch {
          // A slow check is retried on the next round; the Worker gives up and refunds a scene that hangs.
        }
      }
      await sleep(POLL_MS);
    }
    if (reel.status !== "approved" || reel.video) return;
    const failed = reel.scenes.map((s, i) => (s.take?.status === "failed" ? i + 1 : 0)).filter(Boolean);
    if (failed.length === reel.scenes.length) {
      set({ stage: "No scenes could be made", progress: 0.85, error: `None of the scenes could be made; ${failed.length > 1 ? "they were" : "it was"} refunded.` });
      return;
    }
    // A failed scene was refunded; the video is still cut, its time holding the frame next to it, so the song and
    // any singing after it stay in time.
    await cut(reel, (share, stage) => set({ stage, progress: 0.85 + share * 0.15 }));
    drives.delete(reelId);
    stops.delete(reelId);
  } catch (e) {
    stops.set(reelId, (stops.get(reelId) ?? 0) + 1);
    set({ stage: "Stopped", progress: drives.get(reelId)?.progress ?? 0, error: e instanceof Error ? e.message : String(e) });
  } finally {
    running.delete(reelId);
    onChange();
  }
}

/**
 * Cuts the reel's clips to their bar-line lengths over the song, encodes the MP4 and saves it to the reel. A sung
 * clip is checked against its slice first: it starts where its performance does, and when it stops following the
 * song its frame holds from the last beat or eighth before (the measurements go to the reel's QA).
 */
async function cut(reel: WorkerReel, progress: (share: number, stage: string) => void): Promise<void> {
  const { exportReel } = await import("../export.ts");
  const { measureSung, sceneBeats } = await import("../sync.ts");
  // "Continue this clip": the person's own video plays first and, without a song, its own sound runs under it.
  const lead = reel.continues && reel.continuesSeconds ? { ref: reel.continues, seconds: reel.continuesSeconds } : null;
  const own = lead && !reel.song ? await song(lead.ref, reel.continuesUrl).catch(() => null) : null;
  const decoded = reel.song ? await song(reel.song, reel.songUrl) : own;
  const total = (lead?.seconds ?? 0) + reel.scenes.reduce((a, s) => a + (s.cut ?? s.seconds), 0);
  const starts = sliceStarts(reel);
  const sung: { scene: number; offset: number | null; cutAt: number | null }[] = [];
  const clips = [];
  if (lead) clips.push({ id: "source", name: "Your video", url: (mediaUrl(lead.ref) ?? reel.continuesUrl) as string, duration: lead.seconds, trimIn: 0, trimOut: lead.seconds } as Project["clips"][number]);
  const made = (s: WorkerReel["scenes"][number] | undefined) => s?.take?.status === "succeeded" && Boolean(s.take.clip);
  for (const [i, s] of reel.scenes.entries()) {
    const length = Math.min(s.seconds, s.cut ?? s.seconds);
    if (!made(s)) {
      // Refunded: the scene before holds its last frame for this scene's time (the first scene holds the next one's
      // first frame), so everything after keeps its place on the song.
      const before = reel.scenes.slice(0, i).reverse().find(made);
      const after = reel.scenes.slice(i + 1).find(made);
      const near = (before ?? after) as WorkerReel["scenes"][number];
      const at = before ? Math.max(0, Math.min(near.seconds, near.cut ?? near.seconds) - 0.05) : 0;
      clips.push({ id: `s${i}`, name: `Scene ${i + 1} (held)`, url: near.take?.clip as string, duration: Math.max(near.seconds, at + length), trimIn: at, trimOut: at + length, holdFrom: 0 } as Project["clips"][number]);
      continue;
    }
    const clip = { id: `s${i}`, name: `Scene ${i + 1}`, url: s.take?.clip as string, duration: s.seconds, trimIn: 0, trimOut: length } as Project["clips"][number];
    if (s.lipSync && decoded) {
      progress(0, `Checking the singing in scene ${i + 1}`);
      const check = await measureSung(clip.url, decoded, starts[i], length, sceneBeats(reel.songStart ?? 0, reel.bpm, starts[i], length)).catch(() => null);
      // A late performance starts later in its clip (an early one plays as is: the editor cannot lead a clip in).
      if (check && check.offset > 0.001) Object.assign(clip, { trimIn: check.offset, trimOut: check.offset + length });
      const leaves = check?.cutAt != null && check.cutAt < length - 0.05 ? check.cutAt : null;
      if (leaves !== null) clip.holdFrom = leaves;
      sung.push({ scene: i, offset: check?.offset ?? null, cutAt: leaves });
    }
    clips.push(clip);
  }
  const project: Project = {
    title: reel.title,
    aspect: reel.aspect,
    reelId: reel.id,
    clips,
    song: reel.song && decoded ? { url: (mediaUrl(reel.song) ?? reel.songUrl) as string, name: "song", duration: decoded.duration, offset: reel.songStart ?? 0, volume: 1, fadeIn: 0, fadeOut: Math.min(1.5, total / 4) }
      : lead && own ? { url: (mediaUrl(lead.ref) ?? reel.continuesUrl) as string, name: "its sound", duration: own.duration, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0 } : null,
    captions: [],
    background: { kind: "none", value: "", padding: 0, radius: 0, shadow: 0 },
  };
  const { blob, qa } = await exportReel(project, decoded, (share) => progress(share * 0.8, "Cutting the video on the beat"));
  const file = await uploadFile(blob, `reel-${reel.id}.mp4`, (share) => progress(0.8 + share * 0.2, "Saving the video"));
  // The export's own measurements (flashes, file tags) become the reel's QA gates on the server.
  await workerApi("POST", `/v1/reels/${reel.id}/finish`, { video: file.ref, qa: { flash: qa.flash, ...(qa.tags ? { tags: qa.tags } : {}), ...(sung.length ? { sung } : {}) } });
}

const unsupported = (what: string) => new ApiError(501, "coming_soon", `${what} comes soon on slopacc.`);

/** The page's API calls, answered here. Throws ApiError like the page's own helper. */
async function call(path: string, method: string, body: any, signal?: AbortSignal): Promise<any> {
  const url = new URL(path, location.origin);
  const p = url.pathname;
  if (method === "GET" && p === "/v1/studio") {
    const studio = await workerApi<Studio & Record<string, any>>("GET", "/v1/studio");
    for (const m of studio.media) media.set(m.ref, m);
    for (const reel of studio.reels) if (reel.status === "approved") void drive(reel.id);
    const credits = studio.credits as Studio["credits"] & Record<string, any>;
    return {
      ...studio,
      // What the page reads that this server may not send (yet): safe, switched-off defaults.
      account: { email: null, plan: null, ...studio.account },
      credits: {
        activity: [], events: [], ...credits,
        // The page's pack buttons show "$10" over "1,000 credits".
        packs: (studio.billing?.packs ?? []).map((pack) => ({ id: pack.id, label: `$${(pack.priceCents / 100).toFixed(0)}`, credits: pack.credits })),
        canBuy: Boolean(studio.billing?.available),
      },
      generation: { reason: studio.generation.available ? null : "Video generation is offline right now.", provider: "openrouter", model: null, ...studio.generation },
      chat: studio.chat ?? { available: false, reason: "The director is coming soon. You can still plan and price a video.", model: null },
      takeframe: { available: true },
      recast: studio.recast ?? { available: false, reason: "Recasting a video comes soon on slopacc.", pictures: true, lipFix: false, consent: { version: "", text: "" }, perSecond: {}, lipFixPerSecond: 0, seconds: { min: 5, max: 30 }, maxPeople: 4 },
      media: studio.media.filter((m) => !isWorkFile(m)).map((m) => ({ ...m, source: m.source === "upload" ? "upload" : "generated" })),
      jobs: (studio.reels as WorkerReel[]).map(toJob),
    };
  }
  if (method === "POST" && p === "/v1/slop/plan") {
    if (body?.song) await analyse(body.song);
    return workerApi("POST", "/v1/slop/plan", body);
  }
  if (method === "POST" && p === "/v1/slop/quotes" && typeof body?.plan?.recastReelId === "string") return { job: toJob((await workerApi<{ reel: WorkerReel }>("GET", `/v1/reels/${encodeURIComponent(body.plan.recastReelId)}`)).reel) };
  if (method === "POST" && p === "/v1/slop/plan-restyle") {
    const reel = (await workerApi<{ reel: WorkerReel }>("POST", "/v1/restyle/quote", { video: body?.video, style: body?.style ?? null, look: body?.look ?? null, title: body?.title ?? null })).reel;
    return { plan: { recastReelId: reel.id } };
  }
  if (method === "POST" && p === "/v1/slop/quotes") return { job: toJob((await workerApi<{ reel: WorkerReel }>("POST", "/v1/reels/quote", body)).reel) };
  // "Try template": the recipe quoted from the person's inputs, shown like any other quote (a song is read first).
  const tryTpl = /^\/v1\/templates\/([a-z0-9-]+)\/try$/.exec(p);
  if (method === "POST" && tryTpl) {
    if (body?.inputs?.song) await analyse(body.inputs.song);
    return { job: toJob((await workerApi<{ reel: WorkerReel }>("POST", p, body)).reel) };
  }
  const approve = /^\/v1\/slop\/([^/]+)\/approve$/.exec(p);
  if (method === "POST" && approve) {
    const r = await workerApi<{ reel: WorkerReel; balance: number }>("POST", `/v1/reels/${approve[1]}/approve`, body);
    void drive(r.reel.id);
    return { job: toJob(r.reel), balance: r.balance };
  }
  if (method === "POST" && p === "/v1/chat") {
    const r = await workerApi<{ reply: string; quote: WorkerReel | null; credits: number }>("POST", "/v1/chat", body, undefined, signal);
    return { ...r, quote: r.quote && "quoteExpiresAt" in r.quote && Array.isArray(r.quote.scenes) && !("takes" in (r.quote.scenes[0] ?? {})) ? toJob(r.quote) : r.quote };
  }
  if (method === "POST" && p === "/v1/credits/checkout") return workerApi("POST", "/v1/billing/checkout", body);
  // A song's words: the price for its length, the person's yes and its pieces, and corrections.
  if (p === "/v1/lyrics") {
    const ref = String(method === "GET" ? url.searchParams.get("song") ?? "" : body?.song ?? "");
    const id = ref.replace(/^media:/, "");
    const { pricedSeconds } = await import("../words.ts");
    const seconds = pricedSeconds((await song(ref)).duration);
    if (method === "GET") return workerApi("GET", `/v1/media/${id}/lyrics?seconds=${seconds}`);
    if (method === "PATCH") return workerApi("PATCH", `/v1/media/${id}/lyrics`, { words: body?.words });
    if (method === "POST") {
      const { pieces } = await import("../words.ts");
      let state = await workerApi<{ status: string; chunks: number }>("POST", `/v1/media/${id}/lyrics`, { seconds, credits: body?.credits });
      const parts = await pieces(await song(ref));
      // A piece already transcribed is not paid for again, so sending every piece is safe after a reload.
      for (const [n, blob] of parts.entries()) {
        if (state.status !== "running") break;
        body?.onProgress?.(n / parts.length);
        state = await workerApi("PUT", `/v1/media/${id}/lyrics/pieces/${n}`, undefined, blob);
      }
      return state;
    }
  }
  if (method === "POST" && p === "/v1/takeframe/open") return { opened: `${location.origin}/edit/?reel=${encodeURIComponent(body?.video ?? "")}` };
  if (/^\/v1\/slop\/[^/]+\/scenes\/\d+\/(redo|select)$/.test(p)) throw unsupported("Redoing a scene");
  // A recast is quoted by the Worker in one go (it reads the video's length and describes the photo); the page's
  // "plan, then quote" steps get that quote back, keyed by its reel, so nothing is quoted twice.
  if (method === "POST" && p === "/v1/slop/plan-recast") {
    const reel = (await workerApi<{ reel: WorkerReel }>("POST", "/v1/recast/quote", { video: body?.video, photo: body?.people?.[0] ?? null, description: body?.details ?? null })).reel;
    return { plan: { recastReelId: reel.id, recast: { people: (body?.people ?? []).slice(0, 1), resolution: "720p", sound: "source", lipFix: false } }, window: { start: 0, seconds: reel.scenes[0]?.seconds ?? 0 } };
  }
  if (p === "/v1/slop/plan-from-video") throw unsupported("Starting from your own video");
  return workerApi(method, path, body);
}

/** An upload from the page: multipart to R2, and a song is analysed on the way so planning can use it. */
async function upload(file: File, onProgress: (share: number) => void) {
  const item = await uploadFile(file, file.name || "upload", onProgress);
  media.set(item.ref, item);
  if (item.kind === "audio") {
    void file.arrayBuffer().then(decodeSong).then((buffer) => {
      songs.set(item.ref, Promise.resolve(buffer));
      return analyse(item.ref, buffer);
    }).catch((e) => console.warn("song analysis", e));
  }
  return item;
}

declare global {
  interface Window { cloud: typeof cloud }
}
/**
 * Looks (web/looks.ts): a finishing effect on a finished video, made in this browser at no charge. `preview` shows
 * one frame of a playing <video>; `apply` re-makes the whole video with the look and saves it as the person's file.
 * The code loads only when someone opens the picker.
 */
/** The looks code, loaded on first use; after a deploy an open page may ask for a file that no longer exists. */
const looksModule = () => import("../looks.ts").catch(() => { throw new ApiError(0, "updated", "slop/acc was just updated. Reload the page to use Looks."); });

const looks = {
  list: LOOKS,
  async preview(look: string, video: HTMLVideoElement): Promise<OffscreenCanvas> {
    const { previewLook } = await looksModule();
    return previewLook(look as Parameters<typeof previewLook>[0], video);
  },
  async apply(url: string, look: string, title: string, onProgress: (share: number, stage: string) => void): Promise<Media> {
    const { renderLook } = await looksModule();
    const blob = await renderLook(url, look as Parameters<typeof renderLook>[1], (share) => onProgress(share * 0.85, "Applying the look"));
    const item = await uploadFile(blob, `${title.replace(/[^\w .-]+/g, "").trim().slice(0, 60) || "video"} (${look}).mp4`, (share) => onProgress(0.85 + share * 0.15, "Saving the video"));
    media.set(item.ref, item);
    return item;
  },
};

const cloud = { call, upload, looks, watch: (fn: () => void) => { onChange = fn; } };
window.cloud = cloud;
window.dispatchEvent(new Event("cloud-ready"));
