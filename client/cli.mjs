#!/usr/bin/env node
// Video Studio client: install the studio on this machine and connect your agents.
//   npx -y video-studio init [you@company.com]       install the studio locally (renders on this machine)
//   npx -y video-studio connect <claude-code|claude-desktop|codex|cursor|chatgpt|all>
//   npx -y video-studio mcp                           the MCP server for your agent (stdio)
//   npx -y video-studio start | stop                  the local studio server (mcp starts it on demand)
//   npx -y video-studio status                        install, plan, renders left, watermark
//   npx -y video-studio takeframe <url>               where Takeframe (the recorder) runs, for open_recorder
// Hosted studio (no local install):
//   npx -y video-studio setup you@company.com         sign up (free trial), save the key
//   npx -y video-studio login vs_...                  save an existing key
//   npx -y video-studio upgrade                       open Stripe Checkout for the paid plan
// Options: --url <studio URL> (or VIDEO_STUDIO_URL); VIDEO_STUDIO_API_KEY overrides the saved key;
// VIDEO_STUDIO_HOME moves ~/.video-studio; --hosted makes `mcp` use the hosted studio even when installed.
// init --from <folder|.tgz|app.json URL> installs from elsewhere; --link (with a folder) runs a checkout in place.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/** The hosted studio. Set this to the production URL before publishing the package. */
const DEFAULT_URL = "http://127.0.0.1:3990";
const HOME = process.env.VIDEO_STUDIO_HOME ?? path.join(os.homedir(), ".video-studio");
const CONFIG = path.join(HOME, "config.json");
const LOCAL_PORT = 3991;

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const value = argv[i + 1];
  argv.splice(i, 2);
  return value;
};
const toggle = (name) => {
  const i = argv.indexOf(`--${name}`);
  if (i >= 0) argv.splice(i, 1);
  return i >= 0;
};
const urlFlag = flag("url");
const fromFlag = flag("from");
const takeframeFlag = flag("takeframe");
const linkFlag = toggle("link");
const hostedFlag = toggle("hosted");
const [command, arg] = argv;

function readConfig() {
  try {
    return JSON.parse(readFileSync(CONFIG, "utf8"));
  } catch {
    return {};
  }
}
function writeConfig(next) {
  mkdirSync(path.dirname(CONFIG), { recursive: true, mode: 0o700 });
  writeFileSync(CONFIG, JSON.stringify(next, null, 2), { mode: 0o600 });
}
const config = readConfig();
const baseUrl = (urlFlag ?? process.env.VIDEO_STUDIO_URL ?? config.url ?? DEFAULT_URL).replace(/\/$/, "");
const apiKey = process.env.VIDEO_STUDIO_API_KEY ?? config.apiKey;
// Progress goes to stderr: under `mcp`, stdout belongs to the MCP protocol.
const err = (line) => process.stderr.write(`${line}\n`);
const step = (line) => err(`  ✓ ${line}`);

async function api(method, route, body, key = apiKey, base = baseUrl) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error?.message ?? `the studio answered ${response.status}`);
  return payload;
}

function needKey() {
  if (apiKey) return;
  err("No API key yet. Run: npx -y video-studio setup you@company.com");
  process.exit(1);
}

function openInBrowser(url) {
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    spawn(opener, args, { stdio: "ignore", detached: true }).unref();
  } catch {
    // Printing the link is enough.
  }
}

/** Runs a command to completion, its output on stderr; throws with a hint on failure. */
function sh(cmd, args, { cwd, env, hint } = {}) {
  const result = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", process.stderr, process.stderr] });
  if (result.error || result.status !== 0) throw new Error(`${path.basename(cmd)} ${args.slice(0, 3).join(" ")} failed${result.error ? `: ${result.error.message}` : ` (exit ${result.status})`}${hint ? `\n${hint}` : ""}`);
}
const has = (cmd, args = ["--version"]) => spawnSync(cmd, args, { stdio: "ignore" }).status === 0;

/* ---------------- local install ---------------- */

const KOKORO_PACKAGES = ["kokoro-onnx==0.6.1", "onnxruntime==1.30.0", "numpy==2.5.3", "soundfile==0.14.0", "espeakng-loader==0.2.4"];
const KOKORO_MODELS = [
  ["kokoro-v1.0.onnx", "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx", "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5"],
  ["voices-v1.0.bin", "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin", "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"],
  ["kokoro-v1.0-timestamped-q8.onnx", "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/onnx/model_quantized.onnx", "c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c"],
];
/** What the Docker image ships (scripts/pack-app.mjs builds the same list into the download). */
const APP_FILES = ["package.json", "package-lock.json", "tsconfig.json", "remotion.config.ts", "src", "public", "templates", "pipeline", "server", "python", "assets", "bin", "scripts", "examples", "client/cli.mjs", "client/package.json"];

const venvPython = (venv) => (process.platform === "win32" ? path.join(venv, "Scripts", "python.exe") : path.join(venv, "bin", "python"));
const appVersion = (app) => JSON.parse(readFileSync(path.join(app, "package.json"), "utf8")).version;

async function sha256(file) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

async function download(url, file, expected) {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok || !response.body) throw new Error(`download failed (${response.status}): ${url}`);
  const part = `${file}.part`;
  await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
  const actual = await sha256(part);
  if (actual !== expected) {
    rmSync(part, { force: true });
    throw new Error(`checksum mismatch for ${path.basename(file)} (expected ${expected}, got ${actual}); nothing was installed from it`);
  }
  renameSync(part, file);
}

/** The Chrome Headless Shell that `remotion browser ensure` put under the app, or null. */
function headlessShell(app) {
  const base = path.join(app, "node_modules", ".remotion", "chrome-headless-shell");
  const dirs = (at) => { try { return readdirSync(at, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; } };
  for (const platform of dirs(base)) {
    for (const dir of dirs(path.join(base, platform))) {
      for (const name of ["chrome-headless-shell", "chrome-headless-shell.exe"]) {
        const file = path.join(base, platform, dir, name);
        if (existsSync(file)) return file;
      }
    }
  }
  return null;
}

function checkFfmpeg() {
  const hint = { darwin: "brew install ffmpeg", win32: "winget install Gyan.FFmpeg", linux: "sudo apt install ffmpeg   (or your distribution's package)" }[process.platform] ?? "install ffmpeg from https://ffmpeg.org";
  const probe = (args) => spawnSync("ffmpeg", ["-hide_banner", ...args], { encoding: "utf8" });
  const filters = probe(["-filters"]);
  if (filters.error || filters.status !== 0) throw new Error(`ffmpeg is needed for sound mastering and was not found. Install it:\n    ${hint}`);
  const missing = ["alimiter", "tmix"].filter((f) => !new RegExp(`\\s${f}\\s`).test(filters.stdout));
  if (!/pcm_f32le/.test(probe(["-encoders"]).stdout)) missing.push("pcm_f32le");
  if (missing.length) throw new Error(`this ffmpeg lacks ${missing.join(", ")}; install a full build:\n    ${hint}`);
}

/** Puts the studio app in `app` (a staging folder): from a folder, a .tgz, or the hosted studio's download. */
async function fetchApp(from, app) {
  rmSync(app, { recursive: true, force: true });
  if (from && existsSync(from) && !from.endsWith(".tgz")) {
    const source = path.resolve(from);
    if (linkFlag) {
      // Development: run straight from a checkout (no copy, no npm install).
      symlinkSync(source, app, "dir");
      return { app, linked: true, version: appVersion(source) };
    }
    mkdirSync(app, { recursive: true });
    for (const item of APP_FILES) cpSync(path.join(source, item), path.join(app, item), { recursive: true });
    return { app, linked: false, version: appVersion(app) };
  }
  let archive = from && existsSync(from) ? path.resolve(from) : null;
  if (!archive) {
    const manifestUrl = from ?? `${baseUrl}/download/app.json`;
    const manifest = await (await fetch(manifestUrl)).json().catch(() => null);
    if (!manifest?.file || !/^[0-9a-f]{64}$/.test(manifest.sha256 ?? "")) throw new Error(`no app build at ${manifestUrl}`);
    archive = path.join(HOME, path.basename(manifest.file));
    err(`  downloading the studio ${manifest.version} (${Math.round(manifest.bytes / 1e6)} MB)…`);
    await download(new URL(manifest.file, manifestUrl).toString(), archive, manifest.sha256);
  }
  mkdirSync(app, { recursive: true });
  sh("tar", ["-xzf", archive, "-C", app]);
  if (archive.startsWith(HOME)) rmSync(archive, { force: true });
  return { app, linked: false, version: appVersion(app) };
}

/** Kokoro (the voice): reuse an existing verified install, or build one in HOME/kokoro. */
async function setupKokoro() {
  const works = (home) => {
    const python = venvPython(path.join(home, "venv"));
    return existsSync(python) && spawnSync(python, ["-c", "import kokoro_onnx, soundfile, numpy"], { stdio: "ignore" }).status === 0 ? python : null;
  };
  const verified = async (home) => {
    for (const [name, , hash] of KOKORO_MODELS) if (!existsSync(path.join(home, name)) || (await sha256(path.join(home, name))) !== hash) return false;
    return true;
  };
  for (const home of [process.env.KOKORO_HOME, path.join(HOME, "kokoro"), path.join(os.homedir(), ".cache", "kokoro-onnx")].filter(Boolean)) {
    const python = works(home);
    if (python && (await verified(home))) {
      step(`voice models verified (SHA-256) in ${home}`);
      return { kokoroHome: home, python };
    }
  }
  const home = path.join(HOME, "kokoro");
  const venv = path.join(home, "venv");
  mkdirSync(home, { recursive: true });
  if (!works(home)) {
    if (has("uv")) {
      sh("uv", ["venv", "--python", "3.12", venv]);
      sh("uv", ["pip", "install", "--python", venvPython(venv), ...KOKORO_PACKAGES]);
    } else {
      const python3 = process.platform === "win32" ? "py" : "python3";
      sh(python3, ["-m", "venv", venv], { hint: "Python 3.10+ is needed for the voice. Install uv (https://docs.astral.sh/uv/) and run init again; uv fetches Python itself." });
      sh(venvPython(venv), ["-m", "pip", "install", "--quiet", ...KOKORO_PACKAGES]);
    }
  }
  step("voice engine installed (Kokoro)");
  for (const [name, url, hash] of KOKORO_MODELS) {
    const file = path.join(home, name);
    if (existsSync(file) && (await sha256(file)) === hash) continue;
    err(`  downloading ${name}…`);
    await download(url, file, hash);
  }
  step("voice models downloaded and verified (SHA-256)");
  return { kokoroHome: home, python: venvPython(venv) };
}

const localEnv = (local) => ({
  ...(config.url && config.apiKey ? { STUDIO_UPSTREAM_URL: config.url, STUDIO_UPSTREAM_KEY: config.apiKey } : {}),
  ...(local.takeframeUrl ? { STUDIO_TAKEFRAME_URL: local.takeframeUrl } : {}),
  STUDIO_LOCAL: "1",
  STUDIO_HOST: "127.0.0.1",
  STUDIO_PORT: String(local.port),
  STUDIO_DATA_DIR: local.dataDir,
  KOKORO_HOME: local.kokoroHome,
  STUDIO_PYTHON: local.python,
});

async function init() {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 24) throw new Error(`the studio needs Node.js 24 or newer (this is ${process.version}). Install it from https://nodejs.org (or: nvm install 24), then run init again.`);
  err(`Installing Video Studio in ${HOME}`);
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  checkFfmpeg();
  step("ffmpeg has the filters the sound mastering needs");
  // Build next to the current install and swap at the end, so a failed update keeps the working one.
  const app = path.join(HOME, "app");
  const staging = path.join(HOME, "app.new");
  const { linked, version } = await fetchApp(fromFlag, staging);
  step(`studio ${version}${linked ? ` (linked to ${realpathSync(staging)})` : ""}`);
  if (!linked) {
    sh("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund"], { cwd: staging, hint: "npm could not install the studio's packages; check your network and run init again." });
    step("packages installed");
  }
  sh(process.execPath, [path.join(staging, "node_modules", "@remotion", "cli", "remotion-cli.js"), "browser", "ensure"], { cwd: staging });
  // The first launch of a freshly downloaded browser is slow on macOS (the system scans the new
  // binary) and can outlast the renderer's 25 s connect timeout. Launch it once here instead.
  const shell = headlessShell(staging);
  if (shell) spawnSync(shell, ["--version"], { stdio: "ignore", timeout: 120_000 });
  step("Chrome Headless Shell ready (renders and app capture)");
  sh(process.execPath, [path.join(staging, "node_modules", "playwright-core", "cli.js"), "install", "ffmpeg"], { cwd: staging });
  step("screen recorder ready");
  const { kokoroHome, python } = await setupKokoro();
  await stopServer(true);
  rmSync(app, { recursive: true, force: true });
  renameSync(staging, app);
  step(`installed in ${app}`);
  if (!existsSync(path.join(app, "licence-public.pem")) && !process.env.STUDIO_LICENCE_PUBLIC_KEY) err("  ! this build has no licence key: paid renders cannot be unlocked (rebuild with scripts/pack-app.mjs --url)");

  const email = arg ?? config.email;
  if (!config.apiKey && email) {
    // The account on the hosted studio: its checkout and licences unlock clean local renders.
    try {
      const result = await api("POST", "/v1/signup", { email }, null);
      Object.assign(config, { url: baseUrl, apiKey: result.apiKey, email: result.account.email });
      step(`account created for ${result.account.email}`);
    } catch (error) {
      err(`  ! no account created on ${baseUrl} (${error instanceof Error ? error.message : String(error)}); if you already have one: npx -y video-studio login vs_...`);
    }
  }

  const previous = config.local;
  const local = { app, node: process.execPath, port: previous?.port ?? LOCAL_PORT, dataDir: path.join(HOME, "data"), kokoroHome, python, version, apiKey: previous?.apiKey, takeframeUrl: takeframeFlag ?? previous?.takeframeUrl ?? null, installedAt: new Date().toISOString() };
  if (!local.apiKey) {
    const out = spawnSync(process.execPath, [path.join(app, "bin", "studio.ts"), "local-account", email ?? "you@localhost.localdomain"], { cwd: app, env: { ...process.env, ...localEnv(local) }, encoding: "utf8" });
    if (out.status !== 0) throw new Error(`could not create the local account: ${out.stderr.trim().split("\n").slice(-3).join("\n")}`);
    local.apiKey = JSON.parse(out.stdout.trim().split("\n").at(-1)).secret;
  }
  writeConfig({ ...config, local });
  step("local account ready (free trial: watermarked renders)");
  await ensureServer(local);
  step(`studio running at http://127.0.0.1:${local.port}`);
  console.log(`
Video Studio is installed. Connect your agents:

  npx -y video-studio connect all          (or: claude-code, claude-desktop, codex, cursor, chatgpt)

Then, in your project, ask: "Make a launch video of this codebase with Video Studio."`);
}

/* ---------------- the local server ---------------- */

const pidFile = () => path.join(HOME, "server.pid");

async function healthy(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
    return response.ok && (await response.json()).service === "video-studio";
  } catch {
    return false;
  }
}

/** Starts the local studio in the background unless it is already answering. */
async function ensureServer(local) {
  if (await healthy(local.port)) return;
  mkdirSync(path.join(HOME, "logs"), { recursive: true });
  const log = path.join(HOME, "logs", "server.log");
  const out = openSync(log, "a");
  const child = spawn(local.node, [path.join(local.app, "server", "main.ts")], { cwd: local.app, env: { ...process.env, ...localEnv(local) }, detached: true, stdio: ["ignore", out, out] });
  child.unref();
  writeFileSync(pidFile(), String(child.pid));
  for (let i = 0; i < 60; i += 1) {
    if (await healthy(local.port)) return;
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`the local studio did not start; see ${log}`);
}

async function stopServer(quiet = false) {
  let pid = null;
  try {
    pid = Number(readFileSync(pidFile(), "utf8"));
  } catch {
    // Not started by us.
  }
  if (pid) {
    try {
      process.kill(pid);
      if (!quiet) err(`stopped the local studio (pid ${pid})`);
    } catch {
      // Already gone.
    }
    rmSync(pidFile(), { force: true });
  } else if (!quiet) err("the local studio is not running");
}

/** The local server reads the hosted account key at start; restart it after the key changes. */
async function restartIfRunning() {
  if (!config.local || !(await healthy(config.local.port))) return;
  await stopServer(true);
  for (let i = 0; i < 20 && (await healthy(config.local.port)); i += 1) await new Promise((resolve) => setTimeout(resolve, 150));
  await ensureServer(config.local);
}

function localOrExit() {
  if (config.local && existsSync(path.join(config.local.app, "server", "main.ts"))) return config.local;
  err("Video Studio is not installed on this machine. Run: npx -y video-studio init");
  process.exit(1);
}

/* ---------------- connecting agents ---------------- */

/** How an agent starts the MCP server: the installed CLI under the Node that ran init (agents' PATH is often minimal). */
function mcpCommand() {
  if (config.local) return { command: config.local.node, args: [path.join(config.local.app, "client", "cli.mjs"), "mcp"] };
  return { command: "npx", args: ["-y", "video-studio", "mcp", ...(baseUrl === DEFAULT_URL ? [] : ["--url", baseUrl])] };
}

/** Adds the server to an agent's JSON config, keeping everything else (a .bak of the original is kept once). */
function mergeJson(file) {
  let current = {};
  if (existsSync(file)) {
    try {
      current = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw new Error(`${file} is not valid JSON; add this under "mcpServers" yourself:\n${JSON.stringify({ "video-studio": mcpCommand() }, null, 2)}`);
    }
    if (!existsSync(`${file}.bak`)) cpSync(file, `${file}.bak`);
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...current, mcpServers: { ...(current.mcpServers ?? {}), "video-studio": mcpCommand() } }, null, 2)}\n`);
}

const CLIENTS = {
  "claude-code": () => {
    const { command: cmd, args } = mcpCommand();
    if (!has("claude")) return `Claude Code CLI not found. When it is installed, run:\n    claude mcp add --scope user video-studio -- ${[cmd, ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}`;
    spawnSync("claude", ["mcp", "remove", "--scope", "user", "video-studio"], { stdio: "ignore" });
    sh("claude", ["mcp", "add", "--scope", "user", "video-studio", "--", cmd, ...args]);
    return "added to Claude Code (user scope: every project)";
  },
  "claude-desktop": () => {
    const dir = process.platform === "darwin" ? path.join(os.homedir(), "Library", "Application Support", "Claude")
      : process.platform === "win32" ? path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "Claude")
      : path.join(os.homedir(), ".config", "Claude");
    if (!existsSync(dir)) return "Claude Desktop not found (skipped)";
    const file = path.join(dir, "claude_desktop_config.json");
    mergeJson(file);
    return `added to ${file}; restart Claude Desktop`;
  },
  cursor: () => {
    const dir = path.join(os.homedir(), ".cursor");
    if (!existsSync(dir)) return "Cursor not found (skipped)";
    const file = path.join(dir, "mcp.json");
    mergeJson(file);
    return `added to ${file}`;
  },
  codex: () => {
    const { command: cmd, args } = mcpCommand();
    const dir = path.join(os.homedir(), ".codex");
    if (!existsSync(dir)) return "Codex not found (skipped)";
    const file = path.join(dir, "config.toml");
    const current = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (current && !existsSync(`${file}.bak`)) cpSync(file, `${file}.bak`);
    // Drop an earlier [mcp_servers.video-studio] table (up to the next table header), then append the current one.
    const kept = current.replace(/^\[mcp_servers\.(?:"video-studio"|video-studio)\][^\n]*\n(?:(?!\[)[^\n]*(?:\n|$))*/m, "").trimEnd();
    const block = `[mcp_servers.video-studio]\ncommand = ${JSON.stringify(cmd)}\nargs = [${args.map((a) => JSON.stringify(a)).join(", ")}]\nstartup_timeout_sec = 60\n`;
    writeFileSync(file, `${kept ? `${kept}\n\n` : ""}${block}`);
    return `added to ${file}`;
  },
  chatgpt: () => "ChatGPT connects only to MCP servers reachable over HTTPS (developer mode), not to programs on your machine; ChatGPT access is not available yet. Use Claude Code, Claude Desktop, Codex or Cursor.",
};

function connect(target) {
  const names = target === "all" ? Object.keys(CLIENTS) : [target];
  if (!names.every((n) => n in CLIENTS)) throw new Error(`usage: video-studio connect <${Object.keys(CLIENTS).join("|")}|all>`);
  if (!config.local && !apiKey) throw new Error("install the studio first: npx -y video-studio init");
  for (const name of names) {
    try {
      console.log(`${name}: ${CLIENTS[name]()}`);
    } catch (error) {
      console.log(`${name}: not connected: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  console.log(`\nThen, in your project, ask your agent: "Make a launch video of this codebase with Video Studio."`);
}

/* ---------------- commands ---------------- */

async function main() {
  switch (command) {
    case "init":
      return init();
    case "connect":
      return connect(arg ?? "all");
    case "start": {
      const local = localOrExit();
      await ensureServer(local);
      console.log(`the local studio is running at http://127.0.0.1:${local.port}`);
      return;
    }
    case "stop":
      return stopServer();
    case "takeframe": {
      const local = localOrExit();
      if (!/^https?:\/\/[^/]+/.test(arg ?? "")) throw new Error("usage: npx -y video-studio takeframe <Takeframe URL, e.g. https://takeframe.yourcompany.com>");
      config.local = { ...local, takeframeUrl: arg.replace(/\/$/, "") };
      writeConfig(config);
      await restartIfRunning();
      console.log(`open_recorder now opens ${config.local.takeframeUrl}`);
      return;
    }
    case "setup": {
      if (!arg) throw new Error("usage: npx -y video-studio setup you@company.com");
      const result = await api("POST", "/v1/signup", { email: arg }, null);
      Object.assign(config, { url: baseUrl, apiKey: result.apiKey, email: result.account.email });
      writeConfig(config);
      await restartIfRunning();
      console.log(`Signed up as ${result.account.email}. Your free trial: ${result.trial.renders} renders (watermarked); previews are free.`);
      console.log(`Your API key is saved in ${CONFIG} (keep it private; it is shown only once).`);
      console.log("Connect your agents: npx -y video-studio connect all");
      return;
    }
    case "login": {
      if (!arg?.startsWith("vs_")) throw new Error("usage: npx -y video-studio login vs_...");
      const account = await api("GET", "/v1/account", undefined, arg);
      Object.assign(config, { url: baseUrl, apiKey: arg, email: account.email ?? config.email });
      writeConfig(config);
      await restartIfRunning();
      console.log(`Saved. Plan: ${account.plan}.`);
      return;
    }
    case "status": {
      const describe = (account) => {
        const left = account.renders.remaining === null ? "unlimited" : `${account.renders.remaining} of ${account.renders.limit} renders left${account.renders.period === "month" ? " this month" : ""}`;
        return `${account.email ?? "operator key"} · ${account.plan} · ${left}${account.watermarked ? " · watermarked" : ""}`;
      };
      if (config.local) {
        const running = await healthy(config.local.port);
        console.log(`local studio ${config.local.version} in ${config.local.app} · ${running ? `running on port ${config.local.port}` : "stopped (starts with your agent)"}`);
        if (running) console.log(`  ${describe(await api("GET", "/v1/account", undefined, config.local.apiKey, `http://127.0.0.1:${config.local.port}`))}`);
      }
      if (apiKey) console.log(`hosted ${baseUrl}: ${describe(await api("GET", "/v1/account"))}`);
      if (!config.local && !apiKey) console.log("not installed. Run: npx -y video-studio init");
      return;
    }
    case "upgrade": {
      needKey();
      const { url } = await api("POST", "/v1/billing/checkout");
      console.log(`Complete your subscription here:\n  ${url}`);
      openInBrowser(url);
      return;
    }
    case "mcp": {
      if (config.local && !hostedFlag) return localMcp(localOrExit());
      needKey();
      await bridge();
      return;
    }
    default:
      console.log("usage: npx -y video-studio <init [email] | connect <agent|all> | mcp | start | stop | status | takeframe <url> | setup <email> | login <key> | upgrade>");
      process.exit(command ? 1 : 0);
  }
}

/** The installed studio's stdio MCP server, talking to the local server (started on demand). */
async function localMcp(local) {
  await ensureServer(local);
  const child = spawn(local.node, [path.join(local.app, "server", "mcp-stdio.ts")], {
    cwd: local.app,
    env: { ...process.env, STUDIO_API_URL: `http://127.0.0.1:${local.port}`, STUDIO_API_KEY: local.apiKey },
    stdio: "inherit",
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}

/** Stdio MCP server that relays every request to the hosted studio's /mcp endpoint, so tools stay defined in one place. */
async function bridge() {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const { Server } = await import("@modelcontextprotocol/sdk/server/index.js");
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { CallToolRequestSchema, ListToolsRequestSchema } = await import("@modelcontextprotocol/sdk/types.js");

  const remote = new Client({ name: "video-studio-bridge", version: "0.1.0" });
  await remote.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: { authorization: `Bearer ${apiKey}` } } }));
  const server = new Server(
    { name: "video-studio", version: "0.1.0" },
    { capabilities: { tools: {} }, instructions: remote.getInstructions() },
  );
  server.setRequestHandler(ListToolsRequestSchema, (request) => remote.listTools(request.params));
  server.setRequestHandler(CallToolRequestSchema, (request) => remote.callTool(request.params));
  await server.connect(new StdioServerTransport());
}

main().catch((error) => {
  err(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
