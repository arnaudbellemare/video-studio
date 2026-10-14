// The media library: files a key can use in templates as `media:<id>` (screenshots,
// screen recordings, logos). Files live in <data>/media/<key id>/, so a reference can
// only ever resolve to a file inside that key's own folder.
import { randomUUID } from "node:crypto";
import { closeSync, copyFileSync, mkdirSync, openSync, readSync, statSync } from "node:fs";
import path from "node:path";
import { type Db, now } from "./db.ts";

export type MediaKind = "image" | "video" | "audio";
export type MediaItem = { id: string; name: string; kind: MediaKind; source: string; bytes: number; createdAt: string; ref: string };

const KIND: Record<string, MediaKind> = {
  png: "image", jpg: "image", jpeg: "image", webp: "image", gif: "image", svg: "image",
  mp4: "video", webm: "video", mov: "video",
  mp3: "audio", wav: "audio", m4a: "audio", aac: "audio", ogg: "audio", flac: "audio",
};
const MAX_BYTES = 500 * 1024 * 1024;

const MEDIA_TABLE = (name: string) => `
    CREATE TABLE ${name} (
      id TEXT PRIMARY KEY,
      key_id TEXT NOT NULL REFERENCES api_keys(id),
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('image', 'video', 'audio')),
      file TEXT NOT NULL,
      source TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL
    )`;

export function ensureLibrary(db: Db) {
  const existing = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'media'").get() as { sql: string } | undefined;
  if (!existing) {
    db.exec(`${MEDIA_TABLE("media")};`);
  } else if (!existing.sql.includes("'audio'")) {
    // Libraries created before audio: SQLite cannot alter a CHECK, so rebuild the table.
    db.exec(`BEGIN; ${MEDIA_TABLE("media_new")}; INSERT INTO media_new SELECT id, key_id, name, kind, file, source, bytes, created_at FROM media; DROP TABLE media; ALTER TABLE media_new RENAME TO media; COMMIT;`);
  }
  db.exec("CREATE INDEX IF NOT EXISTS media_by_key ON media (key_id, created_at);");
}

/** The first bytes of a file, to tell a real image or video from a renamed text file. */
export function sniff(file: string): string | null {
  const head = Buffer.alloc(64);
  const fd = openSync(file, "r");
  try {
    readSync(fd, head, 0, 64, 0);
  } finally {
    closeSync(fd);
  }
  const ascii = head.toString("latin1");
  if (head[0] === 0x89 && ascii.startsWith("PNG", 1)) return "png";
  if (head[0] === 0xff && head[1] === 0xd8) return "jpg";
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return "webp";
  if (ascii.startsWith("GIF8")) return "gif";
  if (/^\s*(<\?xml|<svg)/i.test(ascii)) return "svg";
  if (ascii.slice(4, 8) === "ftyp") return ascii.slice(8, 11) === "M4A" ? "m4a" : ascii.slice(8, 10) === "qt" ? "mov" : "mp4";
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WAVE") return "wav";
  if (ascii.startsWith("ID3")) return "mp3";
  if (ascii.startsWith("OggS")) return "ogg";
  if (ascii.startsWith("fLaC")) return "flac";
  // MPEG audio frame sync: 11 set bits. Layer III is MP3; layer bits 00 with MPEG-2/4 is ADTS AAC.
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return (head[1] & 0x06) === 0x00 ? "aac" : "mp3";
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return "webm";
  return null;
}

export class LibraryError extends Error {}

/** Copies a local file into the key's library; the file type is taken from its content. */
export function addMedia(db: Db, dataDir: string, keyId: string, source: string, file: string, name?: string): MediaItem {
  const info = statSync(file);
  if (!info.isFile()) throw new LibraryError(`${file} is not a file`);
  if (info.size > MAX_BYTES) throw new LibraryError(`${path.basename(file)} is over ${MAX_BYTES / 1024 / 1024} MB`);
  const ext = sniff(file);
  if (!ext) throw new LibraryError(`${path.basename(file)} is not a PNG, JPEG, WebP, GIF, SVG, MP4, WebM, MOV, MP3, WAV, M4A, AAC, OGG or FLAC file`);
  const id = `med_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const dir = path.join(dataDir, "media", keyId);
  mkdirSync(dir, { recursive: true });
  const stored = path.join(dir, `${id}.${ext}`);
  copyFileSync(file, stored);
  db.prepare("INSERT INTO media (id, key_id, name, kind, file, source, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, keyId, (name ?? path.basename(file)).slice(0, 120), KIND[ext], path.basename(stored), source, info.size, now());
  return getMedia(db, keyId, id) as MediaItem;
}

const row = (r: Record<string, unknown>): MediaItem => ({
  id: String(r.id), name: String(r.name), kind: r.kind as MediaKind, source: String(r.source), bytes: Number(r.bytes), createdAt: String(r.created_at), ref: `media:${String(r.id)}`,
});

export function getMedia(db: Db, keyId: string, id: string): MediaItem | null {
  const r = db.prepare("SELECT * FROM media WHERE id = ? AND key_id = ?").get(id, keyId) as Record<string, unknown> | undefined;
  return r ? row(r) : null;
}

export function listMedia(db: Db, keyId: string, limit = 50): MediaItem[] {
  return (db.prepare("SELECT * FROM media WHERE key_id = ? ORDER BY created_at DESC LIMIT ?").all(keyId, Math.min(200, Math.max(1, limit))) as Record<string, unknown>[]).map(row);
}

/** A library file by id alone, for a signed link (the signature is the capability): its path and kind. */
export function mediaFileById(db: Db, dataDir: string, id: string): { file: string; kind: MediaKind; name: string } | null {
  if (!/^med_[0-9a-f]{16}$/.test(id)) return null;
  const r = db.prepare("SELECT key_id, file, kind, name FROM media WHERE id = ?").get(id) as { key_id: string; file: string; kind: MediaKind; name: string } | undefined;
  return r ? { file: path.join(dataDir, "media", r.key_id, path.basename(r.file)), kind: r.kind, name: r.name } : null;
}

/** The file behind `media:<id>` for this key, or null (never a path outside the key's folder). */
export function resolveMedia(db: Db, dataDir: string, keyId: string, ref: string): string | null {
  const match = /^media:(med_[0-9a-f]{16})$/.exec(ref);
  if (!match) return null;
  const r = db.prepare("SELECT file FROM media WHERE id = ? AND key_id = ?").get(match[1], keyId) as { file: string } | undefined;
  return r ? path.join(dataDir, "media", keyId, path.basename(r.file)) : null;
}
