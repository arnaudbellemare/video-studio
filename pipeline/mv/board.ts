// The music-video board: one shot per scene on the reel's clock, drafted from the plan, and an audit of it (after
// Claudia's storyboard audit, MIT, see THIRD_PARTY_NOTICES.md). Pure. The audit returns QA-style gates; a gate that
// cannot run fails with its reason.
import { cutsOnBeat } from "../qa/cuts.ts";

export type ShotKind = "sung" | "motion" | "still";

export type BoardShot = {
  id: string;
  /** Where the shot plays on the reel's clock, seconds. */
  t0: number;
  t1: number;
  /** Length of the generated clip it plays from (slopacc makes 5-10 s clips). */
  seconds: number;
  /** The sung words over the shot, or null. */
  line: string | null;
  kind: ShotKind;
  /** The picture the shot is made from, and other candidates the person may pick. */
  plate: string | null;
  plates: string[];
  framing: string;
  action: string;
  devices: string[];
};

/** Clip lengths per kind, inside slopacc's 5-10 s (Claudia: sung 4-8 s, motion 4-12 s). */
export const CLIP_WINDOWS: Record<ShotKind, { min: number; max: number }> = { sung: { min: 5, max: 8 }, motion: { min: 5, max: 10 }, still: { min: 5, max: 10 } };

const FRAMINGS = ["extreme close-up", "close-up", "medium close-up", "medium shot", "wide shot", "extreme wide", "over the shoulder", "overhead", "low angle", "high angle", "push-in", "pull-out", "tracking", "handheld", "dolly", "orbit", "static"];

/** The framing words in a prompt, or TODO for the person to fill in. */
export function framingOf(prompt: string): string {
  const lower = prompt.toLowerCase();
  const found = FRAMINGS.filter((f) => lower.includes(f));
  // Drop a shorter framing contained in a longer one found ("close-up" inside "extreme close-up").
  const kept = found.filter((f) => !found.some((g) => g !== f && g.includes(f)));
  return kept.length ? kept.join(", ") : "TODO";
}

export type DraftScene = { prompt: string; seconds: number; lipSync?: boolean; image?: string; with?: string[] };

/** A board drafted from a planned reel: shots back to back from 0 over the cut lengths. */
export function draftBoard(scenes: readonly DraftScene[], lengths: readonly number[], lines: readonly (string | null)[], castImages: Record<string, string> = {}): BoardShot[] {
  let at = 0;
  return scenes.map((scene, i) => {
    const t0 = at;
    at = Math.round((at + lengths[i]) * 1000) / 1000;
    const cast = (scene.with ?? []).map((name) => castImages[name.toLowerCase()]).filter((x): x is string => Boolean(x));
    const plates = [...new Set([...(scene.image ? [scene.image] : []), ...cast])];
    return { id: `s${i + 1}`, t0, t1: at, seconds: scene.seconds, line: lines[i] ?? null, kind: scene.lipSync ? "sung" : "motion", plate: scene.image ?? cast[0] ?? null, plates, framing: framingOf(scene.prompt), action: scene.prompt, devices: [] };
  });
}

export type BoardGateId = "tile" | "cuts" | "words_typed" | "clip_windows" | "plates_unique" | "banned" | "todo";
export type BoardGate = { id: BoardGateId; status: "pass" | "fail"; reason: string | null; metrics: Record<string, number>; offenders: { shot?: string; t?: number; note: string }[] };
export type BoardAudit = { pass: boolean; gates: BoardGate[] };

const pass = (id: BoardGateId, metrics: Record<string, number> = {}): BoardGate => ({ id, status: "pass", reason: null, metrics, offenders: [] });
const fail = (id: BoardGateId, reason: string, metrics: Record<string, number> = {}, offenders: BoardGate["offenders"] = []): BoardGate => ({ id, status: "fail", reason, metrics, offenders });

const TOLERANCE = 0.01;

/**
 * The audit: shots tile the reel with no gap or overlap; cuts land on the beat; sung shots carry their words; clips sit
 * in their kind's window; no two shots in a row use the same picture; nothing banned is asked for; nothing is TODO.
 */
export function auditBoard(shots: readonly BoardShot[], opts: { beats: readonly number[] | null; banned?: readonly string[] }): BoardAudit {
  const gates: BoardGate[] = [];
  if (!shots.length) return { pass: false, gates: [fail("tile", "the board has no shots")] };
  const ordered = [...shots].sort((a, b) => a.t0 - b.t0);
  const seams = ordered.slice(1).map((s, i) => ({ at: s.t0, prev: ordered[i] })).filter((x) => Math.abs(x.at - x.prev.t1) > TOLERANCE);
  const start = ordered[0].t0 > TOLERANCE ? [{ shot: ordered[0].id, note: `the board starts at ${ordered[0].t0} s, not 0` }] : [];
  const tiles = [...start, ...seams.map((x) => ({ shot: x.prev.id, note: x.at > x.prev.t1 ? `a ${(x.at - x.prev.t1).toFixed(2)} s gap after ${x.prev.id}` : `${x.prev.id} overlaps the next shot by ${(x.prev.t1 - x.at).toFixed(2)} s` }))];
  const total = ordered.at(-1)?.t1 ?? 0;
  gates.push(tiles.length ? fail("tile", `${tiles.length} gap(s) or overlap(s)`, { shots: shots.length, seconds: total }, tiles) : pass("tile", { shots: shots.length, seconds: total }));
  const cuts = ordered.slice(1).map((s) => s.t0);
  if (opts.beats === null) gates.push(fail("cuts", "the song has no beat grid to check cuts against"));
  else {
    const g = cutsOnBeat(cuts, opts.beats);
    const metrics = Object.fromEntries(Object.entries(g.metrics).filter((e): e is [string, number] => typeof e[1] === "number"));
    gates.push(g.status === "pass" ? pass("cuts", metrics) : fail("cuts", g.reason ?? "cuts miss the beat", metrics, g.offenders.map((o) => ({ t: o.t, note: o.note }))));
  }
  const untyped = ordered.filter((s) => s.kind === "sung" && !(s.line && s.line.trim())).map((s) => ({ shot: s.id, note: `${s.id} sings but has no words` }));
  gates.push(untyped.length ? fail("words_typed", `${untyped.length} sung shot(s) without their words`, {}, untyped) : pass("words_typed", { sung: ordered.filter((s) => s.kind === "sung").length }));
  const outside = ordered.filter((s) => s.seconds < CLIP_WINDOWS[s.kind].min || s.seconds > CLIP_WINDOWS[s.kind].max).map((s) => ({ shot: s.id, note: `${s.id} is a ${s.seconds} s ${s.kind} clip (${CLIP_WINDOWS[s.kind].min}-${CLIP_WINDOWS[s.kind].max} s)` }));
  gates.push(outside.length ? fail("clip_windows", `${outside.length} clip(s) outside their window`, {}, outside) : pass("clip_windows", {}));
  const repeats = ordered.slice(1).filter((s, i) => s.plate !== null && s.plate === ordered[i].plate).map((s) => ({ shot: s.id, note: `${s.id} uses the same picture as the shot before it` }));
  gates.push(repeats.length ? fail("plates_unique", `${repeats.length} shot(s) repeat the picture before them`, {}, repeats) : pass("plates_unique", {}));
  const banned = (opts.banned ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean);
  const hits = banned.length ? ordered.flatMap((s) => banned.filter((w) => `${s.action} ${s.framing} ${s.devices.join(" ")}`.toLowerCase().includes(w)).map((w) => ({ shot: s.id, note: `${s.id} asks for "${w}"` }))) : [];
  gates.push(hits.length ? fail("banned", `${hits.length} banned treatment(s)`, { checked: banned.length }, hits) : pass("banned", { checked: banned.length }));
  const todo = ordered.filter((s) => /\bTODO\b/.test(`${s.framing} ${s.action}`) || !s.action.trim() || !s.framing.trim()).map((s) => ({ shot: s.id, note: `${s.id} has a field still to fill` }));
  gates.push(todo.length ? fail("todo", `${todo.length} shot(s) still have TODOs`, {}, todo) : pass("todo", {}));
  return { pass: gates.every((g) => g.status === "pass"), gates };
}
