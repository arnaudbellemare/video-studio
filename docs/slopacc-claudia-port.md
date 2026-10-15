# slopacc ← Claudia: implementation spec for porting Claudia's advantages

Target repo: `~/video-studio` on branch `feat/cloudflare-slop` (Node ≥ 24 TypeScript server in `server/`, shared
pipeline in `pipeline/`, Cloudflare Worker in `cloud/src/`, web editor in `cloud/web/`, Remotion templates in
`templates/`, Python helpers in `python/`, tests in `tests/*.test.ts` run with `node --test`).
Source of ideas: the Claudia toolkit (`claudia-bot/`, Python `slop` CLI + `docs/`). Claudia is **MIT licensed**
(`claudia-bot/LICENSE`, "Copyright (c) 2026 anabology"). We port *ideas and logic* and rewrite in slopacc's stack. If any
code is copied or closely translated (e.g. the flash counter or the AV-sync divergence math), keep the MIT notice in a
header comment of that file and add an entry to a `THIRD_PARTY_NOTICES.md`.

Facts below were read from the two codebases on 2026-10-15. Anything marked **(guess)** was not verified and must be
checked in the repo before relying on it.

---

## 0. Kickoff prompt for Claude Code (paste this)

```
You are working in ~/video-studio on branch feat/cloudflare-slop. Read docs/slopacc-claudia-port.md (this spec) fully
before editing. Then implement it phase by phase, in order (Phase 1 = measurable QA gates, Phase 2 = moderation retry
ladder + take audio-sync repair, then the rest). Rules:
- Before each phase: read the files the spec cites for that phase and confirm every "(guess)" item; if reality differs,
  adapt the design and note it in the spec's "Deviations" log at the bottom.
- Follow existing conventions: zod schemas with .strict(), SlopError/HttpError(status, code, message), ensureX(db)
  table creators, credits only through credits.ts (spend/charge/refund), node:test + node:assert/strict tests that
  synthesize media with ffmpeg lavfi, python helpers that print JSON on stdout.
- Never touch secrets, .env files, OPERATOR_KEY / STUDIO_LICENCE_PRIVATE_KEY / Stripe keys, or wrangler secrets.
- Do not break any existing template, the quote/approve/refund billing flow, or the recast consent check.
- No auto-posting to any social platform. No public unauthenticated tunnels. No curl|bash installers.
- After every milestone: npm run typecheck && npm test must pass; commit with a message "port(claudia): <milestone>".
  Do not push, do not deploy (no wrangler deploy), do not run paid generation in tests (use fakes).
- Stop and ask me before: any DB migration that rewrites existing rows, any change to prices/credit math, any new
  paid provider, any new env secret.
Start with Phase 1, milestone M1.1.
```

(Copy this spec into the repo as `docs/slopacc-claudia-port.md` first; the prompt refers to that path.)

---

## 1. Overview

slopacc already has: per-scene quote → approve → spend, refund on failed take (`server/slop.ts` `SlopJobs.quote/approve/
redo/select`, `cloud/src/reels.ts` `quote/approve/startScene/pollScene/failTake/sweepReels`), takes with `syncOffset`
(`SlopTake.syncOffset`, measured via `pipeline/sync.ts` `syncOffset()` at `server/slop.ts` ~l.784), a beat grid
(`python/analyze_track.py`, `pipeline/beats.ts`, `server/reelplan.ts`), word timing (`server/lyrics.ts`,
`pipeline/words.ts`), a provider-cost readback in `SlopJobs.costs()` (`providerCostUsd`, `marginUsd`), consent-gated
recast (`server/rights.ts` `recastConsented/consentToRecast`), and MCP tools in `server/mcp.ts` `buildMcpServer()`.

Claudia's edge is **rigor**: everything that mattered became a measured gate (`docs/80-review-qa.md` §1, 13 gates; "a
gate that cannot run is a fail"; "a missing or empty review is a failure, never a pass"), an honest moderation policy
(`docs/62-moderation.md`), a taste system (`docs/30-taste.md`, `slop/taste/*`), spend truth (`slop/ledger.py`), GPU
offload (`slop/gpu/*`), a full music-video pipeline (`docs/40`–`90`), and a failure catalogue (`docs/99-failures.md`).

This spec ports those as seven features (F1–F7), slopacc-native, multi-tenant (per account, not per "owner").

### Important correction from the sources (read before F2)
The slopacc gap table (`claudedocs/slopcc-product-inventory.md` ~l.330) lists "Moderation retry ladder — 3 stages +
closed-mouth cutaway — Missing". Claudia **explicitly forbids** an automatic ladder that *alters images* to get past a
filter (`docs/62-moderation.md` §1 rule 1: "Never alter an image to get it past a filter… or any automatic 'retry
ladder'… it was removed"; rule 6 "Never work around a safety control"). What Claudia *allows*: rewording the prompt
keeping the beat (rule 4), the same unaltered image on another provider (rule 2), a different original image (rule 3),
or keeping the shot without the clip / cutting away. F2's ladder is built only from those allowed steps.
Also: the gap table says "Audio sync repair of takes — Missing", but slopacc already measures and applies a per-take
offset (`pipeline/sync.ts`, `tests/sync.test.ts`, `SlopTake.syncOffset`). F2 extends this (divergence point + cut/cover)
and ports it to the Worker; it is not greenfield.

---

## 2. Architecture

```mermaid
flowchart LR
  subgraph Client
    ED[cloud/web editor] ; ST[server/studio.html] ; AG[MCP agents]
  end
  subgraph Node studio [server/*.ts]
    API[api.ts routes] --> SJ[slop.ts SlopJobs]
    MCP[mcp.ts buildMcpServer] --> SJ
    SJ --> MOD[NEW moderation.ts ladder]
    SJ --> QA[NEW qa/ gates runner]
    SJ --> SPEND[NEW spend.ts estimate+readback]
    SJ --> TASTE[NEW taste/ per-account]
    SJ --> MV[NEW mv/ storyboard, master, labels, copy]
    SPEND --> CR[credits.ts / pricing.ts]
    QA --> PY[python/ qa_*.py helpers]
    QA --> SYNC[pipeline/sync.ts + NEW avsync]
  end
  subgraph Worker [cloud/src]
    W[worker.ts] --> RL[reels.ts quote/approve/startScene/pollScene]
    RL --> MODW[NEW moderation.ts shared logic]
    RL --> QAW[NEW qa status in D1]
    RL --> CRW[credits.ts refundStatement]
  end
  subgraph GPU [optional, user-owned]
    GW[NEW gpu-worker: outbound HTTPS poll, per-worker token] -->|authenticated /v1/gpu/*| API
  end
  OR[(OpenRouter video)] --- SJ
  OR --- RL
  Client --> API ; Client --> W ; AG --> MCP
```

Shared pure logic (types, ladder decisions, gate thresholds) goes in `pipeline/` so both the Node studio and the
Worker import it, the same way `pipeline/video-models.ts` is shared ("so the Node studio and the Cloudflare Worker
share it", per its header comment).

---

## 3. Conventions to follow (observed in slopacc)

- **Schemas:** zod, `.strict()`, human messages (`server/slop.ts` `planSchema`; `cloud/src/reels.ts` `castName`).
- **Errors:** `SlopError(status, code, message, details?)` in Node; `HttpError(status, code, message)` in the Worker;
  `code` is snake_case (`invalid_plan`, `not_approved`).
- **DB:** SQLite in Node via `ensureX(db)` creators (`ensureSlop`, `ensureCredits`, `ensureRights`); D1 in Worker with
  prepared statements batched for atomicity (`failTake` + `refundStatement` in one batch). Use `CHECK (status IN …)`.
- **Money:** only via `server/credits.ts` (`spend`, `charge`, `refund`, `grant`, ref strings like `${jobId}:scene${n}`)
  and `cloud/src/credits.ts` (`spendStatement`, `refundStatement`). Prices via `server/pricing.ts` /
  `cloud/src/pricing.ts`; listed model prices via `pipeline/video-models.ts` `listedPrices()`.
- **Env:** `STUDIO_*` prefix in Node (e.g. `STUDIO_PRICE_MULTIPLIER`, `STUDIO_PUBLIC_URL`); Worker env typed in
  `cloud/src/env.ts`.
- **Python helpers:** single-file scripts with a docstring usage line, JSON to stdout, ffmpeg for decode, numpy
  (`python/analyze_track.py`).
- **Tests:** `tests/<area>.test.ts`, `node:test` + `assert/strict`, temp dirs via `mkdtemp`, synthetic media from ffmpeg
  `lavfi` (`tests/sync.test.ts`). No network, no paid calls (see `tests/noprovider.test.ts`, `tests/openrouter.test.ts`
  for fakes).
- **Comments:** short file-header comment saying what the module does and why (every server file has one).
- **MCP:** `server.registerTool(name, {…schema…}, handler)` in `server/mcp.ts`, backed by the `Backend` type (l.6).

---

## 4. Features

### F1. Measurable QA gates

**Goal.** Every reel gets a machine-checked QA report before it can be marked "final"; a gate that cannot run, or a
missing/empty review, is FAIL, never skip.

**What Claudia does.** `docs/80-review-qa.md` §1 gate table (alignment ear-check, board audit with `cuts` "every cut
within 0.03 s of a beat", `words_typed`, lyric gate N/N "every sung token drawn at its time", flash check "≤ 3 flashes
in every 1 s window", master tags "BT.709 matrix/primaries, sRGB transfer, tv range, frame count = duration × 24,
audio present", safety & canon scan, reviewer pass "a null review is a fail", spend truth). Code:
`slop/render/flash.py` `count_flashes()` (luminance on 96×54 frames; a transition = ≥25 % of pixels changing ≥0.10
luminance with the darker side <0.8; a flash = a pair of opposing transitions; sliding 1 s window); `slop/board/audit.py`
(guess: holds the `cuts`/`tile`/`words_typed` checks named in §2); `slop/sync/avsync.py` (lag + divergence);
`slop/review/scan.py` (`scan_sheets`, `record`, `status`, schema validation — a review doc is validated and a
template/empty doc is refused, `_refuse_template`).

**Where it plugs in.**
- After a reel is cut: `server/slop.ts` inside `SlopJobs` where the video is assembled (the `assemble` import from
  `pipeline/generate.ts`, used by tests; exact call site in slop.ts is a **(guess)** — find where `video`/`revision`
  are set).
- Beats: `pipeline/beats.ts` / `python/analyze_track.py` output `beats[]`. Words: `server/lyrics.ts`, `pipeline/words.ts`.
- Worker: `cloud/src/reels.ts` `finish()` (l.268) and `reelView()` (l.279).
- Templates: Remotion renders in `pipeline/render.ts` (guess) — run flash + tags gates on template renders too.

**Proposed modules.**
- `pipeline/qa/types.ts` — shared types and thresholds.
- `pipeline/qa/cuts.ts` — cut-to-beat gate (pure TS).
- `pipeline/qa/words.ts` — word-on-screen gate: every timed word of the scene `line` has a caption/frame showing it
  within its [t0,t1] (for reels: captions from the editor timeline; for templates: word timings from `pipeline/words.ts`).
- `python/qa_flash.py` — port of the flash counter (cite MIT). `pipeline/qa/flash.ts` wraps it.
- `pipeline/qa/tags.ts` — ffprobe check (colour primaries/transfer/matrix/range, fps×duration frame count, audio stream).
- `pipeline/qa/lipsync.ts` — uses `pipeline/sync.ts` + F2's divergence to give per-take sync verdicts.
- `server/qa.ts` — runner, persistence (`ensureQa(db)`), and "final" gating.
- `server/review.ts` — safety scan per take: contact sheet (ffmpeg tiles at fixed times, like Claudia's `take_times`)
  + structured review record; empty/invalid record ⇒ FAIL.
- Worker: `cloud/src/qa.ts` storing the report in D1; heavy gates (flash, ffprobe) run in the Node studio or the browser
  export path (`cloud/web` `export.ts`) — Workers cannot run ffmpeg **(design decision; confirm)**.

**Data model.**
```ts
type GateId = "cuts_on_beat" | "words_on_screen" | "lipsync" | "flash" | "master_tags" | "colour_tags"
  | "safety_scan" | "review_present" | "spend_truth";
type GateResult = { id: GateId; status: "pass" | "fail"; reason: string | null; // reason required on fail
  metrics: Record<string, number | string | boolean>; offenders: { t?: number; scene?: number; take?: number; note: string }[];
  ranAt: string; version: string };
type QaReport = { jobId: string; revision: number; gates: GateResult[]; pass: boolean; createdAt: string };
// thresholds (pipeline/qa/types.ts)
const QA = { cutToleranceS: 0.03, maxFlashesPerS: 3, flashArea: 0.25, flashDelta: 0.10, flashDarkSide: 0.8,
  fpsTolerance: 0, colour: { primaries: "bt709", matrix: "bt709", range: "tv" } };
```
Table `qa_reports(job_id, revision, report_json, pass, created_at, PRIMARY KEY(job_id, revision))`; table
`take_reviews(job_id, scene, take, verdict CHECK IN('ok','fix','block'), notes, reviewer, sheet_sha256, created_at)`.
Colour tags: Claudia expects sRGB transfer (`iec61966-2-1`) on BT.709 (80-review-qa §1 row 11); check what slopacc's
encoder currently writes **(guess)** and make the gate assert *the declared target*, configurable.

**API + MCP.**
- `GET /v1/slop/:id/qa` (Node `server/api.ts`) and `GET /v1/reels/:id/qa` (Worker), `POST …/qa/run`.
- `POST /v1/slop/:id/scenes/:n/takes/:t/review` — record a take review (validated).
- `SlopJob` gains `qa: { pass: boolean; failing: GateId[] } | null`.
- MCP: `run_qa(reel)`, `get_qa(reel)`, `review_take(reel, scene, take, verdict, notes)`; extend `get_reel` output.
- A reel cannot be marked `final`/handed off (e.g. `SlopJobs.handoff`) while `qa.pass` is false unless the caller
  passes `override: { reason }` (logged). Keep existing download working (do not block current users) — gating applies
  to a new "final" flag only.

**Config.** `STUDIO_QA_ENFORCE` (`off|warn|enforce`, default `warn`), `STUDIO_QA_CUT_TOLERANCE` (0.03),
`STUDIO_QA_MAX_FLASHES` (3).

**Tests (acceptance).** `tests/qa.test.ts`:
- cuts at beat±0.02 pass, one at +0.05 fails naming the cut.
- synthetic lavfi strobe at 5 Hz black/white fails flash (worst ≥4/s); 2 Hz passes; a single fade passes.
- ffprobe gate fails on an untagged file, passes on one encoded with the target tags; fails on a missing audio stream.
- words gate: a caption track missing one word fails with that word's index.
- **missing review ⇒ fail**; empty-notes "template" review refused (400); a gate whose tool is missing (no ffprobe)
  returns `fail` with reason, never `pass`.
- Worker: `cloud/tests/qa.test.ts` stores and reads a report.

**Dependencies.** ffmpeg/ffprobe (already used, `pipeline/env.ts` `settings().ffmpeg`), numpy (already used).
**Risks.** False flash fails on legitimate beat cuts to white — keep Claudia's area/delta defaults and expose offenders
with times. Gating too early annoys current users — default `warn`.

---

### F2. Moderation retry ladder + take audio-sync repair

**Goal.** When a take is declined by a provider filter, offer/run only *allowed* recovery steps, refund declines, and
never alter images. For sung takes, find where lip-sync diverges and cut/cover there.

**What Claudia does.** `docs/62-moderation.md` §1 rules 1–8, §2 provider table (e.g. OpenRouter Seedance
`InputImageSensitiveContentDetected.PrivacyInformation` → final for that image on that provider;
`InputTextSensitiveContentDetected` → reword; copyright-audio refusal → motion clips `generate_audio:false`, sung windows
retry once with re-cut window or reworded prompt, then other provider), §3 face-filter procedure, §4 reworded-wording
table, §6 real people. Declines recorded as `status:"declined"` and never counted as spend (rule 5;
`slop/ledger.py` `settle()`/`record()` void the take's charge rows). Sync: `docs/61-lipsync.md` (the clip's own audio
vs the given vocal; find divergence, cut on the last beat/eighth before it, cover the rest);
`slop/sync/avsync.py` header: 10 ms frames, log-mel 80 bins 50–7600 Hz, global lag ±1.0 s, 100 ms wave NCC,
divergence = first 300 ms stretch (≥60 % active, <30 % matched) that never recovers with a 400 ms matched run;
`slop/sync/coverage.py` (coverage per window).

**Where it plugs in.**
- Node: `server/slop.ts` the take generator (comment at ~l.674 "Generates one take of one scene into `out` (one retry
  for transient failures)"), `redo()` (l.404), take status type `SlopTakeStatus` (l.33).
- Worker: `cloud/src/reels.ts` `pollScene` → `failTake()` (l.54) which already refunds in the same batch; `job.error`
  string is where the provider reason arrives (l.86–87).
- Provider: `server/openrouter.ts`, `pipeline/openrouter-video.ts`, `cloud/src/openrouter.ts`.
- Sync: `pipeline/sync.ts` (`transients`, `bestLag`, `syncOffset`), `server/slop.ts` ~l.784.

**Proposed modules.**
- `pipeline/moderation.ts` (shared): `classifyDecline(provider, error): DeclineKind` from known strings (start with the
  §2 strings; unknown ⇒ `"unknown"`, treated as a normal failure); `nextStep(state): LadderStep | null`.
- Ladder (only allowed steps, each at most once, all logged):
  1. `reword` — LLM rewrite of the prompt that keeps the beat (same scene `line`, same action), banned from adding
     evasion tricks; uses existing `server/openrouter.ts` chat model or `server/prompt.ts` helpers **(guess)**.
     Text-filter declines only.
  2. `alt_provider_same_image` — only if a second provider is configured (fal key exists per `RECAST_NEEDS_LINKS`
     text in slop.ts) and that provider is allowed for the account; unchanged image bytes (assert sha256 equal).
  3. `ask_for_other_image` — stop; return `needs_user` with the decline reason. Never auto-pick or edit an image.
  4. `cutaway` — for sung scenes: propose a non-face / closed-mouth motion take (prompt-only change: framing away from
     the singer's mouth, e.g. hands, wide, back view) or keep the scene on its still image (Ken-Burns in the cut).
     Requires user approval because it changes the creative (proposal, not automatic, unless the account opts in).
  - Audio-copyright decline: retry once with `generate_audio:false` for non-sung scenes **(guess: check the OpenRouter
    video request supports it)**.
  - Hard rule: image transforms (grade/blur/crop/noise/resize) are not implemented and a test asserts the ladder never
    changes image hash.
- `pipeline/avsync.ts` — extend `syncOffset` to `syncCheck(clip, slice, beats): { offset, confidence, syncedUntil,
  divergence: number|null, cutAt: number|null }` (cut = last beat or eighth ≤ synced-until). Optionally do the mel/NCC
  math in `python/avsync.py` (MIT notice) and call it like `analyze_track.py`.
- `server/slop.ts`: on sung takes store `sync_divergence`, `sync_cut_at`; the cut trims the take at `cutAt` and the
  remainder is either covered by another take or flagged for a cover (F6 lip-sync piece).

**Data model.**
```ts
type DeclineKind = "image_face" | "text" | "audio_copyright" | "audio_sensitive" | "silent" | "unknown";
type LadderStep = "reword" | "alt_provider_same_image" | "ask_for_other_image" | "cutaway";
type LadderAttempt = { step: LadderStep; take: number; declineKind: DeclineKind; prompt: string | null;
  provider: string; imageSha256: string | null; outcome: "declined" | "failed" | "succeeded" | "needs_user"; at: string };
```
`SlopTakeStatus` gains `"declined"` (DB CHECK constraint change in `ensureSlop` l.192 and D1 `takes` — migration needs
user OK per kickoff). `SlopTake` gains `declineKind`, `ladder: LadderAttempt[]`, `sync: { divergence, cutAt } | null`.
Declined takes: credits refunded exactly like failed takes (reuse `refund()` / `refundStatement`), shown as spend 0
in `costs()` (l.256–280 already zeroes failed redos — include `declined`).

**API + MCP.** `POST /v1/slop/:id/scenes/:n/recover { step }`, `GET …/ladder`. MCP: `recover_scene(reel, scene, step)`;
`get_reel` shows `declineKind` and allowed next steps. Worker: same under `/v1/reels/:id/scenes/:n/recover`.

**Config.** `STUDIO_LADDER_AUTO` (`reword` only by default; `none` to disable), `STUDIO_ALT_PROVIDER` (none by default).

**Tests.** `tests/moderation.test.ts`: classify each §2 error string; ladder never repeats a step; image hash unchanged
across steps; declined take refunded once (idempotent ref); `ask_for_other_image` returns needs_user; no image-edit
code path exists. `tests/sync.test.ts` extend: a clip that matches 2.0 s then becomes noise yields divergence ≈2.0±0.05
and `cutAt` = last beat ≤ 2.0. Worker test for declined + refund batch.
**Dependencies.** none new. **Risks.** Reword could be used to smuggle disallowed content — reword prompt must keep
intent and is itself subject to the provider filter; log every reword verbatim. Policy risk if anyone later adds image
"tweaks" — put Claudia's rule 1 in a code comment and test.

---

### F3. Taste learning, per account

**Goal.** Learn each customer's look from references and verdicts, produce a per-account look bible that conditions
style choice and prompts — and never applies one customer's taste to another.

**What Claudia does.** `docs/30-taste.md`: pool from Are.na channels / folders / URLs (≤600 blocks), CPU image
embeddings cached (`slop/taste/embed.py`, ~0.35 s/image), A/B tap feed served on the phone (`slop/taste/server.py`,
`static/feed.html|js`) or pair sheets in chat (§2.4b), fit/meter/stop rule (`model.py`), tokens
`taste/taste-tokens.json` + `taste/look-bible.md` (`tokens.py`), verbatim verdicts `taste/verdicts.jsonl`
(`verdicts.py` `record()`), confirmed rules live in decisions, not tokens (§1), `apply` only after owner OK, font A/B
(`fonts.py`), lesson #1 "a verdict on a finished piece beats any number of A/B picks" (§0). Are.na via `arena.py`
with optional `ARENA_TOKEN`. Tunnel via `tunnel.py` (do NOT port).

**Where it plugs in.** Styles: `server/styles.ts`, `cloud/src/styles.ts`, `styles/*.json` (`SlopDeps.styles`),
`SlopJobs.styleLook()` (l.237); prompts: `server/prompt.ts` / `castPrompt`; director chat `server/chat.ts`,
`cloud/src/director.ts`; accounts `server/accounts.ts`; media library `server/library.ts`.

**Proposed modules.** `server/taste/{store,pool,embed,feed,tokens,verdicts}.ts`; `python/taste_embed.py` (CPU image
embedding, cached by sha256 — model choice to be decided; guess: open-weights CLIP-class model, licence-checked);
`client`/`cloud/web` page `taste` (tap feed served by the studio itself, behind the account's existing auth — no
tunnel); `pipeline/taste/tokens.ts` (palette, contrast, texture, type tokens computed from image stats like Claudia's
`imgstats.py`).

**Data model.** Tables keyed by `account_id`: `taste_pool(account_id, item_id, source CHECK IN('upload','arena','url'),
media_id, sha256, added_at)`, `taste_embeddings(sha256, model, vector BLOB)` (shared cache by content hash only),
`taste_taps(account_id, left, right, pick, at)`, `taste_verdicts(account_id, subject_kind CHECK IN('rule','reel','take'),
subject_ref, status CHECK IN('confirmed','rejected','noted'), note_verbatim, at)`, `taste_profiles(account_id, version,
tokens_json, look_bible_md, confirmed_at NULL)`.
`type TasteTokens = { palette: string[]; contrast: number; saturation: number; texture: string; type: { family: string }[];
rules: { id: string; status: "suggested" | "confirmed" | "rejected" }[] }`.

**API + MCP.** `/v1/taste/pool` (POST add uploads/arena slug/urls), `/v1/taste/feed/next`, `/v1/taste/tap`,
`/v1/taste/verdict`, `/v1/taste/profile` (GET; POST confirm). MCP: `taste_status`, `taste_record_verdict`,
`taste_get_look_bible`, `taste_apply(confirm: boolean)`. Plans may reference `style: "taste"` resolved per account.

**Config.** `STUDIO_TASTE=on|off`; `ARENA_TOKEN` optional (per-account token stored like other account secrets, never
logged; guess: there is no per-account secret store yet — then support public Are.na channels only first).

**Tests.** per-account isolation (account B never sees A's pool/profile); verdict stored verbatim; profile not applied
until confirmed; embedding cache hit by sha256; feed never serves the same pair twice; reel verdict outweighs taps in
token ranking (Claudia §0 lesson 1).
**Dependencies.** embedding model + Python deps (decision required, licence check). **Risks.** privacy of reference
images; URL import is SSRF-prone (reuse `pipeline/fetch.ts` guards if present — guess) — allow https only, size caps.

---

### F4. Optional remote/home GPU worker (security-hardened)

**Goal.** Offload stems, lyric alignment, depth maps (and Whisper word times) to a user-owned GPU; CPU fallback always.

**What Claudia does.** `slop/gpu/README.md`: paired mode (box job server behind a Cloudflare *quick tunnel*, PC worker
polls it) and direct mode (local exec + file copy). `slop/gpu/server.py`: binds 127.0.0.1; all routes except
`/gpu/health` need `Authorization: Bearer` compared to a stored sha256 in constant time; one-time pairing code traded for
a per-worker secret; 30 bad codes/min ⇒ 429; body caps (JSON 256 KiB, upload pieces 33 MiB); routes `hello`, `next`
(long poll 20 s), `jobs/ID/in|out|event|done` with sha256 of outputs; "No API key or account secret is ever sent to the
PC" (README l.178). **Not ported:** the pairing line `curl … | bash` / `irm … | iex`, which runs whatever the box serves
(the README's own TRUST note), and the public quick tunnel.

**Hardened design for slopacc.**
- Worker is a **versioned package** the user installs deliberately (e.g. `npm i -g @video-studio/gpu-worker` or a
  signed release archive with published sha256) — never piped from the server. The server never serves executable code.
- Worker makes **outbound HTTPS only** to the studio's existing authenticated origin (`STUDIO_PUBLIC_URL` or the
  Worker domain). No inbound port, no quick tunnel, no unauthenticated endpoint other than an existing health route.
- Pairing: account creates a pairing code in the UI (short TTL, 10 min, single use, stored hashed); worker exchanges it
  for a **scoped worker token** (only `/v1/gpu/*`, revocable, hashed at rest, rotated); constant-time compare; rate
  limit bad attempts (port Claudia's 30/min ⇒ 429).
- Jobs carry only input files (signed, expiring URLs as in `SlopDeps.signedUrl`) and a closed enum of tasks with
  server-chosen parameters — no shell strings, no arbitrary model URLs. Outputs uploaded with sha256, size caps, and
  validated (JSON schema / audio/video probe) before use.
- No provider keys or account secrets to the worker.

**Where it plugs in.** Song analysis `python/analyze_track.py`, `server/reelplan.ts`, `server/lyrics.ts`; a job queue
table in `server/db.ts`. Worker side optional later.

**Modules.** `server/gpu.ts` (queue, pairing, routes), `pipeline/gpu/protocol.ts` (shared types), `packages/gpu-worker/`
(separate small TS or Python package; guess: Python fits stems/whisper/depth better — then `python/gpu_worker/`).
`type GpuTask = "stems" | "align_lyrics" | "depth" | "whisper_words"`;
`type GpuJob = { id; accountId; task: GpuTask; inputs: { name; url; sha256 }[]; params: Record<string, number|string>;
state: "queued"|"claimed"|"running"|"done"|"failed"|"expired"; claimedBy: string|null; leaseUntil: string }`.

**API/MCP.** `POST /v1/gpu/pair-codes` (account auth), `POST /v1/gpu/hello`, `POST /v1/gpu/next`, `PUT
/v1/gpu/jobs/:id/out/:name`, `POST /v1/gpu/jobs/:id/done`, `DELETE /v1/gpu/workers/:id`. MCP: `gpu_status` (read-only).
**Config.** `STUDIO_GPU=off` default.
**Tests.** pairing code single-use + expiry; token hashed at rest; wrong token 401 constant-time; 31st bad try 429;
worker of account A cannot claim B's jobs; lease expiry requeues; oversized/sha-mismatched output rejected; CPU fallback
when no worker within timeout; grep test: no route serves `.sh/.ps1/.zip`.
**Risks.** remote code execution via a compromised worker package (sign releases); data exposure of songs (signed URLs,
short TTL).

---

### F5. Cost estimate before paid calls + actual spend readback

**Goal.** Every paid call has an estimate before it runs and a readback after; reconciled with the credit ledger.

**What Claudia does.** `slop/ledger.py`: append-only rows `{ts, provider, model, kind, est_usd, units, request_id,
status, credits, note}`; `settle()` voids a failed/declined take's charges; `spent_usd`, `check_budget`,
`assert_spend_allowed`; `docs/80-review-qa.md` gate 12 "Spend truth": ledger plus the provider's real usage/key
limit/balance (OpenRouter `GET /api/v1/key`, per `docs/96-setup-and-hardware.md`), "before and after every paid batch".

**slopacc today.** Quote/approve (`SlopJobs.quote/approve`, `/v1/reels/quote`, `approve`), prices from
`pipeline/video-models.ts` `listedPrices()` and `server/pricing.ts` `sceneCredits/recastCredits`, refunds
(`credits.ts refund`, `cloud/src/credits.ts refundStatement`), provider cost readback in `SlopJobs.costs()`
(`providerCostUsd`, `marginUsd`, `providerCostKnownFor`), Worker stores `cost_usd` on takes (reels.ts l.80), global
budget `cloud/src/budget.ts`, chat cost caps `STUDIO_CHAT_MAX_CREDITS`.

**Plan.** Do not replace credits. Add `server/spend.ts` + `cloud/src/spend.ts`:
- `estimate(call)` before every provider submit (video takes, redos, ladder retries, chat, GPU none) — store
  `est_usd` from `listedPrices` at submit time; refuse when the estimate exceeds the approved credits' value for that
  scene (guards price changes between quote and run) — **requires user OK** since it can block runs; default `warn`.
- `readback(take)` after completion: provider-reported cost (already captured where the provider says) → `actual_usd`.
- `spend_ledger` table: `(id, account_id, job_id, scene, take, provider, model, kind, est_usd, actual_usd, status
  CHECK IN('submitted','succeeded','failed','declined','refunded'), credits, request_id, at)`; declined/failed ⇒ 0.
- Operator-only reconciliation: compare ledger sum vs OpenRouter key usage (`GET /api/v1/key`) — operator route under
  existing `OPERATOR_KEY` auth (`cloud/src/worker.ts` l.58–60); code must read the key from env only, never log it.
- Surface in `quote` response: `estimate: { usd, credits, priceSource, pricedAt }`; in `get_reel`: `actual`.
**MCP.** extend `quote_reel` and `get_usage`; add `get_spend(reel)`.
**Tests.** estimate equals `sceneCredits` math; declined take shows 0 actual and refund once; price-drift case flagged;
ledger idempotent on retries (same request_id); readback absent ⇒ `actual_usd null`, never 0.
**Risks.** touching billing — no change to credit amounts or existing refund refs; additive only.

---

### F6. Fuller music-video pipeline pieces

**Goal.** Optional richer flow for music videos: storyboard with audit, plates, measured lip sync with covers, broadcast
master + vertical cut, AI-content labels, posting copy (draft only).

**What Claudia does.**
- Storyboard: `docs/40-storyboard.md` (`board/shots.json`, draft from analysis, pace per tier, TODOs filled by commands,
  audit `slop/board/audit.py` gates `tile`, `cuts`, `words_typed`, `graphics`, `lead_share`, `motion_budget`,
  `clip_windows` (sung 4–8 s, motion 4–12 s), `plates_unique`, `banned`, `treatments`, `todo` — 80-review-qa §2).
- Plates: `docs/50-plates-midjourney.md`, `docs/51-plates-api.md`.
- Lip sync: `docs/61-lipsync.md` (clean vocal window, sync check, cut on last eighth, covers, coverage).
- Master: `docs/90-master-publish.md` §1–3 (frames, encode, loudness), §4 vertical "render through the engine, not
  crop" (1080×1920; platform UI safe zones ≈ bottom 20 %, right 12 %, top 10 %; 15–60 s hook cut; gates again), §5
  AI labels (disclose; tools line), §6 posting copy template, §8 scrub rules, §10 delivery checklist.

**Where it plugs in.** `server/reelplan.ts` (bar-snapped planner), `server/board.ts` (207 lines — existing board; read
it, guess it is a scene board UI backend), `server/scenes.ts`, `pipeline/reel.ts`, `pipeline/post.ts`,
`pipeline/render.ts`, `templates/rhythm-cut*.ts`, `templates/ig-cut.ts`, `cloud/web` editor `export.ts`.

**Modules.**
- `pipeline/mv/board.ts` — `BoardShot { id, t0, t1, line: number|null, kind: "sung"|"motion"|"still", plate: mediaRef|null,
  framing, action, devices[] }` + `auditBoard()` porting the audit gates relevant to slopacc (tile, cuts, words_typed,
  clip_windows mapped to slopacc's 5–10 s scene limits, plates_unique, banned, todo).
- Plates: reuse scene `image` and cast refs; add `plates` as candidates per shot (several media refs; user picks).
- Lip sync covers: from F2 `cutAt`, `pipeline/mv/coverage.ts` computes sung coverage per scene and proposes covers
  (another take or a motion insert) as proposals.
- `pipeline/mv/master.ts` — broadcast master profile (BT.709 tags, loudness target — guess −14 LUFS integrated for
  streaming; Claudia §3 has the measured value, read it), plus `vertical`: re-layout via templates' 9:16 variants
  (`*-story.ts`, `ig-cut.ts`) rather than cropping; safe-zone check for captions.
- `pipeline/mv/labels.ts` — AI-content disclosure: burn-in optional chip, metadata, and a checklist in the result
  (`aiDisclosure: { required: true, tools: string[] }`).
- `pipeline/mv/copy.ts` — posting copy draft from the template in §6 (title, premise line, "made with AI: …" tools
  line). **Draft text only; never posted.** Drop Claudia-specific credit lines unless the reel uses Claudia.
**API/MCP.** `plan_board`, `audit_board`, `make_vertical`, `get_posting_copy` (returns text). No publish tool.
**Tests.** audit catches gap/overlap and off-beat cut; vertical output 1080×1920 with tags; captions inside safe zone;
posting copy always includes the AI line; no network call in copy/labels.
**Risks.** scope creep — ship behind `STUDIO_MV_PIPELINE=on`.

---

### F7. Failures log / lessons docs

**Goal.** A living symptom → cause → fix catalogue, plus a gate rule: every user-observed problem becomes a metric or
required field.

**What Claudia does.** `docs/99-failures.md` (sections A–M: brief, song, analysis, plates, clips/lip sync, moderation,
spend, colour, motion, review, render, orchestration, publish; tagged by source; "See" column to the rule doc).
**Plan.** `docs/failures.md` in slopacc with the same table shape; seed with slopacc-relevant Claudia rows (rewritten,
with "[claudia]" tag and MIT attribution) — e.g. F-section moderation rows, G spend, J review ("null review read as
pass"), K encode colour tags; and slopacc's own (from `claudedocs/*` notes and test names like `render-retry.test.ts`).
Add `tests/docs.test.ts`: every row has symptom/cause/fix/see, and every `see` path exists.

---

## 5. Phased plan

| Phase | Milestone | Content | Done when |
|---|---|---|---|
| 1 | M1.1 | `pipeline/qa/types.ts`, cuts gate, flash (`python/qa_flash.py`), ffprobe tags gate + tests | tests green |
| 1 | M1.2 | `server/qa.ts` runner + `qa_reports` table + `GET/POST /qa` + MCP `run_qa/get_qa`, mode `warn` | report on every new cut |
| 1 | M1.3 | words-on-screen + lipsync verdict gates; take safety scan (contact sheet + `take_reviews`), missing review = fail | tests incl. null review |
| 1 | M1.4 | Worker: D1 qa table, `/v1/reels/:id/qa`; browser export runs flash/tags where ffmpeg unavailable (guess: wasm/mediabunny analysis) | Worker tests |
| 2 | M2.1 | `pipeline/moderation.ts` classify + ladder; `declined` status migration (ask first) | moderation tests |
| 2 | M2.2 | wire ladder into `slop.ts` take generator and Worker `pollScene/failTake`; refunds; MCP `recover_scene` | refund-once tests |
| 2 | M2.3 | `syncCheck` divergence + `cutAt`; cut trims sung take; Worker parity | extended sync tests |
| 3 | M3 | F5 spend ledger, estimate before submit, readback, operator reconcile | billing tests unchanged + new |
| 4 | M4 | F7 failures doc + docs test (cheap, do alongside) | docs test |
| 5 | M5 | F6 board + audit, coverage/covers, master/vertical, labels, copy | MV tests |
| 6 | M6 | F3 taste per account (pool, embeddings, feed page, verdicts, profile, apply) | isolation tests |
| 7 | M7 | F4 GPU worker (pairing, scoped tokens, queue, package) | security tests |

---

## 6. Do not

- Do not read, print, move, or edit secrets: `.env*`, `OPERATOR_KEY`, `STUDIO_LICENCE_PRIVATE_KEY`, `STRIPE_*`,
  `OPENROUTER_API_KEY`, `ANTHROPIC_*`, wrangler secrets; do not change owner/operator key auth (`cloud/src/worker.ts`).
- Do not change credit prices, packs, multipliers, or existing refund refs; billing changes are additive.
- Do not break or re-render-change existing templates (`templates/*.ts`, `templates/registry.ts`); run their tests.
- Do not remove or weaken the recast consent check (`server/rights.ts` `recastConsented`, `RECAST_CONSENT_*`, the
  `recast.consent` field in `planSchema`) or the rights acceptance; the ladder may not bypass it.
- Do not implement any image alteration to pass a filter, or any step that hides content from a safety filter.
- Do not generate real people without the existing consent gate; never put words in a real person's mouth.
- No auto-posting / social publish APIs; posting copy is text for the user.
- No public unauthenticated tunnels, no `curl | bash` / `irm | iex`, no server-served executables.
- No paid calls in tests; no deploys; no pushes; no destructive git.
- Do not copy Claudia code without the MIT notice; do not copy Claudia-specific branding/credits into slopacc output.

## 7. Open questions / guesses to verify
- Exact place in `server/slop.ts` where the cut is assembled and `revision` bumped.
- Whether the encoder already sets BT.709/sRGB tags (`pipeline/render.ts`/`post.ts`).
- Whether OpenRouter video requests accept `generate_audio:false` for the Hailuo family (`VIDEO_MODEL_FAMILIES =
  ["minimax/hailuo-"]`); Claudia's provider table is Seedance/Higgsfield-specific, so decline strings for Hailuo must be
  collected from real `job.error` values before classification is trusted.
- `server/board.ts` purpose; a per-account secret store for `ARENA_TOKEN`.
- Embedding model + licence for F3.

## 8. Deviations log
(Claude Code: append dated notes here when the repo differs from this spec.)

- 2026-10-15 (M1.1) The Claudia source (`claudia-bot/`) is not on this machine, so the flash counter is written from
  this spec's description of `slop/render/flash.py`, not translated from its code; the MIT notice is kept anyway
  (THIRD_PARTY_NOTICES.md).
- 2026-10-15 (M1.1) `python/qa_flash.py` became `pipeline/qa/flash.ts` (TypeScript, streaming ffmpeg grey frames):
  the default `python3` here has no numpy, and `pipeline/sync.ts` / `pipeline/beats-core.ts` already do their signal
  work in TS. Same thresholds (96x54, area 0.25, delta 0.10, darker side < 0.8, pairs of opposing transitions).
- 2026-10-15 (M1.1) Colour tags are checked inside `master_tags` (`colour_tags` stays a reserved GateId). The
  default target is BT.709 primaries/transfer/matrix, tv range. No current encoder writes primaries or transfer, so
  every existing reel fails this gate until the master step tags it; with libx264 the tags only land through
  `-x264-params colorprim=bt709:transfer=bt709:colormatrix=bt709` (the generic `-color_*` flags leave primaries and
  transfer unset in this ffmpeg build). Encoders are not changed in M1.1 (spec §6: no template render changes).
- 2026-10-15 (M1.1) The frame-count check reads `nb_frames` with `-count_frames` and compares it to
  round(video duration x fps) with tolerance 0 frames.
- 2026-10-15 (M1.2) A reel without a song leaves `cuts_on_beat` out of its report (not applicable), while a song
  with no steady pulse keeps the gate and fails it (cannot run = fail). QA runs inside `cutReel` right after the
  revision bump, so it is covered by the job queue's `whenIdle()` seam; a QA error is written as failing gates and
  never fails the reel. `run_qa` re-checks the current cut (409 before the first cut).
- 2026-10-15 (M1.2) With today's encoders every Node reel's `master_tags` gate fails (no BT.709 primaries/transfer);
  in `warn` mode this is visible in `qa.failing` and changes nothing else.
- 2026-10-15 (M1.3) `words_on_screen` is a pure gate (`pipeline/qa/words.ts`) but is not in the Node reel report:
  Node reels burn no captions today, so there is no caption track to check. It is meant for the editor's export
  (cloud/web captions), wired in M1.4.
- 2026-10-15 (M1.3) `lipsync` in M1.3 means "every singing take in the cut has a measured sync offset" (an
  unmeasured take fails). The divergence point and cut/cover come with F2 (M2.3).
- 2026-10-15 (M1.3) Contact sheets are 2x2 tiles of frames at 10/35/60/85 % of the take
  (`sheet-<scene>-<take>.jpg`, served as signed `slop` files). A review is tied to the sheet's sha256; notes must be
  at least 12 characters and not a placeholder. Routes: `GET/POST /v1/slop/:id/scenes/:n/takes/:t/{sheet,review}`;
  MCP `get_take_sheet` (image) and `review_take` (reviewer "agent"). `safety_scan` fails while any take in the cut is
  unreviewed (incomplete scan) or marked fix/block.
- 2026-10-15 (M1.4) The Worker cannot run ffmpeg, so the browser export measures flashes on the frames it draws
  (canvas scaled to 96x54, BT.601 luma) and reads the finished MP4 back with Mediabunny for colour tags, packet count,
  duration and sound; it sends these as `qa` with `/finish`, and the Worker turns them into gates with the shared
  pure cores (`pipeline/qa/flash-core.ts`, `pipeline/qa/tags-core.ts`). Cuts on the beat are checked by the Worker
  itself from the stored song analysis. The measurements are self-reported by the customer's browser (labelled as
  such in this design); they can show a problem, not certify the absence of one.
- 2026-10-15 (M1.4) Checked in a real browser: a 5 Hz strobe clip read 6 flashes in its worst second in the browser
  and 6 with the Node gate on the same file; Mediabunny's encoder writes BT.709 primaries/transfer/matrix and tv
  range (ffprobe confirms), so browser exports pass master_tags while Node reels do not yet.
- 2026-10-15 (M1.4) On slopacc, lipsync and the two review gates fail with "not measured / not reviewed on slopacc
  yet" until those exist there. New D1 table `qa_reports` (migration 0006, additive). Not applied to the live D1 and
  not deployed (kickoff rule: no deploys); `GET /v1/reels/:id/qa`; reel views gain `qa`.
- 2026-10-15 (M2.1) `DeclineKind` gains `"moderated"`: Hailuo/FLUX through OpenRouter refuse with a generic "Request
  Moderated (Moderation Reasons: ...)" that does not say whether the image or the text tripped the filter. It gets the
  allowed steps reword -> same image on another provider -> ask for another image (-> cutaway when it sings).
  Steps per kind are in `stepsFor()`; a face refusal never rewords. Only a reword may run automatically
  (STUDIO_LADDER_AUTO), a cutaway is proposed. The `declined` status migration is held for the user's OK (it
  rebuilds `slop_takes` and D1 `takes`, which rewrites their rows).
- 2026-10-15 (M2.2, owner's decision) The spec's new `declined` status is replaced by an extra `decline_kind` column
  (on `slop_jobs` and `slop_takes`, added with `ALTER TABLE ADD COLUMN`; existing rows untouched). A refused take
  keeps status `failed`, so every existing reader, refund and view is unchanged; `decline_kind` (null for an ordinary
  failure) is what tells a filter refusal apart. The Worker's D1 migration will follow the same shape.
- 2026-10-15 (M2.2) The automatic step is a reword only (`STUDIO_LADDER_AUTO`, default `reword`; `none` turns it
  off): once per scene, through the studio's chat model with `REWORD_SYSTEM`, retried under the credit already
  approved for that scene. A chat model that is down never reworded anything, so it does not use up the step; a
  model that answers REFUSE (or returns the same text) is logged as `needs_user` and the step is spent. The ladder
  log lives in `slop_jobs.ladder_json`, per scene.
- 2026-10-15 (M2.2) `POST /v1/slop/:id/scenes/:n/recover {step, credits, prompt?}` and MCP `recover_scene` accept
  only the step the ladder offers next (`scenes[].recovery.next`), on a finished reel whose scene's newest take was
  refused. `reword` needs the person's own prompt and keeps the refused take's lip-sync choice; `cutaway` is a
  non-singing take with a fixed change that keeps the mouth out of shot; both charge the scene's redo price and are
  refunded if they fail. `ask_for_other_image` is free and only stops (the person picks a picture; nothing alters
  one). `alt_provider_same_image` is never offered: no second provider is configured. A reel refused before it
  finished is refunded per the existing rule and shows `declineKind`; it is recovered by making it again, not through
  `recover` (deviation: the spec's per-scene recovery for an unfinished reel is not built).
- 2026-10-15 (M2.2, Worker) The Worker has no redo, so its ladder is the automatic reword only: when take 1's job
  comes back refused by a filter, take 1 fails without a refund and take 2 starts under the same credit, in one D1
  batch (exactly one of concurrent polls or the sweep moves it on). The scene's text is reworded through OpenRouter
  chat (`REWORD_SYSTEM`, the director's model, not charged to the customer) and the request is rebuilt from the
  stored start input (`takes.start_json`: the same picture refs, fresh signed links). A model REFUSE, a chat that is
  down, or a second refusal fails take 2 and refunds the scene under the scene's existing refund ref. A refusal at
  submit time still frees the scene (as before) and now carries `declineKind` in the error details. The view shows
  `scenes[].take.declineKind`. Migration `0007_declines.sql` adds three nullable columns (no row rewritten); applied
  to the local dev D1 only. A cost for the second video job is ours, not the customer's.
- 2026-10-15 (M2.3) The sync math lives in a pure `pipeline/sync-core.ts` (shared with the browser) rather than a new
  `pipeline/avsync.ts`; `pipeline/sync.ts` keeps the ffmpeg decode and adds `syncCheck(clip, slice, beats)`. The local
  match is the loudness envelope's correlation over 100 ms (Claudia matches log-mel frames); the stretch rule is
  Claudia's (300 ms, >= 60 % active, < 30 % matched, no later 400 ms matched run). One addition: a stretch found late
  because of a moment of chance agreement walks back at most 300 ms to where less than half is matched (a test shows
  0.3 s of drift without it). Measured on the synthetic voice: divergence 1.96 s for a 2.0 s stop.
- 2026-10-15 (M2.3) Times are on the slice's clock (the scene's own time after the offset shift), and beats are the
  song's beats inside the scene, so `cutAt` is the last beat or eighth at or before the divergence (0 when none fits).
  A take is only marked when the cut point falls before the scene's end. In the cut, the take plays to `cutAt` and
  the scene's own picture covers the rest with a slow push-in (the spec's still-image cover); with no picture the
  frame at `cutAt` holds. The lipsync gate passes a covered scene and counts it (`coveredScenes`). Stored in
  `slop_takes.sync_divergence/sync_cut_at` (ALTER ADD); shown as `SlopTake.sync`.
- 2026-10-15 (M2.3) Limit found while testing: the lag is one global best match, so a model that jumps to a new
  steady offset for most of a take is aligned to the majority and its first part is not flagged. Recorded here, not
  handled.
- 2026-10-15 (M2.3) A song that is mostly silence between hits (the drum-loop test song) never diverges by this rule,
  since it only counts sung stretches; the end-to-end test uses a sung fixture.
- 2026-10-15 (M2.3, Worker parity) slopacc cuts in the browser, so the browser checks each sung clip
  (`cloud/web/sync.ts`: WebAudio decode to 4 kHz mono, then the same pure `checkSync`) with beats from the reel's
  tempo, starts a late clip at its offset (an early one plays as is: the editor's clips cannot lead in), and holds
  the frame from the cut point (`Clip.holdFrom`, read through `sourceTime` by the preview and the export); the scene
  keeps its length. The picture cover is Node-only for now: the editor has no picture clips. The measurements go to
  `/finish` as `qa.sung` and become the Worker's lipsync gate (self-reported by the browser, like the flash and tag
  measurements). Checked in a real browser on synthetic media: the browser read the same divergence (2.05 s), cut
  point (1.8 s) and confidence (0.54) as Node on the same files, and an export with `holdFrom: 1.2` stayed on the
  first colour at 2.5 s while one without it moved on. Not covered: a re-export from the editor does not re-measure
  sync (its lipsync gate fails as unmeasured).
- 2026-10-15 (M3, Node) `server/spend.ts` keeps `spend_ledger` (new table, additive): one row per paid video call,
  recorded before it runs at the provider's listed price (`pipeline/spend-core.ts`, the same sums the credit prices
  are built from, without the multiplier; a test shows `creditsForUsd(estimate)` equals `sceneCredits`) and settled
  once after with what the provider reported (null when it reported nothing, never 0). A failed or refused call
  settles at 0 (assumption: the provider does not bill a job it did not deliver). Each paid call has its own request
  id (`job:scene:take:n`), so a retry is its own row and recording the same id twice is one row. Credits, prices and
  refund refs are unchanged.
- 2026-10-15 (M3) Price drift (a call that costs more than its approved credits are worth) is flagged on the row and
  logged, in warn mode only: refusing such a run needs the owner's OK (spec), so no blocking mode is built.
- 2026-10-15 (M3) The estimate and the spend ledger are operator-only (`GET /v1/slop/:id/estimate`, `/spend`, MCP
  `get_spend`), not part of the customer's quote and `get_reel`: the existing rule is that customers never see the
  studio's costs (`costs()`). `quote_reel` and `get_usage` are unchanged. Chat turns keep their own cost records
  (`chat_turns`); they are not duplicated into this ledger. Reconciling against the provider's key usage is on the
  Worker (where OpenRouter is billed), not the Node studio.
- 2026-10-15 (M3, Worker) `cloud/src/spend.ts` and D1 `0008_spend.sql` (new table; applied to the local dev D1 only,
  not remotely). Each video submit (take 1, a re-start after a refused submit, a reword's take 2) is recorded before
  it is sent, at the current listing's price when the call runs on that model; it settles in the same batch as the
  take's success or its fail-and-refund (0 for failures and refusals; OpenRouter's `usage.cost`, or null). Operator
  only: `GET /v1/admin/reels/:id/spend` and `GET /v1/admin/spend` (the reconcile: the video ledger and the director's
  chat costs beside `GET /api/v1/key` usage; that usage is all-time and counts anything billed to the key, so the gap
  is a pointer, not an exact figure). The OpenRouter key is read from the Worker's env by code and sent only to
  `OPENROUTER_BASE`; it is never logged or returned.
- 2026-10-15 (M4) `docs/failures.md` (symptom, cause, fix, see, source) with `tests/docs.test.ts` (six fields, unique
  IDs, every See path exists, Claudia rows only with her notice). Claudia's own failures log was not available here,
  so `[claudia]` rows are lessons this spec credits to Claudia, rewritten; the rest are failures seen in this repo.
  Rows whose fix had no code or test to point at (a DNS cache flush, a process slip) were left out by the doc's own
  rule; one open limit (E4) is marked "Open:".
- 2026-10-15 (M5) Node only, behind `STUDIO_MV_PIPELINE=on` (routes answer 404 `not_enabled` otherwise; the four MCP
  tools `plan_board`, `audit_board`, `make_vertical`, `get_posting_copy` register only when it is on, so the default
  tool list is unchanged). No publish tool; posting copy is a draft only and no network call is made for labels or
  copy (tested with `fetch` stubbed to throw).
- 2026-10-15 (M5) Board audit gates adapted to slopacc: `clip_windows` uses 5-8 s sung and 5-10 s motion (slopacc's
  clips are 5-10 s); `plates_unique` fails only when two shots in a row use the same picture (most slop reels reuse
  one or two pictures by design, so whole-board uniqueness would always fail); `banned` checks a caller-given list
  (none by default; Claudia's list was not available); a drafted shot's framing comes from framing words in its prompt,
  else TODO (the `todo` gate then fails until it is filled). The board is drafted on request, not stored.
- 2026-10-15 (M5) The master target is the one `masterVideo` already applies (-14 LUFS, -1 dBTP), not a new guess.
  Found while testing: on a peaky drum loop the master lands near -16 LUFS because the true-peak ceiling binds first
  (`docs/failures.md` H4, open); the vertical's loudness check reports the measured value truthfully.
- 2026-10-15 (M5) The vertical cut is made by laying the whole picture over a blurred copy of itself at 1080x1920
  (never cropping the content), up to 60 s from the reel's start, with BT.709 tags; a test checks the frame's top is
  the smooth fill and its middle the sharp picture (a crop reads the same top and middle). It does not re-render
  through the templates' 9:16 variants: slop reels are generated clips, not template scenes. The caption safe-zone
  check is a pure function; Node reels burn in no captions, so the vertical reports it as not applicable. The
  optional burned-in AI chip is not built; the label is metadata plus a checklist.
- 2026-10-15 (M6) Built without the decisions the spec leaves to the owner: no embedding model (the spec asks for a
  model choice and licence check) and no Are.na or URL import (`ARENA_TOKEN` would be a new secret; URL import is
  SSRF-prone). Pictures are described by image statistics (palette, brightness, contrast, saturation, warmth, edge
  density from a 32x32 thumbnail), cached by content hash under model `imgstats-1`, so an embedding model can be
  added beside it later. The pool takes the key's own uploads only. Font A/B (`type`) is empty.
- 2026-10-15 (M6) Behind `STUDIO_TASTE=on` (off by default; routes 404 `not_enabled`, the `/taste` page and the MCP
  tools `taste_status`, `taste_record_verdict`, `taste_get_look_bible`, `taste_apply` exist only when on). Owner is
  the key's account (or the key itself). The feed records every pair it serves and never serves one twice; a pick is
  accepted only on a pair served to that owner. Ranking: a pick is +1/-1; a confirmed (rejected) verdict on a reel
  adds (takes) 20 to each pooled picture the reel was made from. Tokens and suggested rules come from the top half of
  the ranking; rule verdicts set a rule's status. Each change makes a new profile version; only a confirmed version is
  applied, and `style: "taste"` freezes that look into the quote (`plan.tasteLook`), so a later profile never changes an
  approved reel. Node only (the Worker refuses the style).
- 2026-10-15 (M6) The `/taste` page reuses the studio page's key (`vs.key`, same origin). Its script was checked to
  parse and the route is tested; the page was not driven in a browser.
- 2026-10-15 (M7) Server side only, behind `STUDIO_GPU=on` (off by default; every `/v1/gpu/*` route answers 404
  `not_enabled`, and MCP `gpu_status` registers only when on). The worker package itself (`packages/gpu-worker` or
  `python/gpu_worker`) is not built: the spec calls it optional later, and the protocol it would speak is in
  `pipeline/gpu/protocol.ts`. Tokens look like `gpw_<id>.<secret>`: the id finds the row and the secret's sha256 is
  compared with `timingSafeEqual`; a worker token is never an API key and opens nothing outside `/v1/gpu/*`. Pairing
  codes and tokens are stored as sha256 only. 30 wrong codes a minute from one address lock that address out for the
  minute, right codes included. Revoking a worker returns its claimed jobs to the queue. Added `POST /v1/gpu/rotate`
  and `GET /v1/gpu/status` beside the spec's routes. Output names are a closed list per task, at most 33 MiB, checked
  against the sent sha256 and against their kind (WAV/PNG magic, `{ word, start, end }` lists).
- 2026-10-15 (M7) `gpuOrCpu` is the CPU-fallback seam (no live worker, or not done in time: the CPU does it), tested
  on its own; it is not yet wired into song analysis or lyrics, because no worker exists to take those jobs. The app
  download route now refuses `.sh`, `.ps1`, `.zip`, `.bat`, `.cmd` and `.exe` names (it serves only the `.tgz` app
  archive), and a test checks no server source serves such files.
- 2026-10-15 (M3 follow-up, owner's decision) Price-drift blocking is on: a video call whose listed price is above
  what its approved credits are worth is refused before anything is sent or paid (no ledger row), and the scene is
  refunded like any failure, with the reason on the take/reel. Node `STUDIO_SPEND_GUARD`, Worker `SPEND_GUARD`:
  `enforce` by default, `warn` only flags. On the Worker the check runs after the scene is claimed, so a refused scene
  is failed and refunded in one batch and the start answers 409 `price_rose`; a reword's take 2 is checked the same way.
- 2026-10-15 (M6 follow-up, owner's decision) People fill their taste library two ways: upload as many pictures as
  they want (the `/taste` page uploads several at once; the library holds up to 1000, since the feed compares pairs),
  or import an Are.na channel (`POST /v1/taste/arena/import`, up to 200 pictures a call). Are.na v3
  (`api.are.na/v3/channels/:slug/contents`, the facts checked against are.na/developers on 2026-10-15): public
  channels need no key; a person may save their own personal access token (`PUT /v1/taste/arena`, removed with
  `DELETE`), kept AES-256-GCM encrypted with a key derived from the studio's signing secret, never shown back, logged
  or shared with another account. Images are downloaded only over https from `images.are.na` and
  `d2w9rnfcy7mm78.cloudfront.net` (each redirect checked the same way), at most 15 MB, served as images, then checked
  by the media library's own sniffing. Are.na's terms forbid bulk harvesting, so imports are one channel, started by
  the person, capped. No embedding model was added; pictures are still described by image statistics.
- 2026-10-15 (M7 follow-up, owner's decision) The worker program is built: `python/gpu_worker` (package
  `slopacc-gpu-worker` 0.1.0, installed deliberately with pipx from the checkout; stdlib-only core, one extra per job).
  Jobs and models chosen for commercial use (sources checked 2026-10-15): `whisper_words` openai-whisper (MIT code and
  weights), `align_lyrics` stable-ts 2.19.1 pinned (MIT; repository archived), `depth` Depth Anything V2 Small
  (Apache-2.0). `stems` is not offered: demucs's weight licence is unresolved and audio-separator's models state
  none. The worker tells the studio which jobs it can run (`/v1/gpu/next?tasks=`); it takes inputs only from its own
  studio's origin with a matching sha256, follows no redirects, requires https (http only for localhost), and keeps
  its pairing in a 0600 file. The studio now offloads a song's lyric transcription (`whisper_words`) to the owner's
  live worker, falling back to the local recogniser; a studio without a recogniser gets lyrics only from a worker.
  Releases are not signed yet (no release pipeline or remote).
