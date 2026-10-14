#!/usr/bin/env node
// Builds the app archive that `video-studio init` downloads: the same files the Docker
// image ships, plus the client CLI. Serve the output folder with STUDIO_APP_DIST=<dir>
// (GET /download/app.json, GET /download/<file>).
//   node scripts/pack-app.mjs [outDir] --url <hosted studio URL> | --licence-public-key <pem file>
// The build pins the hosted studio's licence public key (licence-public.pem), so local
// installs can verify the licences that unlock unwatermarked renders.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const hostedUrl = option("url");
const keyFile = option("licence-public-key");
const out = path.resolve(args[0] ?? path.join(root, "dist"));
const publicKey = keyFile ? readFileSync(keyFile, "utf8")
  : hostedUrl ? (await (await fetch(`${hostedUrl.replace(/\/$/, "")}/v1/licence/public-key`)).json()).publicKey
  : null;
if (!publicKey?.includes("BEGIN PUBLIC KEY")) {
  console.error("give --url <hosted studio> or --licence-public-key <file>: without the licence key, installs can never unlock paid renders");
  process.exit(1);
}
const keyDir = mkdtempSync(path.join(os.tmpdir(), "pack-app-"));
writeFileSync(path.join(keyDir, "licence-public.pem"), publicKey);
const { version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
export const APP_FILES = ["package.json", "package-lock.json", "tsconfig.json", "remotion.config.ts", "src", "public", "templates", "pipeline", "server", "python", "assets", "bin", "scripts", "examples", "client/cli.mjs", "client/package.json"];

mkdirSync(out, { recursive: true });
const file = `video-studio-app-${version}.tgz`;
execFileSync("tar", ["-czf", path.join(out, file), "--exclude", "__pycache__", "--exclude", ".DS_Store", "-C", root, ...APP_FILES, "-C", keyDir, "licence-public.pem"], { stdio: "inherit" });
rmSync(keyDir, { recursive: true, force: true });
const bytes = readFileSync(path.join(out, file));
const manifest = { version, file, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
writeFileSync(path.join(out, "app.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest));
