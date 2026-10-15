// The spend ledger on the Worker: one row per paid video call, at the listed price before it runs and the provider's
// own figure after (after Claudia's ledger, MIT). Additive: credits and refunds stay the customer's ledger. Operator
// only, as is the reconcile against what OpenRouter says the key has spent.
import { drifted, priceRoseMessage, sceneCostUsd, spendGuard, type SpendKind, spendKind, type SpendStatus } from "../../pipeline/spend-core.ts";
import type { SlopScene } from "../../server/prompt.ts";
import { type Env, now } from "./env.ts";
import { videoModel } from "./openrouter.ts";

/** A call refused because the model's price rose above what its approved credits are worth (SPEND_GUARD=enforce). */
export class PriceRoseError extends Error {}

/**
 * Records a paid call before it is submitted and returns its request id (one per call: a retry is its own row). A call
 * whose price rose above its approved credits' worth is refused first (unless SPEND_GUARD is "warn"): nothing is
 * recorded or paid, and the caller fails and refunds the take.
 */
export async function recordCall(env: Env, call: { accountId: string | null; reelId: string; scene: number; take: number; model: string; sceneSpec: SlopScene; credits: number }): Promise<string> {
  const listed = await videoModel(env).catch(() => null);
  // The listing's prices, when the call runs on the model they are for.
  const prices = listed && listed.id === call.model ? listed.prices : null;
  const kind: SpendKind = spendKind(call.sceneSpec, Boolean(call.sceneSpec.lipSync), false);
  const estUsd = sceneCostUsd(call.sceneSpec, Boolean(call.sceneSpec.lipSync), prices);
  const drift = drifted(estUsd, call.credits, Number(env.CENTS_PER_CREDIT));
  if (drift) console.warn(JSON.stringify({ message: "a paid call costs more than its approved credits are worth", reel: call.reelId, scene: call.scene + 1, estUsd, credits: call.credits }));
  if (drift && spendGuard(env.SPEND_GUARD) === "enforce") throw new PriceRoseError(priceRoseMessage(call.scene + 1, estUsd as number, call.credits));
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM spend_ledger WHERE reel_id = ? AND scene = ? AND take = ?").bind(call.reelId, call.scene, call.take).first<{ n: number }>();
  const requestId = `${call.reelId}:${call.scene}:${call.take}:${Number(n?.n ?? 0) + 1}`;
  await env.DB.prepare("INSERT OR IGNORE INTO spend_ledger (request_id, account_id, reel_id, scene, take, provider, model, kind, est_usd, status, credits, price_source, drift, at) VALUES (?, ?, ?, ?, ?, 'openrouter', ?, ?, ?, 'submitted', ?, ?, ?, ?)")
    .bind(requestId, call.accountId, call.reelId, call.scene, call.take, call.model, kind, estUsd, call.credits, prices ? "openrouter listed prices" : null, drift ? 1 : 0, now()).run();
  return requestId;
}

export async function noteJob(env: Env, requestId: string, jobId: string): Promise<void> {
  await env.DB.prepare("UPDATE spend_ledger SET job_id = ? WHERE request_id = ?").bind(jobId, requestId).run();
}

/**
 * Settles a take's open call once: what the provider reported (null when it said nothing, never 0). A failed or
 * refused call settles at 0 (the provider does not bill a job it did not deliver: an assumption, kept visible).
 */
export function settleStatement(env: Env, take: { reelId: string; scene: number; take: number }, status: Exclude<SpendStatus, "submitted">, actualUsd: number | null): D1PreparedStatement {
  const actual = status === "failed" || status === "declined" ? 0 : actualUsd;
  return env.DB.prepare("UPDATE spend_ledger SET status = ?, actual_usd = ?, settled_at = ? WHERE reel_id = ? AND scene = ? AND take = ? AND status = 'submitted'").bind(status, actual, now(), take.reelId, take.scene, take.take);
}

const sum = (xs: (number | null)[]) => Math.round(xs.reduce((a: number, b) => a + (b ?? 0), 0) * 10000) / 10000;

type Row = { request_id: string; scene: number; take: number; model: string; kind: SpendKind; est_usd: number | null; actual_usd: number | null; status: SpendStatus; credits: number; price_source: string | null; drift: number; job_id: string | null; at: string; settled_at: string | null };

function totals(rows: Pick<Row, "est_usd" | "actual_usd" | "drift" | "status">[]) {
  const reported = rows.filter((r) => r.actual_usd !== null);
  return {
    calls: rows.length,
    estimatedUsd: rows.some((r) => r.est_usd !== null) ? sum(rows.map((r) => r.est_usd)) : null,
    actualUsd: reported.length ? sum(reported.map((r) => r.actual_usd)) : null,
    actualKnownFor: `${reported.length} of ${rows.length} calls`,
    drifted: rows.filter((r) => r.drift).length,
    open: rows.filter((r) => r.status === "submitted").length,
  };
}

/** A reel's paid calls and totals. */
export async function reelSpend(env: Env, reelId: string) {
  const rows = (await env.DB.prepare("SELECT * FROM spend_ledger WHERE reel_id = ? ORDER BY at, request_id").bind(reelId).all<Row>()).results;
  return {
    reel: reelId,
    calls: rows.map((r) => ({ requestId: r.request_id, scene: r.scene + 1, take: r.take, model: r.model, kind: r.kind, estUsd: r.est_usd, actualUsd: r.actual_usd, status: r.status, credits: r.credits, priceSource: r.price_source, drift: Boolean(r.drift), jobId: r.job_id, at: r.at, settledAt: r.settled_at })),
    totals: totals(rows),
  };
}

/**
 * The studio's known spend next to what OpenRouter says the key has spent (GET /api/v1/key): the video ledger and
 * the director's chat turns. The key's usage is all-time and counts anything else billed to it, so the gap is a
 * prompt to look, not an exact figure. The key goes only to OPENROUTER_BASE's origin and is never logged.
 */
export async function reconcile(env: Env) {
  const rows = (await env.DB.prepare("SELECT est_usd, actual_usd, drift, status FROM spend_ledger").all<Pick<Row, "est_usd" | "actual_usd" | "drift" | "status">>()).results;
  const chat = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(cost_usd), 0) AS usd, COALESCE(SUM(CASE WHEN cost_known = 1 THEN 0 ELSE 1 END), 0) AS unknown FROM chat_turns WHERE outcome <> 'running'").first<{ n: number; usd: number; unknown: number }>();
  const video = totals(rows);
  const known = sum([video.actualUsd, Number(chat?.usd ?? 0)]);
  let provider: { usageUsd: number | null; limitUsd: number | null; remainingUsd: number | null } | null = null;
  let providerError: string | null = null;
  if (!env.OPENROUTER_API_KEY) providerError = "no OpenRouter key on this server";
  else {
    try {
      const target = new URL(`${env.OPENROUTER_BASE}/api/v1/key`);
      const response = await fetch(target, { redirect: "manual", headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}` }, signal: AbortSignal.timeout(10_000) });
      const body = (await response.json().catch(() => null)) as { data?: { usage?: number; limit?: number | null; limit_remaining?: number | null } } | null;
      if (!response.ok || !body?.data) providerError = `OpenRouter answered ${response.status}`;
      else {
        const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
        provider = { usageUsd: n(body.data.usage), limitUsd: n(body.data.limit), remainingUsd: n(body.data.limit_remaining) };
      }
    } catch {
      providerError = "OpenRouter could not be reached";
    }
  }
  return {
    video,
    chat: { turns: Number(chat?.n ?? 0), usd: Math.round(Number(chat?.usd ?? 0) * 10000) / 10000, unknownCost: Number(chat?.unknown ?? 0) },
    knownUsd: known,
    provider,
    providerError,
    gapUsd: provider?.usageUsd == null ? null : Math.round((provider.usageUsd - known) * 10000) / 10000,
  };
}
