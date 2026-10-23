
## 2026-10-18: Anchor hero lighting to the headline

For Slopacc reference-matching work, position the hero glow relative to the headline area and compare both its location and brightness visually before publication. A viewport percentage center and a very low alpha were rejected as too far right and too faded. The published correction uses a 650px by 480px ellipse at 180px -40px with a brighter core. Verify with a same-viewport browser screenshot and the computed .hero backgroundImage; build with `npm --prefix cloud run build:web`. Evidence: claudedocs/slopacc-real-redesign-2026-10-18/NOTES.md, hero glow correction.

## 2026-10-18: Superseding decision — remove the rejected hero glow

The user rejected both Slopacc hero-glow approximations and authorized fixing or deleting them. Removed the added .hero radial-gradient; the current homepage uses clean #090909. This supersedes the previous lighting parameters above: do not treat either glow as user-approved. For future reference matching, inspect the actual source treatment and compare position, scale and contrast at the same viewport before claiming a match. Verify the current state in the browser: computed .hero backgroundImage is none. Evidence: claudedocs/slopacc-real-redesign-2026-10-18/NOTES.md, hero glow removal.

## 2026-10-18: Match the complete mobile hero proportions

The creator rejected a font-only reduction as insufficiently compact compared with the supplied Wensity mobile screenshot. For this reference, match headline line count, paragraph leading, badge and button sizes, and vertical gaps together. The approved request explicitly included deployment. Final implementation uses a two-line mobile headline at25–30px,14px paragraph and button text,44px buttons, and tighter section gaps; desktop typography remains unchanged. Verify in browser at320/390/430px and1440px, checking headline line count, button height, overflow, and menu operation. Evidence: claudedocs/slopacc-real-redesign-2026-10-18/NOTES.md, compact mobile hero entry; live release cd8717f1-3383-4bd9-969b-7f76fc374108.
