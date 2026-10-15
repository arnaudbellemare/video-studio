# Melius product inventory (public, signed-out surface)

Researched 2026-10-15. Clean-room product research for slop/acc (slopacc.com). Nothing here is copied code, images or long text; wording is paraphrased.

## 0. Method, access limits, source key

**What was reachable**
- `https://melius.com` (redirects to `www.melius.com`): HTTP 200. Marketing pages `/pricing`, `/models`, `/api-cli`, `/desktop-app`, `/enterprise`, `/solutions/{marketers,ecommerce,filmmakers,branding}`, `/manifesto`, `/terms`, `/blog`, `/about` all returned 200 to plain `curl` with no cookies.
- `https://docs.melius.com` (Mintlify): public, with `/llms.txt`, a `.md` twin of every page, and a full OpenAPI spec at `/api/openapi.json`. This was the richest source and is what the data model below is built from.
- `https://app.melius.com` (including `/explore/recommended` and `/academy`): **HTTP 429 with a "Vercel Security Checkpoint" interstitial** for both `curl` and WebFetch. That is bot detection. I did not try to get past it, did not use a browser session and did not sign in. Consequence: I could not see the live Explore grid, the individual template cards, the example item `/explore/recommended/P1105-cheesy-fork-pull`, or the app's `/_next/static` chunks. Anything that only the live app would show is marked **UNCONFIRMED**.
- The marketing-site JS chunks were not parsed. The app host is the one that holds the Explore data, and the docs plus OpenAPI already give the template/preset schema.

**Source key** (raw downloads live in `/private/tmp/claude-501/-Users-cno-hyper-stigmergic-morphogenesisII/7b692b17-8d7c-4c2a-ab39-c79b5eb2f4f1/scratchpad/melius/`)
- `[D:x]` = `https://docs.melius.com/x.md` (file `docs/x` with `/` turned into `_`). Example: `[D:getting-started/concepts]`.
- `[OA]` = `https://docs.melius.com/api/openapi.json` (`docs/openapi.json`).
- `[M:x]` = `https://www.melius.com/x` (`site_x.html`, home = `https___melius_com.html`).
- `[App 429]` = the checkpoint response (`https___app_melius_com*.html`).

**Big framing correction.** The public positioning is no longer "template gallery for AI images". Melius calls itself a node-based creative canvas with an agent called **Mel** [M:/, D:index]. The Explore / Styles / Workflows / Cast / Playground / Academy surfaces you listed all exist, but they sit next to the canvas as shortcuts into it [D:getting-started/concepts].

---

## 1. Surfaces and navigation

Sidebar (signed in) [D:getting-started/quickstart]:
- **Home** and **Inbox** (Inbox only when the team has access; UNCONFIRMED what it holds beyond a place assets can be opened from [D:help-center/marketers/assets]).
- **Create**: Playground, Templates.
- **Library**: Projects, Assets.
- **Learn**: Academy.
- Groups stay expanded across reloads; the sidebar can collapse to icons.
- Bottom of the sidebar: "Upgrade plan" for free teams; opening Playground, Explore or Cast without enough credits pops the pricing sheet [D:billing/plans].
- **Cmd/Ctrl+K Search** works on every signed-in page including the canvas; it jumps to Cast and Explore, and finds projects, canvases, assets, folders by name (up to eight of each) [D:getting-started/concepts].

What a user does in each:

| Surface | What the user does | Source |
|---|---|---|
| Home | Shortcuts to creative tools; "Discover" row features Cast, featured models and the MCP; prompt box that opens a new canvas (accepts the same attachments as chat); Recently viewed projects; Explore catalog below Playground with "View more" | [D:getting-started/concepts, D:uploads/overview, D:getting-started/quickstart] |
| Explore | Browse and run Styles and Workflows (section 2) | [D:getting-started/concepts, D:help-center/marketers/repeatable-workflows] |
| Playground | Open the prompt box with no project; one-off generations | [D:getting-started/concepts] |
| Cast | Presenter/avatar video studio (section 5) | [D:getting-started/concepts, D:mcp/overview] |
| Templates | Library of team and Melius canvas templates (sidebar page and a Templates panel inside the canvas) | [D:getting-started/concepts, D:canvas/nodes] |
| Projects | Top-level containers holding canvases; right-click for open-in-new-tab, copy link | [D:getting-started/quickstart] |
| Assets / Files | Team asset library with folders, search, uploads, Google Drive import | [D:uploads/overview, D:help-center/marketers/assets] |
| Academy | Courses, tutorials, articles | [D:getting-started/videos] |
| Canvas | The editor: nodes, edges, Mel chat, comments, share | [D:canvas/*] |
| Settings | Account, team, project, billing, API keys, Integrations (ElevenLabs, Slack, Vibe, Google Drive), Agent (context, skills, MCP) | [D:settings/overview, D:settings/agent] |

Other surfaces: a desktop app (macOS universal build, Windows/Linux waitlist) with tabs for projects/canvases [M:/desktop-app, D:getting-started/concepts]; a hosted MCP server, a REST API and a `mel` CLI [M:/api-cli, D:mcp/overview, D:cli/overview]; a Slack bot [D:integrations/slack]; sign-in at `app.melius.com/login` and `/signup`, billing at `/billing`, plan picker at `/pricing-plans` [M:/ links, D:billing/plans].

---

## 2. Explore

Everything here comes from docs, not from the live page (blocked). Treat visual layout as UNCONFIRMED.

- **Location:** `app.melius.com/explore/recommended` [D:help-center/marketers/repeatable-workflows]. Home shows a preview strip with "View more" [D:getting-started/concepts].
- **Featured:** top of the page, a sideways row of every workflow you can run, staff picks first; "View all workflows" turns it into a grid [D:getting-started/concepts].
- **Catalog below it holds two card kinds**, narrowed by filters beside the search box: **Styles** (looks you apply to your own subject) and **Workflows** (run a sequence of steps on what you give them). **All** mixes both. For Styles, staff picks come first. Team **Favorites** are a separate list [D:getting-started/concepts]. The user's phrase "All, Styles, Workflows" matches this.
- **Search:** a search field filters by template name [D:help-center/marketers/repeatable-workflows]. There is also the global Cmd+K search.
- **Header:** a **History** button next to Favorites; History counts runs still generating and then counts new results; a notification fires when each run is ready [same page].
- **First visit:** a four-slide intro (Continue, then "Browse templates"); dismissal is remembered per account [same page].
- **Clicking a card** opens a dialog with the template's details and example inputs and outputs [same page]. The preview always shows the template's own example, not your last generation; your new result appears in the dialog while it stays open; older results stay in History.
- **"Try template"** opens the run screen: add your inputs or use the example inputs, **see the credit cost before generating**, then run [same page].
- **Share:** a link button top-right copies the template URL. Public templates use their preview image or a video frame for link previews; team-only templates get a generic preview and sharing does not widen access [same page].
- **Failure behaviour:** a failed run shows the reason where the output would be, with credits charged and refunded; Melius deletes the canvas the run created plus anything earlier steps generated, and keeps your inputs in the form so you can retry. History keeps runs that produced an output; the team tab lists finished results only [same page].
- **Route shape:** the user-supplied example `/explore/recommended/P1105-cheesy-fork-pull` looks like `/<section>/<tab>/<id>-<slug>`; I could not confirm it (app blocked). UNCONFIRMED.
- **"Discover examples" + "Edit image" button:** not mentioned anywhere in the public docs. UNCONFIRMED. The docs do mention an **Edit image** tool: a layered editor opened from an image node's fullscreen Tools menu, with text boxes, copy/paste of text layers and undo [D:canvas/nodes]. The Explore "Edit image" button probably sends an example into that editor or into an image node, but that is a guess.
- **Docs mention but do not describe:** "trend looks" are Melius templates that live on Explore and are run from Explore, not from the canvas Templates panel [D:canvas/nodes].

**Data each card carries** (from the public template schema, `GET /api/v1/templates`) [OA]: `title`, `description`, `id`, `groupLabel`, `icon`, `previewImageUrl`, `previewVideoUrl`, `inputPorts[]`, `outputPorts[]`, `canEdit`, `isGlobal`, `authorName`, `estimatedCreditCost`, `tags[]`. Each port has `id`, `label`, `direction` (input/output), `handleType`, `required`, `maxConnections`, `outputAspectRatio` (one of 21:9 ... 9:21), `exampleAssetUrl`, `exampleText`. So a card is a preview (image or video) + a typed form (ports, each with an example) + a price quote. The Explore card likely uses the same shape; UNCONFIRMED for Styles, which might use a slimmer shape.

---

## 3. Templates / workflows

**Mechanics** [D:api-reference via OA, D:cli/commands, D:canvas/nodes]
- A template is an opaque, reusable canvas workflow. Applying one drops a **single collapsed box** on the canvas that exposes only its public input and output ports; the inner graph stays private. `POST /api/v1/templates/apply` takes `canvasId`, `templateId`, `centerX/Y`, and `inputs[]`, each targeting a `portId` with `text`, `asset` (library asset id) or `assetUrl` (remote URL, beta); it returns `instanceId` and `groupId` [OA].
- Users make their own: select a group (needs at least two content nodes) and choose **Convert to template**; a review dialog lets you configure inputs and outputs; templates cannot nest [D:canvas/nodes]. Team owners/admins/editors can edit/remove/duplicate team templates; edits to a template shared across teams change it for all of them; removing only unassigns it for your team [same page].
- Templates can be targeted at a team or be global (`isGlobal`) and team ones sort first in `mel template list` [D:cli/commands].
- **Presets** are a different, older thing: pre-built node + edge bundles (`nodes[]`, `edges[]` with source/target keys and handle ids) applied in one call, auto-positioned [OA, D:mcp/tools]. A marketing help page says there is no "make this canvas a template" button yet and recommends duplicate-and-swap, which conflicts with the newer Convert-to-template docs. The docs are inconsistent across dates. Treat the Convert-to-template flow as current.
- Runs inside a template show an Output tab, per-variation versions, and fullscreen view [D:canvas/nodes].

**Template / preset names I can actually confirm** (the full live list is UNCONFIRMED because Explore is blocked):

| Group | Name | What it does | Source |
|---|---|---|---|
| Marketing / image | **Image Style Analysis** | Moodboard (unified group of 2-10 reference images) in, detailed style description text out (palette, lighting, mood, composition, shot type); run on a Gemini Flash model; output feeds an image node | [D:help-center/marketers/recipes/style-reference, repeatable-workflows] |
| Product | **Product Swapper** | Swap your product into a generated scene while keeping dimensions and logos | [D:help-center/marketers/repeatable-workflows, recipes/product-swap] |
| Video | **Image -> Boomerang** | Turns a still into a short looping animation for Reels/Stories | [D:help-center/marketers/repeatable-workflows] |
| Video | **Cast templates** | Starting scripts for presenter videos | [D:mcp/tools] |
| Fun / trend | **"Trend looks"** | Styles run from Explore | [D:canvas/nodes] |
| Built-in tools (not templates, but one-click) | Magic Resize, Remove background, Topaz upscale, Inpaint, Remove object, Outpaint, Trim, Extract frame, Edit image, video subtitles, video to GIF, video background removal | | [D:mcp/tools, OA, D:canvas/nodes] |

**What the landing page shows** (demo node labels, not necessarily templates) [M:/]: Product Mockup, Studio Shot, Lifestyle Moment, Pack Shot, PDP Image, Product Motion (Kling 3.0 Omni), Still Sketch, Character Study, Movie Cut 1/2 (Seedance 2.0), Croquis, Fabric Swatch, Garment Mockup, Campaign Garment, Icon 01-04 and Selected Mark (Ideogram 4), Website Mockup, OOH Billboard. These are example nodes in a hero animation for ecommerce, filmmaking, fashion, branding. Prompt teaser: a sneaker-drop campaign.

**Workflow recipes in the Help Center (these are the "templates" in practice)** [D:help-center/marketers/*]
- Static ads from references (most-run workflow): references, grouped, to Style Analysis, to image node (Nano Banana Pro, 2K).
- Scale winning ads: three methods: ask Mel for N variants; set variations 3-10 on one node (up to 10 in parallel); duplicate the whole flow and swap the Upload node. Advice: change one or two dimensions at a time, keep 50+ batches at 1K, regenerate winners higher.
- Product photos and swaps; Resize for channels (Magic Resize); Localize ads; Animate static ads; UGC videos (section 8).
- Repeatable workflows: duplicate a canvas, use an **Upload node** as a swap point (Cmd/Ctrl+R "Upload new version" reruns everything downstream), keep a project-level template canvas.

**Inputs/outputs seen across workflows:** inputs are reference images (grouped), a product pack shot, a PDP URL pulled into a text node, brand anchor text, a script; outputs are images in several aspect ratios, a style-description text, video clips, a voice track, a stitched video.

---

## 4. Styles

- A **style** is a look you apply to your own subject, as opposed to a workflow, which runs a step sequence [D:getting-started/concepts]. They sit in the same Explore catalog. Staff-picked styles show first.
- How it is applied: UNCONFIRMED in the app. The closest public mechanism is the reference-image pattern. Wiring the same image into a video or image node's **Reference image** handle makes the model match subject/character/style across the whole clip [D:canvas/video], and the Style Analysis template converts references into a text style description that downstream nodes use as context [D:recipes/style-reference]. A "Style" card is most likely a stored look (reference image or prompt fragment) plus your uploaded subject; this is inference, not documented.
- Custom styles at team level exist in another form: **Skills** (slash-command prompt presets, optionally with reference images) and a **brand anchor** text node [D:settings/agent, D:help-center/marketers/brand-anchor]. The API also exposes LoRAs (`loras[{id, weight}]`, FLUX.1/FLUX.2 LoRA models) on runs [OA, D:models/image].

---

## 5. Cast (new, beta)

- A **presenter / avatar video studio**: pick or create an avatar, write a script, add a voice, background and optional prop, and get a talking-presenter video. Marketed in Home "Discover" next to featured models and the MCP [D:getting-started/concepts]. Rolling out gradually (beta) [D:mcp/tools].
- Flow (from the MCP tool surface, which mirrors the studio) [D:mcp/tools, D:mcp/overview]:
  1. **Avatar**: a curated or saved library (`cast_library`), or generate four candidates and save the chosen one (`cast_render`, `cast_save_choice`). Naming an avatar ("make a UGC video of Loopy ...") selects it directly.
  2. **Template** (optional): browse current Cast templates for a starting script (`cast_template`).
  3. **Script**: the agent drafts it. Scripts support spoken lines with visual direction and **separate silent action sections** (gestures, demonstrations, reactions) that are not read aloud.
  4. **Voice**: stock or team voices, or Auto (`cast_voice`).
  5. **Background**: saved or generated; **Prop**: an image from the team's asset library (semantic search needs Pro+), pasted, or uploaded.
  6. **Review** (`cast_prepare`): avatar, script, settings, estimated duration and cost. Then run, wait, download.
- Defaults: **Seedance 2.5**, Auto voice, portrait 9:16, model-default resolution, no subtitles. Override model, aspect ratio, resolution, subtitles or voice in chat.
- **Subtitles** are added after the original video is ready; a failed subtitle pass is retried up to five passes and its credits are refunded if it still fails.
- **Batch**: up to 20 videos per request with one approval, one batch card (ready/failed/pending counts, per-video download, "View all in Cast") and a combined cost estimate.
- Drag-and-drop uploads onto the Background and Prop cards in the studio; background uploads are saved for the team [D:uploads/overview].
- Related lipsync/avatar models listed on video nodes: HeyGen Lipsync / Digital Twin / Avatar IV, VEED Fabric 1.0 / Lipsync v2, Sync Lipsync v3 / v2 Pro, Kling Lipsync / Avatar, Infinitalk, Boreal, "AI Avatar" [D:models/video].
- Export from Cast results to Vibe is supported [D:integrations/vibe]. Public share/download of Cast results exists [D:canvas/video].

---

## 6. Playground, Projects, Assets, Academy (plus Canvas, Mel)

**Playground** [D:getting-started/concepts, D:collaboration/sharing, OA]
- Prompt box with no project. Run requests carry `origin: "playground"` vs `"canvas"` [OA]. Each result has its own page `/create/playground/results/:nodeId` with Fullscreen and Share; sharing is private to the team by default, "Enable public access" lets anyone with the link view the result, prompt and references. Variations are preserved in the link. Old `/g/:nodeId` links still work. Direct link from the marketing site: `app.melius.com/create/playground` [M:/models].

**Projects / Canvas** [D:getting-started/concepts, D:canvas/*]
- Project = team container of canvases plus members, sharing, fonts. Canvas = infinite 2D surface, one per scene/ad/experiment, real-time multiplayer with cursors, presence, comments, sticky notes.
- Node types: text, image, video, audio, file, custom_text, group, plus Studio (layered editor), Stitch (video concat), Magic Resize, Upload [D:canvas/nodes, mental-model].
- Each run of a node makes a **version**; pick the active version (downstream edges read it); compare versions; queue several runs and keep changing settings.
- Edges are typed (text, image, video, audio, file); `@` mention in a prompt creates an input edge.
- Video node handles: Text, Starting frame, Last frame, Image, Reference image, Video (for extend/video-to-video/lipsync), Audio. Outputs: video, **last_frame** (as an image), audio. **Shot chaining**: wire shot 1's last frame into shot 2's starting frame [D:canvas/video].
- Per-node settings: model, aspect ratio, resolution, duration, number of variations (up to 10), seed, negative prompt, audio toggle [OA, D:canvas/dimensions].
- Public read-only share link per project; revocable; embeddable canvas previews; "Gallery" (publish project to community) is **coming soon** [D:collaboration/sharing].
- Roles: owner/admin/editor/viewer; limited members see only chosen projects [D:collaboration/members].

**Mel (agent)** [D:help-center/marketers/mental-model, D:settings/agent]
- Chat panel on the canvas; builds nodes, wires edges, writes prompts, picks models, runs generations, checks output. Two modes: auto-run and ask-permission. Four-beat workflow: brief, watch, tweak, output. A cyan presence marker shows where it is working.
- Model menu: Free (automatic routing, normally Gemini), Fable 5.1, Astra 6, with thinking levels; chat does not deduct credits during the preview, generations still do.
- Plan mode, dictation (mic button), a video **pronunciation check** (suggests phonetic spellings for brand names before generating speech; saved in a "Pronunciation notes" text node), team-wide **Context**, reusable **Skills** (slash commands, optional reference images, Markdown import).

**Assets** [D:help-center/marketers/assets, D:uploads/overview, D:collaboration/sharing]
- Team digital asset library ("Files" in some pages): everything generated and uploaded lands here, in folders, with comments per asset. Uploads: images, video, audio, PDFs (25 MB), Markdown (1 MB); connected Google Drive imports run durably in the background. **Search with AI** (describe content; Professional, Team, Enterprise). Public share links per asset (`/assets/{id}`) and folder (`/assets/folders/{id}`) with comments for anyone with the link. Large video gets 480p/720p/1080p playback copies and an optimized download. Mobile browsing exists.
- Bulk: select several, move/delete, ZIP download.

**Academy** [D:getting-started/videos]
- Courses (short chapters; each chapter opens the canvas it was recorded on), single-video tutorials, and articles that are pages of the docs. Browsable **without an account**; "Request a tutorial" needs sign-in. Public courses named in the docs: "On-model fashion shots" (7 chapters), "UGC ads in an afternoon" (4 chapters: character sheet, product in shot, video + voiceover, branding + final cut), "A marketing campaign, start to finish" (7 chapters: static ads, video frames, audio, final edit). Tutorials: Melius 101 crash course, how Mel agents speed up work, templates/tools/utilities (YouTube embeds).

---

## 7. Models, providers, credits, plans

**Providers/models named publicly** (marketing and docs; catalog moves fast, `model_list` is the live source) [D:models/*, M:/models, M:/api-cli]
- **Image**: OpenAI GPT Image 2.5 Sunburst (default, "High" quality, up to 16 references, 1K/2K/4K), GPT Image 2.5 Flare, GPT Image 2 (High/Medium/Low); Google Nano Banana 2 / 2 Lite / Pro; Ideogram 4.5/4.0 (precise edit mode); Black Forest Labs Flux 3 Image, Flux Schnell, Pro 1.1 Ultra, Flux 2 Max, FLUX.1/.2 LoRA; Stability SDXL; ByteDance Seedream 4.5 / 5.0 Pro / 5.0 Lite; Krea 2; Luma Uni-1.1 Max; Microsoft MAI Image 2.5; Alibaba Qwen Image 3; xAI Grok Imagine; Recraft V4.1; Meta Muse Image; Quiver Arrow 2 (SVG vector output); "Better Fonts" (Melius, Professional+).
- **Video**: Google Veo 3.1 and Gemini Omni Flash; xAI Grok Imagine Video; Kuaishou Kling 3.0 Omni / 3 Turbo / 3 Pro / 2.5 Turbo / Lipsync / Avatar; ByteDance Seedance 2.5 / 2.0 / 2.0 Mini; Alibaba Wan 3.0 / 2.7 / 2.2, Happy Horse; Lightricks LTX 2.5/2.3; Vidu Q3; Luma Ray 3.2; PixVerse v5.6; MiniMax H3 / H3 Max / Turbo / Extend; Flux 3 video (Extend, Keyframes, Edit); Sonilo Video Music and Video Sound Effects; lipsync/avatar set listed in section 5. The API page also names Sora [M:/api-cli].
- **Audio**: ElevenLabs v3, Multilingual v2, Turbo v2.5, Sound Effects, **Music**, Scribe v2, Voice Changer, Voice Isolator; ByteDance Seed Audio; Fish Audio S2.1 Pro; MiniMax Speech 2.8 HD and **Music 3**; Qwen3 TTS; Gemini 3.1 Flash TTS; xAI TTS; Sonilo.
- **Text**: OpenAI GPT-6 Astra / 5.6; Anthropic Claude (Fable 5.x, Sonnet 5, Opus 5/5.5/4.8, Haiku 4.5); Google Gemini 3.x; xAI Grok 4.x; Llama 4; Mistral Large 3; Qwen; DeepSeek V4 Pro. The marketing page says 117 models total (9 shown) [M:/models].
- Notable choices in their model guide [D:help-center/marketers/picking-models]: Seedance 2.0 for UGC and anything with a person (they claim ungated face access); Veo 3.1 for cinematic; GPT Image 2 for legible on-image text; Nano Banana Pro for style adherence; Gemini Flash for style analysis; ElevenLabs for voiceover. **Auto** model picking exists per request and for Mel.
- Video limits: most models cap near 9-12 s per clip; Wan 3.0 up to 30 s; Seedance 2.5 **Draft** = cheap 480p preview, "Upscale to 1080p" re-renders the same prompt within 7 days [D:models/video, ugc recipe].
- Flux 3 Edit: stated price 36 credits per second of source video [D:models/video]. Per-run quotes are shown before generation; Quiver is an estimate settled on token usage [D:models/image].

**Plans and credits** [M:/pricing, D:billing/plans]
| Plan | Price shown | Credits | Notes |
|---|---|---|---|
| Free | $0 | limited trial | Sign-up is free but generation needs credits; "the only way to get credits is a paid plan or a one-time credit purchase" (FAQ) |
| Creator | $20/mo monthly, $17/mo annual on the toggle; compare table and FAQ say $18 | 20,000/mo (about 300 images or 14 videos) | all models, unlimited agent use, import custom voices |
| Growth | $50 / $43 (table says $45) | 50,000/mo (about 745 images or 35 videos) | + up to 3 agent skills |
| Professional | $110 / $93 (table says $99+) | 110,000 to 300,000/mo slider (about 1,650 images or 77 videos at 110K) | + 10 skills, Slack agent, Search with AI, prompt enhancement, Better Fonts |
| Team | $70 / $56 per seat/mo | 70,000 per seat, pooled; 2-10 seats self-serve (beta) | shared workspaces, one bill |
| Enterprise | custom | custom | priority queue, dedicated Slack, approvals, SSO-style controls UNCONFIRMED |
- The price numbers disagree across the page (toggle vs table vs FAQ). Annual is "save up to 20%". UNCONFIRMED which is current.
- Top-ups: one-time credit packs that do not expire; credits refresh monthly even on annual plans. Failed generations that deliver nothing are refunded automatically (per generation, not per output); partial delivery is charged in full [D:billing/plans].
- Implied unit economics (my arithmetic from the card text, not published): about 67 credits per image and about 1,400 credits per video on Creator, using unstated models and clip lengths. Treat as a rough ceiling reference only.
- Ownership/data: you own what you make, subject to model providers' terms; content is private to the workspace and not used to train [M:/pricing, solutions pages].
- Fundraise banner: "Melius raises $25M" with a blog link `/blog/melius-seed-and-series-a` [M:/].

---

## 8. UGC, ads, product videos, social posting

**UGC video** [D:help-center/marketers/recipes/ugc-video, Academy course]
1. Build a **character sheet** (4-5 angles of the same avatar, via image-to-image on GPT Image 2; live-action or stylised such as claymation); drop the angles into a "unified group" so there is one reference port, or merge them into one grid image.
2. One video node per clip, Seedance 2.0, 9:16, 720p to iterate and 1080p to ship; wire character sheet and product pack shot into **Reference image**; run 2-3 variations per clip.
3. Voiceover with an ElevenLabs audio node (about 20 curated voices, full catalog reachable; clone a voice on Creator+; import voices from ElevenLabs).
4. **Stitch node** joins clips in order, with aspect ratio, resolution and fit/stretch settings. Stitching finished clips is free; narration longer than the video leaves black frames; Mel can mute original clips and keep a narration track, and can verify the exported audio.
5. Finish captions and music **outside** Melius, "coming with the timeline editor" per the docs, although a subtitle tool (`run_video_subtitles`, chosen style preset) is listed in the MCP surface and Cast supports subtitles.
- Typical shape: 3-6 short clips, 30 s spot in 30-60 minutes; agencies run one project per client and one canvas per campaign, with an external agent building the canvas over MCP.
- Pitfalls they list: character drift (build sheet first), 9-12 s caps, forgetting the product reference in clips that show the product.

**Ads** [D:help-center/marketers/*, M:/solutions/marketers]
- Brand anchor text node, variants at scale (50-200), localization to many markets in one brief, Magic Resize to 1:1, 4:5, 9:16, 16:9, 21:9 etc. (re-composes rather than crops; one node per ratio; also an API call that returns `creditCost`), animate statics (6 s loops, say what must stay still, captions still outside), on-brand checks by asking Mel to audit variants against the anchor.
- E-commerce: pack shot as a reference node, on-model imagery, Topaz Gigapixel upscale for product pages, PDP URL pulled into a text node for specs.

**Social posting / distribution:** no direct publish to TikTok, Instagram or YouTube was found in the public docs. What exists: download (single or ZIP), public share links, Slack bot (`@Mel` in a thread returns results plus an "Open canvas" button), **Vibe** export to streaming-TV ad creative libraries (MP4, 16:9, 5-90 s, up to 100 MB, up to 25 videos per bulk export; Melius re-encodes to fit), and aspect-ratio presets for the social channels. So Melius makes assets for social but leaves publishing to other tools.

**Programmatic/agent surface** [M:/api-cli, D:mcp/*, D:cli/*]: one API key; REST API with projects, canvases, nodes, edges, runs, bulk runs, templates, presets, magic resize, comments, uploads; MCP tools (dozens, including a Cast set) for Claude, ChatGPT, Codex; `mel` CLI for scripts. Pitch lines: "50 versions of a working ad", "one image to square, vertical and widescreen". Scheduled campaign builds are done by an external agent on a cron, not a built-in scheduler.

---

## 9. Feature gap table: Melius vs slop/acc

slop/acc today (from the brief): music-video slop studio with director chat, reference bank with roles, lyrics, beat-cut reels, 7 styles, browser editor. Everything else is "check" (I did not inspect the slop/acc codebase). Effort: S under a few days, M about 1-3 weeks, L a month or more (rough order, not a measured estimate).

| Melius feature | What it does | slop/acc today | Effort | Priority |
|---|---|---|---|---|
| Explore gallery with "Try template" run screen, example inputs, credit quote, History, Favorites | Browse, preview, run a canned recipe in one form | check (7 styles exist; no known gallery) | M | High |
| Styles as one-click looks on your own subject | Apply a stored look to uploaded subject | Has 7 styles; check for subject-upload + trend-look gallery | S to extend, M for gallery | High |
| Workflows with typed input/output ports and a fixed price | Collapsed pipeline exposing only inputs/outputs; shared as templates | check | M | High |
| Credit quote before run, auto-refund when nothing delivered, Generation history | Trust and cost control | check | M | High |
| Mel agent briefing a canvas, auto-run vs ask-permission, team Context, Skills | Chat that builds and edits the project | Director chat exists; check for permission modes, saved skills/context | S to M | Medium |
| Node canvas with typed edges, versions, groups | Full graph editing | Not the product shape (linear reel + editor) | L | Low |
| Versions per node, variations 1-10 in parallel, queue runs | Compare takes without losing earlier ones | check (scene takes may exist) | S to M | High |
| Shot chaining (last frame to next start frame), reference-image handle for character/style | Visual continuity across shots | Reference bank with roles covers reference; check last-frame chaining | S to M | High |
| Character sheet generation and unified reference group | Same face across clips | Reference roles exist; check automatic multi-angle sheet | M | High |
| Cast: avatar library, script with silent action sections, voice, background, prop, subtitles, batch of 20 | Presenter/UGC talking-head video | check (a cast concept may exist in the studio) | L | High for UGC ads |
| Lipsync/avatar models (HeyGen, VEED, Sync, Kling, Infinitalk) | Mouth sync to audio | check | M | High |
| ElevenLabs voiceover, voice cloning/import, pronunciation check | VO for ads | check | M | High |
| Music models (ElevenLabs Music, MiniMax Music 3, Sonilo Video Music) | Generate soundtracks | Music-led product; check generated vs uploaded song | M | High (core to slop) |
| Beat-synced cuts from a song | Not documented by Melius | Has beat-cut reels: a differentiator | done | Keep |
| Lyrics display/captions on video | Not documented; captions "coming" | Has lyrics | done | Keep |
| Subtitle presets as a one-click post-step | Burned-in subs in styles | check | M | High (engagement) |
| Stitch node plus multi-track editor | Concatenate clips with audio | Browser editor exists | done | Compare depth |
| Magic Resize to many aspect ratios | Recompose to each channel | check | M | Medium-High |
| Brand anchor, pinned logos/fonts, custom fonts, "Better Fonts" text rendering | On-brand marketing assets | check (no brand kit known) | M | Medium |
| Product swap / pack shot / on-model | Marketing product imagery | check | M | High (marketing line) |
| Localize an ad to N markets | Translate copy and regenerate | check | M | Medium |
| Animate static / boomerang / video to GIF / bg removal | Cheap motion and utility | check | S each | Medium |
| Draft mode (cheap 480p preview, upscale later) | Cost control for video | check | M | High |
| Auto model routing per request | Picks a model | check | M | Medium |
| Bulk runs, API, CLI, MCP, Slack bot | Automation and agent access | MCP exists in the repo ecosystem; check public API/CLI | M to L | Medium |
| Public share links, result links, embeddable previews | Viral review/showcase | check | S | Medium |
| Comments pinned to nodes, approvals queue, roles, multiplayer | Team review | check | L | Low for now |
| Asset library, folders, AI semantic search, Drive import, public asset/folder links | DAM | Reference bank only; check library | M | Medium |
| Academy courses ("UGC ads in an afternoon") | Onboarding by recipe | check | S to M | Medium |
| Vibe export (CTV ads) | Ad delivery | n/a | S to M | Low |
| Desktop app | Native shell | n/a | L | Low |
| Gallery (public community showcase) | Announced, not live | check | M | Medium (growth loop) |

Gaps where slop/acc is already ahead or distinct: beat-synced reel cutting, lyrics, song-first flow, short music-video "slop" tone. Melius has no stated song analysis or beat detection (UNCONFIRMED; none found in public docs).

---

## Open questions I could not close (need a signed-out browser view or a user decision)
- Exact live template and style names, counts, tags and the fields of the Explore card JSON (app is behind the Vercel checkpoint).
- What the Explore "Edit image" button does and what "Discover" examples contain.
- Whether Styles use a different data shape from Workflows.
- Which of the three Creator prices ($17/$18/$20) is current.
- What Inbox contains.
