# slopacc pricing: from a flat rate to adaptive (proposal)

Date: 2026-10-16. Status: mechanism built and tested (off by default); numbers below await the owner's yes.

## The problem with today's flat 20 credits a second (1 credit = 1 cent)

- The default (Hailuo 3 with cast pictures) keeps about 25% after card fees; Veo 3.1, Wan 3 and Grok sit on the
  1.3x floor (17% after fees). Free retakes, refunds and the free chat checks eat into that.
- Cheap things are overpriced: a recast costs us $0.03 a second and sells at $0.20; avatars and Veo Lite cost
  $0.05. Every model costs the person the same per second, which reads as arbitrary.
- No reason to buy a bigger pack: $100 buys exactly 10x the $10 pack. No way to try it free.

## Market anchors (research, 2026-10-15; several third-party, see the research notes)

- Video: cheap $0.03–0.07/s (Luma, Pika Wan, Kling plans), typical $0.09–0.19/s (Kling, Runway Turbo),
  premium $0.25+/s (Runway Gen-4.5 on Standard $0.29, Seedance on Pika $0.27). slop.cc: about $0.22/s.
- Video-to-video edits: Runway Aleph $0.44–0.67/s.
- Talking avatars: HeyGen about $1/min (subscription), Arcads about $8–11/min.
- Packs: modest volume bonuses (Kling's best pack ~21% better than its smallest); small free trials
  (Runway 125 credits once).

## Proposal

| Setting (wrangler var) | Value | Why |
|---|---|---|
| PRICE_MODE | adaptive | Price each model at what it costs us × the markup |
| PRICE_MARKUP | 1.8 | ~40% margin after card fees on every model |
| MIN_CREDITS_PER_SECOND | 8 | Nothing is sold for crumbs |
| EDIT_CREDITS_PER_SECOND | 12 | Recast/restyle at $0.12/s: 4–5x cheaper than Runway Aleph, still ~69% margin |
| AVATAR_CREDITS_PER_SECOND | 10 | Talking avatar at $6/min: between HeyGen and Arcads, ~44% margin |
| PACK_BONUSES | creator:5,studio:10,label:15 | A reason to buy bigger; worst-case margin stays ~33% |
| SIGNUP_CREDITS | 100 | A free first try (a 10 s Veo Lite clip, an 8 s recast, or a 10 s avatar) |

Effect per model (live OpenRouter prices; 5 s scene; the default with one cast picture):

| Feature | Our cost $/s | Now cr/s | New cr/s | 5 s now → new | Margin now → new |
|---|---|---|---|---|---|
| Hailuo 3 (default, cast) | 0.130 | 20 | 25 (+8 a cast picture) | 100 → 133 | 25% → 42% |
| Hailuo 3 Max | 0.080 | 20 | 15 | 100 → 75 | 54% → 41% |
| Kling 3 | 0.084 | 20 | 18 | 100 → 90 | 52% → 47% |
| Kling 3 Pro | 0.112 | 20 | 22 | 100 → 110 | 38% → 43% |
| Veo 3.1 Lite | 0.050 | 20 | 10 | 100 → 50 | 69% → 44% |
| Veo 3.1 Fast | 0.100 | 20 | 18 | 100 → 90 | 44% → 39% |
| Veo 3.1 | 0.200 | 26 | 40 | 130 → 200 | 17% → 44% |
| Runway Gen-4.5 | 0.120 | 20 | 22 | 100 → 110 | 34% → 40% |
| Wan 3 (1080p) | 0.200 | 26 | 40 | 130 → 200 | 17% → 44% |
| Grok Imagine 1.5 (1080p) | 0.250 | 33 | 45 | 163 → 225 | 17% → 39% |
| Recast / restyle | 0.030 | 20 | 12 | 100 → 60 | 79% → 69% |
| Talking avatar | 0.050 | 20 | 10 | 100 → 50 | 69% → 44% |

Margins are after card fees on a $10 pack; on the $100 pack with its 15% bonus they are 5–6 points lower.
Chat (cost x 1.5, capped at 25 credits) and lyrics are unchanged.

## How it adapts

Rates come from OpenRouter's live listing (re-read every 6 hours), so a provider's price change moves ours;
a quote keeps the price it was made at, and the spend guard stops a run whose price rose since. Rates round up
to clean steps (8, 10, 12, 15, 18, 20, 22, 25, 28, 30, 35, 40, 45, 50…), so the picker shows simple numbers.

## Open

- Wan 3 and Grok are offered at 1080p; at 720p they cost half (Wan 3: $0.10/s → 18 cr/s). Worth switching.
- Subscriptions (the cheaper channel at Runway, Kling, Pika) are not offered; packs never expire, which is a selling point.
