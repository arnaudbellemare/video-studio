// The R2 free tier as a hard limit. Cloudflare bills R2 past 10 GB-month of storage, 1 million Class A and
// 10 million Class B operations a month, and offers no spend cap, so the Worker keeps itself under 90% of
// each: every R2 call first reserves its operation here, and every stored byte is reserved on its media row
// before it is written. Past a limit the call is refused (503) instead of billed.
import { type Env, HttpError } from "./env.ts";

/** Storage limit for every file together: 90% of 10 GB, counted in the smaller (decimal) gigabyte. */
export const STORAGE_CAP_BYTES = 9_000_000_000;
/** Each key's own share of storage. */
export const KEY_STORAGE_BYTES = 2_000_000_000;
/** Operations a month: Class A writes (put, multipart create/part/complete), Class B reads (get, head). */
export const OPS_CAP = { A: 900_000, B: 9_000_000 } as const;

export type OpClass = keyof typeof OPS_CAP;

const month = () => new Date().toISOString().slice(0, 7);

/** Reserves `n` R2 operations of a class for this month, or refuses when that would pass the cap. */
export async function reserveOps(env: Env, opClass: OpClass, n = 1): Promise<void> {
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
   AND (SELECT COALESCE(SUM(bytes), 0) FROM media WHERE key_id = ?${key}) + ?${bytes} <= ${KEY_STORAGE_BYTES}`;

/** Why a reservation of `bytes` for `keyId` did not fit, as the error to return. */
export async function storageRefusal(env: Env, keyId: string, bytes: number): Promise<HttpError> {
  const row = await env.DB.prepare("SELECT COALESCE(SUM(bytes), 0) AS all_bytes, COALESCE(SUM(CASE WHEN key_id = ? THEN bytes END), 0) AS key_bytes FROM media").bind(keyId).first<{ all_bytes: number; key_bytes: number }>();
  if ((row?.key_bytes ?? 0) + bytes > KEY_STORAGE_BYTES) return new HttpError(413, "storage_full", `your files are limited to ${KEY_STORAGE_BYTES / 1e9} GB`);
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
