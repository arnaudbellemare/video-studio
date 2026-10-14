# SLOPCANNON web-app bundle notes (client-side reverse read)

Date: 2026-10-14. Source: public static JS from https://slop.cc/assets/ (GET only, no auth, no API calls).
All bundle content treated as untrusted data. Short quoted fragments are illustrative only.

Evidence convention: `S:NNNN` = line in the prettier-formatted studio bundle
`/private/tmp/claude-501/slopcc-recon/bundle2/pp/SlopCannonStudio-OTi45HKn.js` (prettier 3.3.3, babel parser).
`CS:NNN` = `.../pp/chat-studio-qaX3BnRe.js` (source-video "remix" prompt + reference-image prep).
`VT:` = `video-remix-timing-wyWKaPEd.js`, `VM:` = `video-remix-media-BnrczA6i.js`, `AT:` = `assembly-timeline-DuBIW-1W.js`.

Chunks fetched in addition to the ones already on disk (all 200 OK): ChatStudioWorkspace, caption-render, src (mediabunny),
video-remix-media, video-remix-timing, presentation, resumable-export, source-video-access-client, links.
404 (stale names, not needed): assemble-video-CLarhIXu.js (alias of caption-render's draw functions), CharacterEditor, CharacterActions.
Not fetched (irrelevant to the questions): Admin, Login, OAuthConsent, SupportDesk, SiteChrome, router, error, task/characters css modules.

KEY CAVEAT: the browser builds the prompt, the audio slice and the reference images, then POSTs one JSON body to a
same-origin proxy route. How the proxy turns that into OpenRouter / fal / MiniMax fields, and the director + image-edit prompts,
is server-side and NOT in these bundles (see section 7).

---------------------------------------------------------------------------------------------------

## 1. Prompt compiler (client side, `cs()` S:7680 -> `ss()` S:7615)

Entry: `By()` S:24106 (per scene) -> `ic()/rc()` cast binding S:8606/8457 -> `rt.compileScene` -> `qf()` S:12510 -> `ls()/cs()`.
Three modes (mode objects S:12147 vf, S:12535 Xf, S:12552 Zf): `music-video` (master song), `native-story` (model makes dialogue audio),
`source-video` (remix). Below is the music-video path unless stated.

### 1a. Section order (labelled blocks, joined by blank lines, empty ones dropped)
music-video (`ss`, S:7640-7678):
1. `project_scope` - "scene N of M, master-song range 00:12.000-00:21.500", Scene Sound mode, "no facts from other projects".
2. `frame_policy` - output ratio locked (e.g. 16:9); outranks any orientation words in treatment/script (`ts()` S:7495).
3. `subject_definitions` - the cast binding text (1c) or a "no recurring subject" fallback.
4. `summary` - fixed: segment is synchronized to `<Audio 1>`; treatment = world/continuity only, scene = local action.
5. `retention_analysis` - "COPY each mapped identity... no face drift, duplicate subjects or extra limbs" (or "create only requested figures").
6. `detailed_description` - "Current project treatment:" + treatment, then "Exact scene script:" + scene text, then a fixed paragraph:
   scene script is authoritative; preserve control syntax `[Shot N]`, `<scenetrans>`, local timestamps, `(S1)/(S2)/(S3)`,
   `<d>[English]...</d>`, `<cutoff>`; "timestamps are local to `<Audio 1>`".
7. `temporal_pacing_policy` - only when temporal mode is `continuous`: one uninterrupted take, no cuts/inserts/time-lapse; edit happens on the timeline.
8. `visible_text_policy` - never render captions/lyrics/signs/UI/logos; app adds captions later.
9. `scene_audio_policy` - per-scene override block (`os()` S:7563): lip-sync required / mouth off / ignore-lyrics / offscreen narration /
   user-corrected transcript / "timed words from audio analysis" / "analysis may be incomplete" warning (see 1e).
10. `observed_vocal_cues` - auto-generated `<d>` cue list (1d), only in a narrow case.
11. `overall_soundscape` - diegetic-sound rule + the mouth rule (1e).
12. `non_diegetic_music` - `<Audio 1>` is the sole music/timing reference; follow beats/vocal entrances/lyric timing, never rewrite music;
    variants for ignore-lyrics ("follow beat and energy only") and instrumental window ("follow instrumental timing, mouths resting").
native-story (`ss` S:7621-7639): project_scope, frame_policy, subject_definitions, summary ("sitcom scene, intelligible dialogue, precise speaker
ownership"), retention_analysis, detailed_description (series treatment + exact script + "speak quoted dialogue verbatim, once, in order"),
visible_text_policy, overall_soundscape (native dialogue + foley required; no lyrics/score unless script asks).
Then the whole prompt is passed through `ns()` S:7503 which re-asserts the frame_policy as the first block (replacing any existing one) and
throws if > 7000 chars. Optional trailing markers appended at submit: `VISUAL_ONLY_NO_AUDIO_REFERENCE` / `VISUAL_ONLY_NO_IMAGE_REFERENCES`
(S:29100-29112; inferred to be flags for the proxy - the first is stripped from the text before `ns()`).

### 1b. Length limits and budget algorithm (S:7421-7470, 7680-7770)
- Hard route limit `G = 7000` chars for the whole prompt ("route limit" in error text). Treatment budget cap 3500 (`Go`), floor 600 (`Ko`).
- Procedure: (1) compile once with empty treatment and no auto cues to measure fixed overhead; (2) treatment is INCLUDED only for native-story or
  `scripted` temporal mode (openrouter/test provider); fast/fal lanes are `continuous` and drop the treatment entirely (`of()` S:12266);
  (3) treatment compacted by `$o()`: ~70% head + <=800 chars tail around a marker line "[...treatment compacted for the H3 prompt budget...]";
  (4) recompile with auto `<d>` cues; if that overflows 7000 it silently falls back to the version without cues; (5) if still over, throws
  `DirectorPromptBudgetError` with a per-component breakdown (scene / reference bindings / audio guidance / instructions / treatment) and refuses to
  submit - it never truncates the scene script, lyrics or references. The director is told the same rule ("never truncate or paraphrase sung words", S:12090).
- Other schema limits (S:3591-3601, 3758): sceneText <= 2800, project treatment <= 12000 (director call slices to 12000 minus window preamble),
  user transcript override <= 16000, per-scene analysis transcript slice <= 1200 chars in prompt, reference context <= 1000, <=9 refs/scene.
- Continuous modes reduce the scene text first: `es()` S:7469 keeps only the first action before any `[Shot N]` header or "CUT TO / SMASH CUT / INSERT / MONTAGE / <scenetrans>".

### 1c. Cast -> "Image N" (really `<Picture N>` / `<Subject N>`) (`rc` S:8457, `ic` S:8606, `Js` S:8407)
- There is no literal "Image N" in the generation prompt. Labels are `<Picture N>` (the attached reference image) and `<Subject N>` (the person).
  Text "Image 1 / Image 2" appears only in an unused image-edit prompt literal (section 2).
- Scene text refers to cast as `[NAME]` (exact, case-insensitive) or, for unambiguous unique names, as bare words. Bracket tokens that look like
  `[Shot 2]`, `[0:03]` etc. are recognised as non-cast by `$s()` S:8437 and left alone; `[English]` is explicitly preserved (language tag).
- Binding: the set of mentioned cast IDs (plus optional `includeCharacterIds`) is filtered against the project cast list, de-duplicated, and numbered
  1..N in CAST-LIST order (not mention order). Mentions are rewritten in place to `<Subject N>`. Diagnostics for unknown/ambiguous/duplicate names,
  and `too-many-image-references` > 9 (S:8595: "MiniMax H3 accepts at most 9").
- Definition string per subject: "<Subject N> is NAME, the character shown in <Picture N> (reference image N); preserve that exact identity
  whenever <Subject N> appears." Non-person kinds (`style`, location, wardrobe, prop, vehicle) are split out: style refs become "<Picture N> is a
  style reference only: match palette/lighting/texture, never its people" (S:8407); `fc()` S:8532 adds "use every selected reference".
- The same N is the index in the `imageDataUrls` array sent to the provider (order preserved). Treatment text also gets names replaced by
  `<Subject N>` (`Zo()` S:7440). Continuity/anchor frames (section 2) are appended as extra `<Picture N+k>` lines after the prompt.

### 1d. Lyric/dialogue timing -> `<d>` cues (`Lo` S:7350, `Ro` S:7373, `Qo` S:7455)
- Timing source: managed word-timing analysis (transcription model ids `whisper-1` or `mai-transcribe-2`, S:11427) returns words with
  `startSeconds/endSeconds`, `timingSource` in {provider-words, provider-adjusted, segment-estimate}, `language`, `uncertainSpans` (S:11705-11810).
- `Lo()` keeps only `provider-words` entries overlapping the scene, converts to scene-LOCAL seconds (subtract scene start, clamp to [0, duration]),
  flags `continuesFromPrevious` (word began before scene) and `continuesAfterScene`; rejects words containing `<`, `>` or newlines.
- `Ro()` emits the `observed_vocal_cues` block ONLY IF: scene script has exactly one explicitly assigned on-screen performer
  (`Io()` S:7298 parses `<Subject N> ... sings/speaks/raps/lip-syncs`), no voice-over/mixed narration, and the script does not already contain
  `<d>`/`(S1)`. Shape: header "(S1) = <Subject N>, the scene's explicitly assigned on-screen performer ... follow <Audio 1>", then one line per word:
  `+1.240-+1.680s (S1) <d>word</d>`, with ` (carry-in syllable, already in progress; not a new onset)` and ` <cutoff> (continues beyond this scene)`
  where relevant, ending "Keep boundary syllables continuous with <Audio 1>; do not repeat them or stretch these timings".
  Per-WORD cues, no language tag in this auto path.
- Hand-authored plans (director/agent) instead carry phrase-level `At 00:03.420, LEAD (S1) sings, <d>[English]line</d>` inside the beat; the compiler
  just preserves them. Corroborated by the public skill refs (`skill/references/timed-plan.md:47-50`, `skill/scripts/validate-timed-plan.mjs:14`):
  language tag is mandatory in `<d>[Language]...</d>`, speaker id `(Sn)` precedes it, off-screen voice gets NO `<d>` (it would move a visible mouth).
- Timestamps in prose use `mm:ss.mmm` (`Qo`). Scene range label uses the same format.

### 1e. Mouth rules for non-singers / instrumentals (`as` S:7533, `os` S:7563, S:7672-7678)
Decision function `as()` computes: `mouthMovementDisabled = user "mouth off" OR voice-over detected OR analysis-confirmed silence
(zero words in window, ready analysis, no force/override/performer) OR ignore-lyrics`; `lipSyncRequired = not disabled AND (forced OR
(performer assigned AND (transcript or override or incomplete analysis)))`. Conflicts throw `SceneVocalPolicyConflict` (S:7515-7532).
Prompt effects: (a) disabled -> "no visible person or creature may sing, speak, lip-sync... keep every visible mouth naturally closed or resting;
body and camera may still follow the music"; (b) required -> "assigned performer must visibly perform <Audio 1>... phoneme-level articulation...
other mouths rest unless explicitly assigned a line... never assign the voice from reference-image order"; (c) default soundscape line always says
"no unassigned narration, dialogue, lyrics... lip-sync belongs only to the performer and shots explicitly assigned".
Audio-level backstop (not text): for confirmed-instrumental windows the WAV sent as `<Audio 1>` is low-passed at 200 Hz (2x biquad Butterworth-style,
peak re-normalised <=0.98; `Bd`/`Vd`/`Kd` S:11828-11885, used via `removeVocalBand` S:29552).

### 1f. Style / creative bible
"Treatment" (<=12000 chars) is the creative bible. It is injected in `detailed_description` (scripted lane only, compacted to <=3500), and
persistent style is also expected to live in the per-scene text (director is instructed to preserve it). Style reference images ride as
`<Picture N>` "style reference only". Scene Sound mode adds `Wo()` S:7409 paragraphs (off / subtle / cinematic) telling the model `<Audio 1>` is a
silent timing reference, generate no music; the app remixes the untouched master song under scene sound at gain 0.12 (subtle) / 0.28 (cinematic) (`Ho` S:7403).

### 1g. Language tags
Only visible via `<d>[English]...</d>` spans and `$s()`/`ec()` bracket handling (S:8437-8450). Language comes from the song analysis (`language` field,
S:11530, 19432, UI badge S:36392) and is sent to the backend with the director request context; the client does not inject tags itself.

---------------------------------------------------------------------------------------------------

## 2. Identity plate and scene-anchor steps (source-video / remix mode ONLY)

Nothing equivalent exists for music-video or native-story (`identityPlateApplies: () => false`, S:12549, 12564).

Identity plate (`Op` S:13044, `Q` S:13030, state S:13010-13120):
- Trigger: user presses MAKE PLATE / REGENERATE on a person reference card (UI `tp` S:12570). Render is blocked with `IdentityPlateRequiredError`
  (S:12116, `prepareReferences` S:12201) until each person reference has plate status `approved` or `original` ("use original photo"). Style/location/
  prop kinds are exempt (`ue()` in chat-studio, S:12199).
- Request: `POST /api/producer/generate-reference`, multipart: `projectId`, `purpose=identity-plate`, `filename`, one `reference` file (the user photo).
  Header `Idempotency-Key = identity-plate-v1:<sha256(projectId\nsourceFingerprint)>[:attempt]`; rights-attestation header attached.
  Response `{assetId, replayed}`. Pending/uncertain codes (`REFERENCE_GENERATION_PENDING|UNCERTAIN|SAVE_UNCERTAIN`) retried at 2s, 5s, 10s.
  Regenerate loops attempt 1..99 until a non-replayed asset appears.
- Output use: UI says ~20 s, included in render price. On render the plate asset (not the photo) is fetched, resized (1024 JPEG) and sent in
  `imageDataUrls`; its asset id goes into `requestOptions.identityPlateAssetIds` and the cache key (`:plate:<assetId>`). Purpose of the plate (UI copy):
  keep the photo's room/background out of the scene.
- Model/endpoint behind it: server-side, unknown. An unreferenced string literal in the bundle (S:12094) describes the prompt intent: single
  head-and-shoulders portrait on seamless mid-grey, same face/hair/clothing, no text, no multiple views. Treat as an image-edit/generation call.

Scene anchor (`vp` S:12836, `jb` S:25782, `Fb` S:25860, `Cb` S:25630):
- Trigger: source-video project, supported ratio, scene's `videoEditMode` not restyle/edit, the SHOT (run of consecutive scenes with no detected cut,
  `Tb` S:25684) spans >1 scene, exactly one cast member bound, that member's plate approved. User generates a "matching still" per shot in the fire dialog.
- Input: a frame from the source video taken at the middle of the shot's first scene (+-0.2 s window) as `frame.jpg`, plus the approved plate as `plate.jpg`;
  combined size must be < 900 KB (request limit 1 MB). Multipart to the SAME `/api/producer/generate-reference` with `purpose=scene-anchor`, `ratio`,
  `filename=SCENE.jpg`; idempotency `scene-anchor-v2:<sha256(project,frameSha,plateSha)>[:attempt]`.
- Prompt intent (unreferenced literal S:12813-12819): "Image 1 is one frame of a video. Image 2 is an identity portrait. Recreate Image 1 exactly with the
  person replaced by the person in Image 2; keep room, lighting, clothing, pose; take only face/hair/skin/glasses/build." = reference-conditioned image edit.
- Use: approved anchor is appended as an extra reference picture with role `anchor` ("this shot's appearance anchor... clothing, pose and framing follow
  Video 1", `Ie` CS:~830) for every scene of that shot after the first; render throws `SceneAnchorRequiredError` if neither approved nor explicitly skipped.
- Plus continuity frames (`Cb`/`Ne` CS:~800): for neighbours inside the same shot (no cut within 1 frame, not both <=72 frames), the last/first 0.15 s of the
  neighbour's already-rendered take is extracted as a still and attached as `before`/`after` pictures. Total refs capped by provider max minus plates.
- Assembly counterpart (inferred from `Pe/Fe` + `assembleRemix`): alternating 1.15x punch-in (focus at 35% height) on consecutive same-shot scenes to hide seams (`Pe/Fe` CS, `assembleRemix` VM:`k`).

---------------------------------------------------------------------------------------------------

## 3. Provider adapters (`Mf` S:12290-12355, `Sx` S:28825-29330, `hx` S:27835)

All four lanes use ONE client request shape; differences are route, resolution, audio handling, limits.

Common POST body (JSON, `ie` S:29166): `{ prompt, duration, resolution, aspectRatio, imageDataUrls:[...], [referenceMode:true], [audioDataUrl], [videoDataUrl, sourceVideoContext], generateAudio }`.
- `duration` = integer seconds `clamp(ceil(sceneEnd-sceneStart), 5, 15)` (`Kf` S:12503); scene boundaries are NOT retimed; shorter scenes get a silent-padded audio slice.
- `imageDataUrls` = reference images re-rendered by the browser: 1024x1024 JPEG, grey (#808080) canvas with blurred scaled backdrop and the image
  contain-fitted, crop of dark scan borders, <=8 MB ("SAFE V2", CS:`re/V/H`, `K`). Fal start-plate mode instead cover/letterbox-fits to the project ratio canvas
  (e.g. 1024x576, CS:`q`, `w`).
- `audioDataUrl` = 16-bit PCM WAV of the song slice `[sceneStart, sceneStart+sourceSeconds]` zero-padded to `duration` (`I_` S:18486), original sample rate, <=2 ch;
  optional: words matching a profanity regex list are zeroed +-0.08 s (moderation retry, `_s` S:7873), 200 Hz low-pass for instrumental windows.
- Headers: `X-Slopcannon-Intent-Id`, `X-Slopcannon-Generation-Purpose` (first-pass|reroll|probe), `X-Slopcannon-Project-Id`, `-Hosted-Project-Id`, `-Scene-Id`,
  `-Scene-Position`, `-Timeline-Seconds`, `-Reference-Versions` (JSON of fingerprints), rights attestation `rights-2026-08-12-v1`, `Idempotency-Key` (fast/fal/test and
  managed openrouter). Submit timeout 90 s. HTTP 429 + `generation_capacity_busy` + header `x-slopcannon-submission-state: not-submitted` => retry with Retry-After clamped
  5-30 s + up to 4 s jitter, for up to 10 min. 408/5xx or 409 `generation_intent_in_progress` => "uncertain" state, never auto-resubmit (`Vf` S:12430).
- Poll: `GET {apiBase}/{id}`; terminal `failed|canceled|cancelled|expired`; 4 consecutive poll errors then "resume accepted job"; download `GET {apiBase}/{id}/content?index=0`,
  5 tries, 3 s*n backoff, 120 s timeout. Client also persists a job ledger (localStorage/sessionStorage + IndexedDB) so refresh resumes polling.

| lane | route | label | resolution | refs | audio in | poll |
|---|---|---|---|---|---|---|
| openrouter | `/api/openrouter/videos` | QUALITY | `2K` fixed (S:12295); model id `minimax/hailuo-3` (S:17841); $0.13/s + $0.04 per ref beyond 5 free | max 9 | `audioDataUrl` unless visual-only retry; `generateAudio` = Scene Sound != off; BYO key sent as `Authorization: Bearer` or managed via `/api/v1/render-requests` quote flow | 5 s first, then 15 s, <=120 polls (~30 min) |
| h3-fast | `/api/h3-fast/videos` | FAST | user-selected from capabilities (default 768P; list from `/api/h3-fast/capabilities`) | max 9 | `audioDataUrl` ALWAYS (refuses submit until "audio conditioning ready"); `generateAudio` false | 5 s first, 5 s, <=240 polls; own GPU lane, `POST /api/h3-fast/wake`, capabilities polled every 3 s while selected |
| fal-h3-max | `/api/fal-h3-max/videos` | STORY MODE / QUICK | 480P or 768P only (default 768P; $0.04/s) | 1 in default "start plate" mode; 9 with `referenceMode:true` (owner test flag) | music-video: audio slice only in reference mode; native-story: no song, `generateAudio:true` always | 2 s / 2 s, <=240 polls |
| test-provider | `/api/test-provider/videos` | TEST | 768P | 9 | like openrouter | 30 s + jitter, rate-limit aware (local only) |
| `/api/video-remix` | same JSON, source-video mode | QUALITY only | provider resolution | refs as above + `<Picture N>` plates/anchors (cap 9 minus plates) | `videoDataUrl` = prepared MP4 section; `generateAudio:true` forced; NO `audioDataUrl` | same as openrouter; header route override `te.route` S:12218 |

`/api/video-remix` specifics (VM:`D`, VT:`n`, S:12197-12216): the source clip section is re-encoded in-browser to H.264 MP4 at 24 fps, longest edge 1280 px,
3.5 Mbps, keyframe/1 s, original AAC/MP3 audio packets copied (so AAC/MP3 only), file <= 8 MB, 48-360 input frames, `outputSeconds = max(5, ceil(frames/24))`
(5-15). Input window is padded around the kept range symmetrically (or widened to the whole detected shot when `inputWindows==='shot'`). `sourceVideoContext`
is `{fingerprint, chunk{index,sourceStartFrame,sourceEndFrame,keepStartFrame,keepEndFrame,inputFrames,outputSeconds}, preparedKey}`. Prompt starts with
"Video 1" wording (CS:`he`): restyle / identity-swap / combined / edit modes each have fixed text ("keep Video 1's framing exactly, frame by frame", "take only
identity from the photo; clothing and pose come from Video 1"). Source limits: 2 s - 5 min, <= 500 MB, ratio snapped to the nearest of 21:9..9:16.
Remix timing is verified after generation by cross-correlating output audio against the source audio (VT:`l`,`u`) and building an eased time map.

---------------------------------------------------------------------------------------------------

## 4. Cut planning in the client (`af` S:12002, helpers S:11913-11998, caller `gy` S:22749)

Presets (S:11913): `patient` target 13 s (min 9, max 15), `music` target 9 (5-14.5), `hyper` target 5 (5-6.5). Music-video mode adds `musicVideoPacing`:
hard cap 11 s/scene, 5 s floor, and target is `min(preset, 7)` when words overlap the next window (vocal), else `min(preset, 10 patient / 8 otherwise)`.
Whole range 5..7200 s; scene count limit 120 (music video) / 512; user-supplied bounds must lie in 5-15 s.
Algorithm per boundary: candidate cut times = every waveform bucket inside `[start+min, start+max]` plus the midpoint of every inter-word gap in that
window plus the target time itself. Score = `onsetChange(waveform[i] - waveform[i-2])` - `distanceFromTarget / (1 if music-video else 3)` + `wordScore`.
`wordScore`: -4 if the time is strictly inside a word (25 ms guard), `1 + min(2, gapSeconds)*0.4 (+0.5 if prior word ends a sentence in music-video)` if in a gap,
0.15 otherwise. Highest score wins, boundaries emitted sequentially; a trailing remainder < 5 s is merged into the previous scene or the previous boundary is pulled back.
So: snaps to word gaps (preferring long gaps and sentence ends) and to waveform accents; never cuts through a recognised word.
Server twin: public `POST /v1/projects/{id}/cuts {pace, sceneMinMs, sceneMaxMs, expectedRevision}` "scored against stored word timings" (openapi).
Source-video cuts (`ge`/`VT:s` S:22756): shot boundaries detected from 64x36 frame diffs at 8 fps (whole/centre thresholds 20 / 48, 3x neighbourhood median, 0.25 s refractory,
VM:`v`); long shots split into <=14.5 s chunks (`hyper` = ~2 s `keepSeconds`), sub-0.5 s fragments merged when >100 chunks. Credits for remix: 8 per output second.

---------------------------------------------------------------------------------------------------

## 5. Director / Producer (LLM) - client side

- Director call (S:25107-25140): `POST /api/producer/director` (managed) or `/api/openrouter/director` (BYO key, Bearer). Body:
  `{ aspectRatio, format, maximumSceneReferences, temporalMode, [sourceVideo:true], treatment (<=12000, with window preamble for long-form 48-scene batches),
  castNames[], castContext[{name, referenceContext}], scenes:[{id,start,end,transcript(words in window joined)}] }`.
  Response: `{beats:[{id, cast:[names], beat, videoEditMode?}], usage?.cost}`; client validates same length/ids/non-empty strings, then runs `By()` (cast binding + compile)
  and `ol()` readiness; on any failure the old plan is preserved. Batches: >120 scenes or native-story => chunks of 48 with "previous shot ended as ..." carry-over (`jt` S:155).
- The ONLY director prompt text in the client is the pacing/story rule strings passed through `directorPlan` (S:12065-12092): music video "blocks run 5-11 s", scripted lane
  "normally write two shots with [Shot N] in blocks > 8 s", continuous lane "no internal cuts", lip-sync "favor short blocks around word gaps; keep singer's mouth visible; do not
  copy lyrics into sceneText (the compiler supplies the transcript)"; source-video rules (forbid inventing actions, restyle/identity-swap/edit classification, 1-2 sentences/scene).
  These strings are not shown to be sent; how the server uses them is unknown.
- Model ids: no director/producer LLM id in any bundle. Only ids found: video `minimax/hailuo-3` (S:17841; `GET /v1/models` also shows `slopcannon/quality-2k`,
  caps.json says "MiniMax Hailuo 3 via a configured provider adapter"), transcription `whisper-1` / `mai-transcribe-2` (S:11427).
- Producer chat `POST /api/producer/chat` (S:14858): `{turnId, locale, messages, project snapshot, captions, memory, sourceVideoObservation}`; returns `{reply, proposals[], memory}`.
  Proposal types (schema S:3813-3889): update_treatment, revise_scene, revise_scenes, assign_scene_references, generate_reference_image, remove_reference,
  set_captions, project_recovery_action, fire_generation. Reference auto-description `POST /api/producer/reference-image` returns {kind, visualDescription, tags, subjectDetails, continuityNotes}.

---------------------------------------------------------------------------------------------------

## 6. Other notable design points for a similar product

- **Moderation ladder** (S:29620-29760, `ms` S:7838, regex table `ps` S:7781): on provider moderation rejection the client (a) rewrites scene text, treatment and transcript with a
  regex substitution table (profanity -> "intense/mess", weapons -> "threatening prop", gore -> "dramatic aftermath", etc.) and mutes matching words in the audio slice; retry 1.
  (b) retry 2 (openrouter): remove provider audio reference entirely ("visual-only"), force mouth-off. (c) retry 3: also drop all reference images ("safe visual bridge"). Server
  can also run its own chain (`recovery_mode: clean_text -> closed_mouth_cutaway`, `recovery.stage/max_stages/chain_id`, job id can change mid-poll, S:28000-28040).
  Credits restored on failures (`X-Slopcannon-Credits-Restored`). Result take is annotated "closed-mouth moderation cutaway" and is never passed off as lip-sync.
- **Idempotency & money safety**: deterministic submission key per (project, revision, scene, prompt, refs, ratio, resolution); "uncertain" submissions block rerolls; refuses to
  buy again while an accepted job exists; reroll credits = `clamp(ceil(dur),5,15) * weight` (openrouter weight 8 credits/s; fast 1/3/6 by res; fal 5/7).
- **Take selection**: every generation is appended as a take (`Bp`), newest selected, user approves; a take records `audioTiming{songFingerprint,startMs,endMs}` and is
  BLOCKED from assembly if the scene timing (+-2 ms) or song changed unless user "keeps anyway" (`Oo` S:7121-7170).
- **Post-generation audio-sync repair** (S:171-470, `Mt='take-sound-retime-v2'`): 8 kHz mono; 1 s windows hop 0.25 s of the take's audio are cross-correlated against the master song within +-1.6 s;
  thresholds r>=0.35, margin>=0.08; lag segments (median, >=3 windows, 60 ms merge); in-sync if max lag <=80 ms; else a piecewise time map retimes the video (cut points chosen by
  correlation difference), rejected if hold/skip > 80 ms or lag > 1500 ms or coverage < 0.4.
- **Assembly** (S:9476-9900; AT:`r`): in-browser WebCodecs (mediabunny): H.264 (`avc`), 24 fps, keyframe interval 2 s, AAC 256 kbps, MP4 `fastStart: in-memory`, metadata artist "SLOPCANNON".
  Scenes must tile the song exactly (+-1/30 s tolerance). Audio modes `mix | song | scene | silent` (default `song`: untouched master song); optional black tail
  (`ASSEMBLY_BLACK_AFTER_LOCAL_SECONDS=` marker in scene text), seam blends, caption burn-in (caption-render chunk). Server assembly exists (`/api/v1/assemblies`, download links) as fallback.
- Public API facts (local openapi): quote -> approve exact `amountUnits` -> `POST /v1/generations`; `scene-audio` endpoint cuts per-scene WAVs (5000-15000 ms, deterministic per song window);
  quotes accept `cast[] {kind: character|location|style|wardrobe|prop|vehicle}`, `timedPlan.scenes[].beat` (<=4000), output only `2K`, `mp4`.

---------------------------------------------------------------------------------------------------

## 7. Not determined, and why

1. Exact field names/values the proxy sends to OpenRouter / fal / MiniMax (e.g. how `imageDataUrls` map to provider "reference images", seed/negative prompt, `generate_audio`):
   server-side routes `/api/openrouter/videos`, `/api/h3-fast/videos`, `/api/fal-h3-max/videos`, `/api/video-remix` are not in static assets, and I made no API calls beyond static GETs.
   Only the browser->proxy body is known (section 3).
2. Director LLM model id, its system prompt, and the JSON schema it is forced to; also the producer-chat model. Not in client code; client only shows request/response shapes.
3. Identity-plate / scene-anchor model and true prompt text. Client sends only `purpose` + images; the two prompt literals found are unreferenced dead strings, so whether the server
   uses them verbatim is unproven. Endpoint is `/api/producer/generate-reference`; image model unknown.
4. Whether `Io()` mouth-assignment regex is mirrored by the director, and how `(Sn)` speaker ids are produced for multi-singer scenes outside the hand-authored/agent path (client only preserves them).
5. Server-side moderation thresholds and the exact server recovery chain beyond the fields the client reads (`recovery_mode`, `stage`, `max_stages`).
6. Server assembly parameters (`/api/v1/assemblies`) - only the client WebCodecs path was read.
7. Admin/Login/Support/Character editor chunks (404 or not relevant) were skipped; `assemble-video-CLarhIXu.js` 404s (functions appear to live in caption-render).
8. h3-fast contract fields (`native_audio_references`, `duration_seconds`, `resolutions`) are read from a capabilities response I did not fetch (needs session), so exact current values unknown.
