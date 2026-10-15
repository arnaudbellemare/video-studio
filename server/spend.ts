// The spend ledger on the Node studio: one row per paid video call, with the listed price before it runs and the
// provider's own figure after (after Claudia's ledger, MIT). Additive: credits and refunds are unchanged and stay the
// customer's ledger; this one is the studio's. Operator keys only, like the cost report.
import type { DatabaseSync } from "node:sqlite";
import type { SpendKind, SpendStatus } from "../pipeline/spend-core.ts";

export function ensureSpend(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS spend_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT NOT NULL UNIQUE,
    account_id TEXT,
    job_id TEXT NOT NULL,
    scene INTEGER NOT NULL,
    take INTEGER NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('clip', 'lip_sync', 'reference', 'recast')),
    est_usd REAL,
    actual_usd REAL,
    status TEXT NOT NULL CHECK (status IN ('submitted', 'succeeded', 'failed', 'declined', 'refunded')),
    credits INTEGER NOT NULL,
    price_source TEXT,
    drift INTEGER NOT NULL DEFAULT 0,
    at TEXT NOT NULL,
    settled_at TEXT
  )`);
  db.exec("CREATE INDEX IF NOT EXISTS spend_ledger_job ON spend_ledger (job_id, scene, take)");
}

export type SpendCall = { requestId: string; accountId: string | null; jobId: string; scene: number; take: number; provider: string; model: string; kind: SpendKind; estUsd: number | null; credits: number; priceSource: string | null; drift: boolean };

/** Records a call before it runs. The same request id twice is one row. */
export function recordCall(db: DatabaseSync, call: SpendCall, at: string): void {
  db.prepare("INSERT OR IGNORE INTO spend_ledger (request_id, account_id, job_id, scene, take, provider, model, kind, est_usd, status, credits, price_source, drift, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?)")
    .run(call.requestId, call.accountId, call.jobId, call.scene, call.take, call.provider, call.model, call.kind, call.estUsd, call.credits, call.priceSource, call.drift ? 1 : 0, at);
}

/**
 * Settles a call once: what the provider said it cost (null when it said nothing, never guessed as 0). A failed or
 * refused call is settled at 0 (the provider does not bill a job it did not deliver: an assumption, kept visible).
 */
export function settleCall(db: DatabaseSync, requestId: string, status: Exclude<SpendStatus, "submitted">, actualUsd: number | null, at: string): void {
  const actual = status === "failed" || status === "declined" ? 0 : actualUsd;
  db.prepare("UPDATE spend_ledger SET status = ?, actual_usd = ?, settled_at = ? WHERE request_id = ? AND status = 'submitted'").run(status, actual, at, requestId);
}

/** The next request id for a take: one per paid call, so a retry is its own row. */
export function nextRequestId(db: DatabaseSync, jobId: string, scene: number, take: number): string {
  const n = Number((db.prepare("SELECT COUNT(*) AS n FROM spend_ledger WHERE job_id = ? AND scene = ? AND take = ?").get(jobId, scene, take) as { n: number }).n);
  return `${jobId}:${scene}:${take}:${n + 1}`;
}

export type SpendRow = { requestId: string; scene: number; take: number; provider: string; model: string; kind: SpendKind; estUsd: number | null; actualUsd: number | null; status: SpendStatus; credits: number; priceSource: string | null; drift: boolean; at: string; settledAt: string | null };

/** A reel's calls and totals: estimated, actually reported (and for how many), and calls that drifted over price. */
export function spendOf(db: DatabaseSync, jobId: string) {
  const rows = (db.prepare("SELECT * FROM spend_ledger WHERE job_id = ? ORDER BY scene, take, id").all(jobId) as Record<string, unknown>[]).map((r): SpendRow => ({
    requestId: String(r.request_id), scene: Number(r.scene) + 1, take: Number(r.take), provider: String(r.provider), model: String(r.model), kind: r.kind as SpendKind,
    estUsd: r.est_usd == null ? null : Number(r.est_usd), actualUsd: r.actual_usd == null ? null : Number(r.actual_usd), status: r.status as SpendStatus, credits: Number(r.credits),
    priceSource: r.price_source == null ? null : String(r.price_source), drift: Boolean(Number(r.drift)), at: String(r.at), settledAt: r.settled_at == null ? null : String(r.settled_at),
  }));
  const sum = (xs: (number | null)[]) => Math.round(xs.reduce((a: number, b) => a + (b ?? 0), 0) * 10000) / 10000;
  const reported = rows.filter((r) => r.actualUsd !== null);
  return {
    calls: rows,
    totals: {
      calls: rows.length,
      estimatedUsd: rows.some((r) => r.estUsd !== null) ? sum(rows.map((r) => r.estUsd)) : null,
      actualUsd: reported.length ? sum(reported.map((r) => r.actualUsd)) : null,
      actualKnownFor: `${reported.length} of ${rows.length} calls`,
      drifted: rows.filter((r) => r.drift).length,
      open: rows.filter((r) => r.status === "submitted").length,
    },
  };
}
