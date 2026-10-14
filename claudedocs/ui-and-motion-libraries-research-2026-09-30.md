# UI component and motion libraries for the films (research, 2026-09-30) — PARTIAL

**Status.** Part 1 is complete for repository facts and licences. Component lists and dependencies were NOT fetched, because the researcher hit its usage limit. Part 2 (React motion libraries) was still running when the session's usage limit was reached. Re-run it.

**The two tests every candidate must pass:**
1. **Deterministic in Remotion.** Remotion renders frames by seeking. CSS transitions and keyframes, `requestAnimationFrame` and `motion`'s own clock flicker, so animation must be driven by `useCurrentFrame()` (remotion.dev/docs/animating-properties).
2. **Licence allows a sold product.** Video Studio is sold.

## Part 1: shadcn-style component libraries

The repo facts below were verified through the GitHub API and raw LICENSE files on 2026-09-30.

| Library | Stars | Last push | Licence | Use for us |
|---|---|---|---|---|
| shadcn/ui | ~125k | 2026-09-30 | MIT | **Best base**: card, switch, badge, table, tabs, sheet, command. Static markup; we drive state from the frame |
| Magic UI | ~22k | 2026-09-20 | MIT | Device mockups (iPhone, Safari), bento grid, file tree as-is. Beam, number ticker, marquee and terminal must be re-driven from the frame |
| Vercel AI Elements | ~2.5k | 2026-09-01 | Apache-2.0 | Chat, tool-call and code-block visuals for chat and agent scenes (mock props, no AI SDK runtime) |
| prompt-kit | ~3.1k | 2026-09-28 | MIT | Same use as AI Elements |
| assistant-ui | ~12k | 2026-09-30 | MIT | Markup only; skip its runtime |
| Kibo UI (now shadcnblocks/kibo) | ~4k | 2026-05-04 | MIT (the API says so; LICENSE file not seen) | Kanban, table, code block. Re-confirm the licence |
| Motion Primitives | ~6.4k | 2026-09-28 | MIT | Reference designs; the timing needs rewriting |
| Cult UI / Eldora UI / Animata | 6.2k / 2k / 2.8k | Sep 2026 | MIT | Reference designs; the timing needs rewriting |
| Tremor | ~3.6k | 2025-10-10 (slowing) | Apache-2.0 | Charts with `isAnimationActive={false}`. Check its Tailwind v4 support |
| coss / Origin UI | ~10.6k | 2026-09-30 | **AGPL-3.0** except `apps/origin` and `apps/ui` (MIT) | Copy only from the MIT folders |

**Licence red flags:**
- **React Bits and Animate UI:** MIT + **Commons Clause**. React Bits forbids selling or redistributing the components, including a "ported version". Don't copy them into shipped templates.
- **Aceternity Pro:** a paid licence that bans selling templates built from its components. Its free-tier terms were not verified.
- **Skiper UI and Hover.dev:** no licence found. Not cleared.
- **Magic UI Pro and React Bits Pro:** separate paid products.

**Tailwind in Remotion (verified):**
- Use `@remotion/tailwind-v4` (Remotion 4.0.256 or later) with `enableTailwind()` in `remotion.config.ts`, and `@import 'tailwindcss'` in a CSS file imported from Root.
- Strip every `animate-*` and `transition-*` class, and every `motion` clock, from copied code.

**Preliminary picks:**
1. shadcn/ui
2. Magic UI
3. AI Elements or prompt-kit
4. shadcn charts or Tremor
5. Kibo UI

Adoption plan: add Tailwind v4 through `@remotion/tailwind-v4`, copy components into `src/ui/`, and replace their animations with our frame-driven helpers (`inn`/`ramp`/`smooth` in `src/films/v21/kit.tsx`).

## Part 2: React motion libraries (done)

Sources: the Remotion monorepo package.json and LICENSE files, the npm registry and gsap.com.

**Version gap.** We pin Remotion 4.0.446 and the latest is 4.0.530.
- Needs an upgrade:
  - newer transitions: dissolve, cross-zoom, film-burn, ripple and blur-slide (4.0.500 to 4.0.523);
  - `@remotion/effects` (4.0.464, about 80 canvas effects: glow, chromatic aberration, halftone and so on);
  - `rough-notation` (4.0.490, hand-drawn underline, circle and strike);
  - `mac-cursors` (4.0.513);
  - `@remotion/gsap` (4.0.517).
- Already available on 4.0.446: fade, slide, wipe, flip, clockWipe, iris.

**Ranked picks:**
1. **`@remotion/paths`, `shapes`, `noise`, `layout-utils` (MIT, pure functions).**
   - `paths` covers SVG morphing (`interpolatePath`) and line draw-on (`evolvePath`), so there's no need for flubber.
   - `layout-utils` does text fitting with `fitText` and `measureText`, which removes the overflow bugs we fixed by hand.
2. **`@remotion/transitions`.** Use the set we already have; upgrade for cross-zoom, film-burn and blur-slide. Its package.json says "UNLICENSED" while the docs point to the Remotion License. Check that.
3. **`@remotion/motion-blur` `<HtmlInCanvasMotionBlur>`.** The biggest visual gain. It needs a Chrome flag in preview only.
4. **`@remotion/effects`, `rough-notation`, `light-leaks`/`starburst`.** Polish, but they need the upgrade and are under the Remotion License.
5. **d3-ease or Motion's pure easing and spring functions (MIT).** They replace our hand-written easing. Use Motion only as pure functions; its default `animate()` runs on the wall clock and flickers.
6. **anime.js v4 (MIT).** Seekable (`autoplay:false`, `engine.useDefaultMainLoop=false`, `tl.seek(ms)`); strong on SVG. The API details are unverified.
7. **`@remotion/gsap` (MIT wrapper, `useGsapTimeline` seeks a paused timeline).** Internal film authoring only (see GSAP below).

**Avoid:**
- **Clock-based libraries:** react-spring, KUTE, and Motion/Framer defaults run on their own clock.
- **polymorph-js:** stale, and its licence is ambiguous.
- **`@theatre/studio`:** AGPL, and the project is stale.
- **Revideo and Motion Canvas:** separate frameworks that can't be used inside Remotion.
- **Text-splitting libraries:** trivial to hand-write, so not worth the dependency.
- **remotion-bits as a dependency:** its licence data conflicts (GitHub has none, npm says MIT).

**GSAP licence risk.**
- The standard no-charge licence prohibits use "in tools that allow users to build visual animations without code" that compete with Webflow.
- Its plain-English header also says commercial use is fine only "as long as end users are not charged a fee".
- Video Studio is sold, and Takeframe is an editor, so keep GSAP out of anything we ship. Using it only to author our own films is safer. Confirm with counsel.

**Remotion licence (important for Video Studio).**
- Free up to 3 employees.
- The "Automators" tier ($0.01 per render, $100/month minimum) covers "prompt-to-video tools, automated video pipelines or using the Remotion Player".
- That describes Video Studio. Customers rendering locally through the npx client is unclear. Ask Remotion (remotion.pro) before selling.
- Some packages (lottie, rive, effects, light-leaks, mac-cursors) are under the Remotion License; the rest are MIT.

**claude-motion-design** (MIT, 114 stars, last push 2026-09-29): HTML scenes driven by one `seek(t)`, closed-form springs, log-keyed camera moves, 21st.dev beam ports, and beat sync with -14 LUFS normalisation. Its sub-frame blend motion blur is superseded by `@remotion/motion-blur`.

**Suggested next step.** Upgrade Remotion 4.0.446 → 4.0.530 in a branch, re-render V21 to confirm nothing changes (compare frames), then add `layout-utils`, `paths` and transitions first.

## Follow-ups

- Read the component lists and package.json files for Tailwind and `motion` dependencies.
- Read the Aceternity, Skiper UI, Hover.dev and Kibo licence texts.
- Check whether Magic UI's beam, ticker and marquee are CSS keyframes or use `motion`.

Sources: `api.github.com/repos/<owner>/<repo>` for each row; the raw LICENSE files of react-bits, animate-ui, ai-elements and coss (LICENSING.md); remotion.dev/docs/tailwind; remotion.dev/docs/animating-properties.
