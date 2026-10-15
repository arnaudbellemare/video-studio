# Takeframe for slopacc.com — product spec (clean-room)

slopacc.com's studio and editor, written new for this repo. This spec comes from using the local Takeframe
app as a user (screens, labels, behaviour, rendered colours). The implementation does not use or consult
Openvid/Takeframe source code; the old app stays a separate, personal tool.

## Layout (desktop, dark)

- **Page**: near-black background (`#070707`-ish), Inter, 14 px UI text, white text at 70% for secondary.
- **Left rail**: floating rounded column (inset from the edge, rounded 16 px, subtle border). Icon + label
  buttons stacked: Create, Background, Video, Audio, Captions. The active item has a lighter rounded tile
  behind its icon. Bottom: Upload. The rail never scrolls.
- **Side panel** (≈300 px) next to the rail: header row with the logo mark + "Takeframe" and a collapse
  button; then the active panel: an icon + title, optional segmented tabs (pill group), sections with small
  uppercase labels, swatch grids (6 per row, rounded 8 px), and slider rows (icon, label, value on the
  right) as full-width dark pills.
- **Canvas** (centre): the reel at its aspect (9:16 default) on a dotted dark backdrop. The frame shows the
  chosen background (wallpaper/gradient/colour/blur) with the video inset by padding, rounded corners and
  a shadow. Captions draw on top.
- **Top right**: undo/redo, an "Access" text button (account and credits), and a gradient pill "Export"
  (left-to-right sky blue → blue → deep navy) with an upload icon.
- **Right panel** "Layers": the list of what is in the reel (video clips, song, captions).
- **Transport bar** under the canvas: split at playhead, timeline zoom slider, fit, current time, back 5 s,
  round play/pause, forward 5 s, total time; right side: aspect menu.
- **Timeline**: time ruler with ticks and mm:ss labels; a VIDEO track whose clips are olive-green blocks
  with a clip icon, name and duration, and orange trim handles at both ends; an AUDIO track (the song, teal)
  and a CAPTIONS track (purple blocks with the line text). A blue playhead with a round top runs across.

## What the user can do

1. **Sign in** (Access): email → six-digit code (Turnstile bot check) → key kept in this browser. Shows the
   credit balance; buy packs (Stripe Checkout).
2. **Create** (the slop flow): accept the rights statement once; add a picture (the character) and a song;
   pick a style; choose where in the song the reel starts and how many scenes (5–10 s each); write what
   happens (one idea, optionally per scene); the character sings the song's words in each scene.
   Quote (exact credits) → Approve (the only spend) → scenes start → each lands on the timeline as it
   finishes; a failed scene shows its reason and its credits come back.
3. **Edit**: trim clip in/out by dragging handles; reorder clips by dragging; delete; split at the playhead;
   song offset, volume, fade in/out; captions as timed lines (edit text and times); background, padding,
   corner radius, shadow; aspect 9:16 / 1:1 / 16:9.
4. **Export**: an MP4 made in the browser (frames drawn exactly as the canvas shows them, the song mixed
   with fades), downloaded and saved to the account's reels.

## Not in scope

Screen recording, 3D device mockups, annotations, zoom keyframes, sharing pages, local transcription.
