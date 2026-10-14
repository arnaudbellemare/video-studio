// The method an agent follows to turn a codebase into a video (tool: get_playbook).
export const PLAYBOOK = `# Making a presentation video of a codebase

You are the director. The studio does voice, timing, music, sound, rendering. You supply understanding, real footage and words.

## 1. Understand the product (read, don't guess)
Read the README, package manifest (package.json / pyproject / Cargo.toml), the app's routes or pages, the main UI components, any landing-page copy and the CHANGELOG. Write down:
- name, and a one-line pitch in the user's terms (what it does for whom)
- the core workflow: what goes in, the 3-5 steps, what comes out
- 3-5 user-visible features (not implementation details)
- brand: logo files (svg/png in the repo), the accent colour (CSS variables, Tailwind theme)
- proof: only facts the repo states (integrations, platforms, open source, tests). Never invent customers, metrics, prices or testimonials.
Show the user this brief and ask what to emphasise before rendering.

## 2. Get real footage
- If the app runs locally, start its dev server (the manifest's dev script; ask the user first if it needs secrets or a database) and call capture_app with steps for each key flow: take a screenshot at each state worth showing (1440x900 fits laptops and monitors) and keep record=true for a screen recording of the flow. Each action is held for pace ms (default 700) so the recording is watchable; add wait steps where the app animates or loads.
- For flows a script cannot drive (sign-in, real data, the user's own narration), call open_recorder: Takeframe opens in their browser to record and trim by hand. When they have exported it, call import_recording (the newest export in Downloads); a share link or any file path goes to import_media.
- import_media the logo and any existing screenshots. Every file becomes media:<id>, usable in any logo/shot/screenshot/clip field.

## 3. Pick a video type (list_templates, get_template)
- a workflow product (input -> steps -> outcome): canvas-launch (one continuous camera; x-cut 4:5 for X, ig-cut 9:16 for Reels)
- several distinct features: feature-tour (feature-tour-story for 9:16)
- an announcement with chapters: keynote-launch
- a short music-led teaser: rhythm-cut (rhythm-cut-story)
- developer tools / APIs: struck-objects (one line-art object per capability, code captions)
Start from the template's example and moreExamples (fictional products show how every field is repurposed). Replace every field: brand {name, logo: media:..., accent}, copy, and a shot on each card or screen that shows product UI.

## 4. Fit the words
Keep each sentence within the schema's limits; every cue word must appear in its sentence. Use the product's own vocabulary. Short, concrete, present tense.

## 5. Check, then render
preview_frame at the moments with the most text or a shot; fix overflow or crops (a shot's fit can be contain). Then render_video, poll get_render, and give the user the files (on a local install get_render also returns paths on this machine). Trial renders carry a watermark; get_account shows what is left, upgrade gives a checkout link for the user to open.`;
