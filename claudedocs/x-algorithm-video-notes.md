# Making videos for X's For You feed: what the ranker code says

Source: github.com/xai-org/x-algorithm (Apache-2.0), head of 2026-09-29. `home-mixer/params/param.rs` states "last sync 2026-09-28". Trained weights are not in the repo, so these notes cover how signals are combined, not what the model has learned.

## Signals in the code

**Score formula.** `Final = Σ weight × P(action)` (`xai-value-model/scoring.rs`). The weights are in `home-mixer/params/param.rs` and were verified by reading the file:

| Action | Weight |
|---|---|
| share via copy link | **20.0** |
| reply | 5.0 |
| quote | 5.0 |
| share via DM | 5.0 |
| follow author | 4.0 |
| share | 2.0 |
| repost | 1.0 |
| like | 0.5 |
| click | 0.3 |
| open link | 0.2 |
| dwell | 0.05 |
| profile click | 0.0 |
| video quality view | 0.0 |
| not interested | −47.52 |
| mute author | −58.8 |
| block | −31.2 |
| report | −234 |

**Video views** count only past `MinVideoDurationMs` = 10,000 ms, and the view weight is currently 0.

**Content understanding.** The multimodal embedding reads the post text, **up to 4 uniformly sampled video frames**, and an ASR transcript of the audio (`grox/flows/mm_emb/renderer_v82.py`). This is how a post is matched to people who don't follow you.

**Multipliers and filters that affect distribution:**
- **Author diversity:** the n-th post from the same author in a viewer's pool gets `0.75·0.5^k + 0.25`, so ×1.0, ×0.625, ×0.44 and so on.
- **Out-of-network:** posts from accounts the viewer doesn't follow get ×0.75.
- **Age:** posts older than 48 h are filtered out.
- **Small accounts:** an account with 1000 or fewer followers can get one fresh original post lifted to rank 15–16 (`home-mixer/scorers/author_cold_start.rs`).
- **Duplicates:** duplicate and copy-paste text gets labelled `COPYPASTA_SPAM`.
- **URLs:** low-quality or bad URLs get spam labels that remove the post from out-of-network feeds.

## How the X cut (`x-cut`, 1080×1350, about 42 s) responds to each signal

| Signal | What the cut does |
|---|---|
| 4 sampled frames, the post text and the transcript decide who sees it | A title strip, "Company OS · AI that works for your company", appears on every frame. The narration says "Company OS" and "AI agent". |
| Replies, quotes and DM shares ×5, follows ×4 | The end card asks "What would you hand to an agent first?", a real question people can answer. |
| Dwell is scored continuously; not_dwelled, not_interested and mute are negative | Frame 0 already shows the whole email and the strip. The pacing is tight and there is no bait or misleading hook. |
| Video views only count past 10 s | The cut runs about 42 s. |
| Aspect ratio | **The code says nothing about it.** 4:5 is an inference: it takes more screen height on mobile. |

## Posting checklist

**Supported by the code:**
- Upload the MP4 natively. Post it **once**, then let it run for 48 h. A second post from the same author in the same window is discounted.
- Write **original post text** for each post. Never reuse the same text, because duplicate text gets labelled.
- The post text is embedded with the video, so say plainly what the product does.
- Ask one real question in the text as well. The top weights are replies, quotes and shares.
- If you include a link, use your own clean domain. The code has no link penalty as such, and opening a link earns only 0.2. Bad or low-quality URL verdicts do cause out-of-network drops.

**Not supported by the code; don't rely on these:**
- hashtags
- posting time
- Premium or verified boosts
- self-replies to boost the post
- an optimal video length

## Draft post text

These are three alternatives. Edit them freely, and don't post the same text twice.

1. "Most company work starts as an email someone forgets. Company OS turns each one into a task with an owner. An AI agent gathers the evidence inside limits you set, and one person approves. Every step leaves a receipt. What would you hand to an agent first?"
2. "One email, followed from inbox to approved payment, with a receipt for every step. This is Company OS. What's the first thing you'd let an agent handle?"
3. "We built Company OS so the one email that matters never gets lost: it becomes a task, an agent checks the evidence, a person makes the call. What would you trust an agent with first?"

## Instagram Reels cut (`ig-cut`, 1080×1920)

This cut uses the same script, title strip and reply question as the X cut. The layout follows Meta's Reels ads guide (facebook.com/business/ads-guide/update/video/instagram-reels), which advises "leaving at least 14% of the top, 35% of the bottom, and 6% on each side" free of text and key elements, because Instagram's header, caption and buttons cover those areas.

At 1080×1920 that leaves a safe area from y 269 to y 1248, with a 65 px margin on each side. The title strip, captions, cards, the "hundreds" display type and the end card all sit inside it. This was checked by drawing the safe box over rendered frames.

Meta recommends 1440×2560 for Reels ads. 1080×1920 is the same 9:16 ratio and is what we render.
