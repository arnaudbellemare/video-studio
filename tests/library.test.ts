// The media library and capture_app through the public HTTP seam (real server,
// real SQLite, real files). Replaced seam: the render pipeline (needs Chrome and
// Kokoro); the stand-in records which file each media: reference resolved to.
// The capture test drives a real headless browser and is skipped without one.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createHandler } from "../server/api.ts";
import { chromePath } from "../server/capture.ts";
import { openDb } from "../server/db.ts";
import { createKey } from "../server/keys.ts";
import { ensureLibrary } from "../server/library.ts";
import { run, settings } from "../pipeline/env.ts";
import { existsSync } from "node:fs";
import { Studio } from "../server/service.ts";

// A few bytes that sniff as MP4.
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(40)]);
// 1x1 PNG.
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a2dd2e5a0000000049454e44ae426082", "hex");

let dataDir: string;
let files: string;
let downloads: string;
const opened: string[] = [];
const servers: Server[] = [];
let local: string;
let hosted: string;
let studio: Studio;
/** What the stand-in runner saw: resolved file for each media: ref, by render id. */
const resolved = new Map<string, Record<string, string | null>>();

const runner = async (_template: string, input: unknown, outDir: string, _progress?: unknown, options?: { resolveMedia?: (ref: string) => string | null }) => {
  const refs = JSON.stringify(input).match(/media:med_[0-9a-f]{16}/g) ?? [];
  resolved.set(path.basename(outDir), Object.fromEntries(refs.map((ref) => [ref, options?.resolveMedia?.(ref) ?? null])));
  await mkdir(outDir, { recursive: true });
  const at = (name: string) => path.join(outDir, name);
  for (const name of ["video.mp4", "video-quicktime.mp4", "poster.jpg", "manifest.json"]) await writeFile(at(name), "fake");
  return { outputs: { video: at("video.mp4"), quicktime: at("video-quicktime.mp4"), poster: at("poster.jpg"), captionsSrt: null, captionsVtt: null, manifest: at("manifest.json") }, durationInFrames: 300, fps: 30, seconds: 10, wordTiming: null };
};

const listen = async (handler: Parameters<typeof createServer>[1]) => {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
};

before(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "studio-library-"));
  files = await mkdtemp(path.join(os.tmpdir(), "studio-library-files-"));
  downloads = await mkdtemp(path.join(os.tmpdir(), "studio-library-downloads-"));
  const db = openDb(dataDir);
  const common = { dataDir, previewsPerHour: 5, urlTtlSeconds: 600, runner };
  studio = new Studio(db, { ...common, publicUrl: "http://127.0.0.1", local: true, takeframeUrl: "https://takeframe.test/", downloadsDir: downloads, openUrl: (url) => opened.push(url) });
  local = await listen(createHandler(studio));
  hosted = await listen(createHandler(new Studio(db, { ...common, publicUrl: "http://127.0.0.1" })));
});

after(async () => {
  await studio.whenIdle();
  for (const server of servers) await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dataDir, { recursive: true, force: true });
  await rm(files, { recursive: true, force: true });
  await rm(downloads, { recursive: true, force: true });
});

const api = (base: string, secret: string, method: string, route: string, body?: unknown) =>
  fetch(`${base}${route}`, {
    method,
    headers: { authorization: `Bearer ${secret}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

type Item = { id: string; ref: string; kind: string; name: string; source: string };

test("an imported file becomes a media: reference that renders resolve to the stored copy", async () => {
  const secret = createKey(studio.db, "lib", null).secret;
  const logo = path.join(files, "logo.png");
  await writeFile(logo, PNG);
  const response = await api(local, secret, "POST", "/v1/media/import", { path: logo, name: "Logo" });
  assert.equal(response.status, 201);
  const item = (await response.json()) as Item;
  assert.match(item.ref, /^media:med_[0-9a-f]{16}$/);
  assert.deepEqual([item.kind, item.name, item.source], ["image", "Logo", "import"]);
  const listed = (await (await api(local, secret, "GET", "/v1/media")).json()) as { media: Item[] };
  assert.deepEqual(listed.media.map((m) => m.ref), [item.ref]);

  const render = await api(local, secret, "POST", "/v1/renders", { template: "keynote-launch", input: { brand: { name: "Tallyfox", logo: item.ref } } });
  assert.equal(render.status, 202, JSON.stringify(await render.clone().json()));
  await studio.whenIdle();
  const file = resolved.get(((await render.json()) as { id: string }).id)?.[item.ref];
  assert.ok(file, "the runner can resolve the reference");
  assert.ok(file.startsWith(path.join(dataDir, "media")), "it points into the library, not the original file");
  assert.deepEqual(await readFile(file), PNG);
});

test("files that are not images or videos are refused, whatever their name", async () => {
  const secret = createKey(studio.db, "lib-bad", null).secret;
  const fake = path.join(files, "notes.png");
  await writeFile(fake, "just some text");
  const response = await api(local, secret, "POST", "/v1/media/import", { path: fake });
  assert.equal(response.status, 400);
  assert.equal(((await response.json()) as { error: { code: string } }).error.code, "invalid_media");
  assert.equal((await api(local, secret, "POST", "/v1/media/import", { path: "relative/logo.png" })).status, 400, "relative paths are refused");
  assert.equal((await api(local, secret, "POST", "/v1/media/import", { path: path.join(files, "missing.png") })).status, 400, "a missing file is an input error");
});

test("a key cannot see or render another key's media", async () => {
  const owner = createKey(studio.db, "owner", null).secret;
  const other = createKey(studio.db, "other", null).secret;
  const logo = path.join(files, "owned.png");
  await writeFile(logo, PNG);
  const item = (await (await api(local, owner, "POST", "/v1/media/import", { path: logo })).json()) as Item;
  assert.deepEqual(((await (await api(local, other, "GET", "/v1/media")).json()) as { media: Item[] }).media, []);
  const render = await api(local, other, "POST", "/v1/renders", { template: "keynote-launch", input: { brand: { name: "Tallyfox", logo: item.ref } } });
  await studio.whenIdle();
  assert.equal(resolved.get(((await render.json()) as { id: string }).id)?.[item.ref], null, "another key's reference resolves to nothing");
});

test("a hosted studio never reads the server's disk or opens its URLs", async () => {
  const secret = createKey(studio.db, "hosted", null).secret;
  const logo = path.join(files, "hosted.png");
  await writeFile(logo, PNG);
  for (const [route, body] of [["/v1/media/import", { path: logo }], ["/v1/media/capture", { url: "http://127.0.0.1:1/" }], ["/v1/media/import-recording", {}], ["/v1/recorder", {}]] as const) {
    const response = await api(hosted, secret, "POST", route, body);
    assert.equal(response.status, 403, route);
    assert.equal(((await response.json()) as { error: { code: string } }).error.code, "local_only");
  }
  const playbook = (await (await api(hosted, secret, "GET", "/v1/playbook")).json()) as { playbook: string };
  assert.match(playbook.playbook, /capture_app/, "the playbook is available everywhere");
});

let chrome: string | null = null;
try {
  chrome = chromePath();
} catch {
  chrome = null;
}

test("capture_app clicks through a running app and saves screenshots and a recording", { skip: chrome ? false : "Chrome Headless Shell not installed" }, async () => {
  const app = await listen((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><title>Tallyfox</title><body style="font:32px sans-serif;padding:40px">
      <h1 id="title">Inbox</h1><input name="q" placeholder="Search"><button onclick="document.getElementById('title').textContent='Created: '+document.querySelector('input').value">New project</button></body>`);
  });
  const { key, secret } = createKey(studio.db, "capture", null);
  const response = await api(local, secret, "POST", "/v1/media/capture", {
    url: app,
    viewport: { width: 800, height: 600 },
    pace: 100,
    steps: [
      { do: "screenshot", name: "empty" },
      { do: "type", target: "input[name=q]", text: "Launch plan", delayMs: 0 },
      { do: "click", target: "text=New project" },
      { do: "screenshot", name: "created" },
    ],
  });
  assert.equal(response.status, 201, JSON.stringify(await response.clone().json()));
  const { media } = (await response.json()) as { media: (Item & { capture: string })[] };
  assert.deepEqual(media.map((m) => [m.name, m.kind, m.capture, m.source]), [
    ["empty", "image", "screenshot", "capture"],
    ["created", "image", "screenshot", "capture"],
    ["session", "video", "recording", "capture"],
  ]);
  const shots = await Promise.all(media.slice(0, 2).map((m) => readFile(path.join(dataDir, "media", key.id, `${m.id}.png`))));
  assert.notDeepEqual(shots[0], shots[1], "the click changed the page between the two screenshots");
  const bad = await api(local, secret, "POST", "/v1/media/capture", { url: "http://127.0.0.1:1/" });
  assert.equal(bad.status, 422, "an app that is not running is a capture error, not a crash");
});

test("a Takeframe share link imports the shared video; other links are refused", async () => {
  const takeframe = await listen((req, res) => {
    if (req.url === "/api/shares/abcDEF123456/video") {
      res.writeHead(200, { "content-type": "video/mp4" });
      res.end(MP4);
    } else res.writeHead(404).end();
  });
  const secret = createKey(studio.db, "share", null).secret;
  const response = await api(local, secret, "POST", "/v1/media/import", { url: `${takeframe}/v/abcDEF123456`, name: "Onboarding take" });
  assert.equal(response.status, 201, JSON.stringify(await response.clone().json()));
  const item = (await response.json()) as Item;
  assert.deepEqual([item.kind, item.source, item.name], ["video", "takeframe", "Onboarding take"]);
  assert.equal((await api(local, secret, "POST", "/v1/media/import", { url: `${takeframe}/v/zzzzzzzzzzzz` })).status, 422, "a share that is gone is an import error");
  assert.equal((await api(local, secret, "POST", "/v1/media/import", { url: "https://example.com/some/page" })).status, 400, "only Takeframe share links are fetched");
});

test("import_recording takes the newest Takeframe export from Downloads", async () => {
  const secret = createKey(studio.db, "recording", null).secret;
  assert.equal((await api(local, secret, "POST", "/v1/media/import-recording")).status, 404, "nothing exported yet");
  const { utimes } = await import("node:fs/promises");
  const old = path.join(downloads, "takeframe-1920x1080.mp4");
  const fresh = path.join(downloads, "takeframe-1920x1080 (1).mp4");
  await writeFile(old, MP4);
  await writeFile(fresh, MP4);
  await writeFile(path.join(downloads, "holiday.mp4"), MP4);
  const earlier = new Date(Date.now() - 600_000);
  await utimes(old, earlier, earlier);
  const response = await api(local, secret, "POST", "/v1/media/import-recording");
  assert.equal(response.status, 201);
  const item = (await response.json()) as Item & { from: string };
  assert.equal(item.from, fresh, "the newest export wins; other videos in Downloads are ignored");
  assert.deepEqual([item.kind, item.source], ["video", "takeframe"]);
});

test("open_recorder opens Takeframe's editor in the browser", async () => {
  const secret = createKey(studio.db, "recorder", null).secret;
  const response = await api(local, secret, "POST", "/v1/recorder");
  assert.equal(response.status, 200);
  assert.deepEqual(opened, ["https://takeframe.test/en/editor"]);
  assert.match(((await response.json()) as { next: string }).next, /import_recording/);
});

test("an imported MP3 is fitted to a video and comes back as a new video in the library", { skip: existsSync(settings().python) ? false : "no Python environment for the track analysis" }, async () => {
  const secret = createKey(studio.db, "fit", null).secret;
  const ffmpeg = settings().ffmpeg;
  const clip = path.join(files, "cuts.mp4");
  const colors = ["red", "blue", "green", "white"];
  await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...colors.flatMap((c) => ["-f", "lavfi", "-t", "2", "-i", `color=c=${c}:s=320x180:r=30`]),
    "-filter_complex", `${colors.map((_, i) => `[${i}:v]`).join("")}concat=n=${colors.length}:v=1:a=0[v]`, "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", clip]);
  const song = path.join(files, "song.mp3");
  await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "aevalsrc='0.1*(sin(2*PI*220*t)+sin(2*PI*330*t)) + 0.3*sin(2*PI*60*t)*exp(-12*mod(t,0.5))':s=44100:d=20", "-c:a", "libmp3lame", "-b:a", "192k", song]);
  const video = (await (await api(local, secret, "POST", "/v1/media/import", { path: clip })).json()) as Item;
  const music = (await (await api(local, secret, "POST", "/v1/media/import", { path: song, name: "Theme" })).json()) as Item;
  assert.deepEqual([video.kind, music.kind], ["video", "audio"], "the MP3 is recognised as audio by its content");
  const response = await api(local, secret, "POST", "/v1/music/fit", { video: video.ref, music: music.ref, payoffAt: 4 });
  assert.equal(response.status, 201, JSON.stringify(await response.clone().json()));
  const body = (await response.json()) as { media: Item; fit: { bpm: number; duration: number; onBeat: number } };
  assert.equal(body.media.kind, "video");
  assert.equal(body.media.source, "fit");
  assert.ok(Math.abs(body.fit.duration - 8) < 0.2, `the video keeps its length (got ${body.fit.duration})`);
  assert.ok(body.fit.bpm >= 90 && body.fit.bpm <= 150, `a tempo was found (got ${body.fit.bpm})`);
  const image = path.join(files, "not-music.png");
  await writeFile(image, PNG);
  const picture = (await (await api(local, secret, "POST", "/v1/media/import", { path: image })).json()) as Item;
  assert.equal((await api(local, secret, "POST", "/v1/music/fit", { video: video.ref, music: picture.ref })).status, 400, "an image is not music");
  assert.equal((await api(local, secret, "POST", "/v1/music/fit", { video: "rnd_00000000", music: music.ref })).status, 404, "an unknown render is not found");
});

test("a library created before audio keeps its files and accepts audio after the upgrade", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "studio-library-migrate-"));
  try {
    const db = openDb(dir);
    const { key } = createKey(db, "old", null);
    db.exec(`DROP TABLE IF EXISTS media; CREATE TABLE media (id TEXT PRIMARY KEY, key_id TEXT NOT NULL REFERENCES api_keys(id), name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('image', 'video')), file TEXT NOT NULL, source TEXT NOT NULL, bytes INTEGER NOT NULL, created_at TEXT NOT NULL);`);
    db.prepare("INSERT INTO media VALUES ('med_0123456789abcdef', ?, 'logo', 'image', 'med_0123456789abcdef.png', 'import', 10, '2026-09-01T00:00:00Z')").run(key.id);
    assert.throws(() => db.prepare("INSERT INTO media VALUES ('med_1111111111111111', ?, 'song', 'audio', 'x.mp3', 'import', 10, '2026-09-01T00:00:00Z')").run(key.id), /CHECK/, "the old table refuses audio");
    ensureLibrary(db);
    const rows = db.prepare("SELECT id, kind FROM media").all() as { id: string; kind: string }[];
    assert.deepEqual(rows.map((r) => [r.id, r.kind]), [["med_0123456789abcdef", "image"]], "the existing file survives");
    db.prepare("INSERT INTO media VALUES ('med_1111111111111111', ?, 'song', 'audio', 'x.mp3', 'import', 10, '2026-09-01T00:00:00Z')").run(key.id);
    ensureLibrary(db);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM media").get() as { n: number }).n, 2, "running it again changes nothing");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("open_in_takeframe hands a video and its fitted song to Takeframe through signed links", { skip: existsSync(settings().python) ? false : "no Python environment for the track analysis" }, async () => {
  const secret = createKey(studio.db, "handoff", null).secret;
  const ffmpeg = settings().ffmpeg;
  const clip = path.join(files, "handoff.mp4");
  await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-t", "3", "-i", "color=c=red:s=320x180:r=30", "-f", "lavfi", "-t", "3", "-i", "color=c=blue:s=320x180:r=30",
    "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v]", "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", clip]);
  const song = path.join(files, "handoff.mp3");
  await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "aevalsrc='0.1*sin(2*PI*220*t) + 0.3*sin(2*PI*60*t)*exp(-12*mod(t,0.5))':s=44100:d=20", "-c:a", "libmp3lame", "-b:a", "192k", song]);
  const video = (await (await api(local, secret, "POST", "/v1/media/import", { path: clip })).json()) as Item;
  const music = (await (await api(local, secret, "POST", "/v1/media/import", { path: song, name: "Theme.mp3" })).json()) as Item;
  opened.length = 0;
  const response = await api(local, secret, "POST", "/v1/takeframe/open", { video: video.ref, music: music.ref, aspectRatio: "9:16" });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const body = (await response.json()) as { opened: string; handoff: string; fit: { trimStart: number; duration: number } };
  assert.deepEqual(opened, [body.opened], "Takeframe is opened in the browser");
  assert.ok(body.opened.startsWith("https://takeframe.test/en/editor?handoff="), body.opened);
  assert.equal(decodeURIComponent(body.opened.split("handoff=")[1]), body.handoff);

  // Takeframe (another origin, no key) reads the handoff, then the video and the song it points to.
  // (The test studio's public URL has no port; its links are served by the test server.)
  const served = (link: string) => link.replace("http://127.0.0.1/", `${local}/`);
  const handoffResponse = await fetch(served(body.handoff));
  assert.equal(handoffResponse.status, 200);
  assert.equal(handoffResponse.headers.get("access-control-allow-origin"), "*", "readable from Takeframe's origin");
  const handoff = (await handoffResponse.json()) as { format: string; version: number; aspectRatio: string; video: { url: string; name: string }; music: { url: string; trimStart: number; duration: number; volume: number; fadeOut: number; keepOriginalAudio: boolean } };
  assert.deepEqual([handoff.format, handoff.version, handoff.aspectRatio], ["video-studio-handoff", 1, "9:16"]);
  assert.equal(handoff.music.trimStart, body.fit.trimStart, "the song arrives placed where the fit put it");
  assert.ok(Math.abs(handoff.music.duration - 6) < 0.2, `the song spans the video (got ${handoff.music.duration})`);
  assert.equal(handoff.music.keepOriginalAudio, false, "a silent video does not keep its (empty) sound");
  const songResponse = await fetch(served(handoff.music.url));
  assert.equal(songResponse.headers.get("content-type"), "audio/mpeg");
  assert.equal((await readFile(song)).length, Buffer.from(await songResponse.arrayBuffer()).length, "the song itself is served");
  assert.equal((await fetch(served(handoff.video.url))).headers.get("content-type"), "video/mp4");

  // A tampered or foreign link opens nothing.
  const tampered = handoff.music.url.replace(/sig=[^&]+/, "sig=AAAA");
  assert.equal((await fetch(served(tampered))).status, 403);
});
