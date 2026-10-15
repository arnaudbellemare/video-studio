// Are.na import for the taste pool: one channel at a time, started by the person, read through Are.na's v3 API
// (https://www.are.na/developers). Public channels need no key; a private one uses the person's own personal access
// token (Authorization: Bearer), which is stored encrypted with the studio's secret and never shown back or logged.
// Images are fetched only over https from Are.na's own image hosts, redirects included, with a size cap.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

export const ARENA_API = "https://api.are.na";
/** Where Are.na serves image files: resized versions, and originals. */
export const ARENA_IMAGE_HOSTS = ["images.are.na", "d2w9rnfcy7mm78.cloudfront.net"];
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const PER_PAGE = 100;

export class ArenaError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** A channel's slug (or id) from what a person pastes: "slug", "user/slug" or an are.na channel link. */
export function channelSlug(input: string): string {
  let text = input.trim();
  try {
    const url = new URL(text);
    if (!/(^|\.)are\.na$/.test(url.hostname)) throw new ArenaError(400, "invalid_channel", "that link is not an Are.na channel");
    text = url.pathname;
  } catch (error) {
    if (error instanceof ArenaError) throw error;
  }
  const slug = text.split("/").filter(Boolean).at(-1) ?? "";
  if (!/^[a-z0-9][a-z0-9-]{0,199}$/i.test(slug)) throw new ArenaError(400, "invalid_channel", "give a channel link, like https://www.are.na/someone/a-channel");
  return slug.toLowerCase();
}

/* ---------------- the person's token, encrypted at rest ---------------- */

const keyFrom = (secret: Buffer) => createHash("sha256").update(secret).update("arena-token-v1").digest();

export function sealToken(secret: Buffer, token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}

export function openToken(secret: Buffer, sealed: string): string {
  const [iv, tag, body] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

/* ---------------- reading a channel ---------------- */

export type ArenaImage = { id: string; title: string; url: string };
type Block = { id?: number | string; type?: string; title?: string | null; image?: { src?: string; medium?: { src?: string }; large?: { src?: string } } };

/** The Image blocks of a channel, up to `max`, newest first as Are.na orders them. */
export async function channelImages(fetcher: typeof fetch, slug: string, token: string | null, max: number): Promise<ArenaImage[]> {
  const images: ArenaImage[] = [];
  for (let page = 1; images.length < max; page += 1) {
    const url = `${ARENA_API}/v3/channels/${encodeURIComponent(slug)}/contents?per=${PER_PAGE}&page=${page}`;
    let response: Response;
    try {
      response = await fetcher(url, { headers: token ? { authorization: `Bearer ${token}` } : {}, redirect: "manual", signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new ArenaError(502, "arena_unreachable", "Are.na could not be reached; try again");
    }
    if (response.status === 401 || response.status === 403) throw new ArenaError(403, "arena_private", token ? "your Are.na key cannot read that channel" : "that channel is private: connect your Are.na key first");
    if (response.status === 404) throw new ArenaError(404, "arena_not_found", `Are.na has no channel "${slug}" you can read`);
    if (response.status === 429) throw new ArenaError(429, "arena_busy", "Are.na is limiting requests; try again in a minute");
    if (!response.ok) throw new ArenaError(502, "arena_failed", `Are.na answered ${response.status}`);
    const body = (await response.json().catch(() => null)) as { data?: Block[]; meta?: { next_page?: number | null } } | null;
    for (const block of body?.data ?? []) {
      if (block.type !== "Image") continue;
      const src = block.image?.medium?.src ?? block.image?.large?.src ?? block.image?.src;
      if (!src) continue;
      images.push({ id: String(block.id ?? images.length), title: (block.title ?? "").slice(0, 100) || `Are.na ${block.id ?? ""}`.trim(), url: src });
      if (images.length >= max) break;
    }
    if (!body?.meta?.next_page) break;
  }
  return images;
}

const allowed = (url: URL) => url.protocol === "https:" && ARENA_IMAGE_HOSTS.includes(url.hostname);

/**
 * Downloads one image to `file`: https only, from Are.na's image hosts only (each redirect is checked the same way),
 * at most 15 MB, and it must be served as an image. Returns false (skipped) for anything else.
 */
export async function downloadImage(fetcher: typeof fetch, src: string, file: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  for (let hops = 0; hops <= 3; hops += 1) {
    if (!allowed(url)) return false;
    let response: Response;
    try {
      response = await fetcher(url.href, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
    } catch {
      return false;
    }
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      if (!next) return false;
      url = new URL(next, url);
      continue;
    }
    if (!response.ok || !/^image\//.test(response.headers.get("content-type") ?? "")) return false;
    if (Number(response.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) return false;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES || !bytes.length) return false;
    writeFileSync(file, bytes);
    return true;
  }
  return false;
}
