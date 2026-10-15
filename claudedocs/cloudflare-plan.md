# slopacc.com on Cloudflare, built like slop.cc (2026-10-15)

slop.cc runs a browser-heavy app behind Cloudflare (DNS, CDN, email, Vite front end, a thin API) with the
video models at OpenRouter and fal. We do the same: the browser does the media work, a Worker holds the
secrets and the money, D1 keeps records, R2 keeps files.

## Split of work

| Where | What |
|---|---|
| Browser | song analysis (beat grid, bars, energy, best window) on decoded PCM, scene planning, still crops, song slices and vocal beds as WAV, prompt preview, polling, assembling the reel with Mediabunny (WebCodecs), uploading the reel |
| Worker (`cloud/src`) | accounts and API keys, rights, credit ledger, quotes and approval (the only spend), compiling and submitting prompts to OpenRouter, checking jobs and copying finished clips into R2, signed links for models and the page, Stripe checkout and webhook, director chat |
| D1 | accounts, keys, credit events, media index, reels, takes, rights (same tables as the Node studio's SQLite) |
| R2 | uploads (multipart through the Worker, 10 MB parts, so 200 MB videos stay under the 100 MB proxy limit), take clips, finished reels |
| OpenRouter | Hailuo 3 video (audio references for singing), chat model for the director, speech-to-text for lyrics |

Nothing waits on a server: the browser asks the Worker every few seconds, and each Worker call finishes in
seconds. Model inputs are public signed links on the Worker's own https address, ending in the file's
extension (MiniMax checks it).

## Milestones

1. **Worker core (this branch):** D1 schema, signup and keys, rights, multipart uploads to R2, signed file
   links, styles, quotes and approval against the ledger, scene submit and poll against OpenRouter, reel
   upload. Tests run the bundled Worker in Miniflare with a fake OpenRouter.
2. **Browser pipeline:** song analysis, planning, slices and beds, assembly with Mediabunny, the studio page
   pointed at the Worker.
3. **Money:** credit packs through Stripe Checkout and its webhook (test mode first).
4. **Deploy:** `wrangler deploy`, slopacc.com zone and route, D1 and R2 created, secrets set, a live 1-scene
   check.
5. **Then:** director chat, lyrics through OpenRouter speech-to-text, recast, Takeframe handoff, identity
   plates, remix pieces.

## Needs from the owner

- `wrangler login` (the stored token expired).
- slopacc.com added to Cloudflare (Free plan for DNS) and the Squarespace nameservers replaced with the two
  Cloudflare gives.
- Workers Paid ($5/month) before deploy.
