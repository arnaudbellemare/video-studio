# video-studio

Template video generation as a service. A customer picks a template and sends
its input (copy, narration, images, colours, music). The studio then voices the
narration, times every word, builds the soundtrack, renders the film and returns
an MP4, a QuickTime-friendly copy, a poster and captions. It is available over
an HTTP API and over MCP, so agents can make videos directly.

Only template parameters are accepted, never customer code. Remotion's terms
require that for a rendering service.

## Templates

`node bin/studio.ts templates` lists them. Each is `templates/<id>.ts`, which
defines a zod input, a plan and an example that reproduces the original film.

| Family | Templates |
|---|---|
| Voiced films (1920×1080, 30 fps) | voiced-explainer, voice-launch, voice-launch-long, studio-launch, feature-tour, one-shot, product-tour, human-story, agency-launch, horizon-launch |
| Music-led films | rhythm-cut, minimal-horizon |
| Continuous takes (60 fps, motion blur, real SFX) | ui-morph-loop, chat-launch, moment-cut (9:16 meme-style edit), command-launch (dev-tool launch through a command bar), inbox-launch and inbox-launch-story (9:16 for Stories): a ~36 s agent-inbox spot with photo plates, keycaps, a side rail, a churn treemap and a connected-app memory |
| Trust films (Apple-style, voiced, crafted UI) | trust-film, trust-film-ig (9:16), proof-film |
| Sound-design films (60 fps, synthesized strikes) | struck-objects |
| Keynote films (60 fps, voiced, one visual language per chapter) | keynote-launch |
| One-take films (60 fps, voiced, one continuous camera, no cuts) | canvas-launch, x-cut (4:5 for X), ig-cut (9:16 for Reels) |
| SVG and shader films (60 fps, music-led, drawn by the fframes engine) | shader-launch (16:9, 9:16 or 1:1) |

`moment-cut` and `command-launch` follow two popular short-form formats. Both are music-led, with no voice, cut on the beat of a generated or uploaded track:

- **`moment-cut`**: a ~14 s vertical meme edit. The app's limit card fills and the world goes dark; "hours later" captions and reactions follow; the alternative is no better; people post for help; the payoff word slams in on the drop while counters climb. Reactions are your images or drawn stickers.
- **`command-launch`**: a ~48 s 16:9 dev-tool launch. A marked hook line leads to "Introducing", then a typed command. After that come a radar of sources feeding a signal list, one post read closely with tags, a scored table and its decision makers, what it keeps watching, the daily flow, a struck-through price, and the install command.

The examples are fictional products (Loomly, Relay), built only from our own drawings and copy.

`keynote-launch` (film V18) has ten chapters, each in the style of a well-known launch film:

- a black-stage cold open in big type;
- an "Introducing" with a glowing composer;
- a grid-and-beams system diagram, then requests flowing into a task;
- tilted colour cards for the agents;
- a chat answer that streams with sources;
- a laptop hero for the approval click;
- a replay log;
- a paper page for memory;
- a white end card.

Transitions change shape (iris, rise, push, dissolve) and never fade through black. The measured timeline and words of the original render are in `src/films/v18/measured.json`.

The approval chapter's laptop (`src/films/v18/Laptop.tsx`) is built from CSS 3D planes, not WebGL, so it renders the same on any server:

- a base with a keyboard deck;
- a lid hinged on the back edge, carrying a live React screen;
- a contact shadow;
- a camera driven by summed springs.

`canvas-launch` (film V19) is one continuous camera over an infinite canvas:

- one email in the dark;
- a pull-back through a deep field of conversations, with "hundreds" set as display type;
- the email lost among them, then everything gathered into it as light floods out, wiping the card from dark to light;
- the camera following that email along a line of real product cards (task, agent within limits, approval, receipt, memory);
- a pull-out to one lane among seven;
- an iris into the name on the horizon.

`x-cut` is the canvas film re-cut at 1080×1350 for X's For You feed. The design is based on X's open-sourced ranker:

- a title strip on every frame;
- the product named in the narration;
- a hook on frame 0;
- a reply question on the end card.

The evidence and a posting checklist are in `claudedocs/x-algorithm-video-notes.md`. `ig-cut` is the same cut at 1080×1920 for Instagram Reels. Every caption, card and end-card line sits inside Meta's Reels safe zone (14% top, 35% bottom, 6% sides). Canvas cuts share `canvasTemplate()` in `templates/canvas-launch.ts`.

## Templates for any product

The Company OS films are each template's built-in `example`, and the showcase. Customers use the templates as video ideas for their own product. Five video types are fully generic:

| Template (formats) | What the customer supplies |
|---|---|
| `keynote-launch` (16:9) | Chapter copy; `shot` on the laptop; optional `agents[].shot` and icons; optional code captions (`calls`) |
| `canvas-launch`, `x-cut`, `ig-cut` (16:9, 4:5, 9:16) | One item's journey: `item`, `field`, then `record`, `worker`, `decision`, `proof` and `learning` cards, each with an optional `shot`; `labels`, `lanes`, `strip`, `cta` |
| `feature-tour`, `feature-tour-story` (16:9, 9:16) | Tour copy; `monitor.shot` (with `fit` and `position`); card shots |
| `rhythm-cut`, `rhythm-cut-story` (16:9, 9:16) | Beat words, line labels, macro cards and hero, each with an optional `shot` |
| `struck-objects`, `struck-objects-story` (16:9, 9:16) | `objects[].kind` from a line-art library (message, task, lock, approve, receipt, replay, memory, phone, chart, box); `call` or `text` captions |

All five take `brand: { name, logo, accent }`:

- `logo` is optional. Without it, the template's own wordmark style is used.
- `accent` replaces the template's highlight colour.

Media (`shot`, `logo`, `screenshot`, `clip`, `video`, `image`) is either an https URL or a bundled `examples/…` path. The server downloads https media safely before rendering (`pipeline/media.ts`: https only, public addresses only, size-limited).

Each template also ships one or more complete examples for fictional products in `examples/<template>-<name>.json`. `get_template` returns them as `moreExamples`:

- Tallyfox (budgeting)
- Kettleful (recipes)
- Fernlight (design review)
- Copperbean (coffee)
- Nestwatt (home energy)

`out/example-tallyfox-keynote-quicktime.mp4` is a full render of one of them.

Input changes when these templates became generic:

- `brand` is an object where it used to be a string (struck-objects), or where it was `slots.brand` (keynote, canvas, rhythm-cut). feature-tour still accepts `slots.brand` as an alias.
- The canvas slots were renamed (email, task, agent, approval, receipt, memory and wall became item, record, worker, decision, proof, learning and field).
- The keynote code captions are now `calls.<chapter> = { prefix?, fn, arg }`.

## Slop reels: music videos from your pictures

`/studio` is the web page, and the same flow is available over MCP for agents.

**Customers never need an API key.**
- The video model key (`STUDIO_FAL_KEY`) and the optional director key (`ANTHROPIC_API_KEY`) are server settings for whoever runs the studio.
- Without a director, the page still works: pressing send plans directly with `plan_reel`, then quotes. The plan uses the attached pictures and song, the idea text, and the aspect, pace (long takes / on the beat / rapid fire) and length (10 / 15 / 30 s) chips.
- With a director, it also chats, names a cast and rewrites the prompts.
- The director can run on **Anthropic** (`ANTHROPIC_API_KEY`) or **OpenRouter** (`OPENROUTER_API_KEY` plus `STUDIO_OPENROUTER_MODEL`, any model that takes tools and images). OpenRouter is one key for many models, the way slop.cc runs its managed director. If both keys are set, `STUDIO_CHAT_PROVIDER` chooses.

**Pricing: the provider's price × 1.5.** Customers pay in prepaid credit (1 credit = 1 cent by default, `STUDIO_CENTS_PER_CREDIT`).
- **Scenes:** each scene costs the video provider's own price for its kind × `STUDIO_PRICE_MULTIPLIER` (default 1.5, never below 1), rounded up to a credit.
  - The kinds are plain image-to-video, lip-sync, and cast/reference, the last with any per-reference-picture fee.
  - fal's prices are built in, by resolution. OpenRouter's come from its live `GET /api/v1/videos/models` listing. `STUDIO_VIDEO_PRICES` overrides both.
  - Each scene's price is frozen into the quote. A redo costs the scene's current price, and a failed redo is refunded.
- **Director messages:** each costs the model's cost × the multiplier, capped by `STUDIO_CHAT_MAX_CREDITS` (default 25).
  - OpenRouter reports its cost. Anthropic is priced from tokens (`STUDIO_CHAT_USD_PER_MTOK`, built-in for claude-opus-5-5).
  - The cost shows under each reply.

**Video through OpenRouter.** Set `STUDIO_VIDEO_PROVIDER=openrouter` with `OPENROUTER_API_KEY`. The studio picks the model itself: at start and every 6 hours it reads OpenRouter's public model list and uses the newest Hailuo version that can make a reel (first-frame pictures, priced reference pictures, 9:16, 16:9 and 1:1, 5–10 s clips) at its highest resolution, with that model's listed prices. Today that is `minimax/hailuo-3` (2K, $0.13/s). Other families are only used once added to `VIDEO_MODEL_FAMILIES` after a test. `STUDIO_OPENROUTER_VIDEO_MODEL` pins a model instead. The page does not show the model.
- OpenRouter documents no audio input for Hailuo 3, so lip-sync comes from fal when `STUDIO_FAL_KEY` is also set.
- Without fal, singing (including a singing cast) is refused at the quote.

**Costs per scene.**
- **Customers:** each scene's price shows on the quote card. The scene editor shows each take's cost (take 1 = its share of the quote; redos; refunds) and what the scene has cost in total.
- **Operator keys:** `GET /v1/slop/:id/costs` returns, per scene and take, the credits charged, their dollar value, what the provider billed (fal does not report it; OpenRouter does), and the margin.

**Music and lip-sync.** The song is never changed; the video follows it.
- **Lyrics:** sung words and their times come from the on-device speech recogniser (`STUDIO_ASR_BIN`, Parakeet on macOS). It needs no API key, and nothing leaves the machine. A song starts transcribing in the background as soon as it is uploaded, and the result is cached per song.
- **Uses of lyrics:** cuts avoid the middle of a sung word, scenes count as sung where they hold words, and a cast member who sings gets timed cues in their prompt (`+0.90–+2.50 RICO: <d>never stop tonight</d>`). Without the recogniser, as on a Linux server, these steps are skipped.
- **Sync repair:** each sung take's own sound is cross-correlated with the song slice it was given. The cut then starts the clip that much later, or holds its first frame, so the lips land on the song. The offset is recorded per take.

- People add pictures and a song, describe the idea, and approve a quote. A video model (MiniMax Hailuo 3 on fal) animates each picture.
- Scenes are cut on the song's bar lines. Scenes marked to sing are lip-synced to their part of the song.
- Prepaid credit pays for generation. Only a person's approval of the exact amount spends it, and failed work is refunded.

| MCP tool | What it does |
|---|---|
| `analyze_song` | Free. Tempo, energy per bar, likely vocal bars, the drop, sections, and the best window for a given length. |
| `plan_reel` | Free. Pictures and/or a **cast**, plus song, length, vibe and pace (calm / music / hype), become a timed plan: the best window, scenes on bar lines paced by energy, a cut on the drop, shot roles with starter prompts, and lip-sync only on vocal bars. It comes with a storyboard image. |
| `quote_reel` | Free. Prices a plan; the quote expires in 30 minutes. |
| `approve_reel` | **Spends credit.** Takes exactly the quoted amount, and only after the user says yes. |
| `get_reel`, `list_reels` | Status, video, tempo, and each scene's takes. |
| `redo_scene` | **Spends** that scene's credit. Makes a new take, optionally with a one-off change. A failed take is refunded. |
| `select_take` | Free. Puts another take back in the video. |
| `open_in_takeframe` | Opens a finished reel in Takeframe: the silent cut plus the song as its own track. |

**Consistent characters.** A plan can name a cast: people, places, props or a style, each with one picture.
- A scene lists who is in it (`with`). It is made with fal's `minimax/h3/reference-to-video`, which receives the cast pictures whole (never cropped), in order.
- The prompt binds them as "Image 1 is MAYA. Keep MAYA consistent with that reference image…", then the scene's own picture as the setting.
- A singing scene sends its slice of the song as "Audio 1" and names its `singer`, so the text prompt still steers the shot.
- At most 5 references per scene, the model's free allowance.

**Make one like this video.** Upload an MP4, MOV or WebM (up to 200 MB) with your pictures or cast. The studio reads its **recipe**:
- shot cuts, from ffmpeg scene detection;
- motion and brightness per shot;
- a still per shot;
- its sound's tempo, and whether its cuts land on bars or beats.

`plan_from_video` then re-creates that type of video with the user's content:
- **Timing:** each scene lasts as long as its source shot. Flashes under 1.5 s merge, takes over 10 s split, and there are at most 12 scenes.
- **With a song:** cuts move onto that song's bars or beats, at the place the source cut.
- **Starter prompts** come from each shot's position, motion and light, plus the user's details.
- **Nothing from the source is put in the reel.** The one exception is its sound, and only when the user turns on "Its sound" and says the video is theirs.
- **With a director,** it looks at the source's shots and rewrites each prompt to do what that shot does.

MCP tools: `analyze_video` and `plan_from_video`. Routes: `POST /v1/slop/analyze-video` and `/v1/slop/plan-from-video`.

**Styles ("cannons").** A reel can be made in one look: plush 3D, claymation, anime, 90s VHS, neon night, cinematic or phone lo-fi. Each style is a JSON file in `styles/` (id, name, tagline, the pacing it suits, and a look block); adding a style is adding a file, checked at startup. The look goes into every scene's prompt (its own "Look" section for cast scenes, a `Look:` line for picture scenes), and the style's pacing is used unless one is asked for. On the page it is the style chip; over MCP, `list_styles`, then `style` on `plan_reel` or `plan_from_video`; the director picks one when the customer names a look. Route: `GET /v1/styles`.

**Recast this video.** The same video with new people: the motion, camera, timing, setting and sound stay, and the people become the ones in the user's photos (one photo per person, left to right as they appear, up to 4). It uses fal's `minimax/h3-max/recast` (`STUDIO_FAL_RECAST_MODEL`).
- **Length:** 5–30 whole seconds from `start`. No single shot may run over 15 s; the plan refuses one that does.
- **Price:** the recast model's price per second at 768P ($0.30) or 1080P ($0.45, the default), reference photos included, × the multiplier. Override with `STUDIO_VIDEO_PRICES` (`"recast": {"768P": …, "1080P": …}`, `"lipFix": …`).
- **Sound:** the reel plays the video's own sound. With a new song, it plays that song from its best window, but mouths still follow the original sound. The plan says so and gives the lip-fix price.
- **Lip-fix** (off by default) re-syncs mouths to the reel's sound after recasting, with `veed/lipsync/v2` ($0.07 a second; `STUDIO_FAL_LIPFIX_MODEL`). Sync repair then measures the result against the sound, like a sung take.
- **Consent:** recasting needs its own tick per video on the /studio page: "This video is mine or I have permission, and everyone shown in it agreed to be replaced…". It is recorded with its version and hash (`POST /v1/recast/consent`). `plan_recast`, the quote and the director's `recast_video` all refuse without it (`428 recast_consent_required`). No agent or model can give it. The director and the MCP tool are told to refuse public figures; nothing detects them automatically.
- **Uploads:** without public links, the trimmed source video and the lip-fix audio are uploaded to fal's CDN (`rest.fal.ai/storage/upload/initiate`, then a PUT, the flow `@fal-ai/client` 1.10.1 uses). Photos are sent inline.
- **Provider:** recasting comes from fal. With `STUDIO_VIDEO_PROVIDER=openrouter`, it still comes from fal when `STUDIO_FAL_KEY` is set, and is unavailable otherwise.

MCP tool: `plan_recast`. Routes: `POST /v1/slop/plan-recast` and `POST /v1/recast/consent`. On the page, attach a video and switch "Re-create its style" to "Recast: same video, new people".

Code:
- `pipeline/videoread.ts` and `server/recipes.ts`: the video recipe.
- `pipeline/beats.ts`: beat grid, song profile, best window, pacing.
- `server/reelplan.ts`: the planner.
- `server/slop.ts`: jobs, takes, redo, re-cut.
- `pipeline/generate.ts`: the fal client and assembly.
- `server/rights.ts`: the rights statement.
- `server/credits.ts`: the credit ledger.
- `server/chat.ts`: the director.
- Page API: `claudedocs/studio-page-api-contract.md`.

Limits:
- The vocal and energy heuristics are tested on synthetic audio only.
- Live fal, Claude and Stripe calls have not been run.

## Two render engines: Remotion and fframes

A template names its engine (`engine` in `templates/types.ts`; Remotion is the default).

- **Remotion** draws React compositions in Chrome (every film above except shader-launch).
- **fframes** (`native/studio-fframes`, Rust, [fframes](https://github.com/dmtrKovalenko/fframes) 1.2.1-rc.10, MIT) draws each frame as an SVG tree and runs GPU shaders as layers inside it, on Skia (Metal on macOS, Vulkan elsewhere). It renders and encodes natively: the 22.5 s 1080p60 shader-launch example took 44 s end to end on an Apple M4, music and mastering included (2026-10-07).

How an fframes template works:
- Its plan's `props` are the binary's props file (for shader-launch, `Props` in `native/studio-fframes/src/film.rs`). The binary checks them again (`deny_unknown_fields`, colours, contiguous scene times).
- `pipeline/fframes.ts` copies the props' images into a media folder of their own (`stageMedia`: downloaded customer files and bundled `examples/…` paths; WebP and GIF become PNG; video is refused), runs the binary, and muxes the soundtrack the sound stage made. Mastering, the QuickTime copy and the manifest are the same as for every film. Trial renders carry the same watermark, drawn by the engine.
- **SVG:** frames are SVG (`svgr!`). A customer's SVG logo is rasterized at load time with resvg, and every external reference in it is refused; only embedded `data:` images load.
- **Shaders:** customers pick a shader from the library (`native/studio-fframes/src/shaders/`: aurora, mesh, rays) and its colours, speed and grain. They never send shader code.
- **Previews:** `preview_frame` renders stills with the engine (about 0.5 s for three).

Build and install the engine (pkg-config and nasm are needed; the first build downloads prebuilt Skia and a static FFmpeg):

```bash
brew install pkg-config nasm
bash scripts/build-fframes.sh        # -> native/studio-fframes/bin/studio-fframes (or set STUDIO_FFRAMES_BIN)
```

A server without the binary refuses fframes templates up front with `400 engine_unavailable`, including reel chapters. Without a GPU (or with `STUDIO_FFRAMES_BACKEND=cpu`) the engine draws on the CPU and leaves the shader layers out; an SVG gradient in the shader's colours shows instead. The Docker image does not build the engine yet: the Linux/Vulkan build is untested, and the VPS has no GPU.

## Selling it: accounts, trial, billing

People sign up themselves with `POST /v1/signup` (or the API-key page at `/agents`, or `npx -y video-studio setup you@company.com`; the studio itself is at `/`) and get an API key.

- **Trial:** the first `STUDIO_TRIAL_RENDERS` renders (default 2) are free and carry a "Made with Video Studio · free trial" watermark, drawn inside the video. Previews are free.
- **After the trial:** renders are refused with `402 trial_used`. The MCP tool `upgrade` (or `POST /v1/billing/checkout`) returns a Stripe Checkout link.
- **Paid plan:** signed Stripe webhooks (`/v1/billing/webhook`) move the account to the paid plan: `STUDIO_PRO_MONTHLY_RENDERS` clean renders a month. `POST /v1/billing/portal` opens Stripe's customer portal for card changes and cancellation.
- **Operator keys** (`studio keys create`) keep their own limits and are never watermarked.

Code:
- `server/accounts.ts` holds the plans and entitlements.
- `server/billing.ts` talks to Stripe's REST API with no SDK and verifies webhook signatures.
- `src/Watermark.tsx` draws the watermark.
- `tests/accounts.test.ts` covers all of this.

For one command, `client/` is the `video-studio` npm package. It signs you up, saves your key and runs a stdio MCP server that relays to the hosted `/mcp`. Deploying (Docker + Caddy + Stripe setup) is covered in `docs/DEPLOY.md`.

## Videos of your own codebase, from your agent (local install)

```
npx -y video-studio init you@company.com
npx -y video-studio connect all
```

Then, in the project, ask the agent: "Make a launch video of this codebase with Video Studio."

**What `init` does.** It installs the studio in `~/.video-studio`, so renders run on the user's machine:
- checks ffmpeg for the filters mastering needs;
- downloads the app from the hosted studio, checked by SHA-256, and runs `npm ci`;
- installs Chrome Headless Shell and Playwright's recorder;
- sets up Kokoro (uv or venv; models checked by SHA-256, and a verified existing install is reused);
- creates a local account, and signs you up on the hosted studio.

**What `connect` does.** It writes the MCP entry for:
- Claude Code (`claude mcp add --scope user`);
- Claude Desktop (`claude_desktop_config.json`);
- Cursor (`~/.cursor/mcp.json`);
- Codex (`~/.codex/config.toml`).

Other entries are kept, and a `.bak` of each original file is made once. The entry runs the installed CLI with the absolute Node path, and it starts the local server on demand.

**What the agent gets, beyond Remotion alone:**

| Tool | What it does |
|---|---|
| `get_playbook` | The method: read the repo, write a brief without invented claims, get footage, pick a type, preview, render. |
| `capture_app` | Drives the running app (goto/click/type/scroll/screenshot) in Remotion's own headless Chrome. Saves screenshots and a paced screen recording. |
| `open_recorder`, `import_recording` | Opens Takeframe to record a flow by hand, then imports the newest `takeframe-*.mp4` export from Downloads. |
| `import_media` | Takes a file path or a Takeframe share link (`<takeframe>/v/<id>`). |

Every file becomes `media:<id>`, usable in any logo, shot, screenshot or clip field. A reference resolves only inside its key's library folder.

Add to that the templates, voice, word timing, music, sound, -14 LUFS mastering and the watermark / paywall.

**Paying from a local install:**
1. Trial renders are counted locally and watermarked.
2. The `upgrade` tool returns the hosted Stripe checkout.
3. After payment, the local studio fetches a signed licence from the hosted studio. It is Ed25519, lasts 7 days, and renews while the subscription is active.
4. The local studio verifies it against the public key pinned in the build (`licence-public.pem`). It checks at the next account or render call.

This is a soft check, because the code runs on the customer's machine.

Code:
- `client/cli.mjs`: init, connect, mcp, start/stop, takeframe.
- `server/library.ts`, `server/capture.ts`, `server/takeframe.ts`, `server/licence.ts`, `server/playbook.ts`.
- `scripts/pack-app.mjs` builds the download.
- Tests: `tests/library.test.ts` and `tests/licence.test.ts`.

ChatGPT cannot use it yet. It only reaches MCP servers over public HTTPS, with OAuth or no auth.

## Delivery loudness

Every render is mastered to -14 LUFS integrated with a -1 dBTP ceiling (`masterVideo` in `pipeline/sound.ts`):

- It applies plain gain. A limiter at 4× oversampling catches peaks only when the gain would cross the ceiling.
- It re-measures after each pass, up to three passes, because limiting a dominant transient lowers R128 loudness.
- The video stream is copied untouched.

`tests/master.test.ts` covers this.

## Bring your own voice (`pipeline/recording.ts`)

Every voiced template accepts `input.voice.recording`: an https URL of one
recording of the whole script, read in order. `POST /v1/scripts`, or the MCP tool
`get_script`, returns the exact text for a given input. The studio then:

1. transcribes the take on-device (`native/studio-asr`: our CLI on Voice Commander's Apache-2.0 CommanderASR and the Parakeet model, CC-BY-4.0, credit NVIDIA);
2. aligns every script word, skipping ad-libs and placing any mumbled word between its neighbours;
3. snaps each sentence to its real onset and offset, measured from the audio's energy, since ASR timestamps run early;
4. cuts the take into scenes, and times the film, its cue words and its captions to the human voice;
5. applies plain gain to the narration level, with no compression, so room noise is not pumped up in the pauses.

If fewer than 60% of the script's words are heard in order, the render fails
with a message saying so. Build the recogniser once with `scripts/build-asr.sh`
(macOS, Apple Silicon); set `STUDIO_ASR_BIN` to use another binary. Previews
still time the frame with the synthetic voice.

## Reels: one film from many templates (`pipeline/reel.ts`)

A reel is a list of chapters. Each chapter is a template with its own input,
and it is cut either to named scenes (voiced templates, scene ids from
`GET /v1/templates/:id`) or to a window in seconds. The reel then:

- snaps every cut to the beat of one generated music bed, with the drop on a chosen chapter;
- joins the chapters with hard cuts on the beat;
- letterboxes chapters in other aspect ratios, so square takes fit;
- keeps each chapter's own voice and speaks a `narration` line over any chapter that has none;
- ducks the bed under the voices and brings the mix to -14 LUFS;
- merges captions from all chapters.

Each chapter render is cached by its template and input, so an edit re-renders
only the chapters it changed.

```bash
node bin/studio.ts reel examples/reel-company-os.json out/reel-company-os   # Company OS, told once in every template
```

API: `POST /v1/reels {reel}`, which spends one render per chapter. MCP: `render_reel`.

## How a render works (`pipeline/run.ts`)

1. **Validate** the input against the template's zod schema.
2. **Voice** (`pipeline/voice.ts`): Kokoro TTS per scene, then the film timeline (scene and sentence frames) and one voiceover WAV.
3. **Word timing** (`pipeline/words.ts`), from the first source available:
   1. the voice model's own durations (Kokoro timestamped ONNX);
   2. on-device ASR (`STUDIO_ASR_BIN`);
   3. an estimate.
4. **Music** (`pipeline/music.ts`, beat-driven films), one of:
   - our generated track (`python/take_music.py`);
   - an uploaded track, fetched safely (`pipeline/fetch.ts`), with its beat grid and drop detected (`python/analyze_track.py`);
   - none.
5. **Sound** (`pipeline/sound.ts`): each template's generators, or a take mix (`python/mix_take.py`) that places every effect by its measured peak. Two-pass loudnorm follows.
6. **Render** (`pipeline/render.ts`): Remotion with the input as props. Each film reads its data through `src/films/input.ts` (`filmInput("<film>")`), so with no input the original film plays. fframes templates render with `pipeline/fframes.ts` instead (see "Two render engines").
7. **Finish** (`pipeline/post.ts`): QuickTime copy, poster and SRT/VTT captions.

## Service

```bash
node bin/studio.ts keys create "Acme" 50         # prints the secret once; 50 renders/month
STUDIO_PORT=3990 node server/main.ts             # API + hosted MCP at /mcp
```

| Method | Route | |
|---|---|---|
| GET | /v1/templates, /v1/templates/:id | list; scenes, input JSON Schema, example |
| POST | /v1/renders `{template, input}` | 202, queued (one render at a time) |
| GET | /v1/renders, /v1/renders/:id | status, stage, progress, signed file URLs |
| POST | /v1/previews `{template, input, atSeconds?}` | one JPEG frame, voiced for timing (rate-limited) |
| POST | /v1/scripts `{template, input}` | the narration to record for your own voiceover |
| POST | /v1/reels `{reel}` | a film from several templates (one render per chapter) |
| GET | /v1/usage | this month's renders, seconds, previews, limit |
| GET | /v1/files/:id/:kind?exp&sig | signed, expiring download (range requests) |
| POST | /mcp | MCP (stateless streamable HTTP), bearer key |

Local MCP for desktop agents: `STUDIO_API_URL=… STUDIO_API_KEY=vs_… node server/mcp-stdio.ts`.

MCP tools: `list_templates`, `get_template`, `preview_frame`, `render_video`,
`render_reel`, `get_script`, `get_render` and `get_usage`.

## Checks

```bash
npm run typecheck                          # tsc
node --test tests/api.test.ts              # API + MCP behaviour (render pipeline stubbed)
node scripts/smoke.ts voiced-explainer examples/voiced-explainer-harbor.json   # live: preview, stdio MCP render, download
node scripts/stills.ts --out out/x --at 0.2,0.5,0.8 <id>                        # review sheet
node scripts/loop-check.ts ui-morph-loop                                        # first frame == last frame
python3 scripts/pop-scan.py out/<id>/video.mp4                                  # single-frame pops (use the kokoro venv python)
node scripts/still-png.ts <id> - out/png 150 700                                 # exact PNG frames for pixel comparisons
```

## Third-party material

| Component | Licence | Obligation |
|---|---|---|
| Remotion | Remotion License | Free for a company of 3 or fewer people. Otherwise the Automators plan applies. Re-check when Remotion 5 arrives, since it counts contractors. |
| Kokoro-82M, kokoro-onnx | Apache-2.0 weights, MIT package | Its phonemizer chain includes espeak-ng (GPL-3.0). Keep it server-side only; never ship it to customers. |
| Kokoro timestamped ONNX (onnx-community) | Apache-2.0 | none |
| Parakeet (optional ASR) | CC-BY-4.0 | Credit NVIDIA. |
| Kenney audio packs (`assets-src/kenney`, `assets/sfx`) | CC0 | none. Provenance is in `assets/sfx/manifest.json`. |
| Inter, Instrument Serif, Geist | SIL OFL 1.1 | Keep the licence with any font files you distribute. |
| lucide-react | ISC | none |
| fframes, fframes_skia_renderer | MIT | none. The engine enables fframes' `h264` and `libav-agree-gpl` features, so its static FFmpeg links libx264 (GPL). Hosting it is not distribution; shipping the binary to customers would be. |
| resvg, imagesize | Apache-2.0 OR MIT, MIT | none |

Customer uploads (music, images) must be the customer's to use. The film scores
and sound design in `python/` are original synthesis.
