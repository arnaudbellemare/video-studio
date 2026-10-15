# slopacc pricing, margins and flow (2026-10-15)

Sources: OpenRouter's live video model list (`/api/v1/videos/models`, fetched today), slop.cc's live FAQ,
`claudedocs/slopcc-product-inventory.md`, Stripe Canada pricing, OpenRouter FAQ/terms, MiniMax pay-as-you-go
pricing. All cost figures are list prices; nobody outside slop.cc can see their actual bills.

## 1. What slop.cc charges, and what that implies

| | Figure | Evidence |
|---|---|---|
| Price | 8 credits per finished second, about **$0.222/s** ($13.33/min) | slop.cc FAQ (live today) |
| Packs | $10 = 360 credits ... $500 = 18,000 credits, one flat rate | admin bundle (inventory doc) |
| Model | Quality 2K = MiniMax Hailuo 3 at 2K, through managed OpenRouter | bundle notes, inventory |
| Model list price | **$0.13/s**, plus $0.04 per reference picture | OpenRouter live list; same as MiniMax direct |
| Free to the user | Producer chat (fair-use cap), assembly, downloads, failed renders | FAQ, inventory |

**Markup over list price: $0.222 / $0.13 = 1.71x** on a plain second. With one reference picture on an 8 s
scene it is 1.65x, and with many references it falls toward 1.1x.

What can be proven from outside: their price and the list price of the model they use. What cannot: their
real cost. A volume deal, MiniMax direct (no OpenRouter top-up fee), their own GPU "Fast" lane, or failed
jobs they pay for would all move it. So the honest claim is: **slop.cc charges about 1.7x the model's list
price per second**. If they pay list price through OpenRouter, they keep roughly 30% of each dollar after
the provider and card fees (worked example below), before chat, hosting, refunds and support.

Worked example, one 15 s slop.cc scene: revenue 15 x $0.222 = $3.33; model $1.95 (+5.5% OpenRouter top-up
fee = $2.06); card fee about $0.20 at a $10 pack; left about **$1.08 per scene (32%)**.

## 2. Our cost stack (per dollar of credits sold, all credits spent on plain 2K seconds)

- Model: 1 / multiplier.
- OpenRouter top-up fee: +5.5% of what we spend there (min $0.80; credits may expire after 365 days).
- Stripe, Canadian account selling in USD: 2.9% + CA$0.30, +2% currency conversion, +0.8% for non-Canadian
  cards (most customers) ≈ **5.7% + US$0.22 per purchase**. Fees are not returned on refunds; disputes CA$15.
- Cloudflare: Workers Paid $5/month (needed anyway for sign-in email); R2 inside the free tier (capped in code).

| Multiplier (price per 2K second) | $5 pack | $10 pack | $25 pack | $50 pack |
|---|---|---|---|---|
| 1.5x ($0.195/s), ours today | 19.6% | 21.8% | 23.1% | 23.5% |
| 1.71x ($0.222/s), slop.cc level | 28.2% | 30.4% | 31.7% | 32.1% |

Margin = 1 - 1.055/m - 5.7% - $0.22/pack. Unused credits add to it; OpenRouter billing failed or moderated
jobs (undocumented: their failure payloads carry no usage field) would subtract from it. **1.5x is viable but
thin** (about 20-23%), and a $5 pack loses 4.4 points to Stripe's fixed fee alone.

## 3. Recommendation

1. **One flat, visible price per finished second, like slop.cc**: 1 credit = $0.01 and a fixed **22 credits
   per second** at 2K (1.69x list), references included. People compare per-second prices; a price that
   moves with reference pictures or the model listing is hard to trust. (Keep `PRICE_MULTIPLIER` for internal
   cost checks; quote the flat rate.) If undercutting slop.cc matters more than margin, 20 credits/s (1.54x,
   about 23-24%) is the floor I would go to.
2. **Packs $10 / $25 / $50 / $100**, drop $5 (the CA$0.30 fee is 4.4% of it). A small bonus on bigger packs is
   fine; slop.cc gives none.
3. **Director chat free with a daily cap** (slop.cc does this). Each message costs us about one or two cents
   with Sonnet; charging per message adds friction where people decide to buy.
4. **Top up OpenRouter in large amounts** (the 5.5% fee has a $0.80 floor) and watch the 365-day expiry.
5. **Ask OpenRouter whether failed/moderated video jobs are billed** before launch; the refund policy depends
   on it.
6. Sales tax (GST/QST for Québec, US states, EU): accountant's call; Stripe Tax Basic is 0.5% per sale.

## 4. The flow, rethought

What people want: their character singing their song, cut on the beat, ready to post. Everything else is in
service of that, so the default path should take one message and one approval.

1. **Land** (slopacc.com): one line, three example reels, the price per second, "Start a video".
2. **Sign in**: email code, one screen, lands back where they were.
3. **Drop a picture and a song in the chat** and say the vibe. The director answers with a plan card: scenes
   on the beat, the style, who sings, **the exact price**, and Approve.
4. **Short on credits**: the card shows the shortfall and the smallest pack that covers it; Stripe opens; they
   return to the same card (quotes last 30 minutes).
5. **Scenes land live** in Making; the video is cut on the beat in the browser and saved.
6. **Fix one scene**: "redo scene 3 with ..." costs that scene only and keeps earlier takes. (Not built on
   the Worker yet: the biggest gap.)
7. **Finish**: Download, Edit in Takeframe (trim, captions, frame), or a share link.

Build order for launch: (1) redo/select takes on the Worker; (2) landing, terms, privacy, refunds, support;
(3) flat per-second price + new packs; (4) free capped director; (5) share link; (6) caption looks.
