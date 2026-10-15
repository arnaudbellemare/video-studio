// Files: uploads go to R2 in 10 MB parts through this Worker (under Cloudflare's 100 MB request limit, so a
// 200 MB video still fits), each file's kind is read from its first bytes, and the page and the video models
// read files through signed, expiring links that end in the file's extension (MiniMax checks it).
import type { Key } from "./auth.ts";
import { type Env, HttpError, newId, now } from "./env.ts";

export const PART_BYTES = 10 * 1024 * 1024;
const MAX_BYTES = { image: 25 * 1024 * 1024, audio: 25 * 1024 * 1024, video: 200 * 1024 * 1024 } as const;
const LINK_SECONDS = 24 * 3600;

export type MediaKind = "image" | "audio" | "video";
export type MediaRow = { id: string; key_id: string; kind: MediaKind; ext: string; name: string; bytes: number; source: string; status: string; upload_id: string | null; created_at: string };

const objectKey = (id: string) => `media/${id}`;
const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", flac: "audio/flac", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm" };

/** What a file is from its first bytes, or null when it is none of the accepted kinds. */
export function sniff(head: Uint8Array): { kind: MediaKind; ext: string } | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...head.slice(from, to));
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: "image", ext: "jpg" };
  if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return { kind: "image", ext: "png" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { kind: "image", ext: "webp" };
  if (ascii(0, 4) === "GIF8") return { kind: "image", ext: "gif" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return { kind: "audio", ext: "wav" };
  if (ascii(0, 3) === "ID3" || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return { kind: "audio", ext: "mp3" };
  if (ascii(0, 4) === "OggS") return { kind: "audio", ext: "ogg" };
  if (ascii(0, 4) === "fLaC") return { kind: "audio", ext: "flac" };
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "M4A " || brand === "M4B ") return { kind: "audio", ext: "m4a" };
    return { kind: "video", ext: brand === "qt  " ? "mov" : "mp4" };
  }
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return { kind: "video", ext: "webm" };
  return null;
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return btoa(String.fromCharCode(...signature)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** A signed link to one of the key's files on this Worker's own address: /v1/files/<id>.<ext>?exp=&sig=. */
export async function fileLink(env: Env, origin: string, media: { id: string; ext: string }): Promise<string> {
  const name = `${media.id}.${media.ext}`;
  const exp = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  return `${origin}/v1/files/${name}?exp=${exp}&sig=${await hmac(env.SIGNING_SECRET, `${name}|${exp}`)}`;
}

/** Streams a file behind a signed link, honouring a byte Range so videos can seek. */
export async function serveFile(env: Env, request: Request, name: string): Promise<Response> {
  const url = new URL(request.url);
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig") ?? "";
  if (!(exp > Date.now() / 1000) || sig !== (await hmac(env.SIGNING_SECRET, `${name}|${exp}`))) throw new HttpError(403, "bad_signature", "link expired or invalid");
  const match = /^(med_[0-9a-f]{16})\.([a-z0-9]{2,4})$/.exec(name);
  const row = match ? await env.DB.prepare("SELECT ext, status FROM media WHERE id = ?").bind(match[1]).first<{ ext: string; status: string }>() : null;
  if (!match || !row || row.status !== "ready" || row.ext !== match[2]) throw new HttpError(404, "not_found", "no such file");
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const object = await env.MEDIA.get(objectKey(match[1]), range ? { range: range[2] ? { offset: Number(range[1]), length: Number(range[2]) - Number(range[1]) + 1 } : { offset: Number(range[1]) } } : undefined);
  if (!object) throw new HttpError(404, "not_found", "no such file");
  const headers = new Headers({ "content-type": TYPES[row.ext] ?? "application/octet-stream", "accept-ranges": "bytes", "cache-control": "private, max-age=3600", "access-control-allow-origin": "*" });
  if (range && object.range && "offset" in object.range) {
    const start = object.range.offset ?? 0;
    const length = object.range.length ?? object.size - start;
    headers.set("content-range", `bytes ${start}-${start + length - 1}/${object.size}`);
    headers.set("content-length", String(length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set("content-length", String(object.size));
  return new Response(object.body, { status: 200, headers });
}

/** Starts an upload: a media row and an R2 multipart upload; the browser then sends `parts` parts of PART_BYTES. */
export async function startUpload(env: Env, key: Key, body: unknown) {
  const input = body as { name?: unknown; bytes?: unknown };
  const name = typeof input?.name === "string" && input.name.trim() ? input.name.trim().slice(0, 120) : "upload";
  const bytes = Number(input?.bytes);
  if (!Number.isInteger(bytes) || bytes <= 0 || bytes > MAX_BYTES.video) throw new HttpError(400, "invalid_size", `bytes must be a whole number up to ${MAX_BYTES.video}`);
  const id = newId("med");
  const upload = await env.MEDIA.createMultipartUpload(objectKey(id));
  // The kind is set from the bytes when the upload completes; "video" here only reserves the largest limit.
  await env.DB.prepare("INSERT INTO media (id, key_id, kind, ext, name, bytes, source, status, upload_id, created_at) VALUES (?, ?, 'video', 'bin', ?, ?, 'upload', 'uploading', ?, ?)").bind(id, key.id, name, bytes, upload.uploadId, now()).run();
  return { id, partBytes: PART_BYTES, parts: Math.ceil(bytes / PART_BYTES) };
}

async function uploading(env: Env, key: Key, id: string): Promise<MediaRow> {
  const row = await env.DB.prepare("SELECT * FROM media WHERE id = ? AND key_id = ?").bind(id, key.id).first<MediaRow>();
  if (!row || row.status !== "uploading" || !row.upload_id) throw new HttpError(404, "not_found", `no upload ${id} in progress`);
  return row;
}

export async function uploadPart(env: Env, key: Key, id: string, partNumber: number, request: Request) {
  const row = await uploading(env, key, id);
  const parts = Math.ceil(row.bytes / PART_BYTES);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > parts) throw new HttpError(400, "invalid_part", `part must be 1 to ${parts}`);
  const expected = partNumber < parts ? PART_BYTES : row.bytes - PART_BYTES * (parts - 1);
  const data = await request.arrayBuffer();
  if (data.byteLength !== expected) throw new HttpError(400, "invalid_part", `part ${partNumber} must be ${expected} bytes, got ${data.byteLength}`);
  const part = await env.MEDIA.resumeMultipartUpload(objectKey(id), row.upload_id as string).uploadPart(partNumber, data);
  return { partNumber: part.partNumber, etag: part.etag };
}

/** Finishes an upload, checks what the bytes are, and refuses (and deletes) anything that is not an accepted kind or is too big for its kind. */
export async function completeUpload(env: Env, key: Key, id: string, body: unknown, origin: string) {
  const row = await uploading(env, key, id);
  const parts = (body as { parts?: { partNumber: number; etag: string }[] })?.parts;
  if (!Array.isArray(parts) || parts.length !== Math.ceil(row.bytes / PART_BYTES)) throw new HttpError(400, "invalid_parts", "send every part's { partNumber, etag }");
  await env.MEDIA.resumeMultipartUpload(objectKey(id), row.upload_id as string).complete(parts);
  const head = await env.MEDIA.get(objectKey(id), { range: { offset: 0, length: 16 } });
  const what = head ? sniff(new Uint8Array(await head.arrayBuffer())) : null;
  if (!what || row.bytes > MAX_BYTES[what.kind]) {
    await env.MEDIA.delete(objectKey(id));
    await env.DB.prepare("DELETE FROM media WHERE id = ?").bind(id).run();
    if (!what) throw new HttpError(415, "unsupported_media", "upload a PNG, JPEG, WebP or GIF picture, an MP3, WAV, M4A, OGG or FLAC song, or an MP4, MOV or WebM video");
    throw new HttpError(413, "too_large", `${what.kind === "video" ? "videos" : "pictures and songs"} are limited to ${MAX_BYTES[what.kind] / 1024 / 1024} MB`);
  }
  await env.DB.prepare("UPDATE media SET kind = ?, ext = ?, status = 'ready', upload_id = NULL WHERE id = ?").bind(what.kind, what.ext, id).run();
  return mediaView(env, origin, { ...row, kind: what.kind, ext: what.ext });
}

/** Stores bytes the Worker produced (a take's clip) as one of the key's files. */
export async function storeMedia(env: Env, keyId: string, body: ReadableStream | ArrayBuffer, ext: string, kind: MediaKind, name: string, source: "take" | "reel"): Promise<string> {
  const id = newId("med");
  const object = await env.MEDIA.put(objectKey(id), body, { httpMetadata: { contentType: TYPES[ext] } });
  await env.DB.prepare("INSERT INTO media (id, key_id, kind, ext, name, bytes, source, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'ready', ?)").bind(id, keyId, kind, ext, name, object.size, source, now()).run();
  return id;
}

/** One of the key's ready files, or a 400 naming what was expected. */
export async function ownMedia(env: Env, key: Key, ref: string, kind?: MediaKind): Promise<MediaRow> {
  const id = /^media:(med_[0-9a-f]{16})$/.exec(ref)?.[1] ?? (/^med_[0-9a-f]{16}$/.test(ref) ? ref : null);
  const row = id ? await env.DB.prepare("SELECT * FROM media WHERE id = ? AND key_id = ? AND status = 'ready'").bind(id, key.id).first<MediaRow>() : null;
  if (!row || (kind && row.kind !== kind)) throw new HttpError(400, "invalid_media", `${ref} is not one of your ${kind ? `${kind === "audio" ? "song" : kind === "image" ? "picture" : "video"}s` : "files"}`);
  return row;
}

export async function mediaView(env: Env, origin: string, row: Pick<MediaRow, "id" | "kind" | "ext" | "name" | "source" | "created_at">) {
  return { id: row.id, ref: `media:${row.id}`, kind: row.kind, name: row.name, source: row.source, url: await fileLink(env, origin, row), createdAt: row.created_at };
}

export async function listMedia(env: Env, key: Key, origin: string, limit = 48) {
  const rows = await env.DB.prepare("SELECT * FROM media WHERE key_id = ? AND status = 'ready' ORDER BY created_at DESC LIMIT ?").bind(key.id, limit).all<MediaRow>();
  return Promise.all(rows.results.map((row) => mediaView(env, origin, row)));
}
