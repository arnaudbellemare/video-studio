# Plan: a downloadable studio that turns a codebase into presentation videos

Date: 2026-09-30.

**Goal.** Someone installs the studio with one command, then asks Claude Code, Codex, Cursor, Claude Desktop or ChatGPT to "make a launch video for this repo". Their agent:

1. reads the codebase;
2. captures the real product (automatic recording of the running app, or hand recording in Takeframe);
3. fills a video type with their brand, copy and footage;
4. previews and renders on their own machine.

Paid features are unlocked with a licence key.

**User decisions** (2026-09-30):

- Rendering happens on the user's machine.
- Takeframe is used both ways: the agent records automatically, and the user can record by hand.
- All chat apps are supported.

## Facts checked

- **ffmpeg.** Remotion ships an ffmpeg (`@remotion/compositor-*`), but it lacks the `alimiter`, `tmix` and `select` filters and the `pcm_f32le` encoder. Mastering and motion blur need those, so `init` requires a system ffmpeg and prints the one-line install command for each OS.
- **Takeframe tooling.** Takeframe projects are JSON (`format: "takeframe"`, `version: 1`) with a validator, an SDK (patch/query), a render-jobs API, share and transcription APIs, and a CLI (`check`, `preview`, `render` to SVG frames).
- **Remotion licence and ChatGPT's MCP support** are being researched. Both are open questions until that research reports.

## Status (2026-09-30)

- **Phases 1–4 are implemented.** 34/34 tests pass (`npm test`), and each new guard was checked by mutation. They were also run end to end in a scratch home against a linked checkout:
  - init, then connect with Claude Desktop, Cursor and Codex;
  - an MCP session through the configured command: capture_app on a live page, import_recording of a real export;
  - signing up, paying, and the local licence switching the account to pro.
- **Not yet run:**
  - a full `pack-app` archive and a fresh `init` with `npm ci` (the disk had about 0.5 GB free);
  - Takeframe itself (share links were tested against a stand-in with the same routes);
  - Windows and Linux paths;
  - real Stripe.
- **Phase 5 (ChatGPT) is not started.** It needs a public HTTPS endpoint with OAuth 2.1 or no auth.

## Phases

1. **Codebase tools (studio server)**
   - `get_playbook`: the method for turning a repo into a video.
   - `capture_app`: a Playwright capture of a local URL, with steps, screenshots and screen recordings.
   - A local media library: `media:<id>` references that are safe (confined to the library folder) and usable in any `shot`/`logo` field.
   - Tools `list_media` and `import_media`.
2. **Installer and launcher.** `npx video-studio init`:
   - fetches the studio into `~/.video-studio/app`;
   - sets up a Python environment (via uv) with the Kokoro models, checked by SHA-256;
   - installs Chrome Headless Shell (via `remotion browser ensure`) and Playwright's recorder.
   Then `video-studio mcp` starts the local server and bridges it over stdio, and `video-studio connect <client>` prints or writes the MCP config for each client.
3. **Takeframe.**
   - `open_recorder` starts Takeframe locally.
   - Exports are auto-imported from a watch folder.
   - Captures can be turned into Takeframe projects for manual polishing.
   - Share links come from Takeframe.
4. **Licence activation.** A Stripe purchase gives a key. `video-studio activate KEY` gets a signed entitlement, and renders are unwatermarked while it is valid. This is a soft check on the user's own machine.
5. **ChatGPT.** An HTTPS endpoint for the local server (tunnel), with authentication chosen from the research.
