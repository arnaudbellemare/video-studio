// The studio's operations for one API key: templates, renders (queued, one at a
// time), previews, usage, and signed download URLs. The HTTP API and the MCP
// server both call this.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { z } from "zod";
import { filmstrip, renderFrames, serveDir } from "../pipeline/render.ts";
import { localizeMedia, swapMedia } from "../pipeline/media.ts";
import { renderFFramesFrames, stageMedia } from "../pipeline/fframes.ts";
import { captureApp, CaptureSpec } from "./capture.ts";
import { addMedia, ensureLibrary, getMedia, LibraryError, listMedia, mediaFileById, resolveMedia, sniff } from "./library.ts";
import { fitMusicToVideo, planFit } from "../pipeline/fit.ts";
import { applyChanges, reviewInput, sceneAt, sceneMap, type Change, type Manifest, type Scene, type Suggestion } from "./scenes.ts";
import { getKey } from "./keys.ts";
import { measureLoudness } from "../pipeline/sound.ts";
import { FetchError, fetchToFile } from "../pipeline/fetch.ts";
import { PLAYBOOK } from "./playbook.ts";
import { downloadShare, latestExport, shareVideoUrl } from "./takeframe.ts";
import { issueLicence, type LicencePayload, publicKeyPem, signingKey, verifyLicence } from "./licence.ts";
import { runReelAsRender, validateReel } from "../pipeline/reel.ts";
import { InputError, runRender, validate, type Progress, type RenderOptions, type RenderResult } from "../pipeline/run.ts";
import { narrate } from "../pipeline/voice.ts";
import { estimateWords } from "../pipeline/words.ts";
import { TEMPLATES } from "../templates/registry.ts";
import { settings } from "../pipeline/env.ts";
import { AccountError, entitlement, getAccount, plansFromEnv, signup, type Plans } from "./accounts.ts";
import { applyEvent, BillingError, billingFromEnv, checkoutUrl, creditCheckoutUrl, portalUrl, verifySignature, type BillingConfig } from "./billing.ts";
import { type Db, monthStart, now } from "./db.ts";
import { activity, balance as creditBalance, CreditError, creditsFromEnv, ensureCredits, recentEvents, type CreditConfig } from "./credits.ts";
import { ASPECTS, providerFromEnv, type VideoProvider, DEFAULT_DURATIONS } from "../pipeline/generate.ts";
import { MAX_SCENES, SlopError, SlopJobs } from "./slop.ts";
import { chatReworder } from "./moderation.ts";
import { createPairCode, ensureGpu, GpuError, gpuOn, gpuOrCpu, gpuStatus, revoke } from "./gpu.ts";
import { setLyricsOffload } from "./lyrics.ts";
import { addToPool, connectArena, disconnectArena, importArena, confirmedLook, confirmProfile, ensureTaste, nextPair, profile, recordTap, recordVerdict, TasteError } from "./taste.ts";
import { planReel, songOverview } from "./reelplan.ts";
import { lyricsFor } from "./lyrics.ts";
import { loadStyles } from "./styles.ts";
import { plainRate, recastCredits } from "./pricing.ts";
import { planFromVideo, planRecast, recipeFile, recipeFor, sourceSheet } from "./recipes.ts";
import { acceptRights, consentToRecast, ensureRecastConsent, ensureRights, RECAST_CONSENT_TEXT, RECAST_CONSENT_VERSION, recastConsented, RIGHTS_TEXT, RIGHTS_VERSION, rightsAccepted } from "./rights.ts";
import { chat as runChat, chatAvailability, chatFromEnv, ensureChat, type ChatConfig, type ChatDeps } from "./chat.ts";
import type { ApiKey } from "./keys.ts";

export const FILES = {
  video: "video.mp4",
  quicktime: "video-quicktime.mp4",
  poster: "poster.jpg",
  captionsSrt: "captions.srt",
  captionsVtt: "captions.vtt",
} as const;
export type FileKind = keyof typeof FILES;
/** The template name a reel is queued under. */
export const REEL = "reel";

export type RenderStatus = {
  id: string;
  template: string;
  status: "queued" | "running" | "succeeded" | "failed";
  stage: string | null;
  progress: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  seconds: number | null;
  /** Signed, expiring download URLs (present once succeeded). */
  files: Partial<Record<FileKind, string>>;
  /** The render this one was edited from, if any. */
  parent?: string | null;
  /** Local studio only: the same files on this machine, to open directly. */
  paths?: Partial<Record<FileKind, string>>;
};

export type ServiceOptions = {
  dataDir: string;
  publicUrl: string;
  /**
   * The public https address video models fetch files from, when the studio's own address is private (e.g. a
   * Tailscale Funnel in front of a local studio, which the machine itself cannot reach). Default: publicUrl.
   */
  modelLinkUrl?: string;
  previewsPerHour: number;
  urlTtlSeconds: number;
  /** The render pipeline; replaceable so tests need no browser or TTS. */
  runner?: typeof runRender;
  /** Trial and paid allowances (default: environment, see accounts.ts). */
  plans?: Plans;
  /** Stripe settings (default: environment, see billing.ts). */
  billing?: BillingConfig;
  /** Stripe's HTTP client; replaceable in tests. */
  fetcher?: typeof fetch;
  /** Product name in the trial watermark. */
  brand?: string;
  /** A local install on the user's machine: enables capture_app and import_media (never on a hosted server). */
  local?: boolean;
  /** Local installs: the public key that verifies licences (pinned in the build). */
  licencePublicKey?: string | null;
  /** Local installs: the hosted studio and the user's account key there (checkout and licences). */
  upstream?: { url: string; key: string } | null;
  /** Local installs: where Takeframe (the recorder) runs, e.g. https://takeframe.example.com. */
  takeframeUrl?: string | null;
  /** Where the style files live (default: the repo's styles/). */
  stylesDir?: string;
  /** Local installs: where Takeframe exports land (default ~/Downloads). */
  downloadsDir?: string;
  /** Opens a URL in the user's browser (replaceable in tests). */
  openUrl?: (url: string) => void;
  /** The video model for slop reels (default: environment, see pipeline/generate.ts; null = off). */
  videoProvider?: VideoProvider | null;
  /** Credit packs and price per second (default: environment, see credits.ts). */
  credits?: CreditConfig;
  /** The /studio chat model (default: environment, see chat.ts). */
  chat?: ChatConfig;
};

export class StudioError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class Studio {
  db: Db;
  options: ServiceOptions;
  secret: Buffer;
  plans: Plans;
  billing: BillingConfig;
  credits: CreditConfig;
  slop: SlopJobs;
  chatConfig: ChatConfig;
  private working = false;
  private licence: { token: string; payload: LicencePayload } | null = null;
  private licenceCheckedAt = 0;
  private idle: Promise<void> = Promise.resolve();

  constructor(db: Db, options: ServiceOptions) {
    this.db = db;
    this.options = options;
    this.secret = loadSecret(options.dataDir);
    this.plans = options.plans ?? plansFromEnv();
    this.billing = options.billing ?? billingFromEnv(options.publicUrl);
    ensureLibrary(db);
    ensureCredits(db);
    ensureChat(db);
    ensureRights(db);
    ensureRecastConsent(db);
    ensureTaste(db);
    ensureGpu(db);
    setLyricsOffload((mediaId, songFile) => this.gpuLyrics(mediaId, songFile));
    this.credits = options.credits ?? creditsFromEnv();
    this.chatConfig = options.chat ?? chatFromEnv(options.publicUrl);
    const modelBase = options.modelLinkUrl ?? options.publicUrl;
    const host = new URL(modelBase).hostname;
    this.slop = new SlopJobs({
      db,
      dataDir: options.dataDir,
      credits: this.credits,
      provider: options.videoProvider === undefined ? providerFromEnv(options.fetcher) : options.videoProvider,
      signedUrl: (kind, id) => this.signedResource(kind, id),
      modelUrl: (kind, id) => this.signedResource(kind, id, modelBase),
      styles: loadStyles(options.stylesDir ?? path.join(settings().root, "styles")),
      publicLinks: modelBase.startsWith("https://") && !/^(localhost|127\.|\[?::1)/.test(host) && !host.endsWith(".localhost"),
      reword: chatReworder(this.chatConfig),
      tasteLook: (key) => (tasteOn() ? confirmedLook(db, key) : null),
    });
    if (options.local && options.licencePublicKey) {
      try {
        const { token } = JSON.parse(readFileSync(this.licenceFile(), "utf8")) as { token: string };
        const payload = verifyLicence(options.licencePublicKey, token);
        if (payload) this.licence = { token, payload };
      } catch {
        // No licence yet.
      }
    }
    // Jobs interrupted by a restart go back to the queue.
    db.prepare("UPDATE renders SET status = 'queued', stage = NULL, progress = 0, started_at = NULL WHERE status = 'running'").run();
  }

  /* ---------------- templates ---------------- */

  listTemplates() {
    return Object.values(TEMPLATES).map((spec) => ({ id: spec.id, name: spec.name, summary: spec.summary, approxSeconds: spec.approxSeconds, width: spec.width, height: spec.height, fps: spec.fps }));
  }

  getTemplate(id: string) {
    const spec = TEMPLATES[id];
    if (!spec) throw new StudioError(404, "template_not_found", `no template "${id}"`);
    return {
      id: spec.id, name: spec.name, summary: spec.summary, approxSeconds: spec.approxSeconds, width: spec.width, height: spec.height, fps: spec.fps,
      scenes: spec.scenes,
      inputSchema: z.toJSONSchema(spec.input, { io: "input", unrepresentable: "any" }),
      example: spec.example,
      // More complete inputs for other (fictional) products: examples/<template id>-<name>.json.
      moreExamples: moreExamples(id),
    };
  }

  /* ---------------- renders ---------------- */

  createRender(key: ApiKey, template: string, input: unknown, parent: string | null = null): RenderStatus {
    // A reel is a render made of chapters; it spends one unit per chapter.
    let units = 1;
    try {
      if (template === REEL) units = validateReel(input).chapters.length;
      else validate(template, input);
    } catch (error) {
      if (error instanceof InputError) throw new StudioError(400, "invalid_input", error.message, error.issues);
      throw error;
    }
    const drawn = template === REEL ? validateReel(input).chapters.map((chapter) => chapter.template) : [template];
    const needsEngine = drawn.find((id) => TEMPLATES[id]?.engine === "fframes");
    if (needsEngine && !settings().fframesBin) {
      throw new StudioError(400, "engine_unavailable", `${needsEngine} is drawn by the fframes engine (SVG and GPU shaders), which this server does not have; choose another template`);
    }
    // A recorded voiceover is aligned by the on-device recogniser, which only macOS builds have.
    if (template !== REEL && (input as { voice?: { recording?: unknown } } | null)?.voice?.recording && !settings().asrBin) {
      throw new StudioError(400, "recording_unavailable", "this server cannot align recorded voiceovers (no speech recogniser); leave voice.recording out to use a synthetic voice");
    }
    const plan = entitlement(this.db, this.plans, key, this.licensed());
    if (plan.limit !== null && plan.used + units > plan.limit) {
      const needs = `this needs ${units} render${units > 1 ? "s" : ""}`;
      if (plan.plan === "trial") throw new StudioError(402, "trial_used", `the free trial's ${plan.limit} renders are used; subscribe to keep rendering (POST /v1/billing/checkout, or the MCP tool upgrade)`, { upgrade: `${this.options.publicUrl}/v1/billing/checkout` });
      if (plan.plan === "pro") throw new StudioError(429, "render_limit_reached", `${needs}; ${Math.max(0, plan.limit - plan.used)} of this month's ${plan.limit} renders remain`);
      throw new StudioError(429, "render_limit_reached", `${needs}; ${Math.max(0, plan.limit - plan.used)} of this key's ${plan.limit} per month remain`);
    }
    const id = `rnd_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
    this.db.prepare("INSERT INTO renders (id, key_id, template, input_json, status, created_at, units, watermark) VALUES (?, ?, ?, ?, 'queued', ?, ?, ?)").run(id, key.id, template, JSON.stringify(input ?? {}), now(), units, plan.watermark ? 1 : 0);
    if (parent) this.db.prepare("UPDATE renders SET parent_id = ? WHERE id = ?").run(parent, id);
    this.kick();
    return this.getRender(key, id);
  }

  getRender(key: ApiKey, id: string): RenderStatus {
    const r = this.db.prepare("SELECT * FROM renders WHERE id = ? AND key_id = ?").get(id, key.id) as Record<string, unknown> | undefined;
    if (!r) throw new StudioError(404, "render_not_found", `no render "${id}" for this key`);
    return this.status(r);
  }

  listRenders(key: ApiKey, limit = 20): RenderStatus[] {
    return (this.db.prepare("SELECT * FROM renders WHERE key_id = ? ORDER BY created_at DESC LIMIT ?").all(key.id, Math.min(100, Math.max(1, limit))) as Record<string, unknown>[]).map((r) => this.status(r));
  }

  private status(r: Record<string, unknown>): RenderStatus {
    const result = r.result_json ? (JSON.parse(String(r.result_json)) as RenderResult) : null;
    const files: Partial<Record<FileKind, string>> = {};
    const paths: Partial<Record<FileKind, string>> = {};
    if (r.status === "succeeded" && result) {
      for (const kind of Object.keys(FILES) as FileKind[]) {
        const file = this.filePath(String(r.id), kind);
        if (!existsSync(file)) continue;
        files[kind] = this.signedUrl(String(r.id), kind);
        paths[kind] = file;
      }
    }
    return {
      id: String(r.id), template: String(r.template), status: r.status as RenderStatus["status"],
      parent: r.parent_id == null ? null : String(r.parent_id),
      stage: r.stage == null ? null : String(r.stage), progress: Number(r.progress),
      error: r.error == null ? null : String(r.error),
      createdAt: String(r.created_at), startedAt: r.started_at == null ? null : String(r.started_at), finishedAt: r.finished_at == null ? null : String(r.finished_at),
      seconds: result ? result.seconds : null, files,
      ...(this.options.local ? { paths } : {}),
    };
  }

  renderDir(id: string) {
    return path.join(this.options.dataDir, "renders", id);
  }

  filePath(id: string, kind: FileKind) {
    return path.join(this.renderDir(id), FILES[kind]);
  }

  /** Starts any queued jobs (after a restart). */
  resume() {
    this.kick();
    this.slop.resume();
  }

  /** Resolves once the queue has drained (for tests and graceful shutdown). */
  whenIdle(): Promise<void> {
    return Promise.all([this.idle, this.slop.whenIdle()]).then(() => undefined);
  }

  private kick() {
    if (this.working) return;
    this.working = true;
    this.idle = this.drain().finally(() => { this.working = false; });
  }

  private async drain(): Promise<void> {
    for (;;) {
      const job = this.db.prepare("SELECT * FROM renders WHERE status = 'queued' ORDER BY created_at LIMIT 1").get() as Record<string, unknown> | undefined;
      if (!job) return;
      const id = String(job.id);
      this.db.prepare("UPDATE renders SET status = 'running', started_at = ?, stage = 'validate', progress = 0 WHERE id = ?").run(now(), id);
      let lastWrite = 0;
      try {
        const runner = this.options.runner ?? ((template: string, input: unknown, dir: string, progress?: (p: Progress) => void, options?: RenderOptions) => (template === REEL ? runReelAsRender(input, dir, progress, options) : runRender(template, input, dir, progress, options)));
        const watermark = Number(job.watermark) ? `Made with ${this.options.brand ?? "Video Studio"} · free trial` : null;
        const keyId = String(job.key_id);
        const resolve = (ref: string) => resolveMedia(this.db, this.options.dataDir, keyId, ref);
        const result = await runner(String(job.template), JSON.parse(String(job.input_json)), this.renderDir(id), ({ stage, progress }) => {
          const t = Date.now();
          if (t - lastWrite < 500 && progress < 1) return;
          lastWrite = t;
          this.db.prepare("UPDATE renders SET stage = ?, progress = ? WHERE id = ?").run(stage, progress, id);
        }, { watermark, resolveMedia: resolve });
        await rm(path.join(this.renderDir(id), "work"), { recursive: true, force: true });
        this.db.prepare("UPDATE renders SET status = 'succeeded', stage = 'done', progress = 1, result_json = ?, finished_at = ? WHERE id = ?").run(JSON.stringify(result), now(), id);
        this.db.prepare("INSERT INTO usage_events (key_id, render_id, kind, template, seconds, frames, created_at) VALUES (?, ?, 'render', ?, ?, ?, ?)")
          .run(String(job.key_id), id, String(job.template), result.seconds, result.durationInFrames, now());
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.db.prepare("UPDATE renders SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(message.slice(0, 2000), now(), id);
      }
    }
  }

  /* ---------------- scripts ---------------- */

  /** The narration a template will speak for this input, scene by scene: what to read for a recorded voiceover. */
  script(template: string, input: unknown): { template: string; scenes: { id: string; sentences: string[] }[]; text: string; words: number } {
    let parsed: ReturnType<typeof validate>;
    try {
      parsed = validate(template, input);
    } catch (error) {
      if (error instanceof InputError) throw new StudioError(400, "invalid_input", error.message, error.issues);
      throw error;
    }
    const plan = parsed.spec.plan(parsed.input);
    if (!plan.voice) throw new StudioError(400, "no_narration", `${template} has no narration; there is nothing to record`);
    const scenes = plan.voice.scenes.map((scene) => ({ id: scene.id, sentences: scene.sentences }));
    const text = scenes.map((scene) => scene.sentences.join(" ")).join("\n\n");
    return { template, scenes, text, words: text.split(/\s+/).filter(Boolean).length };
  }

  /* ---------------- previews ---------------- */

  /** One frame of a template with this input, voiced (for timing) but not fully rendered. */
  /** One still, or (with several times) a filmstrip of them side by side. Counts as one preview. */
  async preview(key: ApiKey, template: string, input: unknown, atSeconds?: number | number[]): Promise<{ jpeg: Buffer; frame: number; seconds: number; durationSeconds: number }> {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const recent = Number((this.db.prepare("SELECT COUNT(*) AS n FROM usage_events WHERE key_id = ? AND kind = 'preview' AND created_at >= ?").get(key.id, since) as { n: number }).n);
    if (recent >= this.options.previewsPerHour) throw new StudioError(429, "preview_limit_reached", `at most ${this.options.previewsPerHour} previews per hour`);
    let parsed: ReturnType<typeof validate>;
    try {
      parsed = validate(template, input);
    } catch (error) {
      if (error instanceof InputError) throw new StudioError(400, "invalid_input", error.message, error.issues);
      throw error;
    }
    const plan = parsed.spec.plan(parsed.input);
    const work = await mkdtemp(path.join(os.tmpdir(), "studio-preview-"));
    let served: Awaited<ReturnType<typeof serveDir>> | null = null;
    try {
      // Previews skip music: a beat-driven film is shown on its planned grid.
      const beat = plan.music ? { bpm: plan.music.source === "upload" ? 120 : plan.music.bpm, trackPath: null, offset: 0 } : undefined;
      const media = await localizeMedia(parsed.input, work, undefined, (ref) => resolveMedia(this.db, this.options.dataDir, key.id, ref));
      const planProps = typeof plan.props === "function" ? plan.props(beat) : plan.props;
      const fframes = parsed.spec.engine === "fframes";
      if (fframes && !settings().fframesBin) throw new StudioError(400, "engine_unavailable", `${template} is drawn by the fframes engine, which this server does not have`);
      const mediaDir = path.join(work, "fframes-media");
      let props: Record<string, unknown>;
      if (fframes) {
        props = { ...(await stageMedia(planProps, media, mediaDir)), watermark: null };
      } else {
        served = await serveDir(work);
        props = { film: parsed.spec.film, ...swapMedia(planProps, media, served.url), motionBlur: 1, audio: { voiceover: null, music: null, soundtrack: null } };
      }
      let durationInFrames: number | null = null;
      if (plan.voice) {
        const narration = await narrate(plan.voice.scenes, plan.voice.options, work);
        props.timeline = narration.timeline;
        props.words = estimateWords(plan.voice.scenes, narration.timeline);
        durationInFrames = narration.timeline.durationInFrames;
      }
      const fps = parsed.spec.fps;
      const times = atSeconds === undefined ? null : Array.isArray(atSeconds) ? atSeconds : [atSeconds];
      const frames = times ? times.map((s) => Math.round(s * fps)) : [plan.posterFrame((props.timeline as never) ?? null, durationInFrames ?? parsed.spec.approxSeconds * fps)];
      const frame = frames[Math.floor(frames.length / 2)];
      const stills = frames.map((_, i) => path.join(work, `still-${i}.jpg`));
      if (fframes) await renderFFramesFrames(props, mediaDir, frames, stills);
      else await renderFrames(parsed.spec.compositionId, props, frames, stills);
      const out = stills.length > 1 ? path.join(work, "preview.jpg") : stills[0];
      if (stills.length > 1) await filmstrip(stills, out);
      this.db.prepare("INSERT INTO usage_events (key_id, kind, template, created_at) VALUES (?, 'preview', ?, ?)").run(key.id, template, now());
      return { jpeg: await readFile(out), frame, seconds: frame / fps, durationSeconds: (durationInFrames ?? parsed.spec.approxSeconds * fps) / fps };
    } catch (error) {
      if (error instanceof InputError) throw new StudioError(400, "invalid_input", error.message, error.issues);
      throw error;
    } finally {
      await served?.close();
      await rm(work, { recursive: true, force: true });
    }
  }

  /* ---------------- usage ---------------- */

  usage(key: ApiKey) {
    const from = monthStart();
    const month = this.db.prepare("SELECT kind, COUNT(*) AS n, COALESCE(SUM(seconds), 0) AS s FROM usage_events WHERE key_id = ? AND created_at >= ? GROUP BY kind").all(key.id, from) as { kind: string; n: number; s: number }[];
    const of = (kind: string) => month.find((m) => m.kind === kind);
    return {
      period: { from, to: now() },
      renders: Number(of("render")?.n ?? 0),
      renderedSeconds: Number(of("render")?.s ?? 0),
      previews: Number(of("preview")?.n ?? 0),
      monthlyRenderLimit: key.monthlyRenderLimit,
    };
  }

  /* ---------------- licences (hosted: issue; local: hold and renew) ---------------- */

  private licenceFile() {
    return path.join(this.options.dataDir, "licence.json");
  }

  private licensed(): boolean {
    return Boolean(this.options.local && this.licence && Date.parse(this.licence.payload.expiresAt) > Date.now());
  }

  /** Hosted: a signed licence for a paid account, for its local installs. */
  issueLicence(key: ApiKey): { token: string; expiresAt: string } {
    if (this.options.local) throw new StudioError(404, "not_found", "licences are issued by the hosted studio");
    const plan = entitlement(this.db, this.plans, key);
    if (plan.plan !== "pro") throw new StudioError(402, "not_subscribed", "a licence needs an active subscription (POST /v1/billing/checkout)");
    const { token, payload } = issueLicence(signingKey(this.options.dataDir), this.accountFor(key));
    return { token, expiresAt: payload.expiresAt };
  }

  licencePublicKey(): { publicKey: string } {
    if (this.options.local) throw new StudioError(404, "not_found", "licences are issued by the hosted studio");
    return { publicKey: publicKeyPem(signingKey(this.options.dataDir)) };
  }

  /**
   * Local: fetches a fresh licence from the hosted studio when there is none or it ends within two days
   * (at most every 30 seconds unless `force`: account checks and render requests, so a purchase counts at once).
   * A lapsed subscription simply stops renewal. Network trouble is ignored.
   */
  async syncLicence(force = false): Promise<void> {
    const { local, upstream, licencePublicKey } = this.options;
    if (!local || !upstream || !licencePublicKey) return;
    if (this.licence && Date.parse(this.licence.payload.expiresAt) - Date.now() > 2 * 86_400_000) return;
    if (!force && Date.now() - this.licenceCheckedAt < 30_000) return;
    this.licenceCheckedAt = Date.now();
    try {
      const response = await (this.options.fetcher ?? fetch)(`${upstream.url}/v1/licence`, { method: "POST", headers: { authorization: `Bearer ${upstream.key}` }, signal: AbortSignal.timeout(3000) });
      if (!response.ok) return;
      const { token } = (await response.json()) as { token: string };
      const payload = verifyLicence(licencePublicKey, token);
      if (!payload) return;
      this.licence = { token, payload };
      writeFileSync(this.licenceFile(), JSON.stringify({ token }), { mode: 0o600 });
    } catch {
      // Offline: keep whatever licence is still valid.
    }
  }

  /* ---------------- codebase videos: playbook, media library, capture ---------------- */

  playbook(): { playbook: string } {
    return { playbook: PLAYBOOK };
  }

  listMedia(key: ApiKey) {
    return { media: listMedia(this.db, key.id) };
  }

  private requireLocal(what: string) {
    if (!this.options.local) throw new StudioError(403, "local_only", `${what} is only available in the local studio (it reads your machine); install it with npx -y video-studio init`);
  }

  /** Copies a file from this machine into the key's media library (local installs only). */
  /** Copies a file from this machine, or the video behind a Takeframe share link, into the key's library (local installs only). */
  async importMedia(key: ApiKey, source: string, name?: string) {
    this.requireLocal("import_media");
    const shared = shareVideoUrl(source);
    if (shared) {
      const dir = await mkdtemp(path.join(os.tmpdir(), "studio-share-"));
      try {
        const file = path.join(dir, "share.video");
        await downloadShare(shared, file, this.options.fetcher).catch((error: Error) => {
          throw new StudioError(422, "import_failed", error.message);
        });
        return this.addToLibrary(key, "takeframe", file, name ?? "Takeframe recording");
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
    if (!path.isAbsolute(source)) throw new StudioError(400, "invalid_path", "give an absolute file path or a Takeframe share link (<takeframe>/v/<id>)");
    return this.addToLibrary(key, "import", source, name);
  }

  /** Imports the newest Takeframe export from Downloads (saved in the last six hours). */
  importRecording(key: ApiKey, name?: string) {
    this.requireLocal("import_recording");
    const file = latestExport(this.options.downloadsDir);
    if (!file) throw new StudioError(404, "no_recording", "no Takeframe export (takeframe-<size>.mp4) in Downloads from the last six hours; export the recording in Takeframe first, or give its path or share link to import_media");
    return { ...this.addToLibrary(key, "takeframe", file, name ?? path.basename(file)), from: file };
  }

  /** Opens Takeframe's recorder in the user's browser. */
  openRecorder() {
    this.requireLocal("open_recorder");
    const base = this.options.takeframeUrl;
    if (!base) throw new StudioError(404, "recorder_unavailable", "Takeframe is not set up on this install (npx -y video-studio takeframe <url>); record with any screen recorder and give the file to import_media");
    const url = `${base.replace(/\/$/, "")}/en/editor`;
    (this.options.openUrl ?? openInBrowser)(url);
    return { opened: url, next: "Record the flow in Takeframe, trim it, then Export (the file lands in Downloads) or Share. Then call import_recording, or import_media with the share link." };
  }

  private addToLibrary(key: ApiKey, source: string, file: string, name?: string) {
    try {
      return addMedia(this.db, this.options.dataDir, key.id, source, file, name);
    } catch (error) {
      if (error instanceof LibraryError || (error as NodeJS.ErrnoException).code === "ENOENT") throw new StudioError(400, "invalid_media", error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  /** Records the user's running app with the given steps; screenshots and the recording go to the media library. */
  /**
   * Fits a song to a finished video: the song starts where its drop lands on the video's
   * payoff and its beats land on the cuts; it is faded, ducked under the video's own sound
   * and mastered. `video` is a render id or a media:<id> video; `music` a media:<id> audio
   * file or an https URL. The result is a new video in the media library.
   */
  async fitMusic(key: ApiKey, request: unknown) {
    const parsed = z.object({
      video: z.string().min(1),
      music: z.string().min(1),
      payoffAt: z.number().min(0).nullable().optional(),
      duck: z.boolean().optional(),
      name: z.string().max(120).optional(),
    }).safeParse(request ?? {});
    if (!parsed.success) throw new StudioError(400, "invalid_input", "body must be { video: render id | media:<id>, music: media:<id> | https URL, payoffAt?, duck?, name? }", parsed.error.issues);
    const source = this.videoSource(key, parsed.data.video);
    const dir = await mkdtemp(path.join(os.tmpdir(), "studio-fit-"));
    try {
      const song = await this.musicSource(key, parsed.data.music, dir);
      const output = path.join(dir, "fitted.mp4");
      const fit = await fitMusicToVideo(source.file, song.file, output, { payoffAt: parsed.data.payoffAt, extraHits: source.sceneStarts, duck: parsed.data.duck });
      const item = this.addToLibrary(key, "fit", output, parsed.data.name ?? "Video with music");
      return { media: item, fit };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** A render's or library video's file, and the scene starts we know for it. */
  private videoSource(key: ApiKey, video: string): { file: string; name: string; sceneStarts: number[]; renderId: string | null } {
    if (/^rnd_[0-9a-f]+$/.test(video)) {
      const render = this.getRender(key, video);
      if (render.status !== "succeeded") throw new StudioError(409, "render_not_ready", `render ${video} is ${render.status}`);
      let sceneStarts: number[] = [];
      try {
        const manifest = JSON.parse(readFileSync(path.join(this.renderDir(video), "manifest.json"), "utf8")) as { inputProps?: { timeline?: { fps: number; sceneStarts: number[] } } };
        const timeline = manifest.inputProps?.timeline;
        if (timeline) sceneStarts = timeline.sceneStarts.slice(1).map((frame) => frame / timeline.fps);
      } catch {
        // No manifest: the picture's cuts are enough.
      }
      return { file: this.filePath(video, "video"), name: `${render.template}.mp4`, sceneStarts, renderId: video };
    }
    const item = /^media:(med_[0-9a-f]{16})$/.exec(video) ? getMedia(this.db, key.id, video.slice(6)) : null;
    const file = item?.kind === "video" ? resolveMedia(this.db, this.options.dataDir, key.id, video) : null;
    if (!item || !file) throw new StudioError(400, "invalid_video", "video must be a finished render id (rnd_...) or a media:<id> video in your library");
    return { file, name: item.name, sceneStarts: [], renderId: null };
  }

  /** A library audio file for `music` (media:<id>), or an https track fetched into `dir`. */
  private async musicSource(key: ApiKey, music: string, dir: string): Promise<{ file: string; name: string; mediaId: string | null }> {
    if (/^https:\/\//.test(music)) {
      const file = path.join(dir, "music");
      await fetchToFile(music, file).catch((error: Error) => {
        throw new StudioError(400, "invalid_music", error instanceof FetchError ? error.message : `could not fetch the music: ${error.message}`);
      });
      return { file, name: decodeURIComponent(new URL(music).pathname.split("/").pop() || "music"), mediaId: null };
    }
    const item = /^media:(med_[0-9a-f]{16})$/.exec(music) ? getMedia(this.db, key.id, music.slice(6)) : null;
    const file = item?.kind === "audio" ? resolveMedia(this.db, this.options.dataDir, key.id, music) : null;
    if (!item || !file) throw new StudioError(400, "invalid_music", "music must be a media:<id> audio file in your library (import_media an MP3) or an https URL");
    return { file, name: item.name, mediaId: item.id };
  }

  /**
   * Opens a render or library video in Takeframe for editing (format, background, zooms,
   * more audio). A song, when given, is fitted (placed so its drop lands on the payoff and
   * its beats on the cuts) and arrives as an editable audio track, not mixed in; captions
   * come along for renders that have them. Local installs only (it opens your browser).
   */
  /**
   * Opens a render, a library video or a slop reel in Takeframe. A local install opens the
   * browser; a hosted studio (with STUDIO_TAKEFRAME_URL) only returns the link, since it
   * reads nothing but the key's own files and opens nothing on the server.
   */
  async openInTakeframe(key: ApiKey, request: unknown) {
    const base = this.options.takeframeUrl;
    if (!base) throw new StudioError(404, "recorder_unavailable", this.options.local ? "Takeframe is not set up on this install (npx -y video-studio takeframe <url>)" : "Takeframe is not set up on this server");
    const parsed = z.object({
      video: z.string().min(1),
      music: z.string().min(1).optional(),
      payoffAt: z.number().min(0).nullable().optional(),
      aspectRatio: z.enum(["auto", "16:9", "9:16", "1:1", "4:3", "3:4"]).optional(),
      /** false: return the link without opening a browser (the scene board opens its own tab). */
      open: z.boolean().optional(),
    }).safeParse(request ?? {});
    if (!parsed.success) throw new StudioError(400, "invalid_input", "body must be { video, music?, payoffAt?, aspectRatio? }", parsed.error.issues);
    const open = Boolean(this.options.local) && parsed.data.open !== false;
    if (/^slp_[0-9a-f]{20}$/.test(parsed.data.video)) {
      if (parsed.data.music) throw new StudioError(400, "invalid_input", "a slop reel brings its own song; leave music out");
      const reel = await asStudioErrorAsync(() => this.slop.handoff(key, parsed.data.video));
      // The song arrives as its own track from the downbeat the cut started on, with the reel's fade-out.
      const music = reel.song ? {
        url: this.signedResource("media", reel.song.mediaId), name: reel.song.name,
        startTime: 0, trimStart: reel.song.trimStart, duration: reel.seconds,
        volume: 1, fadeIn: 0, fadeOut: Math.min(1.5, reel.seconds / 4), keepOriginalAudio: false,
      } : undefined;
      // A reel is already framed and cut on the beat: it opens without Takeframe's default zooms.
      const handoff = { format: "video-studio-handoff", version: 1, video: reel.video, aspectRatio: parsed.data.aspectRatio ?? reel.aspect, ...(music ? { music } : {}), zoom: "none" };
      return { ...this.publishHandoff(base, handoff, open), fit: null, captions: 0 };
    }
    const source = this.videoSource(key, parsed.data.video);
    const dir = await mkdtemp(path.join(os.tmpdir(), "studio-handoff-"));
    try {
      let music: Record<string, unknown> | undefined;
      let fit: Awaited<ReturnType<typeof planFit>> | null = null;
      if (parsed.data.music) {
        let song = await this.musicSource(key, parsed.data.music, dir);
        // An https track is kept in the library so Takeframe can fetch it by a signed link.
        if (!song.mediaId) {
          const item = this.addToLibrary(key, "import", song.file, song.name);
          song = { ...song, mediaId: item.id };
        }
        fit = await planFit(source.file, song.file, { payoffAt: parsed.data.payoffAt, extraHits: source.sceneStarts });
        const voiced = (await measureLoudness(source.file)) !== null;
        music = {
          url: this.signedResource("media", song.mediaId!), name: song.name,
          startTime: 0, trimStart: fit.trimStart, duration: fit.duration,
          volume: voiced ? 0.35 : 1, fadeIn: fit.fadeIn, fadeOut: fit.fadeOut, keepOriginalAudio: voiced,
        };
      }
      const captions = source.renderId ? parseSrt(this.filePath(source.renderId, "captionsSrt")) : [];
      const handoff = {
        format: "video-studio-handoff", version: 1,
        video: { url: source.renderId ? this.signedUrl(source.renderId, "video") : this.signedResource("media", parsed.data.video.slice(6)), name: source.name },
        ...(parsed.data.aspectRatio ? { aspectRatio: parsed.data.aspectRatio } : {}),
        ...(music ? { music } : {}),
        ...(captions.length ? { captions } : {}),
      };
      return { ...this.publishHandoff(base, handoff, open), fit, captions: captions.length };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /* ---------------- scenes: the map, the review, edits ---------------- */

  private manifestOf(key: ApiKey, renderId: string): { manifest: Manifest; video: string } {
    const render = this.getRender(key, renderId);
    if (render.status !== "succeeded") throw new StudioError(409, "render_not_ready", `render ${renderId} is ${render.status}`);
    if (render.template === REEL) throw new StudioError(400, "not_supported", "a reel's chapters are edited through their own templates");
    let manifest: Manifest;
    try {
      manifest = JSON.parse(readFileSync(path.join(this.renderDir(renderId), "manifest.json"), "utf8")) as Manifest;
    } catch {
      throw new StudioError(404, "manifest_missing", `render ${renderId} has no manifest`);
    }
    return { manifest, video: this.filePath(renderId, "video") };
  }

  /** One still per scene, from the middle of the scene (cached next to the render). */
  private async sceneThumbnails(renderId: string, video: string, scenes: Scene[]): Promise<string[]> {
    const dir = path.join(this.renderDir(renderId), "scenes");
    mkdirSync(dir, { recursive: true });
    const { ffmpeg } = settings();
    // A filmstrip per scene (early, middle, late), so a change anywhere in the scene shows.
    return Promise.all(scenes.map(async (scene) => {
      const file = path.join(dir, `strip-${scene.index}.jpg`);
      if (!existsSync(file)) {
        const span = scene.end - scene.start;
        const stills = [0.2, 0.5, 0.8].map((k, i) => ({ at: Math.max(0, scene.start + span * k), file: path.join(dir, `strip-${scene.index}-${i}.jpg`) }));
        for (const still of stills) {
          await new Promise<void>((resolve, reject) => {
            const child = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-ss", still.at.toFixed(2), "-i", video, "-frames:v", "1", "-q:v", "4", still.file], { stdio: "ignore" });
            child.on("error", reject);
            child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`still for scene ${scene.id} failed`))));
          });
        }
        await filmstrip(stills.map((s) => s.file), file, 240);
        for (const still of stills) await rm(still.file, { force: true });
      }
      return file;
    }));
  }

  /**
   * The scene map of a finished render: each scene's time, what it shows, its narration,
   * the input paths it is built from (change these to change it), its pictures, and a
   * thumbnail. `thumbnails` also returns the files (for tools that show images).
   */
  async scenes(key: ApiKey, renderId: string): Promise<{ render: string; template: string; seconds: number; music: unknown; scenes: (Scene & { thumbnail: string })[]; files: string[] }> {
    const { manifest, video } = this.manifestOf(key, renderId);
    const spec = TEMPLATES[manifest.template];
    if (!spec) throw new StudioError(404, "template_not_found", `unknown template "${manifest.template}"`);
    const scenes = sceneMap(spec, manifest);
    const files = await this.sceneThumbnails(renderId, video, scenes);
    const input = manifest.input as { music?: unknown } | null;
    return {
      render: renderId, template: manifest.template, seconds: manifest.seconds, music: input?.music ?? null,
      scenes: scenes.map((s) => ({ ...s, thumbnail: this.signedResource("scene", `${renderId}.${s.index}`) })),
      files,
    };
  }

  /** What should change in a render: example pictures and names, loudness, visible glitches, music. */
  async review(key: ApiKey, renderId: string): Promise<{ render: string; suggestions: Suggestion[] }> {
    const { manifest, video } = this.manifestOf(key, renderId);
    const spec = TEMPLATES[manifest.template];
    const scenes = sceneMap(spec, manifest);
    const suggestions = reviewInput(spec, manifest, scenes);
    const level = await measureLoudness(video);
    if (level && (Math.abs(level.I + 14) > 0.5 || level.TP > -1)) suggestions.push({ kind: "loudness", severity: "fix", message: `The sound is at ${level.I.toFixed(1)} LUFS, ${level.TP.toFixed(1)} dBTP (target -14 LUFS, under -1 dBTP). Re-render to re-master.` });
    try {
      const out = await runStdout(settings().python, [path.join(settings().root, "scripts/pop-scan.py"), video]);
      for (const m of out.matchAll(/frame\s+\d+\s+([\d.]+)s\s+change\s+([\d.]+)/g)) {
        const at = Number(m[1]);
        suggestions.push({ kind: "glitch", severity: "check", scene: sceneAt(scenes, at), message: `A sudden jump in the picture at ${at.toFixed(2)} s (change ${m[2]}): check it is an intended cut, not a flash.` });
      }
    } catch {
      // No Python environment: the glitch scan is skipped.
    }
    return { render: renderId, suggestions };
  }

  /**
   * Edits a render: `changes` set input paths (a picture, a line, a colour, the music).
   * With `previewScene` it returns a still of that scene with the changes and renders
   * nothing; otherwise it renders a new version that points at this one.
   */
  async updateRender(key: ApiKey, renderId: string, request: unknown): Promise<RenderStatus | { jpeg: Buffer; frame: number; seconds: number; durationSeconds: number }> {
    const parsed = z.object({
      changes: z.array(z.object({ path: z.string().min(1).max(200), value: z.unknown() })).min(1).max(100),
      previewScene: z.string().optional(),
    }).safeParse(request ?? {});
    if (!parsed.success) throw new StudioError(400, "invalid_input", "body must be { changes: [{ path, value }], previewScene? }", parsed.error.issues);
    const { manifest } = this.manifestOf(key, renderId);
    let input: unknown;
    try {
      input = applyChanges(manifest.input, parsed.data.changes as Change[]);
    } catch (error) {
      throw new StudioError(400, "invalid_path", error instanceof Error ? error.message : String(error));
    }
    try {
      validate(manifest.template, input);
    } catch (error) {
      if (error instanceof InputError) throw new StudioError(400, "invalid_input", `the changes do not fit the template: ${error.message}`, error.issues);
      throw error;
    }
    if (parsed.data.previewScene) {
      const scene = sceneMap(TEMPLATES[manifest.template], { ...manifest, input }).find((s) => s.id === parsed.data.previewScene);
      if (!scene) throw new StudioError(400, "invalid_scene", `no scene "${parsed.data.previewScene}" in ${manifest.template}`);
      const span = scene.end - scene.start;
      return this.preview(key, manifest.template, input, [0.2, 0.5, 0.8].map((k) => scene.start + span * k));
    }
    return this.createRender(key, manifest.template, input, renderId);
  }

  /** A signed link to the scene board of a render (local page; the link is the capability). */
  boardLink(key: ApiKey, renderId: string): { url: string } {
    this.getRender(key, renderId);
    const exp = Math.floor(Date.now() / 1000) + this.options.urlTtlSeconds;
    return { url: `${this.options.publicUrl}/board/${renderId}?exp=${exp}&sig=${this.sign(`board/${renderId}/${exp}`)}` };
  }

  /** The board link, opened in the browser on a local install. */
  openBoard(key: ApiKey, renderId: string): { url: string; opened: boolean } {
    const { url } = this.boardLink(key, renderId);
    if (this.options.local) (this.options.openUrl ?? openInBrowser)(url);
    return { url, opened: Boolean(this.options.local) };
  }

  /** The key behind a board link, or null when the link is wrong or expired. */
  boardKey(renderId: string, exp: string, sig: string): ApiKey | null {
    if (!/^rnd_[0-9a-f]+$/.test(renderId) || !/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return null;
    const want = Buffer.from(this.sign(`board/${renderId}/${exp}`));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    const row = this.db.prepare("SELECT key_id FROM renders WHERE id = ?").get(renderId) as { key_id: string } | undefined;
    const key = row ? getKey(this.db, row.key_id) : null;
    return key && !key.revokedAt ? key : null;
  }

  /** Stores a handoff, signs its link, and opens Takeframe's editor on it when `open`. */
  private publishHandoff(base: string, handoff: Record<string, unknown>, open: boolean): { opened: string; handoff: string } {
    const id = `hof_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
    mkdirSync(path.join(this.options.dataDir, "handoffs"), { recursive: true });
    writeFileSync(path.join(this.options.dataDir, "handoffs", `${id}.json`), JSON.stringify(handoff));
    const link = this.signedResource("handoff", id);
    const url = `${base.replace(/\/$/, "")}/en/editor?handoff=${encodeURIComponent(link)}`;
    if (open) (this.options.openUrl ?? openInBrowser)(url);
    return { opened: url, handoff: link };
  }

  /** A signed, expiring link to a library file or a handoff (the link is the capability). */
  signedResource(kind: "media" | "handoff" | "scene" | "slop" | "recipe", id: string, base = this.options.publicUrl): string {
    const exp = Math.floor(Date.now() / 1000) + this.options.urlTtlSeconds;
    return `${base}/v1/signed/${kind}/${id}?exp=${exp}&sig=${this.sign(`signed/${kind}/${id}/${exp}`)}`;
  }

  /** The file behind a signed link, or null when the link is wrong or expired. */
  signedFile(kind: string, id: string, exp: string, sig: string): { file: string; type: string; name: string } | null {
    if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return null;
    const want = Buffer.from(this.sign(`signed/${kind}/${id}/${exp}`));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    if (kind === "media") {
      const item = mediaFileById(this.db, this.options.dataDir, id);
      if (!item) return null;
      const ext = path.extname(item.file).slice(1);
      const type = { mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", flac: "audio/flac", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml" }[ext] ?? "application/octet-stream";
      return { file: item.file, type, name: item.name };
    }
    if (kind === "scene") {
      const m = /^(rnd_[0-9a-f]+)\.(\d+)$/.exec(id);
      const file = m ? path.join(this.renderDir(m[1]), "scenes", `strip-${m[2]}.jpg`) : "";
      return m && existsSync(file) ? { file, type: "image/jpeg", name: `${id}.jpg` } : null;
    }
    if (kind === "slop") return this.slop.file(id);
    if (kind === "recipe") return recipeFile(this.options.dataDir, id);
    if (kind === "handoff" && /^hof_[0-9a-f]{20}$/.test(id)) {
      const file = path.join(this.options.dataDir, "handoffs", `${id}.json`);
      return existsSync(file) ? { file, type: "application/json", name: `${id}.json` } : null;
    }
    return null;
  }

  async capture(key: ApiKey, spec: unknown) {
    this.requireLocal("capture_app");
    const parsed = CaptureSpec.safeParse(spec ?? {});
    if (!parsed.success) throw new StudioError(400, "invalid_input", "capture spec does not match", parsed.error.issues);
    let result: Awaited<ReturnType<typeof captureApp>>;
    try {
      result = await captureApp(parsed.data);
    } catch (error) {
      throw new StudioError(422, "capture_failed", error instanceof Error ? error.message.split("\n")[0] : String(error));
    }
    try {
      return { media: result.files.map((f) => ({ ...addMedia(this.db, this.options.dataDir, key.id, "capture", f.file, f.name), capture: f.kind })) };
    } finally {
      await rm(result.dir, { recursive: true, force: true });
    }
  }

  /* ---------------- accounts and billing ---------------- */

  /** A self-serve account with a trial key (the secret is returned once). */
  signup(email: string, ip: string) {
    try {
      const { account, secret } = signup(this.db, this.plans, email, ip);
      return { apiKey: secret, account: { id: account.id, email: account.email }, trial: { renders: this.plans.trialRenders, watermarked: true } };
    } catch (error) {
      if (error instanceof AccountError) throw new StudioError(error.status, error.code, error.message);
      throw error;
    }
  }

  /** The plan behind a key: trial or paid, renders used and left, and whether renders are watermarked. */
  account(key: ApiKey) {
    const plan = entitlement(this.db, this.plans, key, this.licensed());
    const account = key.accountId ? getAccount(this.db, key.accountId) : null;
    return {
      plan: plan.plan,
      email: account?.email ?? null,
      subscriptionStatus: account?.subscriptionStatus ?? null,
      ...(this.options.local ? { licence: this.licensed() ? { email: this.licence!.payload.email, expiresAt: this.licence!.payload.expiresAt } : null } : {}),
      renders: { used: plan.used, limit: plan.limit, remaining: plan.limit === null ? null : Math.max(0, plan.limit - plan.used), period: plan.period },
      watermarked: plan.watermark,
    };
  }

  private accountFor(key: ApiKey) {
    const account = key.accountId ? getAccount(this.db, key.accountId) : null;
    if (!account) throw new StudioError(400, "no_account", "this key is an operator key; billing needs a self-serve account (POST /v1/signup)");
    return account;
  }

  async checkout(key: ApiKey): Promise<{ url: string }> {
    if (this.options.local) {
      // A local install pays through the hosted studio; the licence then arrives on the next account or render call.
      const upstream = this.options.upstream;
      if (!upstream) throw new StudioError(400, "no_account", "create your Video Studio account first: run `npx -y video-studio setup you@company.com` in a terminal, then ask again");
      const response = await (this.options.fetcher ?? fetch)(`${upstream.url}/v1/billing/checkout`, { method: "POST", headers: { authorization: `Bearer ${upstream.key}` } });
      const body = (await response.json().catch(() => null)) as { url?: string; error?: { message?: string } } | null;
      if (!response.ok || !body?.url) throw new StudioError(502, "upstream_failed", body?.error?.message ?? `the hosted studio answered ${response.status}`);
      return { url: body.url };
    }
    try {
      return { url: await checkoutUrl(this.billing, this.accountFor(key), this.options.fetcher) };
    } catch (error) {
      if (error instanceof BillingError) throw new StudioError(error.status, error.code, error.message);
      throw error;
    }
  }

  async portal(key: ApiKey): Promise<{ url: string }> {
    try {
      return { url: await portalUrl(this.billing, this.accountFor(key), this.options.fetcher) };
    } catch (error) {
      if (error instanceof BillingError) throw new StudioError(error.status, error.code, error.message);
      throw error;
    }
  }

  /** A Stripe webhook delivery: verified against the endpoint secret, then applied once. */
  webhook(rawBody: Buffer, signature: string | undefined): { received: true; outcome: string } {
    if (!this.billing.webhookSecret) throw new StudioError(503, "billing_unavailable", "billing is not configured on this server");
    if (!verifySignature(rawBody, signature, this.billing.webhookSecret)) throw new StudioError(400, "bad_signature", "webhook signature did not verify");
    let event: { id: string; type: string; data: { object: Record<string, unknown> } };
    try {
      event = JSON.parse(rawBody.toString("utf8"));
    } catch {
      throw new StudioError(400, "invalid_json", "webhook body is not JSON");
    }
    return { received: true, outcome: applyEvent(this.db, event) };
  }

  /* ---------------- studio page: credit, slop reels, chat ---------------- */

  private walletBalance(key: ApiKey): number | null {
    return key.accountId ? creditBalance(this.db, key.accountId) : null;
  }

  private chatDeps(): ChatDeps {
    return { db: this.db, dataDir: this.options.dataDir, config: this.chatConfig, slop: this.slop, balance: (k) => this.walletBalance(k), signedUrl: (kind, id) => this.signedResource(kind, id) };
  }

  /** The rights statement and whether this key has accepted its current version. */
  rights(key: ApiKey) {
    return { version: RIGHTS_VERSION, text: RIGHTS_TEXT, accepted: rightsAccepted(this.db, key) };
  }

  acceptRights(key: ApiKey, version: unknown, ip: string) {
    if (version !== RIGHTS_VERSION) throw new StudioError(409, "rights_changed", "the rights statement changed; read the current one and accept it", { version: RIGHTS_VERSION });
    acceptRights(this.db, key, RIGHTS_VERSION, ip);
    return this.rights(key);
  }

  /**
   * The person's consent to recast one of their videos (the studio page's separate tick box). Recorded per
   * video with the statement's version and hash; plan_recast and the quote refuse a video without it.
   */
  consentToRecast(key: ApiKey, body: unknown, ip: string) {
    this.requireRights(key);
    const parsed = z.object({ video: z.string().regex(/^media:med_[0-9a-f]{16}$/), version: z.string() }).strict().safeParse(body);
    if (!parsed.success) throw new StudioError(400, "invalid_request", "body must be { video: media:…, version }");
    if (parsed.data.version !== RECAST_CONSENT_VERSION) throw new StudioError(409, "consent_changed", "the recast consent changed; read the current one and tick it again", { version: RECAST_CONSENT_VERSION, text: RECAST_CONSENT_TEXT });
    const mediaId = parsed.data.video.slice(6);
    if (getMedia(this.db, key.id, mediaId)?.kind !== "video") throw new StudioError(400, "invalid_request", `${parsed.data.video} is not one of your videos`);
    consentToRecast(this.db, key, mediaId, ip);
    return { video: parsed.data.video, version: RECAST_CONSENT_VERSION, consented: recastConsented(this.db, key, mediaId) };
  }

  /** The looks a reel can be made in, in picker order. */
  styles() {
    return (this.slop.deps.styles ?? []).map(({ id, name, tagline, pace }) => ({ id, name, tagline, pace }));
  }

  /** One of the user's videos with new people (same motion, camera, timing and sound): a plan ready to quote. Free. */
  planRecast(key: ApiKey, body: unknown) {
    return asStudioErrorAsync(() => planRecast({ slop: this.slop, dataDir: this.options.dataDir, signedUrl: (kind, id) => this.signedResource(kind, id) }, key, body));
  }

  /** Uploads and generation wait until the key has accepted the current rights statement. */
  private requireRights(key: ApiKey) {
    if (!rightsAccepted(this.db, key)) throw new StudioError(428, "rights_required", "accept the rights statement before adding pictures or songs, or making a video", { version: RIGHTS_VERSION });
  }

  /** Everything the /studio page shows, in one call. */
  studio(key: ApiKey) {
    const account = key.accountId ? getAccount(this.db, key.accountId) : null;
    const provider = this.slop.deps.provider;
    const talk = chatAvailability(this.chatDeps(), key);
    return {
      account: { email: account?.email ?? null, plan: this.account(key).plan },
      credits: {
        balance: this.walletBalance(key) ?? 0,
        // Credits per second of a plain scene (singing and cast scenes cost more); the quote is exact.
        perSecond: plainRate(this.slop.deps.provider, this.credits),
        multiplier: this.credits.multiplier,
        centsPerCredit: this.credits.centsPerCredit,
        packs: this.credits.packs,
        activity: activity(this.db, account?.id ?? ""),
        events: account ? recentEvents(this.db, account.id) : [],
        canBuy: Boolean(account && this.billing.secretKey && !this.options.local),
      },
      generation: {
        available: Boolean(provider),
        reason: provider ? null : "Video generation is not configured on this server yet.",
        provider: provider?.name ?? null,
        model: provider?.model ?? null,
        durations: provider?.durations ?? DEFAULT_DURATIONS,
        maxScenes: MAX_SCENES,
        aspects: ASPECTS,
      },
      chat: { available: talk.available, reason: talk.reason, model: this.chatConfig.model },
      takeframe: { available: Boolean(this.options.takeframeUrl) },
      styles: this.styles(),
      recast: {
        available: Boolean(provider?.recast) && !(provider?.recastNeedsLinks && !this.slop.deps.publicLinks),
        reason: !provider?.recast ? "Recasting needs a video model on this server." : provider.recastNeedsLinks && !this.slop.deps.publicLinks ? "Recasting here needs the studio on a public https address, or a fal key." : null,
        // Whether the recast model sees the photos (or works from a description) and can lip-fix.
        pictures: provider?.recastPictures !== false,
        lipFix: provider?.recastLipFix !== false,
        consent: { version: RECAST_CONSENT_VERSION, text: RECAST_CONSENT_TEXT },
        // Credits per second at each resolution, and what lip-fix adds per second (the quote is exact).
        perSecond: Object.fromEntries((["768P", "1080P"] as const).map((r) => [r, recastCredits({ seconds: 10, resolution: r }, provider, this.credits) / 10])),
        lipFixPerSecond: (recastCredits({ seconds: 10, resolution: "768P", lipFix: true }, provider, this.credits) - recastCredits({ seconds: 10, resolution: "768P" }, provider, this.credits)) / 10,
        seconds: { min: 5, max: 30 },
        maxPeople: 4,
      },
      rights: this.rights(key),
      jobs: this.slop.list(key, 20),
      media: listMedia(this.db, key.id, 48).map((m) => ({ id: m.id, ref: m.ref, name: m.name, kind: m.kind, source: m.source.startsWith("generated:") ? "generated" : m.source === "upload" ? "upload" : "other", url: this.signedResource("media", m.id), createdAt: m.createdAt })),
    };
  }

  /** A picture or song uploaded from the browser (already on disk at `file`): images and audio only. */
  uploadMedia(key: ApiKey, file: string, name: string) {
    this.requireRights(key);
    const ext = sniff(file);
    if (!ext || ext === "svg" || !["png", "jpg", "webp", "gif", "mp3", "wav", "m4a", "aac", "ogg", "flac", "mp4", "mov", "webm"].includes(ext)) {
      throw new StudioError(415, "unsupported_media", "upload a PNG, JPEG, WebP or GIF picture, an MP3, WAV, M4A, AAC, OGG or FLAC song, or an MP4, MOV or WebM video");
    }
    if (!["mp4", "mov", "webm"].includes(ext) && statSync(file).size > 25 * 1024 * 1024) throw new StudioError(413, "body_too_large", "pictures and songs are limited to 25 MB");
    const item = addMedia(this.db, this.options.dataDir, key.id, "upload", file, path.basename(name || "upload").slice(0, 120));
    // A song starts transcribing in the background, so its lyrics are ready by the time it is planned with.
    if (item.kind === "audio") void lyricsFor(this.options.dataDir, item.id, resolveMedia(this.db, this.options.dataDir, key.id, item.ref) as string).catch(() => null);
    return { id: item.id, ref: item.ref, name: item.name, kind: item.kind, url: this.signedResource("media", item.id), createdAt: item.createdAt };
  }

  async creditCheckout(key: ApiKey, packId: unknown): Promise<{ url: string }> {
    if (this.options.local) throw new StudioError(403, "hosted_only", "buy credit on the hosted studio");
    const pack = this.credits.packs.find((p) => p.id === packId);
    if (!pack) throw new StudioError(400, "invalid_pack", `pack must be one of ${this.credits.packs.map((p) => p.id).join(", ")}`);
    try {
      return { url: await creditCheckoutUrl(this.billing, this.accountFor(key), pack, this.options.fetcher) };
    } catch (error) {
      if (error instanceof BillingError) throw new StudioError(error.status, error.code, error.message);
      throw error;
    }
  }

  slopQuote(key: ApiKey, plan: unknown) {
    return asStudioError(() => ({ job: this.slop.quote(key, plan) }));
  }

  slopApprove(key: ApiKey, id: string, credits: unknown) {
    this.requireRights(key);
    return asStudioError(() => this.slop.approve(key, id, credits));
  }

  /** Redo one scene (1-based) of a finished reel for that scene's exact credit. */
  slopRedo(key: ApiKey, id: string, scene: number, body: unknown) {
    this.requireRights(key);
    return asStudioError(() => this.slop.redo(key, id, scene - 1, body));
  }

  /** Recover a scene (1-based) a filter refused, with the step the ladder offers next (a reword or a cutaway spends the scene's redo credit). */
  slopRecover(key: ApiKey, id: string, scene: number, body: unknown) {
    this.requireRights(key);
    return asStudioError(() => this.slop.recover(key, id, scene - 1, body));
  }

  /** Put another finished take of a scene (1-based) back in the reel. */
  slopSelect(key: ApiKey, id: string, scene: number, take: unknown) {
    return asStudioError(() => this.slop.select(key, id, scene - 1, take));
  }

  /** The song bar by bar (tempo, energy, likely vocals, the drop, the best window). Free. */
  analyzeSong(key: ApiKey, body: unknown) {
    return asStudioErrorAsync(() => songOverview({ slop: this.slop, dataDir: this.options.dataDir }, key, body));
  }

  /** Pictures + song + length + vibe -> a timed plan and storyboard, ready to quote. Free. */
  planReel(key: ApiKey, body: unknown) {
    return asStudioErrorAsync(() => planReel({ slop: this.slop, dataDir: this.options.dataDir }, key, body));
  }

  /** A video's structure (shots, timing, motion, rhythm) with a still per shot. Free; cached per video. */
  analyzeVideo(key: ApiKey, body: unknown) {
    return asStudioErrorAsync(async () => {
      const parsed = z.object({ video: z.string() }).strict().safeParse(body);
      if (!parsed.success) throw new SlopError(400, "invalid_request", "body must be { video: media:… }");
      const deps = { slop: this.slop, dataDir: this.options.dataDir };
      const recipe = await recipeFor(deps, key, parsed.data.video);
      const mediaId = parsed.data.video.slice(6);
      return {
        recipe: { ...recipe, shots: recipe.shots.map((s) => ({ ...s, stillUrl: this.signedResource("recipe", `${mediaId}.shot-${s.index}`) })) },
        sourceSheetJpegBase64: await sourceSheet(deps, recipe),
      };
    });
  }

  /** A video's recipe + the user's pictures, cast, song and details -> a timed plan re-creating its type. Free. */
  planFromVideo(key: ApiKey, body: unknown) {
    return asStudioErrorAsync(() => planFromVideo({ slop: this.slop, dataDir: this.options.dataDir, signedUrl: (kind, id) => this.signedResource(kind, id) }, key, body));
  }

  listReels(key: ApiKey) {
    return { reels: this.slop.list(key, 20) };
  }

  /** Operator keys: what a reel charged and what the video provider billed, scene by scene. */
  slopCosts(key: ApiKey, id: string) {
    return asStudioError(() => this.slop.costs(key, id));
  }

  /** Operator keys: the reel's spend ledger (listed price before each paid call, the provider's figure after). */
  slopSpend(key: ApiKey, id: string) {
    return asStudioError(() => this.slop.spend(key, id));
  }

  /** Operator keys: what a quote should cost the studio at the provider's listed prices. */
  slopEstimate(key: ApiKey, id: string) {
    return asStudioError(() => this.slop.estimate(key, id));
  }

  /** Music-video pipeline (STUDIO_MV_PIPELINE=on): the drafted board with its audit and sung coverage. Free. */
  slopBoard(key: ApiKey, id: string) {
    return asStudioErrorAsync(() => this.slop.board(key, id));
  }

  slopAuditBoard(key: ApiKey, id: string, body: unknown) {
    return asStudioErrorAsync(() => this.slop.auditBoard(key, id, body));
  }

  /** The vertical cut (1080x1920, laid out again, at most 60 s) with its checks and AI label. Free. */
  slopVertical(key: ApiKey, id: string) {
    return asStudioErrorAsync(() => this.slop.vertical(key, id));
  }

  /** Draft posting copy with the AI line; never posted. */
  slopPostingCopy(key: ApiKey, id: string) {
    return asStudioError(() => this.slop.postingCopy(key, id));
  }

  /* ---------------- GPU worker (STUDIO_GPU=on) ---------------- */

  /** Runs a GPU call, 404 while the GPU worker is off, with its errors as studio errors. */
  gpu<T>(fn: () => T): T {
    if (!gpuOn()) throw new StudioError(404, "not_enabled", "the GPU worker is off on this studio (STUDIO_GPU=on turns it on)");
    try {
      return fn();
    } catch (error) {
      if (error instanceof GpuError) throw new StudioError(error.status, error.code, error.message);
      throw error;
    }
  }

  /**
   * A song's lyrics from the owner's GPU worker (whisper_words), when the GPU worker is on and one is live; null to
   * let the CPU recogniser do it. The worker fetches the song from a signed, expiring link on this studio.
   */
  private async gpuLyrics(mediaId: string, songFile: string): Promise<{ text: string; start: number; end: number }[] | null> {
    if (!gpuOn()) return null;
    const owner = this.db.prepare("SELECT k.account_id, k.id FROM media m JOIN api_keys k ON k.id = m.key_id WHERE m.id = ?").get(mediaId) as { account_id: string | null; id: string } | undefined;
    if (!owner) return null;
    const sha256 = createHash("sha256").update(readFileSync(songFile)).digest("hex");
    const timeoutMs = Number(process.env.STUDIO_GPU_TIMEOUT_MS ?? 600_000);
    const done = await gpuOrCpu(this.db, this.options.dataDir, owner.account_id ?? `key:${owner.id}`, "whisper_words", [{ name: "song.wav", url: this.signedResource("media", mediaId), sha256 }], {},
      async (folder) => (JSON.parse(readFileSync(path.join(folder, "words.json"), "utf8")) as { word: string; start: number; end: number }[]).map((w) => ({ text: w.word, start: w.start, end: w.end })),
      async () => null, { timeoutMs });
    return done.result;
  }

  gpuPairCode(key: ApiKey) {
    return this.gpu(() => createPairCode(this.db, key));
  }

  gpuRevoke(key: ApiKey, workerId: string) {
    return this.gpu(() => revoke(this.db, key, workerId));
  }

  gpuStatus(key: ApiKey) {
    return this.gpu(() => gpuStatus(this.db, key));
  }

  /* ---------------- taste (STUDIO_TASTE=on) ---------------- */

  private taste<T>(fn: () => T): T {
    if (!tasteOn()) throw new StudioError(404, "not_enabled", "taste learning is off on this studio (STUDIO_TASTE=on turns it on)");
    try {
      return fn();
    } catch (error) {
      if (error instanceof TasteError) throw new StudioError(error.status, error.code, error.message);
      throw error;
    }
  }

  async tastePool(key: ApiKey, body: unknown) {
    const work = this.taste(() => addToPool(this.db, this.options.dataDir, key, body));
    try {
      return await work;
    } catch (error) {
      if (error instanceof TasteError) throw new StudioError(error.status, error.code, error.message);
      throw error;
    }
  }

  tasteArenaConnect(key: ApiKey, body: unknown) {
    return this.taste(() => connectArena(this.db, key, this.secret, body));
  }

  tasteArenaDisconnect(key: ApiKey) {
    return this.taste(() => disconnectArena(this.db, key));
  }

  async tasteArenaImport(key: ApiKey, body: unknown) {
    const work = this.taste(() => importArena(this.db, this.options.dataDir, key, this.secret, this.options.fetcher ?? fetch, body));
    try {
      return await work;
    } catch (error) {
      if (error instanceof TasteError) throw new StudioError(error.status, error.code, error.message);
      throw error;
    }
  }

  tasteNext(key: ApiKey) {
    return this.taste(() => {
      const pair = nextPair(this.db, key);
      const side = (s: { item: string; media: string }) => ({ ...s, url: this.signedResource("media", s.media.slice(6)) });
      return { pair: pair ? { left: side(pair.left), right: side(pair.right) } : null };
    });
  }

  tasteTap(key: ApiKey, body: unknown) {
    return this.taste(() => recordTap(this.db, key, body));
  }

  tasteVerdict(key: ApiKey, body: unknown) {
    return this.taste(() => recordVerdict(this.db, key, body));
  }

  tasteProfile(key: ApiKey) {
    return this.taste(() => profile(this.db, key, (reel) => this.slop.picturesOf(key, reel)));
  }

  tasteConfirm(key: ApiKey, body: unknown) {
    return this.taste(() => confirmProfile(this.db, key, body));
  }

  slopQa(key: ApiKey, id: string) {
    return asStudioError(() => this.slop.qaReport(key, id));
  }

  async slopRunQa(key: ApiKey, id: string) {
    return asStudioErrorAsync(() => this.slop.rerunQa(key, id));
  }

  /** A take's contact sheet; `scene` counts from 1 as in the API. */
  async slopTakeSheet(key: ApiKey, id: string, scene: number, take: number) {
    return asStudioErrorAsync(async () => { const { url, sha256 } = await this.slop.takeSheet(key, id, scene - 1, take); return { url, sha256 }; });
  }

  async slopTakeSheetImage(key: ApiKey, id: string, scene: number, take: number) {
    return asStudioErrorAsync(() => this.slop.takeSheet(key, id, scene - 1, take));
  }

  async slopReviewTake(key: ApiKey, id: string, scene: number, take: number, body: unknown) {
    return asStudioErrorAsync(() => this.slop.reviewTake(key, id, scene - 1, take, body));
  }

  slopJob(key: ApiKey, id: string) {
    return asStudioError(() => ({ job: this.slop.get(key, id) }));
  }

  async chat(key: ApiKey, body: unknown) {
    try {
      return await runChat(this.chatDeps(), key, body);
    } catch (error) {
      if (error instanceof SlopError || error instanceof CreditError) throw new StudioError(error.status, error.code, error.message, error.details);
      throw error;
    }
  }

  /* ---------------- signed downloads ---------------- */

  signedUrl(id: string, kind: FileKind): string {
    const exp = Math.floor(Date.now() / 1000) + this.options.urlTtlSeconds;
    return `${this.options.publicUrl}/v1/files/${id}/${kind}?exp=${exp}&sig=${this.sign(`${id}/${kind}/${exp}`)}`;
  }

  verifySignature(id: string, kind: string, exp: string, sig: string): boolean {
    if (!(kind in FILES) || !/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
    const want = Buffer.from(this.sign(`${id}/${kind}/${exp}`));
    const got = Buffer.from(sig);
    return want.length === got.length && timingSafeEqual(want, got);
  }

  private sign(value: string) {
    return createHmac("sha256", this.secret).update(value).digest("base64url");
  }
}

const EXAMPLES_DIR = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "examples");

/** The example inputs shipped for a template (other products than the built-in example). */
function moreExamples(templateId: string): { name: string; input: unknown }[] {
  if (!existsSync(EXAMPLES_DIR)) return [];
  const others = Object.keys(TEMPLATES).filter((id) => id !== templateId && id.startsWith(`${templateId}-`));
  return readdirSync(EXAMPLES_DIR)
    .filter((file) => file.startsWith(`${templateId}-`) && file.endsWith(".json") && !others.some((id) => file.startsWith(`${id}-`)))
    .sort()
    .map((file) => ({ name: file.slice(templateId.length + 1, -5), input: JSON.parse(readFileSync(path.join(EXAMPLES_DIR, file), "utf8")) as unknown }))
    .filter((example) => TEMPLATES[templateId].input.safeParse(example.input).success);
}

/** Runs `fn`, turning slop and credit errors into StudioErrors for the API. */
const tasteOn = () => (process.env.STUDIO_TASTE ?? "").trim().toLowerCase() === "on";

function asStudioError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof SlopError || error instanceof CreditError) throw new StudioError(error.status, error.code, error.message, error.details);
    throw error;
  }
}

async function asStudioErrorAsync<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof SlopError || error instanceof CreditError) throw new StudioError(error.status, error.code, error.message, error.details);
    throw error;
  }
}

function loadSecret(dataDir: string): Buffer {
  if (process.env.STUDIO_SIGNING_SECRET) return Buffer.from(process.env.STUDIO_SIGNING_SECRET);
  mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, "signing.secret");
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  return Buffer.from(readFileSync(file, "utf8").trim());
}

function openInBrowser(url: string) {
  const [command, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  spawn(command, args as string[], { stdio: "ignore", detached: true }).unref();
}

/** Caption cues from an SRT file (none when it is missing). */
function parseSrt(file: string): { start: number; end: number; text: string }[] {
  if (!existsSync(file)) return [];
  const time = (v: string) => { const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(v); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : NaN; };
  return readFileSync(file, "utf8").split(/\r?\n\r?\n/).flatMap((block) => {
    const lines = block.trim().split(/\r?\n/);
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at < 0) return [];
    const [a, b] = lines[at].split("-->");
    const cue = { start: time(a), end: time(b), text: lines.slice(at + 1).join(" ").trim() };
    return Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.text ? [cue] : [];
  });
}

/** Runs a command; resolves with stdout (exit 0), rejects otherwise. */
function runStdout(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${path.basename(command)} exited ${code}`))));
  });
}
