// Files: uploads go to R2 in 10 MB parts through this Worker (under Cloudflare's 100 MB request limit, so a
// 200 MB video still fits), each file's kind is read from its first bytes, and the page and the video models
// read files through signed, expiring links that end in the file's extension (MiniMax checks it).
import type { Key } from "./auth.ts";
import { fits, fitsStore, reserveOps, storageRefusal } from "./budget.ts";
import { type Env, HttpError, networkOf, newId, now, readBytes } from "./env.ts";

export const PART_BYTES = 10 * 1024 * 1024;
const MAX_BYTES = { image: 25 * 1024 * 1024, audio: 25 * 1024 * 1024, video: 200 * 1024 * 1024 } as const;
const LINK_SECONDS = 24 * 3600;
/** Uploads a key may have open at once, and how long one may stay open before the sweep removes it. */
const OPEN_UPLOADS = 3;
const STALE_UPLOAD_HOURS = 24;
/** Bytes reserved for a model's clip before its size is known (Hailuo clips are a few MB). */
const CLIP_RESERVE = 100 * 1024 * 1024;
/** Reads of template previews one network can make in a month (each play is a read or a few). */
const PREVIEW_OPS_PER_NETWORK = 20_000;
/** ISO media brands accepted as video (anything else with an ftyp box is refused). */
const VIDEO_BRANDS = new Set(["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "qt  ", "3gp4", "3gp5", "3gp6", "dash", "MSNV", "mmp4"]);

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
    if (!VIDEO_BRANDS.has(brand)) return null;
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
  const want = new TextEncoder().encode(await hmac(env.SIGNING_SECRET, `${name}|${exp}`));
  const given = new TextEncoder().encode(sig);
  if (!(exp > Date.now() / 1000) || given.length !== want.length || !crypto.subtle.timingSafeEqual(given, want)) throw new HttpError(403, "bad_signature", "link expired or invalid");
  const match = /^(med_[0-9a-f]{16})\.([a-z0-9]{2,4})$/.exec(name);
  const row = match ? await env.DB.prepare("SELECT ext, status, key_id, EXISTS (SELECT 1 FROM template_previews p WHERE p.media_id = media.id) AS preview FROM media WHERE id = ?").bind(match[1]).first<{ ext: string; status: string; key_id: string; preview: number }>() : null;
  if (!match || !row || row.status !== "ready" || row.ext !== match[2]) throw new HttpError(404, "not_found", "no such file");
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const [from, to] = range ? [Number(range[1]), range[2] ? Number(range[2]) : null] : [0, null];
  if (range && to !== null && to < from) return new Response(null, { status: 416 });
  // Counted against the file's owner; a template's preview, which every visitor plays, against the visitor's network
  // (its own smaller share), so no one can play a preview in a loop until the store's month is used up.
  if (row.preview) await reserveOps(env, "B", 1, `net:${networkOf(request.headers.get("cf-connecting-ip") ?? "unknown")}`, PREVIEW_OPS_PER_NETWORK);
  else await reserveOps(env, "B", 1, row.key_id);
  const object = await env.MEDIA.get(objectKey(match[1]), range ? { range: to !== null ? { offset: from, length: to - from + 1 } : { offset: from } } : undefined).catch((error: unknown) => {
    // R2 refuses a range that starts past the end of the object.
    if (range) return "unsatisfiable" as const;
    throw error;
  });
  if (object === "unsatisfiable") return new Response(null, { status: 416 });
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
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM media WHERE key_id = ? AND status = 'uploading' AND source = 'upload'").bind(key.id).first<{ n: number }>();
  if ((open?.n ?? 0) >= OPEN_UPLOADS) throw new HttpError(429, "too_many_uploads", `finish your other uploads first (at most ${OPEN_UPLOADS} at once)`);
  const id = newId("med");
  // The row reserves the bytes (only if they fit) before anything is written to R2. The kind is set from the
  // bytes when the upload completes; "video" here only reserves the largest limit.
  // The open-uploads limit is counted in the same statement, so uploads started all at once cannot pass it.
  const reserved = await env.DB.prepare(
    `INSERT INTO media (id, key_id, kind, ext, name, bytes, source, status, created_at) SELECT ?1, ?2, 'video', 'bin', ?3, ?4, 'upload', 'uploading', ?5
     WHERE ${fits(4, 2)} AND (SELECT COUNT(*) FROM media WHERE key_id = ?2 AND status = 'uploading' AND source = 'upload') < ?6`,
  ).bind(id, key.id, name, bytes, now(), OPEN_UPLOADS).run();
  if (reserved.meta.changes !== 1) {
    const still = await env.DB.prepare("SELECT COUNT(*) AS n FROM media WHERE key_id = ? AND status = 'uploading' AND source = 'upload'").bind(key.id).first<{ n: number }>();
    if ((still?.n ?? 0) >= OPEN_UPLOADS) throw new HttpError(429, "too_many_uploads", `finish your other uploads first (at most ${OPEN_UPLOADS} at once)`);
    throw await storageRefusal(env, key.id, bytes);
  }
  try {
    await reserveOps(env, "A", 1, key.id);
    const upload = await env.MEDIA.createMultipartUpload(objectKey(id));
    await env.DB.prepare("UPDATE media SET upload_id = ? WHERE id = ?").bind(upload.uploadId, id).run();
  } catch (error) {
    await env.DB.prepare("DELETE FROM media WHERE id = ?").bind(id).run();
    throw error;
  }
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
  // Refuse a wrong size before reading the body into memory.
  const declared = Number(request.headers.get("content-length") ?? expected);
  if (declared !== expected) throw new HttpError(400, "invalid_part", `part ${partNumber} must be ${expected} bytes, got ${declared}`);
  // Each part is written once: sending it again would only spend operations (a failed send is not recorded).
  if (await env.DB.prepare("SELECT 1 FROM upload_parts WHERE media_id = ? AND part = ?").bind(id, partNumber).first()) throw new HttpError(409, "part_received", `part ${partNumber} is already uploaded`);
  await reserveOps(env, "A", 1, key.id);
  const data = await readBytes(request.body, expected);
  if (data.byteLength !== expected) throw new HttpError(400, "invalid_part", `part ${partNumber} must be ${expected} bytes, got ${data.byteLength}`);
  const part = await env.MEDIA.resumeMultipartUpload(objectKey(id), row.upload_id as string).uploadPart(partNumber, data);
  await env.DB.prepare("INSERT OR IGNORE INTO upload_parts (media_id, part) VALUES (?, ?)").bind(id, partNumber).run();
  return { partNumber: part.partNumber, etag: part.etag };
}

/** Finishes an upload, checks what the bytes are, and refuses (and deletes) anything that is not an accepted kind or is too big for its kind. */
export async function completeUpload(env: Env, key: Key, id: string, body: unknown, origin: string) {
  const row = await uploading(env, key, id);
  const parts = (body as { parts?: unknown })?.parts;
  const count = Math.ceil(row.bytes / PART_BYTES);
  // Exactly parts 1 to n, once each, each with the etag its upload answered.
  const valid = Array.isArray(parts) && parts.length === count && parts.every((p, i) => p && typeof p === "object" && (p as { partNumber?: unknown }).partNumber === i + 1 && typeof (p as { etag?: unknown }).etag === "string" && ((p as { etag: string }).etag.length > 0) && (p as { etag: string }).etag.length <= 200);
  if (!valid) throw new HttpError(400, "invalid_parts", `send every part's { partNumber, etag }, parts 1 to ${count} in order`);
  await reserveOps(env, "A", 1, key.id);
  let object: R2Object;
  try {
    object = await env.MEDIA.resumeMultipartUpload(objectKey(id), row.upload_id as string).complete((parts as { partNumber: number; etag: string }[]).map(({ partNumber, etag }) => ({ partNumber, etag })));
  } catch {
    // A wrong etag or a part that never arrived: R2 refuses, and the upload can be finished again with the right ones.
    throw new HttpError(400, "invalid_parts", "those parts do not match what was uploaded; send each part's etag as its upload answered");
  }
  await env.DB.prepare("DELETE FROM upload_parts WHERE media_id = ?").bind(id).run();
  await reserveOps(env, "B", 1, key.id);
  const head = await env.MEDIA.get(objectKey(id), { range: { offset: 0, length: 16 } });
  const what = head ? sniff(new Uint8Array(await head.arrayBuffer())) : null;
  if (!what || row.bytes > MAX_BYTES[what.kind] || object.size !== row.bytes) {
    await env.MEDIA.delete(objectKey(id));
    await env.DB.prepare("DELETE FROM media WHERE id = ?").bind(id).run();
    if (!what) throw new HttpError(415, "unsupported_media", "upload a PNG, JPEG, WebP or GIF picture, an MP3, WAV, M4A, OGG or FLAC song, or an MP4, MOV or WebM video");
    throw new HttpError(413, "too_large", `${what.kind === "video" ? "videos" : "pictures and songs"} are limited to ${MAX_BYTES[what.kind] / 1024 / 1024} MB`);
  }
  await env.DB.prepare("UPDATE media SET kind = ?, ext = ?, status = 'ready', upload_id = NULL WHERE id = ?").bind(what.kind, what.ext, id).run();
  return mediaView(env, origin, { ...row, kind: what.kind, ext: what.ext });
}

/**
 * Stores bytes the Worker produced (a take's clip) as one of the key's files. Room is reserved first (the
 * declared size, else a clip's worth), then the row takes the stored size.
 */
export async function storeMedia(env: Env, keyId: string, body: ReadableStream | ArrayBuffer, ext: string, kind: MediaKind, name: string, source: "take" | "reel" | "upload", declaredBytes?: number): Promise<string> {
  const id = newId("med");
  const reserve = declaredBytes && declaredBytes > 0 ? declaredBytes : CLIP_RESERVE;
  // A take is what a provider has already made and been paid for: it counts against the whole store's limits only,
  // never the key's own share, so a full library can never turn a delivered clip into a refund.
  const paidFor = source === "take";
  const reserved = await env.DB.prepare(`INSERT INTO media (id, key_id, kind, ext, name, bytes, source, status, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'uploading', ?8 WHERE ${paidFor ? fitsStore(6) : fits(6, 2)}`)
    .bind(id, keyId, kind, ext, name, reserve, source, now()).run();
  if (reserved.meta.changes !== 1) throw paidFor ? new HttpError(503, "monthly_limit", "slopacc's file storage is full right now; try again later") : await storageRefusal(env, keyId, reserve);
  try {
    await reserveOps(env, "A", 1, paidFor ? null : keyId);
    const object = await env.MEDIA.put(objectKey(id), body, { httpMetadata: { contentType: TYPES[ext] } });
    await env.DB.prepare("UPDATE media SET bytes = ?, status = 'ready' WHERE id = ?").bind(object.size, id).run();
  } catch (error) {
    await deleteMedia(env, id);
    throw error;
  }
  return id;
}

/** Removes a file and its row (R2 deletes are free). */
export async function deleteMedia(env: Env, id: string): Promise<void> {
  await env.MEDIA.delete(objectKey(id));
  await env.DB.batch([env.DB.prepare("DELETE FROM upload_parts WHERE media_id = ?").bind(id), env.DB.prepare("DELETE FROM media WHERE id = ?").bind(id)]);
}

/** Window of bytes fetched at once when a file's header is read piece by piece (see rangeReader). */
const READ_WINDOW = 65_536;

/**
 * Reads a stored file a few bytes at a time for a header parser (mp4.ts), fetching 64 KB windows from R2 and
 * answering the small reads from them, each fetch counted as one Class B operation against the file's owner.
 */
export function rangeReader(env: Env, media: Pick<MediaRow, "id" | "key_id" | "bytes">): (offset: number, length: number) => Promise<Uint8Array | null> {
  const windows = new Map<number, Uint8Array>();
  let fetches = 0;
  const window = async (start: number) => {
    const cached = windows.get(start);
    if (cached) return cached;
    if (++fetches > 64) throw new HttpError(400, "invalid_media", "this file's header is too scattered to read");
    await reserveOps(env, "B", 1, media.key_id);
    const object = await env.MEDIA.get(objectKey(media.id), { range: { offset: start, length: Math.min(READ_WINDOW, Number(media.bytes) - start) } });
    const bytes = object ? new Uint8Array(await object.arrayBuffer()) : new Uint8Array(0);
    windows.set(start, bytes);
    return bytes;
  };
  return async (offset, length) => {
    if (offset >= Number(media.bytes) || length <= 0) return new Uint8Array(0);
    const end = Math.min(offset + length, Number(media.bytes));
    // A long read (a sample table) is fetched as it is; short ones come from their window.
    if (end - offset > READ_WINDOW) {
      if (++fetches > 64) throw new HttpError(400, "invalid_media", "this file's header is too scattered to read");
      await reserveOps(env, "B", 1, media.key_id);
      const object = await env.MEDIA.get(objectKey(media.id), { range: { offset, length: end - offset } });
      return object ? new Uint8Array(await object.arrayBuffer()) : null;
    }
    const out = new Uint8Array(end - offset);
    for (let at = offset; at < end;) {
      const start = Math.floor(at / READ_WINDOW) * READ_WINDOW;
      const bytes = await window(start);
      const take = Math.min(end, start + bytes.length) - at;
      if (take <= 0) return out.slice(0, at - offset);
      out.set(bytes.subarray(at - start, at - start + take), at - offset);
      at += take;
    }
    return out;
  };
}

/** Aborts uploads left open past STALE_UPLOAD_HOURS (aborting is free) so their parts stop taking room. */
export async function removeStaleUploads(env: Env, limit = 10): Promise<number> {
  const before = new Date(Date.now() - STALE_UPLOAD_HOURS * 3600_000).toISOString();
  const rows = (await env.DB.prepare("SELECT id, upload_id FROM media WHERE status = 'uploading' AND created_at < ? ORDER BY created_at LIMIT ?").bind(before, limit).all<{ id: string; upload_id: string | null }>()).results;
  for (const row of rows) {
    if (row.upload_id) await env.MEDIA.resumeMultipartUpload(objectKey(row.id), row.upload_id).abort().catch(() => undefined);
    await deleteMedia(env, row.id);
  }
  return rows.length;
}

/** One of the key's ready files, or a 400 naming what was expected. */
export async function ownMedia(env: Env, key: Key, ref: string, kind?: MediaKind): Promise<MediaRow> {
  const id = /^media:(med_[0-9a-f]{16})$/.exec(ref)?.[1] ?? (/^med_[0-9a-f]{16}$/.test(ref) ? ref : null);
  const row = id ? await env.DB.prepare("SELECT * FROM media WHERE id = ? AND key_id = ? AND status = 'ready'").bind(id, key.id).first<MediaRow>() : null;
  if (!row || (kind && row.kind !== kind)) throw new HttpError(400, "invalid_media", `${ref} is not one of your ${kind ? `${kind === "audio" ? "song" : kind === "image" ? "picture" : "video"}s` : "files"}`);
  return row;
}

export async function mediaView(env: Env, origin: string, row: Pick<MediaRow, "id" | "kind" | "ext" | "name" | "source" | "created_at">) {
  // The page gets a same-origin path (it works under any host); only the video models get absolute links.
  return { id: row.id, ref: `media:${row.id}`, kind: row.kind, name: row.name, source: row.source, url: await fileLink(env, "", row), createdAt: row.created_at };
}

export async function listMedia(env: Env, key: Key, origin: string, limit = 48) {
  const rows = await env.DB.prepare("SELECT * FROM media WHERE key_id = ? AND status = 'ready' ORDER BY created_at DESC LIMIT ?").bind(key.id, limit).all<MediaRow>();
  return Promise.all(rows.results.map((row) => mediaView(env, origin, row)));
}

/** The largest file an AI app may send inline (base64 in the MCP request); links take the usual limits. */
export const INLINE_MAX_BYTES = 12 * 1024 * 1024;

/**
 * A file brought in by an AI app (the MCP server): either its bytes (base64) or a public https link fetched here,
 * at most three redirects, each https. Checked like an upload: its real type from its bytes, the per-kind size
 * limit and the person's storage room. Needs the rights statement.
 */
export async function importMedia(env: Env, key: Key, input: { name?: unknown; data?: unknown; url?: unknown }, origin: string) {
  const name = (typeof input.name === "string" && input.name.trim() ? input.name.trim() : "upload").slice(0, 120);
  let bytes: Uint8Array;
  if (typeof input.data === "string" && input.data) {
    const clean = input.data.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
    if (clean.length > Math.ceil(INLINE_MAX_BYTES / 3) * 4) throw new HttpError(413, "too_large", `inline files are at most ${INLINE_MAX_BYTES / 1024 / 1024} MB; send a link instead`);
    try { bytes = Uint8Array.from(atob(clean), (c) => c.charCodeAt(0)); } catch { throw new HttpError(400, "invalid_request", "data must be base64"); }
  } else if (typeof input.url === "string" && input.url) {
    let target = input.url;
    let response: Response | null = null;
    for (let hop = 0; hop < 4; hop += 1) {
      let parsed: URL;
      try { parsed = new URL(target); } catch { throw new HttpError(400, "invalid_request", "url must be a valid https link"); }
      if (parsed.protocol !== "https:") throw new HttpError(400, "invalid_request", "only https links");
      response = await fetch(parsed, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
      const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (!next) break;
      target = new URL(next, parsed).href;
      response = null;
    }
    if (!response || !response.ok || !response.body) throw new HttpError(400, "fetch_failed", "that link could not be downloaded");
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > MAX_BYTES.video) throw new HttpError(413, "too_large", "that file is too large");
    bytes = await readBytes(response.body, MAX_BYTES.video, response.headers.get("content-length"));
  } else {
    throw new HttpError(400, "invalid_request", "send the file as data (base64) or a url");
  }
  const type = sniff(bytes.slice(0, 64));
  if (!type) throw new HttpError(415, "unsupported_type", "that is not a picture, song or video slopacc can use (JPG, PNG, WebP, GIF, MP3, WAV, M4A, OGG, FLAC, MP4, MOV)");
  if (bytes.byteLength > MAX_BYTES[type.kind]) throw new HttpError(413, "too_large", `${type.kind}s are at most ${MAX_BYTES[type.kind] / 1024 / 1024} MB`);
  const id = await storeMedia(env, key.id, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, type.ext, type.kind, name, "upload", bytes.byteLength);
  const row = await env.DB.prepare("SELECT * FROM media WHERE id = ?").bind(id).first<MediaRow>();
  return mediaView(env, origin, row as MediaRow);
}
