# /studio page: API contract (2026-10-14)

The `/studio` page is one self-contained HTML file, `server/studio.html`, served by `GET /studio`. It talks to the JSON API below. Every route except sign-up needs `Authorization: Bearer vs_…`; the page keeps the key in `localStorage["vs.key"]` (wrapped in try/catch).

Every error is `{ "error": { "code": string, "message": string, "details": unknown } }` with a 4xx/5xx status.

## Sign-in

- `POST /v1/signup` `{ "email": string }` → `201 { apiKey, account: { id, email }, trial }`. The key is shown once.
- Or paste an existing key. Check it with `GET /v1/studio` (`401` = bad key).

## Dashboard snapshot

`GET /v1/studio` → `200`

```json
{
  "account": { "email": "a@b.com" | null, "plan": "trial" | "pro" | "operator" },
  "credits": {
    "balance": 1200,
    "perSecond": 25,
    "centsPerCredit": 1,
    "packs": [{ "id": "1000", "credits": 1000, "priceCents": 1000, "label": "$10" }],
    "activity": [{ "day": "2026-10-01", "added": 0, "spent": 150 }],
    "events": [{ "delta": -150, "reason": "spend" | "purchase" | "refund", "ref": "slp_…", "at": "ISO" }],
    "canBuy": true
  },
  "generation": { "available": true, "reason": null, "provider": "fal", "model": "…", "durations": [6, 10], "maxScenes": 12, "aspects": ["9:16", "16:9", "1:1"] },
  "chat": { "available": true, "reason": null, "model": "claude-opus-5-5" },
  "takeframe": { "available": true },
  "jobs": [Job],
  "media": [{ "id": "med_…", "ref": "media:med_…", "name": "cat.jpg", "kind": "image" | "audio" | "video", "url": "signed https url", "createdAt": "ISO" }]
}
```

- `activity` always has 14 entries, oldest first.
- `events` holds the last 10, newest first.
- `jobs` holds the last 20, newest first.
- `media` holds the last 48, newest first.
- When `available` is false, `reason` is a sentence to show the user, e.g. "Add credit to start chatting" or "Video generation is not configured on this server".

### Job

```json
{
  "id": "slp_…", "title": "string", "status": "quoted" | "queued" | "running" | "succeeded" | "failed" | "expired",
  "stage": "string | null", "progress": 0.0, "credits": 150, "seconds": 6, "aspect": "9:16",
  "scenes": [{ "image": "media:med_…", "imageUrl": "signed url", "prompt": "…", "seconds": 6 }],
  "song": "media:med_… | null",
  "quoteExpiresAt": "ISO | null", "createdAt": "ISO", "finishedAt": "ISO | null", "error": "string | null",
  "video": "signed url | null", "poster": "signed url | null",
  "bpm": "number | null (the song's tempo when the cut follows its bars)",
  "videoSeconds": "number | null (finished length; scenes end on bar lines, so it can be shorter than seconds)"
}
```

## Pictures and songs

- `POST /v1/media/upload?name=<file name>`, with the raw file bytes as the body (any content-type).
  - The kind comes from the bytes. Images: PNG/JPEG/WebP/GIF. Audio: MP3/WAV/M4A/AAC/OGG/FLAC. At most 25 MB.
  - Returns `201 { id, ref, name, kind, url, createdAt }`.

## Credits

- `POST /v1/credits/checkout` `{ "pack": "<pack id>" }` → `200 { url }`. Redirect to the Stripe Checkout URL.
- Stripe returns the user to `/studio?credits=success` or `/studio?credits=cancel`.

## Making a video

1. **Quote** (free, nothing charged): `POST /v1/slop/quotes` `{ "plan": Plan }` → `201 { job }` with `status: "quoted"`.

   ```json
   Plan = { "title": "string ≤ 80", "aspect": "9:16" | "16:9" | "1:1", "song": "media:… (audio) | null",
            "scenes": [{ "image"?: "media:… (image)", "with"?: ["MAYA"], "singer"?: "MAYA", "prompt": "string ≤ 600", "seconds": 5–10, "lipSync"?: boolean (needs a song), "cut"?: number }],
            "cast"?: [{ "name": "MAYA", "image": "media:…", "kind"?: "character|place|prop|style" }], "songStart"?: number, "bpm"?: number }   // 1..maxScenes scenes; a scene needs an image, a cast (`with`), or both; at most 5 references per scene
   ```

2. **Approve** (the ONLY call that spends credit): `POST /v1/slop/:id/approve` `{ "credits": <the job's exact credits> }` → `202 { job, balance }`.
   - `402 insufficient_credits` with `details: { balance, needed }`.
   - `409 quote_changed` / `410 quote_expired`.
3. **Status**: `GET /v1/slop/:id` → `200 { job }`. Poll every 3 s while the job is queued or running.

## Chat (the director)

`POST /v1/chat` `{ "messages": [{ "role": "user" | "assistant", "text": string, "attachments": ["media:…"] }] }` → `200 { "reply": string, "quote": Job | null }`.

- The page sends the whole visible conversation each time. Attachments go on the user message they were added to.
- The assistant can look at the attached pictures and write a plan. When it proposes one, `quote` is a quoted job. The page renders it as a card listing the scenes, the credits, and an **Approve N credits** button. That button calls the approve route.
- The assistant can never spend credit itself.
- `402 chat_needs_credit` when the balance is 0 (operator keys are exempt). `503 chat_unavailable` when no model credentials are configured. `429 chat_limit_reached`.

## Editing in Takeframe

`POST /v1/takeframe/open` `{ "video": "slp_…", "open": false }` → `200 { opened: "<takeframe>/en/editor?handoff=…", handoff }`. Only when `takeframe.available`.
- The reel must be `succeeded` (`409 not_ready` otherwise).
- With a song, Takeframe gets the picture without sound plus the song as its own track, starting where the cut started in it.
- A hosted studio never opens a browser itself. The page opens `opened` in a new tab.

## Rights statement (before any upload or spend)

- `GET /v1/studio` includes `rights: { version, text, accepted }`. The same object is at `GET /v1/rights`.
- `POST /v1/rights` `{ "version": "<rights.version>" }` → `200 { version, text, accepted: true }`. Returns `409 rights_changed` if the version is not current.
- `POST /v1/media/upload`, `POST /v1/slop/:id/approve` and scene redo return `428 rights_required` until it is accepted.
- `text` holds three paragraphs separated by blank lines. Show it in full, never pre-ticked. The person ticks a checkbox and presses "I agree".

## Takes and redoing one scene (finished reels)

Each scene in a job gains:

```json
{ "takes": [{ "take": 1, "status": "queued|running|succeeded|failed", "change": "string|null", "lipSync": false,
              "credits": 0, "selected": true, "error": "string|null", "createdAt": "ISO", "url": "signed clip url|null" }],
  "selectedTake": 1, "redoCredits": 150, "busy": false }
```

The job gains `revision` (bumped on each re-cut; the `video` and `poster` links change with it) and `busy` (a take is on the way, or the reel is being cut again). While `busy` is true, poll every 3 s.

- **Redo a scene** (scene numbers start at 1): `POST /v1/slop/:id/scenes/:n/redo` `{ "credits": <scene.redoCredits>, "change"?: "≤400 chars, applies to this take only", "lipSync"?: boolean }` → `202 { job, balance }`.
  - `409 quote_changed` with `details.credits`; `409 busy`, when that scene already has a take on the way; `409 not_ready`, when the reel is not finished.
  - `402 insufficient_credits` with `details: { balance, needed }`. `400` for lip-sync with no song.
  - When the take succeeds, it is selected and the reel is cut again (free). If it fails, its credit is refunded and the cut is unchanged.
- **Choose a take** (free): `POST /v1/slop/:id/scenes/:n/select` `{ "take": 2 }` → `202 { job }`. The reel is cut again.

## Prices and costs

- Each scene in a job has `credits` (its price, frozen in the quote) and `spentCredits` (its quote share plus redos that were not refunded).
- Each take has `credits`: take 1 is the quote share; later takes are redos, refunded when `failed`.
- `credits.perSecond` in `/v1/studio` is the starting rate of a plain scene. Singing and cast scenes cost more; the quote is exact.
- `POST /v1/chat` returns `credits`, what that message cost (the model's cost × the multiplier, capped).
- `GET /v1/slop/:id/costs` (operator keys only; 403 otherwise) returns per-scene and per-take `credits`, `chargedUsd`, `providerCostUsd` and `marginUsd`, plus `totals`.

## Recasting a video (same video, new people)

`GET /v1/studio` includes:

```json
"recast": { "available": true, "reason": null, "consent": { "version": "recast-2026-10-14-v1", "text": "…" },
            "perSecond": { "768P": 45, "1080P": 67.5 }, "lipFixPerSecond": 10.5, "seconds": { "min": 5, "max": 30 }, "maxPeople": 4 }
```

1. **Consent, per video** (a person's tick on the page, never pre-ticked): `POST /v1/recast/consent` `{ "video": "media:…", "version": "<recast.consent.version>" }` → `200 { video, version, consented: true }`.
   - `409 consent_changed` when the version is not current; `428 rights_required` before the rights statement.
2. **Plan** (free): `POST /v1/slop/plan-recast` `{ video, people: ["media:…" | { name?, image }], start?, seconds? (5–30), resolution?: "768P" | "1080P", lipFix?: boolean, song?: "media:…", details?, title? }`
   → `200 { plan, credits, lipFixCredits, window: { start, seconds }, tradeoff: string | null, recipe, sourceSheetJpegBase64 }`.
   - `428 recast_consent_required` with `details: { version, text, video }` until step 1.
   - `400` when a shot in the window runs over 15 s, when there is less than 5 s from `start`, or when the server cannot recast.
   - `people` are in the order they appear in the video from left to right.
   - `tradeoff` is a sentence to show, e.g. that with a new song mouths follow the original sound unless lip-fix is on.
3. Quote and approve the `plan` as usual. A recast job has one scene and `job.recast = { video, start, seconds, people: [{ name, image, imageUrl }], resolution, lipFix, sound: "source" | "song" | "none" }` (null for other reels).
4. **Redo** works as for any scene; for a recast, `lipSync` in the redo body means lip-fix.

## Styles

- `GET /v1/studio` includes `styles: [{ id, name, tagline, pace }]` in picker order. The same list is at `GET /v1/styles`.
- `POST /v1/slop/plan` and `/v1/slop/plan-from-video` take `style: "<id>"`. Without a `pace`, the style's pace is used. The plan carries `style`, and a quote with an unknown style is `400`.
- A job has `style: { id, name } | null`.
