// The R2 free tier as a hard limit. Cloudflare bills R2 past 10 GB-month of storage, 1 million Class A and
// 10 million Class B operations a month, and offers no spend cap, so the Worker keeps itself under 90% of
// each: every R2 call first reserves its operation here, and every stored byte is reserved on its media row
// before it is written. Past a limit the call is refused (503) instead of billed.
import { type Env, HttpError } from "./env.ts";

/** Storage limit for every file together: 90% of 10 GB, counted in the smaller (decimal) gigabyte. */
export const STORAGE_CAP_BYTES = 9_000_000_000;
/** Each key's own share of storage once its account has bought credits, and before. */
export const KEY_STORAGE_BYTES = 2_000_000_000;
export const FREE_KEY_STORAGE_BYTES = 500_000_000;
/** Operations a month: Class A writes (put, multipart create/part/complete), Class B reads (get, head). */
export const OPS_CAP = { A: 900_000, B: 9_000_000 } as const;
/** Each key's share of those operations a month: far above one person's real use, far below the store's. */
export const KEY_OPS_CAP = { A: 20_000, B: 300_000 } as const;

export type OpClass = keyof typeof OPS_CAP;

const month = () => new Date().toISOString().slice(0, 7);

/**
 * Reserves `n` R2 operations of a class for this month, or refuses when that would pass the cap: the key's own
 * (when `keyId` is given) and the whole store's.
 */
export async function reserveOps(env: Env, opClass: OpClass, n = 1, keyId: string | null = null, cap: number = KEY_OPS_CAP[opClass]): Promise<void> {
  if (keyId) {
    const own = await env.DB.prepare(
      `INSERT INTO r2_key_usage (month, key_id, class, ops) SELECT ?1, ?2, ?3, ?4 WHERE ?4 <= ?5
       ON CONFLICT (month, key_id, class) DO UPDATE SET ops = ops + excluded.ops WHERE ops + excluded.ops <= ?5`,
    ).bind(month(), keyId, opClass, n, cap).run();
    if (own.meta.changes !== 1) throw new HttpError(429, "file_limit", "your account has reached this month's file limit; it resets on the 1st");
  }
  const result = await env.DB.prepare(
    `INSERT INTO r2_usage (month, class, ops) SELECT ?1, ?2, ?3 WHERE ?3 <= ?4
     ON CONFLICT (month, class) DO UPDATE SET ops = ops + excluded.ops WHERE ops + excluded.ops <= ?4`,
  ).bind(month(), opClass, n, OPS_CAP[opClass]).run();
  if (result.meta.changes !== 1) throw new HttpError(503, "monthly_limit", "slopacc has reached this month's file limit; try again next month");
}

/**
 * The condition, for an INSERT … SELECT … WHERE, that the bytes bound at ?`bytes` still fit under both the
 * whole store's cap and the key's (bound at ?`key`) share. Being one statement, it holds under concurrency:
 * D1 runs writes one at a time.
 */
export const fits = (bytes: number, key: number) =>
  `(SELECT COALESCE(SUM(bytes), 0) FROM media) + ?${bytes} <= ${STORAGE_CAP_BYTES}
   AND (SELECT COALESCE(SUM(bytes), 0) FROM media WHERE key_id = ?${key}) + ?${bytes} <= ${keyCap(key)}`;

/** The same condition for the whole store's cap only (for files the store has already paid a provider for). */
export const fitsStore = (bytes: number) => `(SELECT COALESCE(SUM(bytes), 0) FROM media) + ?${bytes} <= ${STORAGE_CAP_BYTES}`;

/** A key's storage share, in SQL: the larger one once its account has a paid purchase. */
const keyCap = (key: number) =>
  `(CASE WHEN EXISTS (SELECT 1 FROM purchases p JOIN api_keys k ON k.account_id = p.account_id WHERE k.id = ?${key} AND p.status = 'paid') THEN ${KEY_STORAGE_BYTES} ELSE ${FREE_KEY_STORAGE_BYTES} END)`;

/** Why a reservation of `bytes` for `keyId` did not fit, as the error to return. */
export async function storageRefusal(env: Env, keyId: string, bytes: number): Promise<HttpError> {
  const row = await env.DB.prepare(`SELECT COALESCE(SUM(bytes), 0) AS all_bytes, COALESCE(SUM(CASE WHEN key_id = ?1 THEN bytes END), 0) AS key_bytes, ${keyCap(1)} AS cap FROM media`).bind(keyId).first<{ all_bytes: number; key_bytes: number; cap: number }>();
  const cap = Number(row?.cap ?? FREE_KEY_STORAGE_BYTES);
  if ((row?.key_bytes ?? 0) + bytes > cap) return new HttpError(413, "storage_full", `your files are limited to ${cap / 1e9} GB${cap < KEY_STORAGE_BYTES ? ` (${KEY_STORAGE_BYTES / 1e9} GB once you have bought credits)` : ""}`);
  return new HttpError(503, "monthly_limit", "slopacc's file storage is full right now; try again later");
}

/** This month's operation counts and the stored bytes, for the operator. */
export async function usage(env: Env) {
  const ops = (await env.DB.prepare("SELECT class, ops FROM r2_usage WHERE month = ?").bind(month()).all<{ class: OpClass; ops: number }>()).results;
  const stored = await env.DB.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM media").first<{ n: number }>();
  return {
    month: month(),
    classA: { used: ops.find((o) => o.class === "A")?.ops ?? 0, cap: OPS_CAP.A },
    classB: { used: ops.find((o) => o.class === "B")?.ops ?? 0, cap: OPS_CAP.B },
    storage: { bytes: Number(stored?.n ?? 0), cap: STORAGE_CAP_BYTES },
  };
}
