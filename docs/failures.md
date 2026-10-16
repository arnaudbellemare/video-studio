# Failures: symptom → cause → fix

A living catalogue of things that went wrong (or that the rules exist to stop), what caused them, what fixed them,
and where the fix lives. **The gate rule:** every problem a person saw becomes a metric, a test or a required field,
and gets a row here. A row whose fix has no code or test to point at is not finished; one still open says "Open:".

Sources: `[slopacc]` — seen in this repo. `[claudia]` — a lesson from Claudia (MIT, see `THIRD_PARTY_NOTICES.md`),
rewritten here as the port spec (`docs/slopacc-claudia-port.md`) states it; Claudia's own failures log was not copied.

`tests/docs.test.ts` checks every row has all six fields, IDs are unique, and every path in **See** exists.

## A. Brief and plan

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| A1 | A director-made plan quoted a public figure as if real | Nothing told the planner which people may be shown | The director's system prompt refuses public figures, minors and humiliating scenes of real people | cloud/src/director.ts; tests/studio.test.ts | [slopacc] |

## B. Song and beat

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| B1 | Scene changes landed between beats | Cuts were taken from scene lengths, not the song's grid | Scenes end on bar lines; QA checks every cut is within 0.03 s of a beat (`cuts_on_beat`) | pipeline/beats-core.ts; pipeline/qa/cuts.ts | [slopacc] |
| B2 | A song with no steady pulse showed `cuts_on_beat` as passing | A gate that could not run was skipped | A gate that cannot run is a fail with its reason | pipeline/qa/types.ts; tests/qa.test.ts | [claudia] |

## E. Clips and lip sync

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| E1 | Mouths landed a few frames after the words | The lip-sync model returned its performance late | The clip's own sound is matched to the slice and the cut shifts it by the measured lag | pipeline/sync-core.ts; tests/sync.test.ts | [slopacc] |
| E2 | Lips stopped matching the words part-way through a sung take | The model stopped following the song (it was never cut there) | Find the divergence (300 ms mostly sung, under 30 % matched, never recovering), cut on the last beat or eighth before it and cover the rest with the scene's picture | pipeline/sync-core.ts; pipeline/generate.ts; tests/studio.test.ts | [claudia] |
| E3 | The divergence was reported 0.3 s late | A moment of chance agreement after the clip let go delayed the stretch | Walk back at most one stretch to where less than half is matched | pipeline/sync-core.ts; tests/sync.test.ts | [slopacc] |
| E4 | A take that sang most of its length at a new offset was not flagged | The lag is one global best match, so it aligns to the majority | Open: recorded as a known limit | docs/slopacc-claudia-port.md | [slopacc] |
| E5 | MiniMax refused a song slice | Its audio link did not end in `.wav` or `.mp3` | Model-facing links end in the file's own extension | server/slop.ts | [slopacc] |
| E6 | An unmeasured sung take read as fine | No sound back meant no number, and no number was not a failure | The lipsync gate fails a singing take with no measured sync | pipeline/qa/lipsync.ts; tests/studio.test.ts | [claudia] |

## F. Moderation

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| F1 | Pressure to "tweak" a refused picture until a filter passed it | Retry ladders that blur, crop, grade or resize images | No image step exists; a recorded attempt that changes the image is refused unless the person chose a new picture; a test checks the module has no image code | pipeline/moderation.ts; tests/moderation.test.ts | [claudia] |
| F2 | A filter refusal looked like a broken take | Both were stored as `failed` with only the provider's text | `decline_kind` records what refused it; the ladder offers only allowed next steps | server/slop.ts; cloud/src/reels.ts | [slopacc] |
| F3 | A chat model that was down used up the person's reword step | The automatic reword logged an attempt it never made | A reword is logged only when the model answered | server/slop.ts; tests/studio.test.ts | [slopacc] |
| F4 | Several polls of one refused take each reworded it and paid again | No claim before the reword | Take 1 fails and take 2 starts in one batch; only the winner rewords | cloud/src/reels.ts; cloud/tests/moderation.test.ts | [slopacc] |
| F5 | A refused take was charged | Declines were not refunded like failures | A refused take is refunded exactly like a failed one, once | server/slop.ts; cloud/src/reels.ts; tests/studio.test.ts | [claudia] |

## G. Spend

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| G1 | Credits stuck after a closed tab | Takes nobody polled were never finished or refunded | The scheduled sweep finishes or refunds them, and refunds reels nobody started | cloud/src/reels.ts; cloud/tests/money.test.ts | [slopacc] |
| G2 | Ten clicks on Start paid the model ten times | No claim before the submit | Of concurrent starts, exactly one inserts the take and submits | cloud/src/reels.ts; cloud/tests/money.test.ts | [slopacc] |
| G3 | Storage could have run past R2's free tier onto the card | No cap on writes, reads or bytes | R2 work stops at the month's free limits instead of being billed | cloud/src/budget.ts; cloud/tests/money.test.ts | [slopacc] |
| G4 | A cost the provider never reported showed as $0 | Unknown was summed as zero | The ledger keeps unknown as null and says for how many calls cost is known | server/spend.ts; cloud/src/spend.ts; tests/spend.test.ts | [claudia] |
| G5 | Nobody could tell what the studio really spent | Credits are the customer's ledger, not the provider's bill | A spend ledger per paid call (listed price before, provider's figure after) and an operator reconcile against the key's usage | server/spend.ts; cloud/src/spend.ts; cloud/tests/spend.test.ts | [claudia] |
| G6 | A run could cost more than its approved credits were worth | Prices can rise between quote and run | Each call is checked against its approved credits and refused before anything is paid, the scene refunded (`STUDIO_SPEND_GUARD` / `SPEND_GUARD=warn` only flags) | pipeline/spend-core.ts; tests/studio.test.ts; cloud/tests/spend.test.ts | [claudia] |

## H. Colour and encode

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| H1 | Node reels fail `master_tags` | The Node encoders write no BT.709 primaries or transfer | Visible in warn mode; browser exports pass (Mediabunny tags BT.709/tv) | pipeline/qa/tags.ts; docs/slopacc-claudia-port.md | [slopacc] |
| H2 | A test strobe clip would not build | Commas in a lavfi `geq` expression split the filter graph, and its time variable is `T`, not `t` | Comma-free formulas with `T` | tests/qa.test.ts | [slopacc] |
| H4 | A reel's master measured -16 LUFS against a -14 target | On peaky material the true-peak ceiling binds before the gain reaches the target | Open: the vertical's loudness check reports it truthfully; the mastering itself is unchanged | pipeline/sound.ts; pipeline/mv/master.ts; tests/studio.test.ts | [slopacc] |
| H3 | A strobe was not counted as a flash | No photosensitivity check on the cut | Flash counter (96×54 luma, opposing transitions, at most 3 a second) on Node and in the browser export | pipeline/qa/flash-core.ts; cloud/web/export.ts | [claudia] |

## J. Review

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| J1 | A take nobody looked at counted as reviewed | A missing review was read as a pass | A missing review fails `review_present` and leaves `safety_scan` incomplete | server/review.ts; tests/studio.test.ts | [claudia] |
| J2 | Placeholder review notes passed | Any text counted as a review | Notes need 12+ characters and are refused when they look like a placeholder; a review is tied to its contact sheet's hash | server/review.ts | [claudia] |

## K. Render

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| K1 | Renders failed when Chrome was slow to start | One slow browser connect failed the step | A step whose browser was slow to connect is retried once; other failures surface at once | tests/render-retry.test.ts | [slopacc] |

## L. Sign-in and site

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| L1 | Sign-in codes could be requested by bots | No challenge in front of the mail | Turnstile, checked server-side for its action and allowed hostnames | cloud/src/turnstile.ts; cloud/src/auth.ts | [slopacc] |

## N. Unconfirmed provider shapes (open until the first real call)

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| N1 | A talking avatar may fail or ignore the voice at HeyGen | OpenRouter documents no full Avatar IV request: photo and voice are sent as input_references image_url + audio_url, HeyGen settings under provider.options.heygen.parameters, from the general video schema | Open: one short paid call (about 5 s, about $0.25) confirms or corrects the body; if the photo belongs in frame_images, move it there | cloud/src/avatar.ts | [slopacc] |
| N2 | A voice may come back empty or refused | OpenRouter's audio guide shows streaming audio with a different example model; gpt-audio-mini's voices and pcm16 streaming are not documented for it | Open: one real call (a fraction of a cent) confirms voices and format; the code already refuses empty audio | cloud/src/speech.ts | [slopacc] |
| N3 | Recast, restyle and continue have not run on real models | All tests use fakes (no paid calls in tests) | Open: the first approved short run of each confirms FLUX Video Edit's body and the clip-as-video finish | cloud/src/recast.ts; cloud/src/reels.ts | [slopacc] |

## M. Process

| ID | Symptom | Cause | Fix | See | Source |
|----|---------|-------|-----|-----|--------|
| M2 | The spend-ledger test failed only when every test file ran together | Scenes generate in parallel lanes, so under load scene 2's call was recorded first; the test assumed insertion order | The ledger lists calls by scene and take; tests find rows by their keys, not their position | server/spend.ts; tests/studio.test.ts | [slopacc] |
| M1 | A new test passed whether or not the fix was there | The fixture did not exercise the fixed path | Every new regression test is broken on purpose (the fix removed) and must go red | tests/sync.test.ts; tests/moderation.test.ts | [slopacc] |
