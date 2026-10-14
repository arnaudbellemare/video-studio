// Takeframe, the recorder: people record a flow by hand there, then the studio takes the
// result in, from a share link (<takeframe>/v/<id>) or from the export Takeframe saves
// to Downloads (takeframe-<w>x<h>.mp4). Local installs only.
import { createWriteStream, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const SHARE_ID = "[A-Za-z0-9]{12}";
const SHARE_LINK = new RegExp(`^(https?://[^/?#]+)/(?:v|embed|api/shares)/(${SHARE_ID})(?:/video)?/?(?:[?#].*)?$`);
const EXPORT_NAME = /^(?:takeframe-\d+x\d+|video-transparent-\d+x\d+)(?: ?\(\d+\))?\.(?:mp4|webm)$/;
const MAX_BYTES = 500 * 1024 * 1024;

/** The video behind a Takeframe share link, or null when the link is not one. */
export function shareVideoUrl(link: string): string | null {
  const match = SHARE_LINK.exec(String(link).trim());
  return match ? `${match[1]}/api/shares/${match[2]}/video` : null;
}

/** Downloads a share's video to `file` (size-capped); the caller checks what it is. */
export async function downloadShare(videoUrl: string, file: string, fetcher: typeof fetch = fetch): Promise<void> {
  const response = await fetcher(videoUrl, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok || !response.body) throw new Error(`Takeframe answered ${response.status} for ${videoUrl}`);
  if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("the shared video is over 500 MB");
  let seen = 0;
  const capped = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).map((chunk: Buffer) => {
    seen += chunk.length;
    if (seen > MAX_BYTES) throw new Error("the shared video is over 500 MB");
    return chunk;
  });
  await pipeline(capped, createWriteStream(file));
}

/** The newest Takeframe export in `dir` saved within `withinMs`, or null. */
export function latestExport(dir = path.join(os.homedir(), "Downloads"), withinMs = 6 * 3600_000): string | null {
  let best: { file: string; at: number } | null = null;
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  for (const name of names) {
    if (!EXPORT_NAME.test(name)) continue;
    const file = path.join(dir, name);
    const at = statSync(file).mtimeMs;
    if (Date.now() - at <= withinMs && (!best || at > best.at)) best = { file, at };
  }
  return best?.file ?? null;
}
