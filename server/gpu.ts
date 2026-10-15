// The GPU worker queue on the Node studio (STUDIO_GPU=on; off by default). A person pairs their own GPU machine with a
// one-time code; the worker trades it for a token scoped to /v1/gpu/* (hashed at rest, compared in constant time,
// rotatable, revocable), polls for its owner's jobs over HTTPS, and uploads checked outputs. The studio serves no
// code to run: the worker is a package the person installs themselves. Everything has a CPU fallback.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { GPU_LIMITS, GPU_OUTPUTS, GPU_TASKS, type GpuInput, type GpuJob, type GpuTask, validOutput } from "../pipeline/gpu/protocol.ts";
import type { Db } from "./db.ts";
import type { ApiKey } from "./keys.ts";

export class GpuError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const gpuOn = () => (process.env.STUDIO_GPU ?? "").trim().toLowerCase() === "on";
export const gpuOwner = (key: ApiKey) => key.accountId ?? `key:${key.id}`;
const now = () => new Date().toISOString();
const sha256 = (text: string | Uint8Array) => createHash("sha256").update(text).digest();
const hex = (text: string | Uint8Array) => sha256(text).toString("hex");

export function ensureGpu(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS gpu_pair_codes (code_hash TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT);
    CREATE TABLE IF NOT EXISTS gpu_workers (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, token_hash TEXT NOT NULL, created_at TEXT NOT NULL, last_seen TEXT, revoked_at TEXT);
    CREATE TABLE IF NOT EXISTS gpu_bad_codes (ip TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS gpu_jobs (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, task TEXT NOT NULL, inputs_json TEXT NOT NULL, params_json TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('queued', 'claimed', 'running', 'done', 'failed', 'expired')),
      claimed_by TEXT, lease_until TEXT, outputs_json TEXT NOT NULL DEFAULT '{}', error TEXT, created_at TEXT NOT NULL, finished_at TEXT
    );
  `);
}

/* ---------------- pairing and tokens ---------------- */

/** A one-time pairing code for the key's owner: 10 minutes, single use, stored hashed. */
export function createPairCode(db: Db, key: ApiKey): { code: string; expiresAt: string } {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const code = [...randomBytes(10)].map((b) => alphabet[b % alphabet.length]).join("");
  const expiresAt = new Date(Date.now() + GPU_LIMITS.pairCodeMinutes * 60_000).toISOString();
  db.prepare("INSERT INTO gpu_pair_codes (code_hash, owner, expires_at) VALUES (?, ?, ?)").run(hex(code), gpuOwner(key), expiresAt);
  return { code, expiresAt };
}

const helloSchema = z.object({ code: z.string().min(1).max(64), name: z.string().trim().min(1).max(60) }).strict();

/** Trades a pairing code for a worker token (shown once). 30 bad codes a minute from one address, then 429. */
export function hello(db: Db, input: unknown, ip: string): { workerId: string; token: string } {
  const since = new Date(Date.now() - 60_000).toISOString();
  const bad = Number((db.prepare("SELECT COUNT(*) AS n FROM gpu_bad_codes WHERE ip = ? AND at > ?").get(ip, since) as { n: number }).n);
  if (bad >= GPU_LIMITS.badCodesPerMinute) throw new GpuError(429, "too_many_attempts", "too many wrong pairing codes; wait a minute");
  const parsed = helloSchema.safeParse(input ?? {});
  if (!parsed.success) throw new GpuError(400, "invalid_request", "body must be { code, name }");
  const used = db.prepare("UPDATE gpu_pair_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?").run(now(), hex(parsed.data.code.trim().toLowerCase()), now());
  if (Number(used.changes) !== 1) {
    db.prepare("INSERT INTO gpu_bad_codes (ip, at) VALUES (?, ?)").run(ip, now());
    throw new GpuError(401, "invalid_code", "that pairing code is wrong, used or expired");
  }
  const owner = (db.prepare("SELECT owner FROM gpu_pair_codes WHERE code_hash = ?").get(hex(parsed.data.code.trim().toLowerCase())) as { owner: string }).owner;
  const workerId = `gpw_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const secret = randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO gpu_workers (id, owner, name, token_hash, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)").run(workerId, owner, parsed.data.name, hex(secret), now(), now());
  return { workerId, token: `${workerId}.${secret}` };
}

type Worker = { id: string; owner: string };

/** The worker behind a bearer token, compared in constant time; null for anything else (an API key included). */
export function authWorker(db: Db, bearer: string | undefined): Worker | null {
  const match = /^(gpw_[0-9a-f]{16})\.([A-Za-z0-9_-]{43})$/.exec(bearer ?? "");
  // Hash something either way, so a malformed token costs the same as a wrong one.
  const given = sha256(match?.[2] ?? "x");
  const row = match ? (db.prepare("SELECT id, owner, token_hash FROM gpu_workers WHERE id = ? AND revoked_at IS NULL").get(match[1]) as { id: string; owner: string; token_hash: string } | undefined) : undefined;
  const expected = Buffer.from(row?.token_hash ?? "0".repeat(64), "hex");
  const same = timingSafeEqual(given, expected);
  if (!row || !same) return null;
  db.prepare("UPDATE gpu_workers SET last_seen = ? WHERE id = ?").run(now(), row.id);
  return { id: row.id, owner: row.owner };
}

/** A new token for the worker; the old one stops working at once. */
export function rotate(db: Db, worker: Worker): { token: string } {
  const secret = randomBytes(32).toString("base64url");
  db.prepare("UPDATE gpu_workers SET token_hash = ? WHERE id = ?").run(hex(secret), worker.id);
  return { token: `${worker.id}.${secret}` };
}

/** Revokes one of the key owner's workers; its token stops working and its claimed jobs go back to the queue. */
export function revoke(db: Db, key: ApiKey, workerId: string): { revoked: string } {
  const done = db.prepare("UPDATE gpu_workers SET revoked_at = ? WHERE id = ? AND owner = ? AND revoked_at IS NULL").run(now(), workerId, gpuOwner(key));
  if (Number(done.changes) !== 1) throw new GpuError(404, "not_found", `you have no worker ${workerId}`);
  db.prepare("UPDATE gpu_jobs SET state = 'queued', claimed_by = NULL, lease_until = NULL WHERE claimed_by = ? AND state IN ('claimed', 'running')").run(workerId);
  return { revoked: workerId };
}

/* ---------------- jobs ---------------- */

/** Queues a job for an owner's workers. Only the studio calls this: the task and parameters are its own. */
export function enqueue(db: Db, owner: string, task: GpuTask, inputs: GpuInput[], params: Record<string, number | string> = {}): string {
  if (!GPU_TASKS.includes(task)) throw new GpuError(400, "invalid_task", `${task} is not a GPU task`);
  const id = `gpj_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  db.prepare("INSERT INTO gpu_jobs (id, owner, task, inputs_json, params_json, state, created_at) VALUES (?, ?, ?, ?, ?, 'queued', ?)").run(id, owner, task, JSON.stringify(inputs), JSON.stringify(params), now());
  return id;
}

/** Jobs whose lease ran out go back to the queue. */
function requeueExpired(db: Db, owner: string) {
  db.prepare("UPDATE gpu_jobs SET state = 'queued', claimed_by = NULL, lease_until = NULL WHERE owner = ? AND state IN ('claimed', 'running') AND lease_until < ?").run(owner, now());
}

function claim(db: Db, worker: Worker, tasks: readonly GpuTask[]): GpuJob | null {
  requeueExpired(db, worker.owner);
  if (!tasks.length) return null;
  const lease = new Date(Date.now() + GPU_LIMITS.leaseSeconds * 1000).toISOString();
  const next = db.prepare(`SELECT id FROM gpu_jobs WHERE owner = ? AND state = 'queued' AND task IN (${tasks.map(() => "?").join(", ")}) ORDER BY created_at, id LIMIT 1`).get(worker.owner, ...tasks) as { id: string } | undefined;
  if (!next) return null;
  const taken = db.prepare("UPDATE gpu_jobs SET state = 'claimed', claimed_by = ?, lease_until = ? WHERE id = ? AND state = 'queued'").run(worker.id, lease, next.id);
  if (Number(taken.changes) !== 1) return null;
  const row = db.prepare("SELECT * FROM gpu_jobs WHERE id = ?").get(next.id) as Record<string, string>;
  return { id: row.id, task: row.task as GpuTask, inputs: JSON.parse(row.inputs_json), params: JSON.parse(row.params_json), outputs: GPU_OUTPUTS[row.task as GpuTask], leaseUntil: lease };
}

/** The tasks a worker says it can do (`tasks=depth,whisper_words`); every task when it says nothing. */
export function workerTasks(value: string | null): GpuTask[] {
  if (value === null) return [...GPU_TASKS];
  return value.split(",").map((t) => t.trim()).filter((t): t is GpuTask => (GPU_TASKS as readonly string[]).includes(t));
}

/** The worker's next job of its own owner among the tasks it can do, waiting up to `waitSeconds` (at most the long poll). */
export async function nextJob(db: Db, worker: Worker, waitSeconds = 0, tasks: readonly GpuTask[] = GPU_TASKS): Promise<GpuJob | null> {
  const until = Date.now() + Math.min(Math.max(0, waitSeconds), GPU_LIMITS.longPollSeconds) * 1000;
  for (;;) {
    const job = claim(db, worker, tasks);
    if (job || Date.now() >= until) return job;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function ownJob(db: Db, worker: Worker, id: string): Record<string, string> {
  const row = db.prepare("SELECT * FROM gpu_jobs WHERE id = ? AND owner = ?").get(id, worker.owner) as Record<string, string> | undefined;
  if (!row) throw new GpuError(404, "not_found", `no job ${id}`);
  if (row.claimed_by !== worker.id || !["claimed", "running"].includes(row.state)) throw new GpuError(409, "not_claimed", `job ${id} is not claimed by this worker`);
  return row;
}

/** An output of a claimed job: an allowed name, under the size cap, matching its sha256, and what its name says. */
export function putOutput(db: Db, dir: string, worker: Worker, id: string, name: string, bytes: Buffer, claimedSha: string | undefined) {
  const row = ownJob(db, worker, id);
  if (!GPU_OUTPUTS[row.task as GpuTask].includes(name)) throw new GpuError(400, "invalid_output", `${row.task} hands back ${GPU_OUTPUTS[row.task as GpuTask].join(", ")}`);
  if (bytes.length > GPU_LIMITS.outputBytes) throw new GpuError(413, "output_too_large", `an output is at most ${GPU_LIMITS.outputBytes} bytes`);
  const actual = hex(bytes);
  if (!claimedSha || claimedSha.toLowerCase() !== actual) throw new GpuError(400, "sha256_mismatch", "the output's sha256 does not match what was sent");
  const invalid = validOutput(name, bytes);
  if (invalid) throw new GpuError(400, "invalid_output", `${name}: ${invalid}`);
  const folder = path.join(dir, "gpu", id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, name), bytes);
  const outputs = { ...JSON.parse(row.outputs_json), [name]: actual };
  db.prepare("UPDATE gpu_jobs SET state = 'running', outputs_json = ?, lease_until = ? WHERE id = ?").run(JSON.stringify(outputs), new Date(Date.now() + GPU_LIMITS.leaseSeconds * 1000).toISOString(), id);
  return { stored: name, sha256: actual };
}

const doneSchema = z.object({ ok: z.boolean(), error: z.string().max(500).optional() }).strict();

/** Finishes a claimed job: done only with every output it owes; a failure is recorded and the studio falls back to the CPU. */
export function finishJob(db: Db, worker: Worker, id: string, input: unknown) {
  const row = ownJob(db, worker, id);
  const parsed = doneSchema.safeParse(input ?? {});
  if (!parsed.success) throw new GpuError(400, "invalid_request", "body must be { ok, error? }");
  const have = Object.keys(JSON.parse(row.outputs_json));
  const missing = GPU_OUTPUTS[row.task as GpuTask].filter((n) => !have.includes(n));
  if (parsed.data.ok && missing.length) throw new GpuError(409, "missing_outputs", `still owed: ${missing.join(", ")}`);
  db.prepare("UPDATE gpu_jobs SET state = ?, error = ?, finished_at = ?, lease_until = NULL WHERE id = ?").run(parsed.data.ok ? "done" : "failed", parsed.data.ok ? null : parsed.data.error ?? "the worker gave up", now(), id);
  return { state: parsed.data.ok ? "done" : "failed" };
}

/**
 * Runs a task on the owner's GPU worker when one is live (seen in the last minute), else on the CPU; a job not done
 * within `timeoutMs` is expired and the CPU does it. Returns where the result came from.
 */
export async function gpuOrCpu<T>(db: Db, dir: string, owner: string, task: GpuTask, inputs: GpuInput[], params: Record<string, number | string>, fromGpu: (folder: string) => Promise<T>, cpu: () => Promise<T>, opts: { timeoutMs: number; pollMs?: number }): Promise<{ via: "gpu" | "cpu"; result: T }> {
  const live = db.prepare("SELECT 1 FROM gpu_workers WHERE owner = ? AND revoked_at IS NULL AND last_seen > ?").get(owner, new Date(Date.now() - 60_000).toISOString());
  if (!gpuOn() || !live) return { via: "cpu", result: await cpu() };
  const id = enqueue(db, owner, task, inputs, params);
  const until = Date.now() + opts.timeoutMs;
  while (Date.now() < until) {
    const state = (db.prepare("SELECT state FROM gpu_jobs WHERE id = ?").get(id) as { state: string }).state;
    if (state === "done") return { via: "gpu", result: await fromGpu(path.join(dir, "gpu", id)) };
    if (state === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, opts.pollMs ?? 500));
  }
  db.prepare("UPDATE gpu_jobs SET state = 'expired', finished_at = ? WHERE id = ? AND state NOT IN ('done', 'failed')").run(now(), id);
  return { via: "cpu", result: await cpu() };
}

/** The key owner's workers and jobs (no tokens). */
export function gpuStatus(db: Db, key: ApiKey) {
  const owner = gpuOwner(key);
  const workers = (db.prepare("SELECT id, name, created_at, last_seen, revoked_at FROM gpu_workers WHERE owner = ? ORDER BY created_at").all(owner) as Record<string, string | null>[])
    .map((w) => ({ id: w.id, name: w.name, createdAt: w.created_at, lastSeen: w.last_seen, revoked: w.revoked_at !== null }));
  const jobs = db.prepare("SELECT state, COUNT(*) AS n FROM gpu_jobs WHERE owner = ? GROUP BY state").all(owner) as { state: string; n: number }[];
  return { enabled: gpuOn(), workers, jobs: Object.fromEntries(jobs.map((j) => [j.state, Number(j.n)])) };
}
