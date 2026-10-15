// MCP tools over a Backend: in-process for the hosted /mcp endpoint, or an HTTP
// client of the API for the local stdio server. Both meter through the API key.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export type Backend = {
  listTemplates(): Promise<unknown>;
  getTemplate(id: string): Promise<unknown>;
  createRender(template: string, input: unknown): Promise<unknown>;
  createReel(reel: unknown): Promise<unknown>;
  script(template: string, input: unknown): Promise<unknown>;
  getRender(id: string): Promise<unknown>;
  preview(template: string, input: unknown, atSeconds?: number): Promise<{ jpegBase64: string; meta: unknown }>;
  usage(): Promise<unknown>;
  account(): Promise<unknown>;
  upgrade(): Promise<{ url: string }>;
  playbook(): Promise<{ playbook: string }>;
  listMedia(): Promise<unknown>;
  importMedia(source: string, name?: string): Promise<unknown>;
  importRecording(name?: string): Promise<unknown>;
  openRecorder(): Promise<unknown>;
  fitMusic(request: unknown): Promise<unknown>;
  openInTakeframe(request: unknown): Promise<unknown>;
  getScenes(renderId: string): Promise<{ summary: unknown; images: string[] }>;
  reviewRender(renderId: string): Promise<unknown>;
  updateRender(renderId: string, request: unknown): Promise<{ render?: unknown; jpegBase64?: string; meta?: unknown }>;
  openBoard(renderId: string): Promise<unknown>;
  capture(spec: unknown): Promise<unknown>;
  analyzeSong(request: unknown): Promise<unknown>;
  planReel(request: unknown): Promise<unknown>;
  analyzeVideo(request: unknown): Promise<unknown>;
  listStyles(): Promise<unknown>;
  planFromVideo(request: unknown): Promise<unknown>;
  planRecast(request: unknown): Promise<unknown>;
  quoteReel(plan: unknown): Promise<unknown>;
  approveReel(id: string, credits: number): Promise<unknown>;
  getReel(id: string): Promise<unknown>;
  getQa(id: string): Promise<unknown>;
  getSpend(id: string): Promise<unknown>;
  gpuStatus(): Promise<unknown>;
  tasteProfile(): Promise<unknown>;
  tasteVerdict(verdict: unknown): Promise<unknown>;
  tasteConfirm(version: number): Promise<unknown>;
  planBoard(id: string): Promise<unknown>;
  auditBoard(id: string, board: unknown): Promise<unknown>;
  makeVertical(id: string): Promise<unknown>;
  getPostingCopy(id: string): Promise<unknown>;
  runQa(id: string): Promise<unknown>;
  takeSheet(id: string, scene: number, take: number): Promise<{ url: string; sha256: string; jpegBase64: string }>;
  reviewTake(id: string, scene: number, take: number, review: unknown): Promise<unknown>;
  listReels(): Promise<unknown>;
  redoScene(id: string, scene: number, request: unknown): Promise<unknown>;
  recoverScene(id: string, scene: number, request: unknown): Promise<unknown>;
  selectTake(id: string, scene: number, take: number): Promise<unknown>;
};

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });
const failure = (error: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: error instanceof Error ? `${error.message}${"details" in error && (error as { details?: unknown }).details ? `\n${JSON.stringify((error as { details?: unknown }).details, null, 2)}` : ""}` : String(error) }],
});
const guard = <A,>(fn: (args: A) => Promise<ReturnType<typeof json> | { content: unknown[] }>) => async (args: A) => {
  try {
    return (await fn(args)) as never;
  } catch (error) {
    return failure(error) as never;
  }
};

export function buildMcpServer(backend: Backend, version = "0.1.0"): McpServer {
  const server = new McpServer(
    { name: "video-studio", version },
    { instructions: "Make videos from templates. To present a codebase or product, call get_playbook first. Flow: list_templates -> get_template (read its scenes, cues and inputSchema; start from its example) -> preview_frame to check copy and layout -> render_video (or render_reel to join chapters from several templates) -> poll get_render until succeeded, then share its file URLs. Only template parameters are accepted, never code. Accounts start on a free trial (a few watermarked renders; previews are free): check get_account before rendering, and when a render fails with trial_used, call upgrade and give the user the checkout link — never pay or enter payment details yourself. Slop reels (music videos from the user's own pictures and song, made by a video model; they spend prepaid credit): list_media for their pictures and songs -> analyze_song to see the song (drop, vocal bars, best window) -> plan_reel (free: a timed plan on the song's bars plus a storyboard; show it and rewrite the starter prompts with the user) -> quote_reel (free) -> show the user the exact credits and get their explicit yes -> approve_reel with exactly that amount -> poll get_reel -> redo_scene / select_take to fix single scenes (redo also spends: same explicit yes first); a scene a filter refused shows scenes[].recovery, fixed only with recover_scene and its offered step (a paid step needs the same yes; never disguise refused content or alter a picture) -> open_in_takeframe to edit. Never approve or redo without the user's yes for that exact amount in this conversation." },
  );

  server.registerTool("get_playbook", {
    title: "How to make a video of a codebase",
    description: "Start here when asked to present, launch or demo a codebase or product: the step-by-step method (read the repo, capture real footage, pick a video type, fill it, preview, render).",
    inputSchema: {},
  }, guard(async () => ({ content: [{ type: "text" as const, text: (await backend.playbook()).playbook }] })));

  server.registerTool("capture_app", {
    title: "Capture the running app",
    description: "Opens a URL (e.g. the project's dev server at http://localhost:3000) in a headless browser, runs the steps (goto, click, hover, type, press, scroll, wait, screenshot) and saves each screenshot plus a screen recording of the session to the media library. Returns media:<id> references to use as logo/shot/screenshot/clip in any template. Local studio only.",
    inputSchema: {
      url: z.string().describe("Page to open first."),
      viewport: z.object({ width: z.number(), height: z.number() }).optional().describe("Default 1440x900 (fits laptop and monitor screens)."),
      record: z.boolean().optional().describe("Also save a screen recording of the whole session (default true)."),
      pace: z.number().optional().describe("Milliseconds held after each action so the recording is watchable (default 700)."),
      steps: z.array(z.record(z.string(), z.unknown())).optional().describe('e.g. [{"do":"screenshot","name":"home"},{"do":"click","target":"text=New project"},{"do":"type","target":"input[name=title]","text":"Launch plan"},{"do":"screenshot","name":"created"}]'),
    },
  }, guard(async (spec: Record<string, unknown>) => json(await backend.capture(spec))));

  server.registerTool("import_media", {
    title: "Import a file or a Takeframe share",
    description: "Copies an image, video or audio file (MP3, WAV, M4A…) into the media library and returns its media:<id>: a file on this machine (a logo, a screenshot, a recording, a song) or a Takeframe share link (<takeframe>/v/<id>). Local studio only.",
    inputSchema: { source: z.string().describe("Absolute file path, or a Takeframe share link."), name: z.string().optional() },
  }, guard(async ({ source, name }: { source: string; name?: string }) => json(await backend.importMedia(source, name))));

  server.registerTool("open_recorder", {
    title: "Open Takeframe",
    description: "Opens Takeframe, the screen recorder and editor, in the user's browser so they can record a flow by hand (with their voice, cursor and real data). When they have exported or shared it, call import_recording or import_media. Local studio only.",
    inputSchema: {},
  }, guard(async () => json(await backend.openRecorder())));

  server.registerTool("import_recording", {
    title: "Import the latest Takeframe export",
    description: "Imports the newest Takeframe export (takeframe-<size>.mp4 in Downloads, from the last six hours) into the media library. Local studio only.",
    inputSchema: { name: z.string().optional() },
  }, guard(async ({ name }: { name?: string }) => json(await backend.importRecording(name))));

  server.registerTool("fit_music", {
    title: "Fit a song to a video",
    description: "Puts a song (an MP3 or other audio file you imported, or an https link) on a finished video, timed to it: the song starts where its drop lands on the video's payoff and its beats land on the cuts; it fades in and out, ducks under any voice, and is mastered to -14 LUFS. Returns the new video (a media:<id>) and the fit (where the song starts, BPM, where the drop lands, share of cuts on the beat).",
    inputSchema: {
      video: z.string().describe("A finished render id (rnd_...) or a media:<id> video."),
      music: z.string().describe("A media:<id> audio file (import_media the MP3 first) or an https URL of a track you have the rights to."),
      payoffAt: z.number().optional().describe("Second in the video where the drop should land (the reveal, the logo). Omit to pick the video's biggest moment automatically."),
      duck: z.boolean().optional().describe("Lower the music under the video's own sound (default true)."),
      name: z.string().optional(),
    },
  }, guard(async (request: Record<string, unknown>) => json(await backend.fitMusic(request))));

  server.registerTool("open_in_takeframe", {
    title: "Edit a video in Takeframe",
    description: "Opens a render (rnd_...), a finished slop reel (slp_..., its song arriving as its own track from the downbeat the cut started on) or a library video in Takeframe, the editor, so the user can change the format (16:9, 9:16, 1:1...), the background, zooms and add more audio. With music (an imported MP3 or an https link), the song is fitted first (its drop lands on the payoff, its beats on the cuts) and arrives as an editable audio track with fades; a voiced video keeps its voice under it. Renders' captions come along. A local studio opens the browser; a hosted one returns the link.",
    inputSchema: {
      video: z.string().describe("A finished render id (rnd_...), a finished slop reel id (slp_...) or a media:<id> video."),
      music: z.string().optional().describe("A media:<id> audio file or an https URL of a track you have the rights to."),
      payoffAt: z.number().optional().describe("Second in the video where the song's drop should land; omit to pick the biggest moment."),
      aspectRatio: z.enum(["auto", "16:9", "9:16", "1:1", "4:3", "3:4"]).optional().describe("Open in this format."),
    },
  }, guard(async (request: Record<string, unknown>) => json(await backend.openInTakeframe(request))));

  server.registerTool("get_scenes", {
    title: "See a video's scenes",
    description: "The scene map of a finished render, with a still of every scene (as images): each scene's time, what it shows, its narration, the input paths it is built from (change these with update_render to change that scene), its pictures, and the music. Use it to know exactly which picture, line or timing to change.",
    inputSchema: { render_id: z.string() },
  }, guard(async ({ render_id }: { render_id: string }) => {
    const { summary, images } = await backend.getScenes(render_id);
    return { content: [{ type: "text" as const, text: JSON.stringify(summary, null, 2) }, ...images.map((data) => ({ type: "image" as const, data, mimeType: "image/jpeg" }))] };
  }));

  server.registerTool("review_render", {
    title: "Review a video",
    description: "What should change in a finished render, each with the scene and the input path: pictures and names still from the template's example, loudness off target, sudden jumps in the picture (glitches), and whether the music could be the user's own song. Follow up with update_render or fit_music.",
    inputSchema: { render_id: z.string() },
  }, guard(async ({ render_id }: { render_id: string }) => json(await backend.reviewRender(render_id))));

  server.registerTool("update_render", {
    title: "Change scenes of a video",
    description: 'Edits a finished render by input path and renders a new version (the old one stays). Examples: {"path": "slots.shots.home.image", "value": "media:med_..."} swaps a picture; {"path": "scenes.never.sentences", "value": ["..."]} rewrites a line; {"path": "music", "value": {"source": "upload", "url": "https://..."}} changes the song (beat films re-time to it). With preview_scene, returns a still of that scene with the changes and renders nothing (free).',
    inputSchema: {
      render_id: z.string(),
      changes: z.array(z.object({ path: z.string(), value: z.unknown() })).describe("Input paths (from get_scenes / get_template) and their new values."),
      preview_scene: z.string().optional().describe("A scene id: preview that scene with the changes instead of rendering."),
    },
  }, guard(async ({ render_id, changes, preview_scene }: { render_id: string; changes: { path: string; value: unknown }[]; preview_scene?: string }) => {
    const result = await backend.updateRender(render_id, { changes, previewScene: preview_scene });
    if (result.jpegBase64) return { content: [{ type: "image" as const, data: result.jpegBase64, mimeType: "image/jpeg" }, { type: "text" as const, text: JSON.stringify(result.meta) }] };
    return json(result.render);
  }));

  server.registerTool("open_board", {
    title: "Open the scene board",
    description: "Opens the visual scene board of a render: one card per scene (still, time, text, pictures), the review's suggestions, the music and where its drop lands; the user can swap pictures, edit lines and re-render. Returns the link (and opens it on a local install).",
    inputSchema: { render_id: z.string() },
  }, guard(async ({ render_id }: { render_id: string }) => json(await backend.openBoard(render_id))));

  server.registerTool("list_media", {
    title: "List media",
    description: "Files in the media library (captures, imports) with their media:<id> references.",
    inputSchema: {},
  }, guard(async () => json(await backend.listMedia())));

  server.registerTool("analyze_song", {
    title: "Analyze a song for a reel",
    description: "Free. Reads one of the user's songs (a media:<id> audio file) bar by bar: tempo, energy per bar (0 quiet to 1 loud), which bars probably carry a voice (a heuristic), the drop, readable sections, and with `seconds` the best window for a reel of that length (whole bars, as loud as the song gets, opening on the drop when there is one).",
    inputSchema: {
      song: z.string().describe("A media:<id> audio file from list_media."),
      seconds: z.number().min(5).max(60).optional().describe("Reel length to find the best window for."),
    },
    annotations: { readOnlyHint: true },
  }, guard(async (request: Record<string, unknown>) => json(await backend.analyzeSong(request))));

  server.registerTool("plan_reel", {
    title: "Plan a slop reel",
    description: "Free. Turns the user's pictures (+ optional song) into a timed plan that quote_reel accepts as is: the song's best window, scenes on its bar lines paced by energy (calm, music or hype), a hard cut on the drop, a shot role per scene (hook, establish, build, peak, breathe, drop, payoff) with a starter prompt, and lip-sync suggested only on bars that carry a voice. Each scene is generated at the shortest clip that covers it. With a cast, each scene lists who is in it (`with`, kept consistent with their pictures, at most 5 references per scene) and singing scenes name a `singer` who performs that part of the song. When the song has been transcribed, each scene has a `line`: the words sung while it plays; write that scene's prompt to show what the line says (unless it sings), never the words on screen. Returns the plan, the credit it would cost and a storyboard image of the scenes in order. Rewrite the starter prompts with the user's idea before quoting: subject, one clear action, a camera move, a style.",
    inputSchema: {
      pictures: z.array(z.string()).max(12).optional().describe("media:<id> pictures, one per scene in order (repeated if there are more scenes): each scene's start frame, or with a cast its setting."),
      cast: z.array(z.object({
        name: z.string().max(40).describe("How prompts call them, e.g. MAYA."),
        image: z.string().describe("A media:<id> picture of them."),
        kind: z.enum(["character", "place", "prop", "style"]).optional(),
      })).max(6).optional().describe("Named references kept consistent in every scene they are in (the same face, place, object or look). Give pictures, a cast, or both."),
      song: z.string().optional().describe("A media:<id> audio file. Without it the plan is even scenes and the reel is silent."),
      seconds: z.number().min(5).max(60).optional().describe("About how long the reel should be (default 15)."),
      aspect: z.enum(["9:16", "16:9", "1:1"]).optional().describe("Default 9:16 (Reels, TikTok, Shorts)."),
      vibe: z.string().max(300).optional().describe("The idea in a sentence; appended to every starter prompt."),
      pace: z.enum(["calm", "music", "hype"]).optional().describe("calm: 4-bar scenes; music (default): 2 bars when loud, 4 when quiet; hype: 1-2 bars. Default: the style's pace."),
      style: z.string().optional().describe("A style id from list_styles: its look goes into every scene."),
      title: z.string().max(80).optional(),
    },
    annotations: { readOnlyHint: true },
  }, guard(async (request: Record<string, unknown>) => {
    const { storyboardJpegBase64, song, ...rest } = (await backend.planReel(request)) as { storyboardJpegBase64: string; song: { bars?: unknown } | null } & Record<string, unknown>;
    const { bars: _bars, ...songSummary } = song ?? {};
    return { content: [{ type: "image" as const, data: storyboardJpegBase64, mimeType: "image/jpeg" }, { type: "text" as const, text: JSON.stringify({ ...rest, song: song ? songSummary : null }, null, 2) }] };
  }));

  server.registerTool("list_styles", {
    title: "List reel styles",
    description: "Free. The looks a reel can be made in (plush 3D, claymation, anime, 90s VHS…): each style's id, name, a one-line description and the pacing it suits. Pass an id as `style` to plan_reel or plan_from_video.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, guard(async () => json(await backend.listStyles())));

  server.registerTool("analyze_video", {
    title: "Read a video's recipe",
    description: "Free. Reads one of the user's videos (a media:<id> MP4, MOV or WebM) into a recipe: length, shape, each shot's timing, motion (0 still – 1 busy) and brightness, a still per shot, and its sound's rhythm (tempo, the drop, whether cuts land on bars or beats). Returns a contact sheet of the shots and the recipe. Use it to describe the video's type before plan_from_video.",
    inputSchema: { video: z.string().describe("A media:<id> video from list_media.") },
    annotations: { readOnlyHint: true },
  }, guard(async (request: Record<string, unknown>) => {
    const { sourceSheetJpegBase64, recipe } = (await backend.analyzeVideo(request)) as { sourceSheetJpegBase64: string; recipe: unknown };
    return { content: [{ type: "image" as const, data: sourceSheetJpegBase64, mimeType: "image/jpeg" }, { type: "text" as const, text: JSON.stringify(recipe, null, 2) }] };
  }));

  server.registerTool("plan_from_video", {
    title: "Plan a reel like a video",
    description: "Free. Re-creates a video's type with the user's own pictures or cast: the same number and rhythm of shots (short shots merge, long takes split), each scene timed like the source's shot, a starter prompt from its motion and light, plus the user's details. With `song`, cuts move onto that song's bars (or beats) where the source cut. With use_source_audio (only when the user owns the video), its own sound becomes the reel's song, in sync. Nothing from the source is put in the reel otherwise. Returns the source's contact sheet, a storyboard of the new scenes and the plan; look at the source shots and rewrite each prompt to describe that shot's action and camera with the user's people and details, then quote_reel.",
    inputSchema: {
      video: z.string().describe("A media:<id> video to re-create."),
      pictures: z.array(z.string()).max(12).optional(),
      cast: z.array(z.object({ name: z.string().max(40), image: z.string(), kind: z.enum(["character", "place", "prop", "style"]).optional() })).max(6).optional(),
      song: z.string().optional().describe("A media:<id> song to cut to instead of the source's timing."),
      use_source_audio: z.boolean().optional().describe("Reuse the video's own sound (the user must own it)."),
      details: z.string().max(300).optional().describe("What the user wants changed or added, in a sentence."),
      aspect: z.enum(["9:16", "16:9", "1:1"]).optional().describe("Default: the source's shape."),
      style: z.string().optional().describe("A style id from list_styles: its look goes into every scene."),
      title: z.string().max(80).optional(),
    },
    annotations: { readOnlyHint: true },
  }, guard(async ({ use_source_audio, ...rest }: Record<string, unknown>) => {
    const out = (await backend.planFromVideo({ ...rest, ...(use_source_audio === undefined ? {} : { useSourceAudio: use_source_audio }) })) as { sourceSheetJpegBase64: string; storyboardJpegBase64: string } & Record<string, unknown>;
    const { sourceSheetJpegBase64, storyboardJpegBase64, ...result } = out;
    return { content: [
      { type: "text" as const, text: "The source video's shots:" },
      { type: "image" as const, data: sourceSheetJpegBase64, mimeType: "image/jpeg" },
      { type: "text" as const, text: "The new reel's scenes:" },
      { type: "image" as const, data: storyboardJpegBase64, mimeType: "image/jpeg" },
      { type: "text" as const, text: JSON.stringify(result, null, 2) },
    ] };
  }));

  server.registerTool("plan_recast", {
    title: "Plan a recast of a video",
    description: "Free. The same video with new people: the user's video keeps its motion, camera, timing, setting and sound, and the people in it become the people in the user's photos (one photo per person, in the order they appear from left to right, up to 4). Recasts 5–30 s from `start`; no single shot may run over 15 s. The person must first tick the recast consent for this video on the /studio page (this video is theirs or they have permission, and everyone shown agreed to be replaced): 428 recast_consent_required otherwise, so send them there; you cannot give it for them. Refuse when the source or a photo is a public figure, a celebrity or anyone the user has no permission from. With `song`, the reel plays that song from its best window, but mouths still follow the original sound unless lip_fix is on (it costs more; the result says how much). Returns the source's contact sheet and the plan; show the user `tradeoff` and the credits, then quote_reel.",
    inputSchema: {
      video: z.string().describe("A media:<id> video the user owns or has permission to use."),
      people: z.array(z.union([z.string(), z.object({ name: z.string().max(40).optional(), image: z.string() })])).min(1).max(4).describe("One media:<id> photo per new person, left to right as they appear in the video."),
      start: z.number().min(0).optional().describe("Where to start in the video, in seconds (default 0)."),
      seconds: z.number().int().min(5).max(30).optional().describe("How much to recast (default: up to 30 s)."),
      resolution: z.enum(["768P", "1080P"]).optional().describe("Default 1080P; 768P costs less."),
      lip_fix: z.boolean().optional().describe("Re-sync mouths to the reel's sound after recasting (costs more)."),
      song: z.string().optional().describe("A media:<id> song to play instead of the video's own sound."),
      details: z.string().max(300).optional().describe("What else to change, in a sentence (outfits, setting); the motion stays the source's."),
      title: z.string().max(80).optional(),
    },
    annotations: { readOnlyHint: true },
  }, guard(async ({ lip_fix, ...rest }: Record<string, unknown>) => {
    const { sourceSheetJpegBase64, ...result } = (await backend.planRecast({ ...rest, ...(lip_fix === undefined ? {} : { lipFix: lip_fix }) })) as { sourceSheetJpegBase64: string } & Record<string, unknown>;
    return { content: [
      { type: "text" as const, text: "The source video's shots:" },
      { type: "image" as const, data: sourceSheetJpegBase64, mimeType: "image/jpeg" },
      { type: "text" as const, text: JSON.stringify(result, null, 2) },
    ] };
  }));

  server.registerTool("quote_reel", {
    title: "Quote a slop reel",
    description: "Free. Checks a reel plan (from plan_reel, edited or not) and returns a quote: its id, the exact credits and when it expires (30 minutes). Nothing is spent. Show the user the credits and the scenes before approve_reel.",
    inputSchema: { plan: z.record(z.string(), z.unknown()).describe("The `plan` object from plan_reel.") },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, guard(async ({ plan }: { plan: unknown }) => json(await backend.quoteReel(plan))));

  server.registerTool("approve_reel", {
    title: "Approve a reel quote (spends credit)",
    description: "SPENDS the user's prepaid credit. Call only after the user has seen this quote and said yes to this exact amount in the conversation. `credits` must equal the quote's credits. The user must also have accepted the rights statement once on the /studio page (428 rights_required otherwise: send them there). Returns the queued reel; poll get_reel.",
    inputSchema: { reel_id: z.string().describe("slp_… from quote_reel."), credits: z.number().int().describe("Exactly the quoted credits.") },
    annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: true },
  }, guard(async ({ reel_id, credits }: { reel_id: string; credits: number }) => json(await backend.approveReel(reel_id, credits))));

  server.registerTool("get_reel", {
    title: "Get a reel",
    description: "Status, stage and progress of a reel; once succeeded, its video and poster links, the tempo it was cut to, each scene's takes (which one is in the video, and what a redo costs), and its QA summary (qa.pass, qa.failing).",
    inputSchema: { reel_id: z.string() },
    annotations: { readOnlyHint: true },
  }, guard(async ({ reel_id }: { reel_id: string }) => json(await backend.getReel(reel_id))));
  server.registerTool("get_qa", {
    title: "Get a reel's QA report",
    description: "The measured QA gates of a reel's newest cut: cuts on the beat, flashes per second (photosensitivity), and master tags (colour, frame count, sound). Each gate passes or fails with a reason and the offending times; a gate that could not run is a fail.",
    inputSchema: { reel_id: z.string() },
    annotations: { readOnlyHint: true },
  }, guard(async ({ reel_id }: { reel_id: string }) => json(await backend.getQa(reel_id))));
  server.registerTool("get_spend", {
    title: "Get a reel's spend ledger (operator)",
    description: "Operator keys only. Every paid video call of a reel: the provider's listed price before it ran, what the provider reported after (null when it reported nothing, never guessed), its status, and calls whose cost rose above the credits approved for them.",
    inputSchema: { reel_id: z.string() },
    annotations: { readOnlyHint: true },
  }, guard(async ({ reel_id }: { reel_id: string }) => json(await backend.getSpend(reel_id))));
  if ((process.env.STUDIO_GPU ?? "").trim().toLowerCase() === "on") {
    server.registerTool("gpu_status", {
      title: "GPU worker status",
      description: "Read-only. The user's paired GPU workers (name, last seen, revoked) and their jobs by state. Pairing, revoking and installing the worker are the user's own steps; never install or run anything for them.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    }, guard(async () => json(await backend.gpuStatus())));
  }

  // Taste learning's tools, only when it is on (STUDIO_TASTE=on). A profile is applied only after the user confirms it.
  if ((process.env.STUDIO_TASTE ?? "").trim().toLowerCase() === "on") {
    type Profile = { draft: { version: number; lookBible: string } | null; confirmed: { version: number } | null; pool: number };
    server.registerTool("taste_status", {
      title: "Taste status",
      description: "Free. How far the user's taste profile is: pictures in their pool, the drafted version, the confirmed version (the only one applied to reels with style \"taste\").",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    }, guard(async () => {
      const p = (await backend.tasteProfile()) as Profile;
      return json({ pool: p.pool, draftVersion: p.draft?.version ?? null, confirmedVersion: p.confirmed?.version ?? null });
    }));
    server.registerTool("taste_record_verdict", {
      title: "Record a taste verdict",
      description: "Free. Records the user's verdict word for word: on a rule of their look (subject_ref = the rule id), a finished reel (its id; a verdict on a finished reel counts far more than A/B picks) or a take. Put the user's own words in `note`, unedited.",
      inputSchema: { subject_kind: z.enum(["rule", "reel", "take"]), subject_ref: z.string(), status: z.enum(["confirmed", "rejected", "noted"]), note: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: false },
    }, guard(async ({ subject_kind, subject_ref, status, note }: { subject_kind: string; subject_ref: string; status: string; note: string }) => json(await backend.tasteVerdict({ subjectKind: subject_kind, subjectRef: subject_ref, status, note }))));
    server.registerTool("taste_get_look_bible", {
      title: "Get the look bible",
      description: "Free. The drafted look bible (palette, contrast, saturation, texture, rules and their status) and which version is confirmed.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    }, guard(async () => json(await backend.tasteProfile())));
    server.registerTool("taste_apply", {
      title: "Apply the drafted taste",
      description: "Confirms the drafted look so reels with style \"taste\" use it. Call with confirm: true only after the user said yes to this look; confirm: false shows what would be applied and changes nothing.",
      inputSchema: { confirm: z.boolean() },
      annotations: { readOnlyHint: false, destructiveHint: false },
    }, guard(async ({ confirm }: { confirm: boolean }) => {
      const p = (await backend.tasteProfile()) as Profile;
      if (!p.draft) return json({ applied: false, reason: "there is no drafted look yet: add pictures and pick between them first" });
      if (!confirm) return json({ applied: false, wouldApply: p.draft });
      return json({ applied: true, ...(await backend.tasteConfirm(p.draft.version) as object) });
    }));
  }

  // The music-video pipeline's tools, only when it is on (STUDIO_MV_PIPELINE=on). There is no publish tool.
  if ((process.env.STUDIO_MV_PIPELINE ?? "").trim().toLowerCase() === "on") {
    server.registerTool("plan_board", {
      title: "Draft a reel's music-video board",
      description: "Free. One shot per scene on the reel's clock (time, sung words, kind, picture, framing, action), drafted from the planned reel, with its audit (shots tile the reel, cuts on the beat, sung shots have their words, clip lengths, no repeated picture back to back, nothing TODO) and how much of each sung scene keeps its lips on the song, with cover proposals.",
      inputSchema: { reel_id: z.string() },
      annotations: { readOnlyHint: true },
    }, guard(async ({ reel_id }: { reel_id: string }) => json(await backend.planBoard(reel_id))));
    server.registerTool("audit_board", {
      title: "Audit an edited board",
      description: "Free. Runs the board audit on shots you edited (the shape plan_board returns). `banned`: treatments that must not appear in any shot.",
      inputSchema: { reel_id: z.string(), shots: z.array(z.record(z.string(), z.unknown())), banned: z.array(z.string()).optional() },
      annotations: { readOnlyHint: true },
    }, guard(async ({ reel_id, shots, banned }: { reel_id: string; shots: unknown[]; banned?: string[] }) => json(await backend.auditBoard(reel_id, { shots, ...(banned ? { banned } : {}) }))));
    server.registerTool("make_vertical", {
      title: "Make the vertical cut",
      description: "Free (nothing is generated). Lays a finished reel out again at 1080x1920 (the whole picture over a blurred fill, never cropped), at most 60 s, with BT.709 tags; returns its link, loudness and hook checks, and the AI-content label to use when posting.",
      inputSchema: { reel_id: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: false },
    }, guard(async ({ reel_id }: { reel_id: string }) => json(await backend.makeVertical(reel_id))));
    server.registerTool("get_posting_copy", {
      title: "Draft posting copy",
      description: "Free. A draft of the post's text (title, premise and the 'Made with AI' line naming the tools) for the user to edit and post themselves. Never posts anything.",
      inputSchema: { reel_id: z.string() },
      annotations: { readOnlyHint: true },
    }, guard(async ({ reel_id }: { reel_id: string }) => json(await backend.getPostingCopy(reel_id))));
  }

  server.registerTool("run_qa", {
    title: "Run QA on a reel again",
    description: "Re-runs the QA gates on a finished reel's current cut and returns the report. Free; nothing is generated.",
    inputSchema: { reel_id: z.string() },
  }, guard(async ({ reel_id }: { reel_id: string }) => json(await backend.runQa(reel_id))));
  server.registerTool("get_take_sheet", {
    title: "See a take's contact sheet",
    description: "Four frames of one take (at 10%, 35%, 60% and 85% of it) tiled in one image, to review before review_take. Scenes count from 1.",
    inputSchema: { reel_id: z.string(), scene: z.number().int().min(1), take: z.number().int().min(1) },
    annotations: { readOnlyHint: true },
  }, guard(async ({ reel_id, scene, take }: { reel_id: string; scene: number; take: number }) => {
    const { jpegBase64, url, sha256 } = await backend.takeSheet(reel_id, scene, take);
    return { content: [{ type: "image" as const, data: jpegBase64, mimeType: "image/jpeg" }, { type: "text" as const, text: JSON.stringify({ url, sha256 }) }] };
  }));
  server.registerTool("review_take", {
    title: "Review a take",
    description: "Records a verdict on a take's current contact sheet: ok, fix (needs another take) or block (must not be in the reel), with notes saying what you saw. Empty or placeholder notes are refused; every take in the cut needs a review for QA's review and safety gates to pass. Look at get_take_sheet first.",
    inputSchema: { reel_id: z.string(), scene: z.number().int().min(1), take: z.number().int().min(1), verdict: z.enum(["ok", "fix", "block"]), notes: z.string().describe("What you saw: faces, bodies, text, anything unsafe or broken.") },
  }, guard(async ({ reel_id, scene, take, verdict, notes }: { reel_id: string; scene: number; take: number; verdict: string; notes: string }) => json(await backend.reviewTake(reel_id, scene, take, { verdict, notes, reviewer: "agent" }))));

  server.registerTool("list_reels", {
    title: "List reels",
    description: "The user's 20 most recent reels and quotes, newest first.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, guard(async () => json(await backend.listReels())));

  server.registerTool("redo_scene", {
    title: "Redo one scene (spends credit)",
    description: "SPENDS that scene's credit (its redoCredits in get_reel). Makes a new take of one scene of a finished reel; `change` adds a direction for this take only (e.g. 'same action, but at night'). When the take is ready it goes into the video and the reel is cut again; if the model fails, the credit comes back. Call only after the user said yes to this exact amount.",
    inputSchema: {
      reel_id: z.string(),
      scene: z.number().int().min(1).describe("Scene number, starting at 1."),
      credits: z.number().int().describe("Exactly the scene's redoCredits."),
      change: z.string().max(400).optional(),
      lip_sync: z.boolean().optional().describe("Make the person in the picture sing this part of the song (needs a song)."),
    },
    annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: true },
  }, guard(async ({ reel_id, scene, credits, change, lip_sync }: { reel_id: string; scene: number; credits: number; change?: string; lip_sync?: boolean }) =>
    json(await backend.redoScene(reel_id, scene, { credits, ...(change ? { change } : {}), ...(lip_sync === undefined ? {} : { lipSync: lip_sync }) }))));

  server.registerTool("recover_scene", {
    title: "Recover a refused scene (may spend credit)",
    description: "For a scene whose newest take a video model's filter refused (get_reel shows scenes[].recovery: what refused it, the next step and its credits). Only the offered step is accepted. 'reword' SPENDS the credit and needs `prompt`: the scene described again in plain words that keep the same scene and moment, written with the user; never disguise content a filter should refuse. 'cutaway' SPENDS the credit and keeps the singer's mouth out of shot. 'ask_for_other_image' is free and stops: the user picks another picture themselves; never alter a picture to get it past a filter. A failed take's credit comes back. Call a paid step only after the user said yes to this exact amount.",
    inputSchema: {
      reel_id: z.string(),
      scene: z.number().int().min(1).describe("Scene number, starting at 1."),
      step: z.enum(["reword", "alt_provider_same_image", "ask_for_other_image", "cutaway"]).describe("Exactly scenes[].recovery.next."),
      credits: z.number().int().describe("Exactly scenes[].recovery.credits (0 for ask_for_other_image)."),
      prompt: z.string().min(3).max(600).optional().describe("For reword: the new scene prompt."),
    },
    annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: true },
  }, guard(async ({ reel_id, scene, step, credits, prompt }: { reel_id: string; scene: number; step: string; credits: number; prompt?: string }) =>
    json(await backend.recoverScene(reel_id, scene, { step, credits, ...(prompt ? { prompt } : {}) }))));

  server.registerTool("select_take", {
    title: "Choose a take for a scene",
    description: "Free. Puts another finished take of a scene back in the video and cuts the reel again.",
    inputSchema: { reel_id: z.string(), scene: z.number().int().min(1), take: z.number().int().min(1) },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, guard(async ({ reel_id, scene, take }: { reel_id: string; scene: number; take: number }) => json(await backend.selectTake(reel_id, scene, take))));

  server.registerTool("list_templates", {
    title: "List video templates",
    description: "All video templates with a one-line summary and approximate length.",
    inputSchema: {},
  }, guard(async () => json(await backend.listTemplates())));

  server.registerTool("get_template", {
    title: "Get a template",
    description: "A template's scenes (what each shows and its cue words), the JSON Schema of its input, a complete example input that reproduces the original film, and moreExamples: complete inputs for other, fictional products showing how to adapt the template to any product (brand, logo, accent colour, screenshots or recordings, copy).",
    inputSchema: { template: z.string().describe("Template id from list_templates.") },
  }, guard(async ({ template }: { template: string }) => json(await backend.getTemplate(template))));

  server.registerTool("preview_frame", {
    title: "Preview one frame",
    description: "Voices the narration for timing and returns one still frame as an image, without a full render. Use it to check copy length and layout before render_video. Rate-limited per key.",
    inputSchema: {
      template: z.string(),
      input: z.record(z.string(), z.unknown()).describe("Template input (see get_template)."),
      at_seconds: z.number().min(0).optional().describe("Time to show; defaults to the template's poster frame."),
    },
  }, guard(async ({ template, input, at_seconds }: { template: string; input: Record<string, unknown>; at_seconds?: number }) => {
    const { jpegBase64, meta } = await backend.preview(template, input, at_seconds);
    return { content: [{ type: "image" as const, data: jpegBase64, mimeType: "image/jpeg" }, { type: "text" as const, text: JSON.stringify(meta) }] };
  }));

  server.registerTool("render_video", {
    title: "Render a video",
    description: "Queues a full render (voiceover, word timing, music, rendering, QuickTime copy, poster, captions). Returns the render id; poll get_render. Spends one render of the account's allowance (trial renders are watermarked).",
    inputSchema: {
      template: z.string(),
      input: z.record(z.string(), z.unknown()).describe("Template input (see get_template)."),
    },
  }, guard(async ({ template, input }: { template: string; input: Record<string, unknown> }) => json(await backend.createRender(template, input))));

  server.registerTool("get_script", {
    title: "Get the script to record",
    description: "The exact narration a voiced template will speak for this input, scene by scene and as plain text. To use your own voice, record this text in one take, in order, and pass the recording's https URL as input.voice.recording to render_video.",
    inputSchema: { template: z.string(), input: z.record(z.string(), z.unknown()).describe("Template input (see get_template).") },
  }, guard(async ({ template, input }: { template: string; input: Record<string, unknown> }) => json(await backend.script(template, input))));

  server.registerTool("render_reel", {
    title: "Render a reel",
    description: "One film made of chapters from several templates: each chapter is a template with its own input, cut to named scenes (voiced templates) or seconds, snapped to the beat of one music bed, joined with hard cuts; `narration` speaks a line over any chapter. Validates every chapter first. Spends one render per chapter. Poll get_render with the returned id.",
    inputSchema: {
      reel: z.object({
        title: z.string(),
        voice: z.object({ voice: z.string(), speed: z.number() }).optional(),
        bpm: z.number().optional(),
        music: z.enum(["generated", "none"]).optional(),
        dropAt: z.object({ chapter: z.number(), at: z.number().optional() }).optional(),
        chapters: z.array(z.object({
          template: z.string(),
          input: z.record(z.string(), z.unknown()),
          window: z.object({ scenes: z.array(z.string()).optional(), from: z.number().optional(), to: z.number().optional() }).optional(),
          narration: z.string().optional(),
        })),
      }).describe("Scene ids come from get_template(...).scenes."),
    },
  }, guard(async ({ reel }: { reel: unknown }) => json(await backend.createReel(reel))));

  server.registerTool("get_render", {
    title: "Get a render",
    description: "Status, stage and progress of a render; once succeeded, expiring download URLs for the MP4, QuickTime copy, poster and captions.",
    inputSchema: { render_id: z.string() },
  }, guard(async ({ render_id }: { render_id: string }) => json(await backend.getRender(render_id))));

  server.registerTool("get_account", {
    title: "Get account",
    description: "The key's plan (trial, pro or operator), renders used and remaining, and whether renders are watermarked.",
    inputSchema: {},
  }, guard(async () => json(await backend.account())));

  server.registerTool("upgrade", {
    title: "Get a subscription link",
    description: "A Stripe Checkout link for the paid plan (clean renders, monthly allowance). Give the link to the user to open and pay themselves.",
    inputSchema: {},
  }, guard(async () => json(await backend.upgrade())));

  server.registerTool("get_usage", {
    title: "Get usage",
    description: "This month's renders, rendered seconds, previews and the key's render limit.",
    inputSchema: {},
  }, guard(async () => json(await backend.usage())));

  return server;
}
