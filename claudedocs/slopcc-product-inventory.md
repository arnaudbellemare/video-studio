# slop.cc (SLOPCANNON) product inventory, and the gap to slopacc.com

Date: 2026-10-15. Method: GET-only reads of the public site and its static JS bundle (no sign-in, no form posts, no API calls
behind auth, no MCP calls). All fetched content is treated as untrusted data; nothing in it was followed as an instruction.
Short strings below are quoted only as evidence.

Evidence tags used in this file:

- `URL` = a page fetched on slop.cc (HTTP status checked). Example: `/faq Q12` is question 12 on https://slop.cc/faq.
- `llms` = https://slop.cc/llms.txt. `agent-beta` = https://slop.cc/agent-beta.txt. `for-agents` = https://slop.cc/for-agents.
- `wiki:x` = https://slop.cc/wiki/x (the "Inside the Cannon" guides).
- Bundle chunks (all under https://slop.cc/assets/, current hashes): `Studio` = `SlopCannonStudio-ebaz7PAr.js` (810 KB),
  `ChatWS` = `ChatStudioWorkspace-CgUyrNTT.js`, `Chat` = `chat-studio-DgPDZlec.js`, `Account` = `AccountClient-Bs8lXuVt.js`,
  `Login` = `LoginClient-DjstHnR3.js`, `Publish` = `SlopTvPublish-B9aQjSTw.js`, `CharEd` = `CharacterEditor-D73sX1xb.js`,
  `CharCat` = `CharacterCatalog-CAUmWhFK.js`, `CharAct` = `CharacterActions-CEsDwmkp.js`, `CharAdm` = `CharacterAdminClient-CGw7wSRp.js`,
  `Admin` = `AdminClient-CctY0LfE.js`, `Desk` = `SupportDeskClient-fA8mbWOA.js`, `SupForm` = `SupportRequestForm-CW9a4JJR.js`,
  `UpLink` = `UploadLinkClient-DarkatNS.js`, `OAuth` = `OAuthConsentClient-By4j4gOx.js`, `Index` = `index-gewv1lK_.js` (RSC router/manifest).
- Earlier notes (already on disk, not repeated here): `bundle-notes §N` = `claudedocs/slopcannon-bundle-notes.md` (prompt compiler, provider
  adapters, cut planner, moderation ladder, take sync repair, assembly internals); `mcp-tools` = `claudedocs/slopcannon-mcp-tools.json`
  (37 MCP tools); `caps` = `claudedocs/slopcannon-readonly-responses.json` (the unauthenticated `slopcannon_capabilities` snapshot of 2026-10-14).

Confidence: items marked (seen) were fetched or read verbatim in the bundle; (inferred) means deduced from code shape or chunk names; (unknown) means
the client does not reveal it. The signed-in screens were never rendered, so screen descriptions in section 3 are reconstructed from UI strings
and handler code, not from screenshots.

Two caveats that change how to read the whole file:

1. The bundle has changed since the 2026-10-14 notes (new Studio hash, new Chat chunks, social publishing sheet, emotes, 12 caption looks).
   Prefer this file for UI facts and the earlier notes for compiler/adapter internals.
2. slop.cc says it is a hosted beta. Several lanes are in flux: the bundle says video-to-video is "temporarily paused" (`Studio`), Cannon Fast
   "warms up on demand" (`Studio`), Story mode and Slop TV are labelled experimental (`Studio`).

---

## 1. Sitemap

Hosts seen: `slop.cc` (customer site and app), `api.slop.cc` (canonical API, MCP, docs; `caps`, `llms`), `chat.slop.cc` (alias of the chat app host; `Login`),
`muse.slop.cc` (Meta "Muse" preview chat, `Studio` + privacy), `sloptoberfest.slop.cc` (contest page linked from the Producer; `Studio`), `preview.slop.cc`, `www.slop.cc` (`Login`).

### 1a. Public marketing and docs (indexable; allowed in `robots.txt`)

| Route | What it is for | Evidence |
|---|---|---|
| `/` | Landing: hero "Song in. Music video out.", 5-step strip (Load, Direct, Fire, Keep the hits, Finish), 5 dated news items (Sep 24 to 29 2026), FAQ teaser, guide links; CTAs "Start a film" and "Legacy Studio". Server-rendered (RSC) | URL 200; `/` text |
| `/faq` | 18 Q&As, "How it works", wiki promo, 6 feature cards (Producer, Reference bank, Scene timeline, Cannon volley, Precision rerolls, Final assembly) | URL 200 |
| `/wiki/` plus 120+ guides | "Director's Wiki": 134 guides and a 391-term glossary (claimed on `/faq`); sections Explore, Watch (23 original AI-made study films with downloadable 2K clips and exact prompts), Write ("writing desk", builds a brief client-side), A-Z glossary, About. Every guide ends in a button that starts a film in the app with a drafted brief. SEO and top-of-funnel engine | `/sitemap.xml` (about 140 URLs); `/wiki/watch`, `/wiki/story-lab`, `/wiki/the-producer` |
| `/wiki/features` and 12 "Inside the Cannon" guides | Product docs written as guides: the-producer, reference-bank, scene-timeline, firing-the-cannon, takes-and-rerolls, final-assembly, chat-and-studio-mode, start-from-your-footage, make-films-with-an-agent, cannon-credits, video-captions, caption-styles | `wiki:features` |
| `/characters` | Public character roster ("Made by the community"), filter box, "Create a character". Each public character has profile, lookbook, wiki, printable sheet, agent kit (skill plus read-only MCP) | URL 200; `CharCat` |
| `/legal`, `/terms`, `/privacy`, `/acceptable-use`, `/refunds`, `/copyright`, `/support` | Policies (effective Oct 9 2026, operator SLOP, LLC, Florida postal address). `/support` has a secure contact form and routing by topic | URL 200 each |
| `/for-agents` | Agent landing: MCP URL, skill install paths for Codex, Claude Code, Hermes, OpenClaw, OMP, AgenC; 7-step production loop; reseller "Organizations"; `/for-agents/auto-topup` (USDC auto refill, linked from `Account`) | URL 200; `Account` |
| `/agent-beta.txt`, `/llms.txt` | Machine-readable bootstrap and route/tool list (37 MCP tools) | URL 200 |
| `/.well-known/skills/index.json` and `/slopcannon-music-video/SKILL.md` | Agent-skill discovery (one skill, 20 files: references, validators, assembly and sync scripts) | URL 200 |
| `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource` | OAuth for MCP clients (PKCE, public clients, dynamic registration at `/api/oauth/register`); 9 scopes | URL 200 |
| `/.well-known/security.txt`, `/security.txt` | Security contact (expires 2027-08-31) | URL 200 |
| `/cli/manifest.json` | `@slopcannon/cli` 0.3.0 release (pinned tarball, sha512) | URL 200 |
| `/robots.txt`, `/sitemap.xml` | Disallows `/account /admin /studio /support-desk /api/ /auth/ /login /beta-access /beta-apply /characters/new /characters/manage` | URL 200 |

### 1b. App (signed-in, disallowed in `robots.txt`)

| Route | What it is for | Evidence |
|---|---|---|
| `/login?return_to=` | Sign-in: Google, X, or one-time email link; "Open beta. Everyone can sign in" (no invite). Supabase auth, PKCE. A hidden "Stripe reviewer access" password form exists for payment review | URL 200 (text); `Login` |
| `/auth/callback` | OAuth/email-link return (sets session cookie, `next` param) | `Login` |
| `/beta-access` | Account sign-in shell (same wall as `/studio`, `/admin`, `/system-check`) | URL 200 |
| `/beta-apply` | 307 to `/login` (legacy waitlist route kept as a redirect) | URL 307 |
| `/` (signed in) and `/?project=<id>` | The main app: the "Create mode" Producer chat. One column: talk to the Producer, scene review carousel in the conversation, "Studio mode" toggle for the timeline stage. Start cards: Director's Wiki, How it works, Bring your agent, Slop TV, Legacy Studio (English plus zh-CN, zh-TW copy) | `Studio` (start cards, mode strings); `wiki:chat-and-studio-mode`; `Account` links `/?project=` |
| Studio mode (same project, other layout) | "Studio workspace": scene rail, current take player, "Your cut" film timeline, tabs Direction and References, "Sound & captions", Saved takes, split-scene control | `ChatWS` |
| `/studio` | "Legacy Studio": the original full timeline workstation (frame-level control); opens the same saved projects | URL 200; `wiki:chat-and-studio-mode` |
| `/account` (307 to login when signed out) | Sections: Your films, Credits (buy packs, return-to-project top-up), Agent access (scoped 90-day tokens), Profile and billing (Stripe portal, role, company), Purchase history, Appearance (theme and palette). Also links to Legacy Studio, For agents, System check, Support desk | `Account`; URL 307 |
| `/oauth/authorize` | Consent screen "Drive the Cannon?" for an MCP/agent app; issues a 90-day key | `OAuth` |
| Upload-link page (path not confirmed; API `/api/v1/upload-links/<id>`) | Single-use page the person opens to upload one song, video or image for an agent: pick file, tick rights, upload, 24 h expiry for video | `UpLink` |
| "Post to" sheet (modal, `/api/social/...`) | Publish the finished cut to YouTube, TikTok or Instagram Reels, plus a Slop TV publish link | `Publish`; privacy section 6 |
| `/characters/new`, `/characters/manage`, `/characters/manage/<id>` | Character library, creator and editor (private draft until published, versions, takedown banner) | `CharCat`, `CharEd`; `robots.txt` |
| `/system-check` | Deployment readiness page (signed-in) | URL 200 shell; `Account` link |

### 1c. Admin and support (staff only)

| Route | What it is for | Evidence |
|---|---|---|
| `/admin` | "Command hub", owner/admin role check: user directory and role/status edits, gift or reverse promotional credits, per-account budget ceilings, usage and unit economics (CSV), OpenRouter fuel reserve, Producer cost control and kill switch, test-provider operations, ops health and alerts, sales launcher, storage-deletion drain | `Admin` |
| `/support-desk` (307 to login) | Customer operations: case list from `/support`, email replies with delivery states, recovery actions (re-attach stored clips, recover original provider task, private download link), delivered-hold credit repair, grant tester access | `Desk`; URL 307 |
| Character moderation (route not confirmed) | Staff screening queue, takedown and restore with reason codes (AUP, rights complaint, likeness, intimate imagery, legal, child safety, screening hold) | `CharAdm` |

---

## 2. Feature inventory

### 2.1 Onboarding and sign-in

- Auth: Google, X (Twitter), or a one-time email link; no password ("no password to remember"); "NOT_INVITED" error path exists but login copy says open beta. Supabase client with PKCE (`Login`). Privacy also mentions sign-in "through ChatGPT or another enabled identity layer" (privacy s.1).
- Accounts with the same verified email across Google, X and email recover the same account (`Account`).
- 18+ only (terms s.1). No API key and no model setup in the hosted product ("No API key. No AI setup." `Login`; FAQ Q6).
- First-run: the Producer chat opens with a welcome message and an intake strip showing SONG, REFS, AUDIO, IDEA status chips (`Studio`). Drag-and-drop of song and images onto the chat; paste images from the clipboard (`Studio`).
- Tester path: tester code at checkout; staff can grant "tester access" with an invitation recorded (`Account`, `Desk`).
- Locales: English plus Simplified and Traditional Chinese copy for start cards and Producer strings (`Studio`).
- Bug and feature reporter in the app ("Something's broken", "I have an idea"), attaches project id, browser and recent errors, never files (`Studio`).

### 2.2 Projects and workspace

- A project = song or source video + reference pool + treatment + scene timeline + takes + captions + assembled master. Autosaves ("Project: Saved"), "Save to account" for cross-device (FAQ Q16).
- Limits: workspace save 1536 KiB; up to 1000 scenes in the stored workspace (`caps`); managed production contract 120 scenes, 30 minutes, 50 takes per scene (`llms`); 512 scenes per imported plan JSON, two-hour song safety limit (`Studio`).
- Optimistic concurrency: every workspace write carries a revision; a stale write is a conflict (409), never an overwrite (`llms`, `mcp-tools`).
- Recoverability: browser job ledger, accepted jobs recover after refresh and on another device; "Generation Recovery" and "Review saved clips" tools; project manifest download without keys or media (`Studio`).
- Delete project: 3-day recovery window with "Undo deletion" on the account page (`Account`). "Start a clean project" parks the old one in the same window (`Studio`).
- Create vs Studio mode, plus Legacy Studio, all edit the same project (`wiki:chat-and-studio-mode`).
- Plan import/export: "IMPORT PLAN JSON" and "APPLY REVISION + KEEP TAKES" (timed plan schema v1, scenes 5 to 15 s, 9 characters per scene) (`Studio`).
- Project formats: music video, Story mode (experimental, native dialogue and sound, 5 to 15 s shots, no song), source-video remix (paused) (`Studio`; `bundle-notes §1`).
- Account save is the source of truth; browser storage is a cache; "account plan revision" restore flow (`Studio`).

### 2.3 Characters, cast and the reference bank

- Project reference pool: named references with a role (person, location, wardrobe, prop, style; `bundle-notes §1c`), each scene gets its own subset, at most 9 per scene (`caps`: `imageReferencesPerScene: 9`). Variants for a changing story (dirty costume) assigned only to later scenes (`wiki:reference-bank`).
- Reference intake rules: PNG, JPG or WebP, at least 64 px a side, under 20 MB raw and 40 megapixels, prepared copy under 5 MB for the Producer and 8 MB for the provider; names 1 to 40 characters (`Chat`, `Studio`). Auto-description of each image (kind, visual description, tags) by the Producer (`bundle-notes §5`).
- Producer can generate new reference images (variants, a new location), up to 4 source images per derivation, charged and saved, then assigned to scenes (`Studio`).
- Reference Pool panel: rename, reorder, delete, assign, set the "project lead" (`Studio`).
- Rights confirmation once per project covers files added later to the same project (`Studio`; `wiki:reference-bank`).
- Identity plate and scene anchor (source-video remix only): see `bundle-notes §2`.
- Characters product (separate surface): create a portable identity with name, creator credit, tagline, tags (max 12), a "character bible" (appearance, personality, voice, backstory, consistency notes), up to 6 reference images (8 MB each; WebP cannot be public), private draft then versioned publish, unpublish, "Remix this character" clone, share link, printable sheet, agent kit with MCP address, import into a film ("in a video") (`CharEd`, `CharAct`, `CharCat`). Published characters are visible to search engines and adaptable with attribution; moderation takedown reasons and a screening hold on images (`CharAdm`).
- Emotes: a character reference or a project image can be cropped into an "emote" (name pattern `a-z0-9_`, 2 to 24 chars) and the server returns an add link (target platform not named in the bundle) (`Studio`, `/api/v1/emote-intents`).

### 2.4 Song upload and analysis

- Song types: MP3, WAV, FLAC, OGG, M4A (`UpLink`); in-app also accepts MP4/MOV where only the soundtrack is used (`Studio`). Decoded locally; the master song is saved privately (resumable upload up to 4 GiB; standard assets 50 MB; final export 90 MB; `caps`).
- Audio Analysis: normalized WAV chunks upload privately, managed transcription (OpenRouter plus a compatible provider) returns word timestamps and a language; resumable per chunk; can be skipped ("Continue without transcript", energy-based cuts remain) (`Studio`, privacy s.5). Transcription ids `whisper-1` / `mai-transcribe-2` (`bundle-notes §1d`).
- Word timing is used for: cut placement, lip-sync cues in the prompt, mouth policy per scene, captions, instrumental detection (200 Hz low-pass for no-vocal windows) (`bundle-notes §1d, §1e`).
- Transcript correction: "Re-check the song's words", per-scene "Use these words as guidance", ignore detected words, force mouth off (`ChatWS`; FAQ Q9).
- Language detected and shown as a badge (`bundle-notes §1g`).
- Meta "Muse" preview (muse.slop.cc): sends treatment, timing, transcript excerpts, plus a normalized listening copy to Meta's model so a "Muse Spark" director can plan from the actual music (privacy s.5). Preview only.

### 2.5 Director chat (the Producer)

- Project-aware assistant: sees song timing, references, treatment, every scene and take (`wiki:the-producer`). Chat input 4000 chars, voice notes (record up to 5 min in the browser or choose a saved file, 8 MB max, transcribed by the server into the draft) (`Studio`).
- Proposal types (user applies; nothing spends until fire): update_treatment, revise_scene, revise_scenes (ranges, with references and mouth mode), assign_scene_references, generate_reference_image, remove_reference, set_captions ("pink karaoke captions, a bit bigger"), project_recovery_action, fire_generation (incl. "clean + refire N scenes") (`Studio`; `bundle-notes §5`). Each applied edit is atomic with a durable receipt and an Undo button (`Studio`).
- Long-form: more than 120 scenes or Story mode are written in batches of 48 with carry-over of the previous shot (`bundle-notes §5`).
- Quality of life: auto-detects "scene 11" style references; explains real provider/project status; warns about stale plans (`Studio`).
- Cost control: managed Producer needs no key and spends no Cannon Credits but counts against a per-account daily chat budget and a cost ceiling with an operator kill switch (`Admin`; capabilities text "producer fair-use budget").
- Models: Producer LLM id not exposed; admin text calls it "Sol" (unverified). Director input/output contract in `bundle-notes §5`.

### 2.6 Scene planning and editing

- Auto-cut presets: LONG TAKES (target 13 s, mostly 9 to 15 s), MUSIC VIDEO (target 9 s, 5 to 14 s), RAPID FIRE (about 5 s blocks); music-video mode hard-caps scenes at 11 s; cuts snap to word gaps and waveform accents and never cut through a word (`Studio`; algorithm in `bundle-notes §4`). Re-cut and merge/split blocks in Studio mode; split by typing a time (min 5 s each side) (`ChatWS`, `Studio`).
- Per-scene fields: direction text (<= 2800 chars), references, mouth performance (Auto, LIP-SYNC REQUIRED, NO MOUTH), words in scene, audio guidance (use/ignore detected words), scene audio source slice, optional black tail (`ChatWS`, `bundle-notes §1`).
- Scene Sound: Off, Subtle, Cinematic (the model's own foley mixed under the untouched master song at gain 0.12/0.28) (`bundle-notes §1f`).
- Prompt compiler preview and "copy prompt" per scene; hard 7000-char route limit, never truncates lyrics or references (`bundle-notes §1b`).
- Master treatment (creative bible, <= 12,000 chars), editable; changes apply to future rerolls only (`Studio`).
- Pacing modes: music video, continuous vs scripted temporal mode by lane (`bundle-notes §1b`).

### 2.7 Generation

- Model: MiniMax Hailuo 3 ("H3") at 2K, via OpenRouter (`minimax/hailuo-3`), with song-slice audio references, 1 to 9 image references (`caps`; `bundle-notes §3`).
- Lanes (labels in the app): QUALITY 2K (managed OpenRouter), Cannon Fast (own GPU lane, on demand, 480P/768P/1080P tiers in admin promo grants), QUICK / Story mode (fal H3 Max, experimental), source-video remix (QUALITY only, currently paused). At launch the FAQ says every clip is Quality 2K at 8 credits per second (FAQ Q12).
- Modes: music-video (song as audio reference, lip-sync rules), native-story (model makes dialogue audio and foley), source-video remix (restyle, identity swap, combined, edit; `Studio`, `bundle-notes §2, §3`). Remix is gated: "Video-to-video is temporarily paused" (`Studio`).
- Aspect ratios 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 (`caps`); scene length 5 to 15 s; minimum 40 credits per generation (5 s); one scene per API quote (`caps`).
- Fire = parallel "volley": exact credit total shown first; scenes render in parallel; clips attach to the timeline as they land; jobs survive closing the browser (`wiki:firing-the-cannon`). Pause new submissions; stop queued renders (accepted work may still finish) (`Studio`).
- Takes: every generation is appended as a take (up to 50 per scene), newest selected, user can select another; downloadable per take; delete a take except the selected one (`wiki:takes-and-rerolls`; `mcp-tools`).
- Reroll one scene: edit direction and/or add or swap photos for that scene, see price, confirm ("Reroll - N"); only that scene is charged; "We'll keep your existing takes" (`Chat`).
- Failure handling: failed/rejected renders release the credit hold; moderation failures offered "clean and reroll" (three-stage ladder in `bundle-notes §6`); uncertain submissions are locked and never auto-resubmitted; idempotency keys per intent (`Studio`, `bundle-notes §3, §6`).
- Take sync: stored audio timing is checked; a take made for different timing is blocked from assembly unless "Keep this take anyway"; optional audio-sync repair retime (`bundle-notes §6`).
- Moderation safety nets also: profanity word-muting in the audio slice, text rewrite table, drop audio, drop references (`bundle-notes §6`).
- Per-account safety budgets: daily/monthly generation seconds and spend ceilings reserved before submission (`Admin`).

### 2.8 Assembly, timeline, captions, export

- Server assembly ("native" renderer): included, no fee, no credit hold; cuts selected takes into timeline order, trims to the song, original song on one frame grid at PTS 0, sync-verified status, full decode check; cancellable; download links (15-minute single-file links that open a 30-minute Range session) (`llms`, `Studio`, `caps`: `creditsPerOutputMinute: 0`).
- Local assembly (browser, WebCodecs via Mediabunny): H.264 24 fps, AAC 256 kbps, MP4 fast start; audio modes mix, song, scene, silent; seam blends; the only path that burns captions ("Captions are drawn on this device. Keep this tab open"; `Studio`, `wiki:video-captions`, `bundle-notes §6`).
- Captions: from word timing, grouped by look. 12 looks: Kinetic, Karaoke, Lyric sheet, Neon, Quiet, Punch, Comic, One word, Pill, Subtitle, Build, Typewriter, plus No captions; colour swatch, size, place (top/middle/bottom); 9:16 safe band 14% to 65% height; "Edit CC" corrects a scene's words without credits; the Producer can set them by chat (`wiki:video-captions`, `wiki:caption-styles`).
- Preview: scene players in chat and Studio draw the chosen caption look with the same renderer as the master (`wiki:video-captions`).
- Export: "Finish video" card (caption tiles, Finish button names the look), progress, "Open saved MP4", DOWNLOAD MP4, iPhone share sheet path, "SAVE / SHARE MP4", copy a 15-minute link; master saved to the account and follows the project across devices (`Studio`, `wiki:final-assembly`).
- Large masters: resumable export upload up to 4 GiB; if the master is too big for hosted save, download-only (`Studio`, `caps`).
- Tracked films: render-request declarations (up to 1000 members, 200 declarations per user per rolling day) tie scenes to one film so spend and recovery are auditable (`caps`).
- Individual clip download without regenerating (FAQ Q11).

### 2.9 Publishing and sharing

- "Post to" sheet: connect one YouTube channel, one TikTok account and one Instagram professional account (Creator/Business); per platform title/description/caption, visibility (YouTube public/unlisted/private plus "made for kids" answer, TikTok audience + commercial-content disclosure, Instagram Reel), starter draft text written from the video, retry, disconnect (deletes stored tokens; revokes at YouTube/TikTok). YouTube description < 5000 bytes and no angle brackets; up to 10 keywords; TikTok/Instagram fetch a private link valid 24 h; connections reconfirmed every 20 days (`Publish`, privacy s.6).
- Slop TV: experimental in-app channel for published films ("watch films made in the Cannon, and publish yours"); agents get a single-use publish link that the human confirms on Slop TV's page (`Studio`, `mcp-tools`: `create_publish_link`). Public URL not confirmed (`/tv` is a 404).
- Characters have public pages with versioned share links (`CharAct`).
- Wiki "Watch" gallery acts as the public showcase (23 studies) (`wiki:watch`).
- Contest: "Sloptoberfest" linked from the Producer, promo grants for "Contest winner - Summer video challenge" (`Studio`, `Admin`).

### 2.10 Credits, pricing, plans, payments

- Prepaid "Cannon Credits" only; no subscription, no auto-renew (refunds page). 8 credits per finished second at Quality 2K, "$0.222 per finished second, $13.33 per finished minute" (FAQ Q12). Packs in the admin sales launcher: 360 credits/$10, 1,080/$30, 1,800/$50, 3,600/$100, 7,200/$200, 18,000/$500 (`Admin`; same rate in every pack, `Account`). Assembly, status checks, downloads, caption changes, project editing and failed renders are free (FAQ Q12; `wiki:cannon-credits`).
- Flow: quote shows exact total; short balance means nothing is submitted, shows shortfall and equivalent video time, recommends the smallest pack that covers it, keeps the project while Stripe Checkout opens, returns to the same project (FAQ Q13; `Account`).
- Stripe Checkout, Stripe billing portal, purchase history ledger with "processing" state for bank payments, abandoned checkout adds nothing (`Account`, refunds s.1).
- Automatic refills: save a card, refill below a threshold with a chosen pack and monthly USD limit; checked about once a minute, at most one refill per 5 minutes; resets monthly (`Account`).
- Machine payments for agents: x402 and MPP (USDC) purchase endpoints, only when the live catalog enables them; a separate agent wallet auto-topup page (`llms`, `Account`).
- Sales and promos: timed % off per pack (the "PRO LAUNCH SALE" label), tester code field at checkout, admin gifts in Cannon Credits or output minutes by tier (Quality 2K, Fast 2K, Fast 480P/768P), audited and reversible (`Admin`, `Account`).
- Settlement transparency: each generation shows credits reserved, debited, refunded; `/v1/usage` pages the whole ledger (`llms`).
- Refund policy: 14-day full refund for completely unused packs; consumed compute not refundable for a disliked result; technical defects reviewed (repair, restore, rerun or refund) (refunds s.2 to 3).
- Resellers: "Organizations" with per-customer credit ceilings under one wallet (`llms`, `for-agents`).

### 2.11 Limits (collected)

See the table in section 4.

### 2.12 Moderation and rights

- Rights statement versioned `rights-2026-08-12-v1`, shown before any upload or paid action; one confirmation per project covers later files in that project; evidence binds to the exact file SHA-256 and policy versions; an agent may only relay the exact statement after the human says yes (`caps`, `llms`, terms s.3).
- Acceptable Use: zero tolerance for sexual content and anything sexualizing real people, ambiguous age treated as underage, no nonconsensual synthetic media, no impersonation or deceptive endorsements, copyright and likeness duties on the user (`/acceptable-use`).
- Provider moderation ladder with credit restoration (see `bundle-notes §6`); Producer refuses and "cannot complete the legal confirmation" itself (`Studio`).
- Face/likeness: characters need creator consent; a depicted person can request removal; image screening before a character is public (`CharEd`, `CharAdm`).
- Copyright: DMCA notice and counter-notice process, copyright@slop.cc, repeat-infringer policy (`/copyright`).
- Training: "does not use customer songs, images, prompts, or outputs to train a general-purpose AI model" (privacy).
- Provider list disclosed: Supabase (auth), Cloudflare (delivery, DB, private media), Stripe, OpenRouter plus model providers, Resend (email), Meta (Muse preview), Google/TikTok/Meta for publishing (privacy s.5).

### 2.13 Support

- `/support`: topic routing (account/technical, billing/refunds, privacy/deletion, copyright, safety/consent, security), "no guaranteed response time", urgent-safety label, in-product form with case id, recent cases list, categories Video generation, Missing credits, Charge or purchase, Sign-in or access, Technical problem, Something else, plus "report about this character" (`SupForm`, `/support`).
- In-app guidance on failures: open Support with the job ID, do not reroll a retrieval problem (FAQ Q14).
- Staff desk: customer email replies (outbound only; delivery state tracking), recover stored clips, recover original provider task, private customer download link, legacy delivered-hold credit repair, issue/feature triage into a repository (`Desk`).

### 2.14 Admin (see 1c)

User directory, role/status changes, promo grants and reversals, per-account budgets, unit economics (provider cost vs paid revenue vs contribution, CSV export), OpenRouter reserve with auto-top-up status, Producer cost control and kill switch, test provider operations, live capacity (active users, jobs per account), operations health with billing, assembly, cost and storage-deletion signals, sales launcher (`Admin`).

### 2.15 MCP, API and agent access

- Canonical API `api.slop.cc/v1` (OpenAPI at `/openapi.json`, docs at `/docs`), 37 MCP tools over streamable HTTP at `api.slop.cc/mcp`, OAuth sign-in for Claude Code, Claude Desktop, claude.ai; bearer tokens for others (`llms`, `agent-beta`, `mcp-tools`).
- Scopes: projects:read/write, assets:read/write, quotes:create, generations:create/read, billing:read/purchase (+ organizations:manage) (OAuth metadata). Account tokens named, 90-day expiry, presets Read only, Buy credits only, Direct + generate, Direct + generate + buy credits; plaintext shown once (`Account`).
- Agent loop: capabilities handshake, rights relay, one master upload, server scene-audio slicing (5 to 15 s per scene, 24 kHz mono), quote per scene, first-scene review, bounded parallel generation, take selection, included server assembly, SHA-256 verify, settlement read (`agent-beta`, `for-agents`). No batch endpoint or webhook.
- CLI `slopcannon video run --production production.json --ledger ...`: 120 scenes, 30 min, concurrency 4 default / 16 max, requires first-scene review and a total credit ceiling (`caps`).
- Skill packaged for Codex, Claude Code, Hermes, OpenClaw, OMP, AgenC (`for-agents`).
- Upload links for clients that cannot send files; publish links for Slop TV (`mcp-tools`).
- Reseller API: organizations, customers with spend ceilings, customer tokens (`llms`).

---

## 3. Core user journey (first visit to a shared reel)

Screens below are reconstructed from copy and handler code (not rendered).

1. **Home `/`** (marketing). Hero: "Song in. Music video out." Two buttons: Start a film, Legacy Studio. Five-step strip, news list, FAQ teaser, wiki links. Footer: Characters, For agents, FAQ, Policies, Terms, Privacy, Support.
2. **Optional detours.** FAQ (18 Q&As), a wiki guide whose last button opens the app with a drafted brief ("Opens a draft. Nothing is sent or generated until you choose."), or the Characters roster.
3. **Sign in `/login`.** Split screen: slogan "Load. Plan. Fire. Finish." and a panel with CONTINUE WITH GOOGLE, CONTINUE WITH X, OR USE EMAIL (EMAIL ME A LINK), line "Open beta." After the link or OAuth, `/auth/callback` returns to `return_to`.
4. **App `/` Create mode.** One column. Producer welcome (eyebrow, headline, one paragraph). Under it start cards (Wiki, How it works, Bring your agent, Slop TV, Legacy Studio). Composer: textarea "Describe the video you want...", an Attach menu (Audio or video, Reference images, Saved voice note), mic button, Send. Intake chips: SONG - NEEDED, REFS - 0 READY, AUDIO, IDEA - TELL ME.
5. **Rights.** Before the first upload leaves the browser, a content-rights confirmation (versioned) for the song and images; confirmed once per project.
6. **Song.** Dropped or attached; decoded locally; chip shows the file; "Audio Analysis" runs (privately chunk-uploaded, word timestamps); status text such as "Finding words", with "Continue without transcript" always available.
7. **References.** Drop images; each is named and given a role; Producer says what it sees ("Producer inspected N pictures"). A reference pool panel lets you rename, reorder, set lead.
8. **Idea.** Talk or voice-note. The Producer proposes a treatment and a scene plan. "BUILD FILM PLAN" is the button state when inputs are ready. Auto-cut style is chosen (long takes, music video, rapid fire).
9. **Plan review.** Scene carousel in the conversation: Scene N of M with time range, thumbnail, description, status, references. Studio mode toggle reveals the stage: monitor, rail of scenes, inspector tabs Direction and References, Sound and captions, film timeline "Your cut". Edits arrive as proposal cards with an apply button and Undo.
10. **Price and fire.** The Cannon button shows the exact total in Cannon Credits. Short on credits: shortfall plus equivalent seconds, link to the smallest covering pack, Stripe Checkout in a new tab, back to the same project, same button again.
11. **Volley.** Scenes render in parallel (typically minutes each; polling every 5 to 15 s). Each scene card shows Waiting to render, Rendering a new take, Ready to preview, or Needs another take. Clips land on the timeline as they arrive. A "Manage queued renders" panel allows stop requests.
12. **Review and reroll.** Play scene previews with captions drawn on top; if a scene misses, "Reroll scene": type the fix, optionally add a photo or replace the scene's photos, see "Reroll - N", confirm. Earlier takes stay; pick which take is "In your cut".
13. **Finish video.** Card with the caption look strip (No captions default, 12 looks), colour, size, place; Finish video button. Server assembly (leave and return) or "Finish on this device instead" for burned-in captions (keep tab open). Progress estimate, then "Film ready".
14. **Deliver.** Download video, Open saved MP4, copy 15-minute link, save to projects; phone: share sheet. "Start another video" (warns to download first if not saved).
15. **Share.** "Post to" YouTube, TikTok or Instagram (connect once, edit title and description, visibility, publish, status below), or publish to Slop TV; characters can be published with their own page.
16. **Afterwards.** `/account` shows Your films (reopen on any device), credits history, agent tokens. Support form and recovery tools if a take will not download.

---

## 4. Pricing and limits

### 4.1 Prices

| Item | slop.cc | Evidence |
|---|---|---|
| Generation, Quality 2K | 8 Cannon Credits per finished second; a scene is clamp(ceil(seconds), 5, 15) x 8; 40 credits minimum | FAQ Q12; `caps` |
| Effective price | about $0.222/s, $13.33/min at standard packs | FAQ Q12 |
| Packs | $10 = 360 cr (45 s); $30 = 1,080 (135 s); $50 = 1,800 (225 s); $100 = 3,600 (450 s); $200 = 7,200 (900 s); $500 = 18,000 (2,250 s); one flat rate for all | `Admin` sales launcher; `Account` ("Every launch pack uses the same rate") |
| Subscription | none; no auto-renew | refunds |
| Reroll | same per-second rate, only the selected scene | FAQ Q12 |
| Server assembly | free (0 credits per output minute) | `caps`, `llms` |
| Producer chat | no credits; fair-use daily budget and cost ceiling | `Admin`, `llms` |
| Identity plate (remix) | included in render price | `bundle-notes §2` |
| Producer-made reference images | charged | `Studio` ("created, charged, and saved") |
| Remix | 8 credits per output second | `bundle-notes §4` |
| Other lanes (internal weights) | fast 1/3/6 per second by resolution, fal 5/7 | `bundle-notes §6` |
| Sales | timed % off per pack, tester code at checkout | `Admin`, `Account` |
| Auto top-up | optional, card, threshold, monthly cap | `Account` |
| Refunds | 14 days if the pack is wholly unspent; failed jobs restore credits | refunds s.2, s.3 |
| Failed render | hold released, no lasting charge | FAQ Q14 |

### 4.2 Limits

| Limit | Value | Evidence |
|---|---|---|
| Scene length | 5 to 15 s; auto-cut caps music-video scenes at 11 s | `caps`; `bundle-notes §4` |
| Scenes per project | 120 managed production / 512 per plan JSON / 1000 workspace maximum; planner caps 120 music-video | `llms`, `Studio`, `caps` |
| Song length | 2 h safety limit; managed production 30 min | `Studio`; `llms` |
| Takes per scene | 50 | `llms`, `Studio` |
| References per scene | 9 | `caps` |
| Workspace size | 1536 KiB (1,572,864 bytes) | `Studio`; `caps` |
| Aspect ratios | 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 | `caps` |
| Resolution | 2K only (Quality); Fast tiers 480P/768P/1080P exist as lanes | `caps`; `Admin` |
| Image upload | PNG/JPG/WebP, 64 px minimum side, 20 MB raw, 40 MP | `Chat` |
| Character images | 6 per character, 8 MB each, PNG or JPEG public | `CharEd` |
| Upload sizes | 50 MB standard, 90 MB final export direct, 4 GiB resumable, video 500 MiB MP4/MOV | `caps` |
| Song analysis via MCP | existing owned asset up to 25 MB; larger is browser-only | `mcp-tools` |
| Producer message | 4000 chars; voice note 8 MB, 5 min recording | `Studio` |
| Treatment | 12,000 chars; scene text 2,800; compiled prompt 7,000 | `bundle-notes §1b` |
| Download links | clip link 15 min; MP4 link 15 min then a 30-min session; upload link 24 h (video) | `caps`, `Studio`, `UpLink` |
| Tokens | 90-day, revocable, shown once | `Account` |
| Declarations | 200 per user per rolling day; up to 1000 members | `caps` |
| Deleted project recovery | 3 days | `Account` |
| Age | 18+ | terms s.1 |
| Support | human-reviewed, no SLA | `/support` |
| Social | one account per platform; YouTube description under 5000 bytes, 10 keywords | `Publish` |

---

## 5. Gap table vs slopacc

"slopacc today" uses these labels: **Live Worker** = `cloud/src/*` routes (note `SIGNUPS_OPEN` is `"false"` in `cloud/wrangler.jsonc`; whether it is deployed was not verified here), **New editor** = `cloud/web/*` (Takeframe-style editor), **Local studio** = `server/studio.html` + `server/*.ts` (Node, not on Cloudflare), **Missing**.
Effort is a rough size: S = a day-scale change in one area, M = several connected changes, L = new subsystem. Priority for a first public launch: P0 = must have, P1 = should have soon after, P2 = nice, P3 = skip or later.

| Feature | slop.cc | slopacc today | Effort | Launch priority |
|---|---|---|---|---|
| Landing page + FAQ | Rich landing, 18-Q FAQ, news | Missing (editor is the index) | S | P0 |
| Legal set (terms, privacy, AUP, refunds, copyright, support) | 7 pages, 18+, SLOP LLC | Rights statement only (Live Worker); no pages | S to M | P0 (needed for live Stripe) |
| Support form and case id | Form + staff desk | Missing | M | P0 (minimal: form + email) |
| Sign-in | Google, X, email link, open beta | Email 6-digit code + Turnstile (Live Worker, closed signups); key sign-up (Local studio) | S for open signups; M for Google | P0 open signups, P2 Google/X |
| Account page (films, credits, history) | Full `/account` | Access dialog with balance (New editor) | M | P1 |
| Rights confirmation | Versioned, per project, hashed | Versioned, per account (Live Worker + Local studio) | none | done |
| Persistent projects across devices | Account save, revisions, 3-day delete window | Reels saved to R2/D1; editor project is local to the browser (New editor) | M | P1 |
| Song upload | Chunked, resumable up to 4 GiB | Multipart 10 MB parts (Live Worker) | none | done |
| Song analysis (beats, bars, energy, best window) | Waveform + word timing | Local studio (`reelplan.ts`); New editor uses a manual start slider | M (port to browser) | P0 |
| Word timing / lyrics | Managed transcription, correctable | Local studio (`lyrics.ts`); Worker plan lists it as "Then" | M | P1 |
| Auto scene cutting to words and accents | Algorithm with presets | Local studio (bar-snapped planner); New editor: equal-length scenes | M | P0 |
| Director chat with proposals and undo | Producer with 9 proposal types | Local studio (`chat.ts`, one quote card); Missing in Worker/editor | L | P0 (core differentiator) |
| Voice notes into the chat | Yes | Missing | S | P2 |
| Cast / reference bank, per-scene refs | Up to 9 per scene, roles, variants, generated variants | Worker: up to 6 cast, 5 refs/scene; editor uses 1 picture; Local studio: cast in plans | M | P0 (cast beyond one picture), P2 (generated variants) |
| Reference auto-description | Yes | Missing | S | P3 |
| Characters product (library, publish, remix, agent kit) | Full | Missing | L | P3 |
| Music-video generation (Hailuo 3 with song audio) | Yes, 2K | Live Worker (OpenRouter Hailuo 3, audio refs); singing reported live-proven in project notes, not re-checked here | none | done |
| Scene length range | 5 to 15 s | 5 to 10 s | S | P1 |
| Scene count | up to 120 | 12 | S (raise cap) | P1 |
| Aspect ratios | 6 | 3 (9:16, 1:1, 16:9) | S | P2 |
| Native-story mode (dialogue + foley) | Experimental | Missing | M | P3 |
| Source-video remix / restyle | Yes (paused now) | Local studio (`plan_recast`, `plan_from_video`); not on Worker | L | P3 |
| Takes and redo one scene | Per-scene takes, reroll with change text and photos | Local studio (`redo_scene`, `selectTake`); Worker has a takes table but no redo/select route; editor has none | M | P0 (the "keep the hits" loop) |
| Pick the take used in the cut | Yes | Local studio only | S after takes exist | P0 |
| Quote then approve exact credits | Yes | Live Worker (`/v1/reels/quote`, `approve`) | none | done |
| Credit hold / refund on failure | Yes | Live Worker (refund on failed scene, sweeps) | none | done |
| Idempotency, recovery of accepted jobs | Strong (ledger, uncertain state) | Live Worker polls and sweeps; claim/poll idempotency | S to M | P1 |
| Moderation retry ladder | 3 stages + closed-mouth cutaway | Missing (scene failure refunds only) | M | P1 |
| Audio sync repair of takes | Yes | Missing | M | P3 |
| Scene Sound modes | Off/Subtle/Cinematic | Missing | S to M | P3 |
| Timeline editing (trim, split, reorder, audio fade) | Scene rail + cut; "Legacy Studio" frame-level | New editor: trim, split, reorder, song offset, volume, fades, background | none | slopacc ahead |
| Captions | Word-timed, 12 looks, colour/size/place, correct text | New editor: manual timed lines, one look | M | P1 |
| Server assembly | Free native renderer | Missing (browser Mediabunny only) | L | P2 |
| Browser export to MP4 | On-device with captions | New editor (`export.ts`) | none | done |
| Master saved to account + share link | Private links 15 min | New editor saves to reels; no public share link | S to M | P1 |
| Social publish (YouTube/TikTok/Instagram) | Yes | Missing | L | P2 |
| Public gallery / Slop TV | Experimental | Missing | M | P3 |
| Credit packs via Stripe | 6 packs, flat rate, portal, history | Live Worker: 3 packs ($5, $15, $40), checkout, webhook, refund handling | S (more packs, history UI) | P1 |
| Auto top-up | Yes | Missing | M | P3 |
| Sale / tester codes | Yes | Operator grant by email (Live Worker) | S | P3 |
| Per-account spend ceilings | Yes | Global budget guard (`budget.ts`), not per-account | S | P2 |
| Usage and economics dashboard | Yes | Operator `/v1/admin/usage` | M | P2 |
| Admin: users, gifts | Yes | `/v1/admin/grant`, `sweep`, `usage` (operator key) | M for UI | P2 |
| MCP/API for agents | 37 tools, OAuth, skill, CLI | Local studio MCP (stdio and `/mcp`), reel tools; none on Worker | L | P1 |
| Scoped account tokens page | Yes | Single API key per account | M | P2 |
| Upload link for agents | Yes | Missing | S | P3 |
| Takeframe handoff | n/a | Local studio (`takeframe/open`) | M to port | P3 (editor already built in) |
| Wiki / SEO content | 134 guides | Missing | L (content) | P2 |
| Localization | en, zh-CN, zh-TW | English | M | P3 |
| Bug / feature report in app | Yes | Missing | S | P2 |

Where slopacc is already ahead or different: a real free-form editor (trim, split, background, audio fades) in the browser; the Node studio's `plan_from_video` (recipes of a library video) and consent-gated recast; Takeframe handoff; a simple, transparent per-scene price. Where slop.cc is far ahead: the Producer chat as the primary UI, word-timing everywhere, takes/rerolls, recovery rigor, publishing, agent access, policy and support surface.

---

## 6. Build next (ordered, top 10 for launch parity on what matters)

1. **Public legal + support + landing (S/M).** Landing with the 5-step story, FAQ, Terms, Privacy, Acceptable Use, Refunds (14 days, failed-scene refund text matching what the Worker actually does), Copyright/takedown address, Support form that writes a case and emails the operator. slop.cc's own refunds page says paid checkout should stay off without a working support channel; Stripe live mode will ask the same. Also add an 18+ clause and the "no training on your content" statement if true.
2. **Takes and redo-one-scene on the Worker and in the editor (M).** Port `redo_scene` / `selectTake` from the Node studio to the Worker (`POST /v1/reels/:id/scenes/:n/redo` with exact-credits echo, `select`); add a scene inspector with "Saved takes", a change-text box, price, confirm, and "In your cut". This is slop.cc's core loop ("fix scene 11, keep the rest") and the Worker already has the takes table.
3. **Song analysis and auto-cut in the browser (M).** Port `reelplan.ts` (tempo, bars, energy, vocal guess, best window, bar-snapped cuts) into `cloud/web/audio.ts`; replace equal-length scenes and the manual "Starts at" slider; allow 5 to 15 s scenes and a higher scene cap (check the model's real limit first).
4. **Producer (director chat) inside the new editor (L).** Port `server/chat.ts` to the Worker (OpenRouter or Anthropic) with the same tools (`plan_reel`, `quote_reel`) and render proposals as cards with Apply and Undo. Start with: plan from attachments, revise scene text, assign refs, set captions, show the quote card. Keep "the assistant never spends credit".
5. **Cast and per-scene references (M).** Replace the single "STAR" picture with a reference bank: named references with roles, per-scene subsets (the Worker already accepts up to 6 cast and 5 refs per scene), simple variants. Skip generated variants at first.
6. **Word timing and real captions (M).** Worker route for speech-to-text through OpenRouter (chunked from browser WAV), word timestamps stored per song; feed the sung line into scene prompts; caption track generated from words with 4 to 6 looks (Karaoke, Kinetic, Subtitle, Punch, One word, Quiet), colour/size/place, 9:16 safe band, "Edit CC" correction. Burn in at browser export (already how we export).
7. **Failure and moderation hardening (M).** Add a retry ladder for provider moderation rejections (rewrite text, then drop audio, then drop refs; label the take), an "uncertain submission" lock, and a "My renders / recover" panel. The Worker's sweep already refunds; surface it. Add per-account daily seconds/spend ceilings.
8. **Account page, project save and share link (M).** `/account`-like panel: your reels, credits ledger with Stripe purchase history, packs ladder (add $10 to $100 packs), sign-out. Save the editor project to D1 so it follows the account; add a public watch page `/r/<id>` with OG preview for a finished reel.
9. **Agent access: MCP on the Worker with scoped tokens (L).** Expose the Node studio's reel tools (`plan_reel`, `quote_reel`, `approve_reel`, `get_reel`, `redo_scene`, `list_reels`) at `/mcp` with OAuth or revocable tokens, plus a short skill and `llms.txt`. Gate spend on explicit exact-credit approval exactly as `approve_reel` does today.
10. **Publishing and server-side finishing (L, after launch).** Start with copy-link and a "Post to" sheet for one platform (YouTube Shorts or TikTok) using the same consent pattern; add server assembly (FFmpeg on a container or Cloudflare Stream/Containers) only if browser export proves unreliable on phones, since slop.cc also keeps the browser path for captions.

Deliberately not on the list: own GPU "Fast" lane, reseller organizations, characters marketplace, wiki of 134 guides, Slop TV, native-story and source-video remix. All are large and none is needed for the "picture + song in, singing scenes out, shareable reel" promise.

---

## 7. Unknowns worth a signed-in look (not done; not allowed here)

- Live pack catalog and any Fast-lane price; whether Cannon Fast and Story mode are visible to ordinary accounts.
- The exact Producer model, system prompt and daily chat cap.
- Whether Slop TV has a public URL (the obvious `/tv` path is 404).
- Studio-mode screens, empty states, onboarding tooltips (only strings were read).
- Character-moderation route path and the upload-link page path.
- Whether the "emote" feature targets Discord, Telegram or another service.
- Current rate-limit behaviour on `api.slop.cc` (never called).
