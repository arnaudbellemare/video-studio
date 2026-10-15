# How Runway and Melius design "references" — and what slop/acc's reference bank should become

Researched 2026-10-15. Public pages only: no sign-up, no sign-in, no paid features, no downloads of media, no edits to the repo.
Quotes are kept to a few words. Anything I could not see or confirm is marked **UNCONFIRMED**.

## 0. Method, sources, limits

- **Melius**: read the saved raw docs in `/private/tmp/claude-501/-Users-cno-hyper-stigmergic-morphogenesisII/7b692b17-8d7c-4c2a-ab39-c79b5eb2f4f1/scratchpad/melius/docs/`. Each file is the public page `https://docs.melius.com/<path>.md` (for example `help-center_marketers_assets.md` is `https://docs.melius.com/help-center/marketers/assets.md`). The live app (`app.melius.com`) is behind a "Vercel Security Checkpoint" (HTTP 429) per `claudedocs/melius-product-inventory.md`; I did not go near it. So **no live Melius screen was seen**; everything below is from docs.
- **Runway**: the help-center HTML pages (`help.runwayml.com/hc/...`) return a Cloudflare "Just a moment..." challenge to a plain `curl`, and WebFetch gets HTTP 403. I did **not** try to get past that. I did read the article text through the help center's own public JSON endpoint (`https://help.runwayml.com/api/v2/help_center/en-us/articles/<id>.json`), which answered 200 with no challenge. The facts below cite the human article URL, with the article's own "updated" date where useful. If you consider that endpoint off-limits, treat the Runway sections as unreviewed. Runway's changelog and marketing pages were fetched normally at `https://runway.com/changelog` (the old `runwayml.com` host redirects there).
- **No live Runway UI seen**, so all visual claims (chips vs thumbnails, exact placement) are doc-derived. Where the docs only describe behaviour, I say so.
- **slop/acc facts** come from `/Users/cno/video-studio/server/prompt.ts` (read only) and from the brief.

### Headline findings

1. Runway has **no "Elements" feature in 2026**. Custom Elements were retired and replaced by References (help article updated 2025-07-31: https://help.runwayml.com/hc/en-us/articles/38885474418195-Why-don-t-I-see-Custom-Elements-in-my-dashboard). The changelog has no entry for "Elements" or "saved references" by name (https://runway.com/changelog). What exists instead: **References** (name to save, `@` to use), **Brand Kits** (sections like Characters/Wardrobe/Locations with descriptions), and **Agent** (chips and a `@` menu).
2. Runway has **no role/type field on a reference**. The "role" lives in the prompt text ("take the style of ...", "the woman from ..."). Its only structured role is the **section** a reference sits in inside a Brand Kit. slop/acc's explicit role select is therefore ahead of Runway; the issue is where the control lives, not whether it exists.
3. Melius has **no dedicated reference bank**: references are nodes on a canvas, named by node title, wired by edges or `@name`, and grouped with "Unified group". Its closest thing to a bank is the team **Assets** library (folders, tags, favourites) and the **Cast** avatar library.

---

## 1. Runway's reference flow, step by step

### 1.1 Adding a reference (Gen-4 Image, Tool mode)

Source: https://help.runwayml.com/hc/en-us/articles/40042718905875-Creating-with-Gen-4-Image-References (updated 2026-09-11)

1. Left sidebar: **Tool**. Top of the generation panel: **Image** tab. Toggle **References** on with its icon.
2. Add an image two ways: **drag and drop** into the prompting canvas, or **select an existing image from Assets**.
3. The upload is **temporary**: it lives in the current session and does not appear in new sessions.
4. To keep it: hover the image, choose **tag to save**, type a name, press Enter. It now persists across sessions.
5. To delete a saved one: hover, pen (**Edit**) icon, then trash (**Remove**). To drop a temporary one, refresh the browser.
6. To share: save with a name, open the pen icon's details, toggle **Share with Workspace**.
7. To use: select thumbnails in the **References panel** to make them active. **Up to three** active references per generation.

The newer, model-agnostic article describes the same loop with updated wording: https://help.runwayml.com/hc/en-us/articles/52963720640275-Using-reference-media-to-guide-your-generations (updated 2026-06-27).

- Add from the **dashboard** (an asset) or by **drag and drop** into the prompt input area.
- Runway auto-labels uploads **Image 1, Image 2...**, **Video 1...**, **Audio 1...**.
- Save: hover the thumbnail, click the **Reference details** icon (top right of the thumbnail), enter a name, Enter. Remove: clear the name and click **Delete**. Share: toggle **Share with Workspace**.
- The article includes a small decision table: quick one-off means upload directly; a brand asset, character or style you will reuse means save, and optionally share.

### 1.2 Naming, tagging and `@`

- Typing `@` in the prompt opens a list of **currently uploaded references plus saved references**; picking one inserts it (same article as above). The example token is written `@[Image 1]`. The Gen-4 article says `@` "autocomplete[s] a Reference name" and its examples read like `@bryan wearing a denim shirt ...` (https://help.runwayml.com/hc/en-us/articles/40042718905875-Creating-with-Gen-4-Image-References).
- Referring by position ("image 1") also works, per Runway Academy as quoted in a search summary of https://academy.runwayml.com/gen4/gen4-references. That page now 308-redirects to the help article above, so this detail is **UNCONFIRMED** in the current help text.
- Name convention in Runway's own examples: short, lowercase, no spaces, and a new name for each evolved look: `bryan`, `elfbryan`, `fullbodyelfbryan`, `forest`, `weightlessrock`, `drivingedit` (same Gen-4 article). The same names appear in `@bryan driving a car. @jess sitting in the passenger seat.` (https://help.runwayml.com/hc/en-us/articles/41748090660499-Creating-Multi-Character-Dialogues-with-Act-Two).
- How a token looks in the prompt box (chip with thumbnail, or coloured text): **UNCONFIRMED**. The docs only show text.
- Agent chat: Runway's own page summary says "Type @ for References or / for Agent Skills" (search summary of https://app.runwayml.com/agent; login-gated, not opened). **UNCONFIRMED** beyond that line. The Agent help article describes `@ Add` or typing `@` to pick a model, resolution or aspect ratio in custom preferences (https://help.runwayml.com/hc/en-us/articles/54338359132819-Setting-custom-generation-preferences-in-Runway-Agent), so `@` is a consistent "insert a thing" gesture across the product.

### 1.3 How many, and caps per model

- Gen-4 Image: 3 active references (Gen-4 References article above).
- Nano Banana (base): 3 reference images; Nano Banana Pro and Nano Banana 2: 14 (https://help.runwayml.com/hc/en-us/articles/50317213804435-Creating-images-with-Nano-Banana).
- Seedance 2.0 on Runway: up to 9 reference images, 3 videos, 3 audio clips (https://help.runwayml.com/hc/en-us/articles/50488490233363-Creating-with-Seedance-2-0).
- Seedance 2.5 on Runway: up to 50 per generation (30 images, 10 videos, 10 audio) (https://help.runwayml.com/hc/en-us/articles/53542207042323-Creating-with-Seedance-2-5).
- Apps such as Product Shot Video Builder and Scene Builder show a small "+ References" slot (up to 3, optional) (https://help.runwayml.com/hc/en-us/articles/45570040112531-Creating-with-Apps, https://help.runwayml.com/hc/en-us/articles/51200261858835-Scene-Builder).
- **Over-limit behaviour**: the Generate button is greyed out and hovering it explains which input fails (Seedance 2.0 troubleshooting, link above). No silent dropping.

### 1.4 Roles: what a face, a place and a style look like in practice

There is no role picker. The user says it in the prompt.

- Character: `@bryan` plus a scene description; tip to describe shoes or trousers to get a full-body shot. Source: Gen-4 References article.
- Place: a second reference named after the place, in the same prompt (`bryan in forest`); or consistent b-roll from one location reference by asking for other angles and objects. Same article.
- Style: "take the style of [img] and ..." and "analyze the art style from [img_1], then render [img_2]" (https://help.runwayml.com/hc/en-us/articles/41170686463635-Advanced-References-Use-Cases; the bracket tokens are the doc's notation).
- Object/prop: generate the object on a black background, save it, then compose: "the woman from [img_1] holding the sword from [img_2]". Same article.
- Seedance mode: "you set the role of your inputs" in the prompt (Seedance 2.0 article). Seedance 2.5 adds roles like "Use @Image 1 for the knight" in prompts, and sketching on a video frame inserts `@Image 1 at ss:SS` (Seedance 2.5 article).
- Academy's older page states References then "primarily supports character and location preservation" (search summary of https://academy.runwayml.com/gen4/gen4-references). Dated; the 2026 help text lists styles, objects and interiors as use cases.

Best-practice hints Runway attaches to a face reference (all from the Gen-4 References article): natural even lighting, moderate quality, neutral expression; and "cover the existing face with a black box" when a reference image already contains a person you do not want. Runway Characters (a different product, real-time conversational avatars) asks for centred, forward-facing, shoulders-up, one person, horizontal image (https://help.runwayml.com/hc/en-us/articles/49557780326163-Runway-Characters).

### 1.5 Output becomes the next reference (the loop)

- Hover a result and choose **Reference for image** to load it as a reference, then save it under a new name (`fullbodyelfbryan`). Two separate "pathways", a character path and a scene path, are iterated and then combined. Source: Gen-4 References article.
- Hover a result's camera icon to send it to video. Same article.
- **Sketch** reference: marker icon on a loaded reference, or "sketch a scene" on an empty canvas; add shapes, drawings and text labels; **Export sketch** loads it as a reference (cannot be edited afterwards). Same article.
- Video flow: "Use frame > Input for video" reuses a last frame (Act-Two multi-character article above).

### 1.6 Browsing and organising saved material

- **Saved references** appear in the References panel and the `@` list. A dedicated "reference library" page: **UNCONFIRMED**; the docs only describe the panel and menu.
- **Assets** (left sidebar) is the file library: structures **Recents** (generated only), **Projects**, **Assets** (folders), **Favorited** (https://help.runwayml.com/hc/en-us/articles/4408611980563-Managing-assets). Generations land in **All Generations**, uploads in **Private**; **New Folder** top right; move by right-click or drag; Cmd/Ctrl multi-select (https://help.runwayml.com/hc/en-us/articles/23998498329107-How-to-organize-assets).
- **Tags**: add on an output or in Private assets, pick a colour, reuse later; filtering by several tags is AND (https://help.runwayml.com/hc/en-us/articles/37508953406355-Filtering-assets-with-Tags). Suggested tag sets: quality (Best / Needs work), status (Needs review / Approved), project name.
- **Sessions** group related generations, can be renamed and shared (https://help.runwayml.com/hc/en-us/articles/33545310653203-Generating-with-Sessions).
- **Asset lineage** (Enterprise): a graph of every step and the reference inputs that produced an asset, with "Reuse prompt" (https://help.runwayml.com/hc/en-us/articles/53718574533395-Viewing-and-downloading-an-asset-s-lineage).

### 1.7 Brand Kits: the closest thing to a reference bank with roles

Sources: https://help.runwayml.com/hc/en-us/articles/47057921993491-Brand-Kits-for-Enterprises, https://help.runwayml.com/hc/en-us/articles/53908585609235-Using-Brand-Kits-with-Agent (both Enterprise, updated 2026-09-11 and 2026-10-13).

1. **Brand** page: "Create your first Kit", name it (a project or campaign). One kit per brand or project.
2. Add **sections** (fully customisable). Example structures from the article: company brand (Logos, Colors, Fonts, Backgrounds), product marketing (Product photos, Logos, Colors, Backgrounds, Characters), storytelling (Characters, Props, Wardrobe, Locations, Colors).
3. Bulk-drag files from your computer into a section.
4. Each section has an optional **description** saying how its assets should be used. It is "automatically incorporated" into the kit's custom system prompt, and Runway says clear descriptions reduce prompting and iteration.
5. **Save & Exit**. Use it from the Brand page (**Use Kit**), inside a session via the **Brand Kit icon** (Apps and Tool mode), or in Agent via the **Brand** tab under the composer, toggling a kit on. It appears under **Applied Kits** and as a **chip in the composer**; several kits can be on at once and toggled at any time.
6. **Share** to the whole workspace and/or specific projects; later edits propagate to everyone.
7. In Agent you can say "Create a Brand Kit ... with a Characters section for Mike and June" or "Add the two portrait generations above to the Characters section"; edits are saved at once. Runway MCP agents can read kits (changelog 2026-09-22: https://runway.com/changelog).
8. FAQ: assets cannot be moved between sections or kits; remove and re-add. A kit applies guidance to the whole Agent session, whereas a plain reference guides "a single generation".

### 1.8 Characters, Act-Two and "Elements" (as of Oct 2026)

- **Custom Elements**: retired, no new ones, old ones inaccessible (help article, updated 2025-07-31). Replacement: References.
- **Act-Two**: takes a **driving performance video** plus a **character image or video**, and transfers movement to the character (https://help.runwayml.com/hc/en-us/articles/42311337895827-Performance-Capture-with-Act-Two). It is an input pair, not a saved character. A saved-character library for Act-Two: **UNCONFIRMED / none found**. Multi-character scenes are built by chaining `@name` references in an image, then cropping per character (Act-Two multi-character article).
- **Runway Characters**: real-time conversational avatars from one image, a voice and instructions (Runway Characters article; changelog 2026-03-09). Not a generation-consistency feature.
- **Character Renderer** app: one input, a 2D sketch; no references (https://help.runwayml.com/hc/en-us/articles/50927278670099-Character-Renderer).
- Runway's own tips article advises a clear descriptive name and an `@` tag per character, folders by project or character, and one variable at a time (https://runway.com/resources/ai-character-references-tips). This is a marketing-style resource; it says it does not specify exact menu locations, so treat it as advice, not as UI documentation.

---

## 2. Melius's reference flow, step by step

All from docs.melius.com; no live app seen (see section 0).

### 2.1 Assets library (team-level bank)

Source: https://docs.melius.com/help-center/marketers/assets.md

- **Assets** page on every plan: upload files or whole folders (drag or **Upload**), folder structure is recreated, images/videos/audio/fonts accepted, Google Drive import, search by name. **Search with AI** (by content) is Professional/Enterprise only.
- **Filter & sort**: file type, **tags** (an asset must carry every selected tag), Project and Canvas pickers, Name or Date added, **Reset filter & sort**.
- Selection: checkboxes, Shift-click range, Cmd/Ctrl+A, Esc to clear; selection bar to Move, Tag, Download, Delete. Folders have a breadcrumb; delete asks "folder only" vs "folder and contents".
- **Favorites** follow the selected project or canvas. In the canvas **Assets panel** you click or drag an asset onto the canvas you have open.
- Mobile: tap for Preview, **Details** for metadata.

### 2.2 A reference = a node, named by its title

- Drag a file onto the canvas: it becomes a file/image node (https://docs.melius.com/uploads/overview.md). Connect it by dragging an edge, **or type `@` in a prompt and pick a node**; Melius then creates the input edge itself (https://docs.melius.com/canvas/edges.md).
- Name use: "use `@logo` (or whatever you've named it)" (assets page above). The agent chat also takes `@` to point at a canvas node (https://docs.melius.com/help-center/marketers/agent-vs-node.md). The MCP can find "a character or product reference by name" by searching node titles (https://docs.melius.com/mcp/tools.md). How you rename a node (double-click? properties panel?): **UNCONFIRMED**.
- **Prompt reference strip**: on an image or video node, the strip shows connections the selected model accepts. Switching model keeps the other connections saved; saved `@mentions` stay in the prompt "with a warning when the model skips their inputs" (edges page above). The strip's exact look: **UNCONFIRMED**.
- Video nodes expose typed handles: **Starting frame**, **Last frame**, **Image**, **Reference image** ("subject, character, or style across the whole clip"), Video, Audio. Frames and reference images are mutually exclusive unless the model takes both; each model caps counts, and wiring more than the cap is rejected (https://docs.melius.com/canvas/video.md).
- Cap per image model: 16 on GPT Image 2, 14 on Nano Banana 2, 10 on Seedream, plus the advice that weaker references should be dropped because "noisy references" pull the output off course (assets page above).

### 2.3 Grouping angles and moodboards

- **Unified group** (select several, Cmd+G or right-click "Unified group"): the group exposes **one output port**, so one edge sends all product angles or all character-sheet angles. Source: assets page and https://docs.melius.com/help-center/marketers/recipes/ugc-video.md.
- **Image Style Analysis** template: put 2-10 mood images in a unified group, connect it to the template (a text node), **run it**, and its output text (palette, lighting, composition, mood, shot type) is appended to every downstream prompt. It does nothing until run; an unrun node gives empty guidance (assets page; https://docs.melius.com/help-center/marketers/recipes/style-reference.md). A style reference is thus turned into **text**, not passed as pixels.
- **Character sheet**: build 4-5 angles from one reference photo or artwork with the agent, unified-group them, and wire that group into every video node's reference input. The docs say that without a sheet "every video generation can change the face" (ugc-video page above).
- Things to leave out: old ads that contradict the new direction, generic stock, low-resolution or compressed JPGs (assets page).

### 2.4 Cast (avatars)

Sources: https://docs.melius.com/mcp/tools.md (Cast section), https://docs.melius.com/uploads/overview.md, `claudedocs/melius-product-inventory.md` section 5.

- Beta presenter-video studio. You pick a **saved or curated avatar** from a library, or generate **four candidates** and save the chosen one. Saved avatars use a headshot cropped from the same identity image.
- Naming an avatar in chat ("make 10 videos using Loopy") reuses it for a whole batch (up to 20 videos).
- **Background** and **Prop** are separate cards: drag an image onto a card or click an empty card to pick one; dropping on a populated card replaces it. Background uploads are **saved for the team**; prop uploads only select the image for this cast. The review step shows the prop image so you can check it before paying.
- Props can come from the team's Assets, with semantic search on Pro and above.
- Studio layout beyond these cards: **UNCONFIRMED** (app blocked).

### 2.5 Other

- Chat attachments: up to 15 images per message (50 MB each); attached images are also added to the canvas as file nodes (uploads page).
- Product references: pack shots, multi-angle unified groups, "use this exact product" prompt, PDP page scraped into a text node (assets page).
- Templates (Product Swapper etc.) expose **typed input ports with an example** each (OpenAPI per the inventory); not directly a reference pattern.

---

## 3. Patterns worth adopting (12)

| # | Pattern | Where from | Why it fits slop/acc |
|---|---|---|---|
| 1 | **`@` opens a menu of the bank**: saved items first, with thumbnail, name and role icon; selecting inserts a chip in the text | Runway reference-media article; Melius edges page | The director chat already speaks in names; this makes the name the handle |
| 2 | **Name to save**: a freshly dropped picture is "unsaved" until it gets a name; naming it files it in the bank (hover icon, type, Enter) | Runway reference-media article | Replaces a separate "add" form; one gesture to make a reference |
| 3 | **Auto numbered labels** (Image 1, 2, 3) for anything unnamed, shown as badges that match the compiled prompt | Runway reference-media article; slop/acc's `castPrompt` already says "Image k" | Lets a user say "image 2" and see which picture that is |
| 4 | **Roles as sections, not dropdowns**: People, Places, Wardrobe, Props, Looks are headings that tiles live under; each can carry a one-line "how to use" note that is compiled into the prompt | Runway Brand Kits (sections + descriptions go into the system prompt) | slop/acc has the five kinds already (`CastKind`); a section heading is cheaper than a per-row select, and a note extends today's fixed sentence per kind |
| 5 | **Per-scene tray with a visible cap**, over-cap chips shown greyed as "not sent", and the action button explaining why it is blocked instead of silently trimming | Runway Seedance 2.0 greyed Generate + hover; Melius "warning when the model skips"; Melius "drop the weaker references" | Prevents "I added 7, why do only 5 count" |
| 6 | **Result feeds back as a reference**: hover action "Use as reference" on a take or frame, then name it | Runway "Reference for image", "Use frame > Input for video" | Natural loop for finding a good look and locking it |
| 7 | **Apply once to the whole reel**: a toggleable chip (Brand Kit style) for look/style references versus per-scene chips for people/places/props | Runway Applied Kits chip in Agent composer; Melius style analysis appended to every prompt | slop/acc's plan already has a reel-level `style` and scene-level `with`; make that split visible |
| 8 | **Multiple pictures, one handle**: a person can hold 1-3 angles but is addressed as one `@name` | Melius Unified group / character sheet; Runway Nano Banana advice to give multiple angles | Improves identity lock without more handles. Trade-off: each angle may still count against the image cap |
| 9 | **Upload-time guidance**: one line while adding ("centred face, even light, no second person"), and a warning when a picture likely fails | Runway Gen-4 References best practices; Runway Characters image rules; Melius "leave off low-res JPGs" | Cheap to show; avoids drift complaints later |
| 10 | **Create or edit references from chat**: "save that portrait as @Mara in People" | Runway Agent builds and edits Brand Kits from the conversation | The director chat can do it; the bank stays the single source |
| 11 | **Search + filter + favourites, tags only when needed**: name search, role filter, star, and AND-style multi-tag filter if the bank grows | Runway Tags; Melius Assets filter and Favorites | Keep a simple search first; folders are overkill under about 30 items |
| 12 | **Drag from bank to scene or composer**, and drop a file onto the composer to add and attach in one move | Melius Assets panel drag/click; Runway drag into prompt area | Fastest way to compose a shot |

Considered and not adopted: Runway's **sketch/annotate reference** (needs a drawing surface; not core for music-video casting); **Asset lineage graph** (Enterprise, heavy); **Share with Workspace** (single-owner product so far); Melius's node-and-edge wiring (wrong metaphor for a linear reel).

---

## 4. Proposed design for slop/acc's reference bank

### 4.1 What exists today (from the brief and code)

A "References" card: a list of pictures, each with a name, a role select (person / location / wardrobe / prop / style), a lead star and a remove control. Add paths: from my pictures and Are.na import. The director chat uses them, and the brief says up to 9 per scene.

Code check (read only): `server/prompt.ts` has `MAX_SCENE_REFERENCES = 5` with the comment that "the first five are free on the reference model", and `server/slop.ts` rejects a plan with more than 5 per scene (the scene picture counts as one). So **the 9 in the brief does not match the code I read**; either 9 is a UI total or another path. I design for "N per scene, N known from the server" and show the free-versus-paid line if it exists. The role names in code are `character | place | wardrobe | prop | style` (user-facing words: person, location, wardrobe, prop, style). What the "lead star" does is not stated; `singer` defaults to the first name in `with`, so I treat lead as "default performer" (**inferred**).

### 4.2 New layout

Name it **Cast & references** (one place; "References" alone hides that most items are people).

```
Cast & references                         [search ____]   [role: all v]
┌─────────────────────────────────────────────────────────────────┐
│ [ + drop, paste, pick, import ]                                 │  one add tile
├─────────────────────────────────────────────────────────────────┤
│ PEOPLE   (note: "keep the silver jacket exact"  edit)           │
│  ┌──────┐ ┌──────┐ ┌──────┐                                     │
│  │ img  │ │ img  │ │ img  │   @mara*   @jules   @kid            │  name under tile
│  └──────┘ └──────┘ └──────┘   (* = lead)                        │
│ PLACES     tile  tile                                            │
│ WARDROBE   tile                                                  │
│ PROPS      tile                                                  │
│ LOOKS      tile   [apply to whole reel: on]                      │
├─────────────────────────────────────────────────────────────────┤
│ UNNAMED (2)   Image 1  Image 2   <- name them to save            │
└─────────────────────────────────────────────────────────────────┘
```

- **Sections replace the role select.** A tile sits under its role heading; dragging it to another heading changes the role. Each heading has an optional one-line note that is added to that role's line in the compiled prompt (pattern 4).
- **Tile**: thumbnail, `@name` under it (click to rename), lead star only on person tiles (small badge, not a column), a "..." menu holding Role, Notes, Replace picture, Remove. No always-visible role select or remove button.
- **Add tile** (one control): drop files, paste, "From my pictures", "Import from Are.na". After adding, the new tile lands in **Unnamed** with its name field focused; typing a name and pressing Enter moves it to a section, with a role guessed from the picture and shown as a suggestion to accept (the guess is my idea; neither product does it, **UNCONFIRMED** as a technique).
- **Looks** (style) show an "apply to whole reel" switch, since the plan has a reel-level `style` field.
- Upload hint line under the add tile (pattern 9), shown only for person tiles.

### 4.3 Two to three core interactions

1. **Name it, and it is yours.** Drop, type a name, Enter. That is the only required step. The picture then appears in the bank, in the `@` menu and in the director chat's vocabulary. (Runway save-by-naming; section = role.)
2. **Type `@` in the composer.** A small menu lists the bank grouped by role with thumbnails; arrow keys and Enter insert a chip (thumbnail + name). The chip is also added to the scene's tray (below). Typing a bare name the bank knows ("Mara") is underlined as an unresolved mention with a one-click "attach @mara".
3. **Per-scene tray with a cap meter.** Above the composer for the selected scene: chips numbered 1..N matching "Image k" in the compiled prompt, a meter `4 / 5`, and over-cap chips greyed with "not sent, over the limit". Drag from the bank to the tray, or drop a file on the composer to add and attach. Reordering the tray changes the numbering and which chips fall off the end (pattern 5).

Supporting move: on any finished take or frame, "Use as reference" opens the add flow with the image prefilled and the name field focused (pattern 6).

### 4.4 What to remove or demote

- The **per-row role select**: becomes the section heading plus a "..." option.
- The **per-row remove button**: moves into "..." (confirm only if the reference is used by a scene).
- A **separate "add from my pictures" button and a separate Are.na button**: fold into the single add tile's menu.
- **Always-visible lead star on every row**: show only on person tiles, as a badge.
- Any **free-text duplicate of the name** in other panels: the `@name` is the one handle.
- Do not build folders, workspace sharing or a sketch tool now (section 3, "not adopted").

### 4.5 How references show up in the chat composer

- **`@` menu + chips** in the text (primary). Chip = small thumbnail + `@name`; colour or icon follows role.
- **Tray under the text** for the scene's current set, with the number badge and cap meter (shows what is really sent). Looks that apply to the whole reel appear as a separate "Reel look" chip with an on/off toggle, like Runway's Applied Kits chip.
- **Director chat replies** that mention a reference render it as the same chip, so a user can click to open the tile. A reply proposing "add @alley" shows an Add button that attaches it, rather than silently changing the scene.
- Keyboard: `@` to insert, Backspace on a chip removes it from the tray (not from the bank), Esc closes the menu.
- Failure states: no `@` match shows "No reference called ..., add one" which opens the add flow; over-cap shows the greyed chip with the reason; a reference deleted from the bank while used by a scene leaves a "missing" chip instead of vanishing.

### 4.6 Open questions for the owner

1. Is the per-scene limit 5 (as in code) or 9 (as in the brief)? The tray meter needs the real number and whether items past 5 cost extra.
2. What should the lead star do beyond "default performer"?
3. Should unnamed uploads be kept (Runway discards them at session end) or purged after some days? Recommendation: keep for the session, then drop, to avoid a junk drawer.
4. Is multi-angle per person worth the cap cost (pattern 8)?

---

## 5. Ten-line summary

1. Runway's current model is simple: drop an image, name it to save, type `@` to use it; uploads are temporary until named, and unnamed ones are auto-labelled Image 1, 2, 3.
2. Runway has no role field on a reference; the role is stated in the prompt text. Its structured role is the Brand Kit section (Characters, Props, Wardrobe, Locations, Colors), whose description is added to the system prompt.
3. Runway's caps are model-specific (3 for Gen-4 Image, 14 for Nano Banana Pro/2, 9 images for Seedance 2.0 on Runway) and enforced by greying the Generate button with a reason.
4. Custom Elements were retired in 2025 and replaced by References; I found no "Elements" feature as of Oct 2026.
5. Melius treats a reference as a canvas node named by its title, connected by an edge or by `@name`, with a per-model cap (16/14/10) and a warning when a model skips an input.
6. Melius groups several pictures as one reference (Unified group) and turns a moodboard into text with the Image Style Analysis template; its team Assets library has folders, tags, favourites and AI search (Pro+).
7. Melius Cast keeps a saved avatar library and separate Background and Prop cards; background uploads are saved for the team, prop uploads are single-use.
8. Best 12 patterns to take: `@` menu with chips, name-to-save, numbered labels, roles as sections with notes, per-scene tray with cap meter, result-as-reference, reel-wide look chip, multi-angle per handle, upload hints, chat-created references, light search/filter, drag from bank.
9. Proposal: one "Cast & references" bank with role sections, one add tile, `@` in the composer, and a numbered per-scene tray; remove per-row role select, remove button and the extra add buttons.
10. Check before building: the code caps a scene at 5 references, not 9; and no live Runway or Melius screens were seen (Runway HTML is behind a Cloudflare challenge, Melius app is behind a Vercel checkpoint).

## 6. Learnings

- `help.runwayml.com` HTML is challenge-gated, but its Zendesk help-center JSON API served article text without a challenge. Decide up front whether that counts as acceptable; I used it and disclosed it. `search.json` on that API returns RecordNotFound; list sections and articles instead.
- `runwayml.com` now redirects to `runway.com`; the old Academy URL `academy.runwayml.com/gen4/gen4-references` 308-redirects to the help article. Search tools may quote the stale Academy text.
- WebFetch's summariser can return "page doesn't say" for pages whose content is in the JSON/app; pull the raw text before concluding a feature is absent.
- Runway's changelog has no entry titled Elements or saved references; "Brand Kits" and "Agent" entries are where the 2026 reference work is.
- slop/acc cap mismatch: the repo says 5 references per scene (`server/prompt.ts`, `server/slop.ts`), the brief says 9. Confirm before designing the tray meter.
