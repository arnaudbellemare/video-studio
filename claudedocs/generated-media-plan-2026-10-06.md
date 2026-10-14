# Generated plates and b-roll: scoped plan (2026-10-06)

**Status:** planning only. No keys exist, no money has been spent, and no code is written. Every vendor fact below comes from vendor pages fetched on 2026-10-06 and summarised by a research agent (a sub-model). Verify each legal clause against its primary text before launch.

## Goal

When a customer has no photo or clip for a template slot (a plate, a hero image, a shot), the studio can generate one: a still at 16:9, 9:16 or 4:5, or a 4–6 s camera-move clip made from a still. This replaces stock photos (our example plates are Pexels) and adds b-roll we cannot make today.

## Design: generate into the media library

The design adds one tool and changes no templates.

Every template already accepts `media:med_<id>` references (`MEDIA_REF` in `pipeline/media.ts`). These resolve through the per-key media library (`server/library.ts` `addMedia`, `resolveMedia`), the same path `import_media` and `capture_app` use. Generation is therefore a separate step that writes into the library:

```
generate_media { kind: "image" | "clip", prompt, aspect: "16:9" | "9:16" | "4:5",
                 from?: "media:med_…" (clip: the still to animate), seconds?: 4-6, name? }
  -> { ref: "media:med_…", kind, preview_url, cost_units }
```

The agent or customer then puts `ref` into any template input under a media key (`image`, `shot`, `clip`…), exactly as with an imported file.

Why this beats an inline `{ generate: … }` field in each template:
- **No schema changes.** All ~33 templates gain generated media at once, and `get_template` stays as it is.
- **Review before render.** The customer sees the plate before spending a render unit. Generation is non-deterministic, and re-running a render must not re-roll its imagery.
- **Determinism and caching.** A render input that references `media:` is reproducible, so the reel chapter cache keys stay valid.
- **Separate metering and moderation.** Generation cost and moderation sit in one place, not inside the render queue.

## Model choice (first cut)

| Use | Primary | Fallback | Price (vendor page) | Notes |
|---|---|---|---|---|
| Stills | FLUX 1.1 pro on fal | same model on Replicate | ~$0.04/image | Commercial output; `safety_tolerance`; custom sizes cover 4:5 |
| Stills, cheaper / larger | Seedream 4 on fal | — | ~$0.03/image | Up to 4096² |
| Clip from still | Seedance 1.0 Pro Fast | Kling 2.5 turbo pro | ~$0.24 / 5 s at 1080p (Kling ~$0.35) | Veo 3.1 Fast lacks 4:5; Hailuo takes ~8 min at 1080p |

Avoid FLUX dev. Its outputs are commercial-OK, but the weights are non-commercial and it adds nothing over pro.

## Implementation slices

1. **`pipeline/generate.ts`**: one provider interface `{ image(prompt, aspect), clip(stillFile, prompt, seconds) }` with a fal implementation.
   - Use the queue API plus polling; there is no inbound webhook on a local install.
   - Download the result at once (Replicate URLs expire in 1 h; fal's default lifetime is unstated) through `fetchToFile`, then call `addMedia(db, dataDir, keyId, "generated:<model>", file)`.
   - Record the model, prompt and seed in the library `source` for provenance.
2. **MCP tool and HTTP route**: `generate_media` in `server/mcp.ts`, with an equivalent `POST /v1/media/generate`, next to `import_media`.
   - Add the tool to the pinned tool list in `tests/api.test.ts`.
3. **Metering**: a `generation_units` column (or a ledger row per generation) and plan limits in `server/accounts.ts`. Suggested pricing: a still costs 0.1 render unit and a clip 1 unit.
   - Trial accounts get 3 stills and 0 clips, so the trial cannot become a free video generator.
4. **Safety**:
   - Prompt pre-moderation, a per-key rate limit, and a per-account monthly spend cap enforced before any vendor call.
   - Set the vendor safety checker on and a low `safety_tolerance`.
   - Refuse prompts naming real people. This covers the AUP's impersonation rules and our own rule against impersonation.
5. **Tests**:
   - Fake the provider in tests (it is the external seam). Cover the library write, metering, the cap refusal, the moderation refusal, and URL-expiry handling (the download happens before success is reported).
   - Prove each new test fails without its guard.
6. **Example**: regenerate the inbox-launch plates (jungle, cliffs, dunes, field) as an optional `examples/inbox-launch-generated.json`. Keep the Pexels default so the shipped example needs no key.

## Open risks (block launch until resolved)

1. **fal terms §6(e)** forbid reselling the Services or acting as a "service bureau". Generating on a customer's behalf inside a paid product may count.
   - Get written confirmation or a reseller/enterprise agreement from fal.
   - Replicate §2.7(c)(iii) has a similar "make the Services available to others" clause.
2. **Upstream model terms** sit on top of host terms: BFL (no reselling the models, no training on outputs) and Google ("similar content for others"). Do not promise customers exclusivity.
3. **Latency** is unverified for nearly every model. Benchmark before stating any time in the UI or API.
4. **Concurrency**: a new fal account allows 2 concurrent jobs. A burst queues rather than fails, so surface queue state to the caller.
5. **Local installs** (`npx video-studio init`) run renders on the user's machine.
   - Either the user brings their own fal key (`STUDIO_FAL_KEY`), or generation goes through the hosted studio with its own metering.
   - Decide which before shipping slice 2.

## Not in scope

- Generated music: our own generator plus uploads already covers it, and music-model terms differ again.
- 3D or Gaussian-splat assets.
- Calling ArtCraft. It has no API, and its Fair Source licence forbids use in a competing AI image/video product. It is fine as a manual tool for making our own example assets.
