// The reference bank, as on slop.cc: a person's named pictures, each with a role (person, location, wardrobe, prop or
// style), that the director assigns to scenes, at most SCENE_REFERENCES per scene, sent to the video model as image
// references. It fills from the person's own pictures or from an Are.na channel (v3 API, https://www.are.na/developers):
// public channels need no key; for private ones the person may save their own personal access token, kept encrypted
// with a key derived from SIGNING_SECRET, never shown back or logged. Are.na images are fetched only over https from
// Are.na's image hosts (each redirect checked the same way), at most 15 MB, and must be real image bytes.
import { z } from "zod";
import type { Key } from "./auth.ts";
import { type Env, HttpError, newId, now, readBytes } from "./env.ts";
import { fileLink, ownMedia, sniff, storeMedia } from "./media.ts";
import { listStarters } from "./starters.ts";

export const REF_ROLES = ["character", "place", "wardrobe", "prop", "style"] as const;
export type RefRole = (typeof REF_ROLES)[number];
/** slop.cc's cap: image references a scene may send to the video model. */
export const SCENE_REFERENCES = 9;
export const MAX_REFS = 60;
const ARENA_API = "https://api.are.na";
const ARENA_IMAGE_HOSTS = ["images.are.na", "d2w9rnfcy7mm78.cloudfront.net"];
const ARENA_IMPORT_MAX = 30;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

const refName = z.string().trim().min(1).max(40).regex(/^[\p{L}\p{N}][\p{L}\p{N} '’._-]*$/u, "names are letters, numbers, spaces and ' . _ -");

type RefRow = { id: string; key_id: string; media_id: string; name: string; role: RefRole; position: number; lead: number; everywhere: number; origin: string; created_at: string };

export async function listRefs(env: Env, key: Key) {
  const rows = (await env.DB.prepare("SELECT r.*, m.ext FROM refs r JOIN media m ON m.id = r.media_id WHERE r.key_id = ? ORDER BY r.lead DESC, r.position, r.created_at").bind(key.id).all<RefRow & { ext: string }>()).results;
  const arena = Boolean(await env.DB.prepare("SELECT 1 FROM arena_keys WHERE key_id = ?").bind(key.id).first());
  return {
    refs: await Promise.all(rows.map(async (r) => ({ id: r.id, ref: `media:${r.media_id}`, url: await fileLink(env, "", { id: r.media_id, ext: r.ext }), name: r.name, role: r.role, lead: Boolean(r.lead), everywhere: Boolean(r.everywhere), position: r.position, origin: r.origin }))),
    roles: REF_ROLES, perScene: SCENE_REFERENCES, max: MAX_REFS, arena: { connected: arena }, starters: listStarters(),
  };
}

/** A name not yet used in this key's bank: the wanted one, else with " 2", " 3"… */
async function freeName(env: Env, key: Key, wanted: string): Promise<string> {
  const base = (refName.safeParse(wanted).success ? wanted.trim() : "Reference").slice(0, 36);
  for (let n = 1; n < 1000; n += 1) {
    const name = n === 1 ? base : `${base} ${n}`;
    if (!(await env.DB.prepare("SELECT 1 FROM refs WHERE key_id = ? AND name = ? COLLATE NOCASE").bind(key.id, name).first())) return name;
  }
  return `${base} ${newId("r", 6)}`;
}

async function insertRef(env: Env, key: Key, mediaId: string, name: string, role: RefRole, origin: string) {
  const id = newId("ref");
  // The bank's limit and the next position are read in the insert itself, so references added all at once cannot
  // pass the limit.
  const added = await env.DB.prepare(
    `INSERT INTO refs (id, key_id, media_id, name, role, position, lead, origin, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, (SELECT COALESCE(MAX(position), -1) + 1 FROM refs WHERE key_id = ?2), 0, ?6, ?7
     WHERE (SELECT COUNT(*) FROM refs WHERE key_id = ?2) < ?8`,
  ).bind(id, key.id, mediaId, name, role, origin, now(), MAX_REFS).run();
  if (added.meta.changes !== 1) throw new HttpError(409, "refs_full", `your reference bank holds at most ${MAX_REFS} pictures`);
  return id;
}

const addSchema = z.object({ media: z.string(), name: refName, role: z.enum(REF_ROLES) }).strict();

/** Adds one of the key's own pictures to its bank. */
export async function addRef(env: Env, key: Key, input: unknown) {
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const media = await ownMedia(env, key, parsed.data.media, "image");
  if (await env.DB.prepare("SELECT 1 FROM refs WHERE key_id = ? AND name = ? COLLATE NOCASE").bind(key.id, parsed.data.name).first()) throw new HttpError(409, "name_taken", `you already have a reference named ${parsed.data.name}`);
  const id = await insertRef(env, key, media.id, parsed.data.name, parsed.data.role, "upload");
  return { id };
}

const editSchema = z.object({ name: refName.optional(), role: z.enum(REF_ROLES).optional(), lead: z.boolean().optional(), everywhere: z.boolean().optional(), media: z.string().optional(), position: z.number().int().min(0).max(1000).optional() }).strict();

export async function editRef(env: Env, key: Key, id: string, input: unknown) {
  const parsed = editSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const row = await env.DB.prepare("SELECT * FROM refs WHERE id = ? AND key_id = ?").bind(id, key.id).first<RefRow>();
  if (!row) throw new HttpError(404, "not_found", `no reference ${id}`);
  const p = parsed.data;
  if (p.name && p.name.toLowerCase() !== row.name.toLowerCase() && (await env.DB.prepare("SELECT 1 FROM refs WHERE key_id = ? AND name = ? COLLATE NOCASE").bind(key.id, p.name).first())) throw new HttpError(409, "name_taken", `you already have a reference named ${p.name}`);
  // A replaced picture must be one of the person's own.
  const media = p.media ? (await ownMedia(env, key, p.media, "image")).id : row.media_id;
  const statements = [env.DB.prepare("UPDATE refs SET name = ?, role = ?, position = ?, media_id = ?, everywhere = ? WHERE id = ?").bind(p.name ?? row.name, p.role ?? row.role, p.position ?? row.position, media, p.everywhere === undefined ? row.everywhere : p.everywhere ? 1 : 0, id)];
  // One lead per bank (slop.cc's "project lead").
  if (p.lead === true) statements.unshift(env.DB.prepare("UPDATE refs SET lead = 0 WHERE key_id = ?").bind(key.id));
  if (p.lead !== undefined) statements.push(env.DB.prepare("UPDATE refs SET lead = ? WHERE id = ?").bind(p.lead ? 1 : 0, id));
  await env.DB.batch(statements);
  return { id };
}

/** Removes a reference from the bank (the picture stays in the person's files). */
export async function deleteRef(env: Env, key: Key, id: string) {
  const done = await env.DB.prepare("DELETE FROM refs WHERE id = ? AND key_id = ?").bind(id, key.id).run();
  if (done.meta.changes !== 1) throw new HttpError(404, "not_found", `no reference ${id}`);
  return { deleted: id };
}

/** The bank as the director and the planner see it: names, roles and pictures. */
export async function bankForPlanning(env: Env, key: Key): Promise<{ name: string; image: string; kind: RefRole; lead: boolean; everywhere: boolean }[]> {
  const rows = (await env.DB.prepare("SELECT name, media_id, role, lead, everywhere FROM refs WHERE key_id = ? ORDER BY lead DESC, position, created_at").bind(key.id).all<{ name: string; media_id: string; role: RefRole; lead: number; everywhere: number }>()).results;
  return rows.map((r) => ({ name: r.name, image: `media:${r.media_id}`, kind: r.role, lead: Boolean(r.lead), everywhere: Boolean(r.everywhere) }));
}

/* ---------------- Are.na ---------------- */

async function tokenKey(env: Env): Promise<CryptoKey> {
  const material = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.SIGNING_SECRET}|arena-token-v1`));
  return crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function seal(env: Env, token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await tokenKey(env), new TextEncoder().encode(token)));
  return `${b64(iv)}.${b64(body)}`;
}
async function open(env: Env, sealed: string): Promise<string> {
  const [iv, body] = sealed.split(".").map(unb64);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await tokenKey(env), body));
}

/** Saves the person's own Are.na token, encrypted; it is never shown back. */
export async function connectArena(env: Env, key: Key, input: unknown) {
  const parsed = z.object({ token: z.string().trim().min(8).max(200) }).strict().safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", "body must be { token }: your Are.na personal access token");
  await env.DB.prepare("INSERT INTO arena_keys (key_id, token_sealed, connected_at) VALUES (?, ?, ?) ON CONFLICT (key_id) DO UPDATE SET token_sealed = excluded.token_sealed, connected_at = excluded.connected_at")
    .bind(key.id, await seal(env, parsed.data.token), now()).run();
  return { arena: { connected: true } };
}

export async function disconnectArena(env: Env, key: Key) {
  await env.DB.prepare("DELETE FROM arena_keys WHERE key_id = ?").bind(key.id).run();
  return { arena: { connected: false } };
}

/** A channel's slug from what a person pastes: "slug", "user/slug" or an are.na link. */
export function channelSlug(input: string): string {
  let text = input.trim();
  if (/^https?:\/\//i.test(text)) {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      throw new HttpError(400, "invalid_channel", "that link is not an Are.na channel");
    }
    if (!/(^|\.)are\.na$/.test(url.hostname)) throw new HttpError(400, "invalid_channel", "that link is not an Are.na channel");
    text = url.pathname;
  }
  const slug = text.split("/").filter(Boolean).at(-1) ?? "";
  if (!/^[a-z0-9][a-z0-9-]{0,199}$/i.test(slug)) throw new HttpError(400, "invalid_channel", "give a channel link, like https://www.are.na/someone/a-channel");
  return slug.toLowerCase();
}

type Block = { id?: number | string; type?: string; title?: string | null; image?: { src?: string; medium?: { src?: string }; large?: { src?: string } } };

/** One image from Are.na's own hosts (redirects checked), at most 15 MB, as bytes; null when it is anything else. */
async function arenaImage(src: string): Promise<Uint8Array | null> {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  for (let hops = 0; hops <= 3; hops += 1) {
    if (url.protocol !== "https:" || !ARENA_IMAGE_HOSTS.includes(url.hostname)) return null;
    const response = await fetch(url.href, { redirect: "manual", signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!response) return null;
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      if (!next) return null;
      url = new URL(next, url);
      continue;
    }
    if (!response.ok || !/^image\//.test(response.headers.get("content-type") ?? "") || Number(response.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) return null;
    const bytes = await readBytes(response.body, MAX_IMAGE_BYTES).catch(() => null);
    return bytes && bytes.length ? bytes : null;
  }
  return null;
}

const importSchema = z.object({ channel: z.string().trim().min(1).max(300), role: z.enum(REF_ROLES).optional(), max: z.number().int().min(1).max(ARENA_IMPORT_MAX).optional() }).strict();

/**
 * Imports one Are.na channel's pictures into the key's files and reference bank (style by default), with the person's
 * own token when they saved one. One channel, started by the person, capped: Are.na's terms forbid bulk harvesting.
 */
export async function importArena(env: Env, key: Key, input: unknown) {
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", `body must be { channel, role?, max? (at most ${ARENA_IMPORT_MAX}) }`);
  const slug = channelSlug(parsed.data.channel);
  const sealed = await env.DB.prepare("SELECT token_sealed FROM arena_keys WHERE key_id = ?").bind(key.id).first<{ token_sealed: string }>();
  const token = sealed ? await open(env, sealed.token_sealed) : null;
  const max = parsed.data.max ?? ARENA_IMPORT_MAX;
  const found: { title: string; src: string }[] = [];
  for (let page = 1; found.length < max && page <= 5; page += 1) {
    const response = await fetch(`${ARENA_API}/v3/channels/${encodeURIComponent(slug)}/contents?per=100&page=${page}`, { headers: token ? { authorization: `Bearer ${token}` } : {}, redirect: "manual", signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!response) throw new HttpError(502, "arena_unreachable", "Are.na could not be reached; try again");
    if (response.status === 401 || response.status === 403) throw new HttpError(403, "arena_private", token ? "your Are.na key cannot read that channel" : "that channel is private: save your Are.na key first");
    if (response.status === 404) throw new HttpError(404, "arena_not_found", `Are.na has no channel "${slug}" you can read`);
    if (response.status === 429) throw new HttpError(429, "arena_busy", "Are.na is limiting requests; try again in a minute (your own key raises the limit)");
    if (!response.ok) throw new HttpError(502, "arena_failed", `Are.na answered ${response.status}`);
    const body = (await response.json().catch(() => null)) as { data?: Block[]; meta?: { next_page?: number | null } } | null;
    for (const block of body?.data ?? []) {
      const src = block.type === "Image" ? block.image?.medium?.src ?? block.image?.large?.src ?? block.image?.src : undefined;
      if (src) found.push({ title: (block.title ?? "").trim(), src });
      if (found.length >= max) break;
    }
    if (!body?.meta?.next_page) break;
  }
  let added = 0, skipped = 0;
  for (const image of found) {
    const bytes = await arenaImage(image.src);
    const kind = bytes ? sniff(bytes.slice(0, 16)) : null;
    if (!bytes || !kind || kind.kind !== "image") { skipped += 1; continue; }
    const name = await freeName(env, key, image.title || slug);
    let mediaId: string;
    try {
      mediaId = await storeMedia(env, key.id, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, kind.ext, "image", `Are.na · ${name}`, "upload", bytes.byteLength);
    } catch (error) {
      // Storage full: stop here and say how far it got.
      if (error instanceof HttpError && error.status === 413) return { channel: slug, found: found.length, added, skipped: skipped + (found.length - added - skipped), stopped: error.message };
      throw error;
    }
    try {
      await insertRef(env, key, mediaId, name, parsed.data.role ?? "style", `arena:${slug}`);
      added += 1;
    } catch (error) {
      if (error instanceof HttpError && error.code === "refs_full") return { channel: slug, found: found.length, added, skipped: skipped + (found.length - added - skipped), stopped: error.message };
      throw error;
    }
  }
  return { channel: slug, found: found.length, added, skipped, stopped: null };
}
