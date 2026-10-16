// Templates, like Melius's "Try template": a ready-made reel recipe (scenes, prompts, style, pace, shape) that takes
// the person's inputs ("Your character", "Your product", "Your song") and becomes a normal quote with its exact price.
// Slop for engagement first, marketing second. A template's preview is a real reel the operator made with it.
import { z } from "zod";
import type { SlopPlan, SlopScene } from "../../server/prompt.ts";
import type { Key } from "./auth.ts";
import { type Env, HttpError, now } from "./env.ts";
import { fileLink, ownMedia } from "./media.ts";
import { videoModel } from "./openrouter.ts";
import { sceneCredits } from "./pricing.ts";
import { planReel } from "./reelplan.ts";
import type { RefRole } from "./refs.ts";
import { quote } from "./reels.ts";
import { styleById } from "./styles.ts";

type InputKind = "image" | "audio";
type TemplateInput = { id: "character" | "product" | "outfit" | "song"; label: string; kind: InputKind; required: boolean; hint: string };
type TemplateScene = { prompt: string; seconds: number; sing?: boolean };

export type Template = {
  id: string;
  name: string;
  tagline: string;
  group: "slop" | "marketing";
  tags: string[];
  aspect: "9:16" | "16:9" | "1:1";
  pace: "calm" | "music" | "hype";
  style: string | null;
  inputs: TemplateInput[];
  scenes: TemplateScene[];
};

/** Who each picture input becomes in the plan: a named reference the prompts use. */
const CAST: Record<"character" | "product" | "outfit", { name: string; kind: RefRole }> = {
  character: { name: "STAR", kind: "character" },
  product: { name: "PRODUCT", kind: "prop" },
  outfit: { name: "OUTFIT", kind: "wardrobe" },
};

const character: TemplateInput = { id: "character", label: "Your character", kind: "image", required: true, hint: "A clear, front-facing photo of the person (or pet, or mascot)." };
const song = (required: boolean): TemplateInput => ({ id: "song", label: "Your song", kind: "audio", required, hint: required ? "The track it is cut to." : "Optional: scenes cut on its beat." });
const product: TemplateInput = { id: "product", label: "Your product", kind: "image", required: true, hint: "The product on a plain background, well lit." };

export const TEMPLATES: Template[] = [
  {
    id: "rave-celebration", name: "Rave celebration", tagline: "Your character goes off in a neon rave", group: "slop", tags: ["featured", "party"],
    aspect: "9:16", pace: "hype", style: "neon-night", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR jumps on stage in a packed neon club, arms up, confetti cannons firing on the drop; fast push-in.", seconds: 5 },
      { prompt: "STAR crowd-surfs over a sea of hands under strobing lasers; handheld camera following.", seconds: 5 },
      { prompt: "STAR dances wildly in slow motion as streamers rain down, the crowd cheering; low-angle orbit.", seconds: 5 },
    ],
  },
  {
    id: "music-video-star", name: "Music video star", tagline: "You, singing your song, music-video style", group: "slop", tags: ["featured", "music"],
    aspect: "9:16", pace: "music", style: "cinematic", inputs: [character, song(true)],
    scenes: [
      { prompt: "STAR sings straight to the camera under a single spotlight; slow push-in.", seconds: 6, sing: true },
      { prompt: "STAR walks toward the camera down a rain-wet street at night, singing; tracking shot.", seconds: 6, sing: true },
      { prompt: "STAR on a rooftop at golden hour, hair in the wind, eyes closed; slow orbit.", seconds: 6 },
      { prompt: "STAR sings the last line close to the lens as the lights flare; handheld close-up.", seconds: 6, sing: true },
    ],
  },
  {
    id: "viral-dance", name: "Viral dance", tagline: "An over-the-top dance in three places", group: "slop", tags: ["meme", "dance"],
    aspect: "9:16", pace: "hype", style: "phone-lofi", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR busts out an exaggerated viral dance in a supermarket aisle, shoppers staring; phone camera, static.", seconds: 5 },
      { prompt: "STAR does the same dance on a busy crosswalk, perfectly on the beat; phone camera, slight shake.", seconds: 5 },
      { prompt: "STAR finishes the dance in a living room and freezes in a dramatic pose; phone camera, quick zoom.", seconds: 5 },
    ],
  },
  {
    id: "tiny-world", name: "Tiny plush world", tagline: "Your character as a plush toy on an adventure", group: "slop", tags: ["cute", "transformation"],
    aspect: "9:16", pace: "calm", style: "plush-3d", inputs: [character],
    scenes: [
      { prompt: "STAR as a soft plush toy wakes up in a tiny felt bedroom and stretches; gentle push-in.", seconds: 5 },
      { prompt: "STAR as a plush toy rides a toy train through a cardboard city; side tracking shot.", seconds: 5 },
      { prompt: "STAR as a plush toy waves from a hot-air balloon made of yarn; slow pull-back.", seconds: 5 },
    ],
  },
  {
    id: "anime-opening", name: "Anime opening", tagline: "Your character in an anime title sequence", group: "slop", tags: ["anime", "featured"],
    aspect: "9:16", pace: "music", style: "anime", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR as an anime hero stands on a cliff as wind whips their coat, cherry petals flying; dramatic push-in.", seconds: 5 },
      { prompt: "STAR sprints across rooftops at sunset, leaping between buildings; dynamic side tracking.", seconds: 5 },
      { prompt: "STAR turns to the camera with a confident smile as the title light flares; quick zoom.", seconds: 5 },
    ],
  },
  {
    id: "vhs-memory", name: "90s home video", tagline: "A found tape of your character in 1996", group: "slop", tags: ["retro", "meme"],
    aspect: "9:16", pace: "calm", style: "vhs-90s", inputs: [character],
    scenes: [
      { prompt: "STAR blows out candles at a 90s birthday party, everyone clapping; camcorder, slight zoom.", seconds: 5 },
      { prompt: "STAR rides a bike down a suburban street, waving at the camera; camcorder from a car.", seconds: 5 },
      { prompt: "STAR dances in a wood-panelled living room in front of a CRT TV; camcorder handheld.", seconds: 5 },
    ],
  },
  {
    id: "drip-cartoon", name: "Drip cartoon", tagline: "Your character, iced out in the big city", group: "slop", tags: ["meme", "featured"],
    aspect: "9:16", pace: "hype", style: null, inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR in a shiny silver puffer jacket and a chunky gold chain struts down a snowy big-city street sipping a purple slushie; fisheye lens, low angle.", seconds: 5 },
      { prompt: "STAR grins with gold teeth and flashes gold rings at the camera as taxis blur past; fisheye close-up, handheld.", seconds: 5 },
      { prompt: "STAR leans on a lamppost under falling snow and nods to the beat; slow fisheye orbit.", seconds: 5 },
    ],
  },
  {
    id: "fruit-drama", name: "Fruit drama", tagline: "An absurd farm soap opera starring your character", group: "slop", tags: ["meme", "cartoon"],
    aspect: "9:16", pace: "calm", style: "claymation", inputs: [character],
    scenes: [
      { prompt: "STAR digs a hole in front of a red barn while a buff orange with a grumpy face watches suspiciously; 3D cartoon, slow push-in.", seconds: 5 },
      { prompt: "The buff orange flexes and points at STAR, outraged, as chickens scatter; 3D cartoon, quick zoom.", seconds: 5 },
      { prompt: "STAR and the orange stare each other down at sunset, wind blowing straw between them; 3D cartoon, dramatic western framing.", seconds: 5 },
    ],
  },
  {
    id: "creature-walk", name: "Creature walk", tagline: "Your character wanders somewhere strange and beautiful", group: "slop", tags: ["weird", "cinematic"],
    aspect: "9:16", pace: "calm", style: "cinematic", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR walks toward the camera along a dusty path through golden grass at sunset; slow tracking shot, shallow depth of field.", seconds: 5 },
      { prompt: "STAR stops, tilts their head and stares into the lens; slow push-in.", seconds: 5 },
      { prompt: "STAR wanders away into the dusk as the sky turns violet; wide shot, slow pull-back.", seconds: 5 },
    ],
  },
  {
    id: "cartoon-chaos", name: "Cartoon chaos", tagline: "Your character as a chunky 3D cartoon in a surreal meme world", group: "slop", tags: ["meme", "cartoon"],
    aspect: "9:16", pace: "hype", style: "claymation", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR as a huge glossy chunky 3D cartoon stands hands on hips in front of a giant glittering pink bubble on a purple gradient, little fuzzy creatures floating around; slow push-in.", seconds: 5 },
      { prompt: "STAR as a chunky 3D cartoon wobbles and melts like jelly to the beat while tiny copies of STAR dance around; quick zoom.", seconds: 5 },
      { prompt: "STAR as a chunky 3D cartoon pops the pink bubble and glitter rains everywhere; low-angle orbit.", seconds: 5 },
    ],
  },
  {
    id: "brainrot-hybrid", name: "Brainrot hybrid", tagline: "Your character fused with a snack, brainrot style", group: "slop", tags: ["meme", "brainrot"],
    aspect: "9:16", pace: "hype", style: "cinematic", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR as an absurd hybrid creature, half STAR and half flaky golden croissant, struts along a tropical beach in huge chunky sneakers; dramatic low angle.", seconds: 5 },
      { prompt: "The STAR croissant creature spins and poses for the camera as seagulls stare; quick zoom, sun flare.", seconds: 5 },
      { prompt: "The STAR croissant creature dives into the sea and pops back up, crumbs everywhere; slow-motion splash.", seconds: 5 },
    ],
  },
  {
    id: "cat-soap", name: "Cat soap opera", tagline: "Your character in a dramatic all-cat soap opera", group: "slop", tags: ["meme", "cats"],
    aspect: "9:16", pace: "calm", style: "cinematic", inputs: [character],
    scenes: [
      { prompt: "STAR as a photo-real cat sobs at a kitchen table while a stern father cat in a tie points at the door; melodramatic push-in.", seconds: 5 },
      { prompt: "STAR as a cat stares out of a rainy window, one tear rolling down; slow close-up.", seconds: 5 },
      { prompt: "STAR as a cat returns in sunglasses and a leather jacket as the whole cat family gasps; dramatic low angle.", seconds: 5 },
    ],
  },
  {
    id: "baby-podcast", name: "Baby podcast", tagline: "Your character as a toddler with a very serious podcast", group: "slop", tags: ["meme", "podcast"],
    aspect: "9:16", pace: "music", style: "neon-night", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR as a chubby toddler in an oversized hoodie rants into a podcast microphone in a neon studio; static podcast camera.", seconds: 5 },
      { prompt: "A second toddler co-host nods skeptically as STAR as a toddler slams the desk; side angle.", seconds: 5 },
      { prompt: "STAR as a toddler leans into the mic and drops the final take, then sips a juice box; slow push-in.", seconds: 5 },
    ],
  },
  {
    id: "extreme-granny", name: "Extreme granny", tagline: "Your character as a grandparent doing insane stunts", group: "slop", tags: ["meme", "sport"],
    aspect: "9:16", pace: "hype", style: "phone-lofi", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR as a grandparent in a pastel cardigan and pearls kickflips a skateboard over a parked car; fisheye action camera.", seconds: 5 },
      { prompt: "STAR as a grandparent drops into a huge skate ramp while neighbours scream; helmet-cam POV.", seconds: 5 },
      { prompt: "STAR as a grandparent lands the trick and calmly sips tea; slow-motion, fisheye.", seconds: 5 },
    ],
  },
  {
    id: "glass-asmr", name: "Glass ASMR", tagline: "Your thing, made of glass, sliced in satisfying ASMR", group: "slop", tags: ["asmr", "satisfying"],
    aspect: "9:16", pace: "calm", style: "cinematic", inputs: [{ ...product, label: "Your thing", hint: "The object, on a plain background." }],
    scenes: [
      { prompt: "A sharp knife slices slowly through PRODUCT made entirely of translucent glass on a wooden board, shards sparkling; macro close-up.", seconds: 5 },
      { prompt: "Glass slices of PRODUCT fall apart and glitter in studio light; slow-motion macro.", seconds: 5 },
      { prompt: "A hand taps the glass PRODUCT pieces with the knife, crisp reflections; static top-down macro.", seconds: 5 },
    ],
  },
  {
    id: "dog-ceo", name: "Dog CEO", tagline: "Your character as a dog running a company", group: "slop", tags: ["meme", "office"],
    aspect: "9:16", pace: "music", style: "cinematic", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR as a golden retriever in a tailored suit leads a boardroom meeting, paw on a chart, executives confused; slow push-in.", seconds: 5 },
      { prompt: "STAR as a dog in a suit signs a huge contract with a paw print as the room applauds; side angle.", seconds: 5 },
      { prompt: "STAR as a dog CEO spins in a leather office chair overlooking the city; slow orbit.", seconds: 5 },
    ],
  },
  {
    id: "bigfoot-vlog", name: "Bigfoot vlog", tagline: "Your character vlogs in the woods, Bigfoot photobombs", group: "slop", tags: ["meme", "vlog"],
    aspect: "9:16", pace: "music", style: "phone-lofi", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR vlogs to a selfie stick in a misty pine forest as Bigfoot waves behind them; front phone camera.", seconds: 5 },
      { prompt: "STAR spins around and Bigfoot freezes behind a tree pretending to be a bush; handheld phone camera.", seconds: 5 },
      { prompt: "STAR and Bigfoot take a selfie together, both grinning; front phone camera, wide angle.", seconds: 5 },
    ],
  },
  {
    id: "night-cam", name: "Caught on night cam", tagline: "Your character caught doing something absurd on a backyard night camera", group: "slop", tags: ["meme", "cctv"],
    aspect: "9:16", pace: "calm", style: "vhs-90s", inputs: [character],
    scenes: [
      { prompt: "Black-and-white infrared security-camera shot of a backyard at night: STAR bounces on a trampoline with a dozen wild rabbits; static fisheye, grainy.", seconds: 5 },
      { prompt: "Infrared security-camera shot: STAR tiptoes across the lawn carrying a stolen garden gnome; static fisheye, grainy.", seconds: 5 },
      { prompt: "Infrared security-camera shot: STAR notices the camera, stares straight into it, and slowly backs away; static fisheye, grainy.", seconds: 5 },
    ],
  },
  {
    id: "gym-beast", name: "Gym beast", tagline: "Your character as a ridiculously buff animal at the gym", group: "slop", tags: ["meme", "gym"],
    aspect: "9:16", pace: "hype", style: "neon-night", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR as an absurdly muscular capybara benches a huge barbell in a neon gym, totally calm; low angle.", seconds: 5 },
      { prompt: "STAR as a buff capybara curls dumbbells in the mirror as other buff animals cheer; side tracking shot.", seconds: 5 },
      { prompt: "STAR as a buff capybara flexes on a podium as confetti falls; slow orbit.", seconds: 5 },
    ],
  },
  {
    id: "street-interview", name: "Street interview", tagline: "Your character gives an unhinged answer on a street interview", group: "slop", tags: ["meme", "interview"],
    aspect: "9:16", pace: "music", style: "phone-lofi", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR is stopped on a busy city sidewalk as a big fuzzy microphone is pushed toward their face; handheld news camera.", seconds: 5 },
      { prompt: "STAR answers with wild hand gestures as passers-by stop and stare; handheld close-up.", seconds: 5 },
      { prompt: "STAR walks off mid-question, then comes back to add one more thing; handheld, quick zoom.", seconds: 5 },
    ],
  },
  {
    id: "fifties-trailer", name: "1950s monster trailer", tagline: "Your character as a giant monster in a Technicolor trailer", group: "slop", tags: ["retro", "movie"],
    aspect: "9:16", pace: "calm", style: "cinematic", inputs: [character],
    scenes: [
      { prompt: "STAR as a gigantic monster towers over a pastel 1950s suburban street as tiny people run screaming; Technicolor, film grain, low angle.", seconds: 5 },
      { prompt: "Tiny 1950s townsfolk point up in terror at STAR as a giant; dramatic close-up, film grain.", seconds: 5 },
      { prompt: "STAR as a giant monster picks up a pastel car and examines it curiously; Technicolor, slow push-in.", seconds: 5 },
    ],
  },
  {
    id: "tiny-workers", name: "Tiny workers", tagline: "Tiny workers maintain your giant product", group: "slop", tags: ["satisfying", "miniature"],
    aspect: "9:16", pace: "calm", style: "cinematic", inputs: [{ ...product, label: "Your thing", hint: "The object, on a plain background." }],
    scenes: [
      { prompt: "Tilt-shift shot: tiny workers in hard hats on ladders and scaffolding scrub and polish a giant PRODUCT; slow pan.", seconds: 5 },
      { prompt: "Tiny workers lower a crane hook onto the giant PRODUCT while a foreman waves a flag; tilt-shift, side angle.", seconds: 5 },
      { prompt: "Tiny workers cheer around the shining giant PRODUCT at sunset; tilt-shift, slow pull-back.", seconds: 5 },
    ],
  },
  {
    id: "pet-chef", name: "Pet chef", tagline: "Your character hosts a chaotic cooking show", group: "slop", tags: ["meme", "cooking"],
    aspect: "9:16", pace: "music", style: "cinematic", inputs: [character, song(false)],
    scenes: [
      { prompt: "STAR in a chef's hat and apron hosts a cooking show at a bright TV-kitchen counter, flour everywhere; studio camera, slow push-in.", seconds: 5 },
      { prompt: "STAR cracks an egg dramatically and it explodes into a cloud of flour; slow-motion close-up.", seconds: 5 },
      { prompt: "STAR presents a perfect cake to the camera as the studio audience cheers; studio camera, low angle.", seconds: 5 },
    ],
  },
  {
    id: "medieval-pov", name: "Medieval POV", tagline: "Your character vlogs their medieval morning routine", group: "slop", tags: ["meme", "history"],
    aspect: "9:16", pace: "calm", style: "phone-lofi", inputs: [character],
    scenes: [
      { prompt: "STAR as a filthy, grinning medieval peasant vlogs at dawn in a muddy village, pigs behind; front phone camera, wide angle.", seconds: 5 },
      { prompt: "STAR as a medieval peasant shows off breakfast, a single grey turnip, very proudly; front phone camera.", seconds: 5 },
      { prompt: "STAR as a medieval peasant gets chased by a goose across the village; handheld phone camera.", seconds: 5 },
    ],
  },
  {
    id: "doorbell-cam", name: "Doorbell cam", tagline: "Your character caught on a doorbell camera", group: "slop", tags: ["meme", "cctv"],
    aspect: "9:16", pace: "calm", style: "phone-lofi", inputs: [character],
    scenes: [
      { prompt: "Fisheye doorbell-camera shot: STAR walks up the porch at night carrying a cardboard package and stares straight into the lens; static, washed-out colours.", seconds: 5 },
      { prompt: "Fisheye doorbell-camera shot: STAR does a little dance on the porch before ringing the bell; static.", seconds: 5 },
      { prompt: "Fisheye doorbell-camera shot: STAR sprints away as the porch light snaps on; static, motion blur.", seconds: 5 },
    ],
  },
  {
    id: "product-360", name: "Product 360°", tagline: "A clean studio spin of your product", group: "marketing", tags: ["product", "ad"],
    aspect: "9:16", pace: "calm", style: "cinematic", inputs: [product],
    scenes: [
      { prompt: "PRODUCT rotates slowly on a turntable in a seamless studio, soft key light; camera orbits 360 degrees.", seconds: 5 },
      { prompt: "Macro close-up gliding over PRODUCT's surface and details, crisp reflections; slow slide.", seconds: 5 },
      { prompt: "PRODUCT hero shot on a pedestal as the light sweeps across it; slow push-in to a centred frame.", seconds: 5 },
    ],
  },
  {
    id: "product-in-hand", name: "Product in hand", tagline: "A UGC-style ad of someone using your product", group: "marketing", tags: ["ugc", "ad", "featured"],
    aspect: "9:16", pace: "music", style: "phone-lofi", inputs: [product, { ...character, required: false, label: "Who holds it" }],
    scenes: [
      { prompt: "STAR holds PRODUCT up to the phone camera in a bright kitchen and smiles; selfie angle.", seconds: 5 },
      { prompt: "STAR uses PRODUCT naturally on a sunny balcony; handheld phone camera.", seconds: 5 },
      { prompt: "Close-up of STAR's hand placing PRODUCT on a table as they give a thumbs up; phone camera.", seconds: 5 },
    ],
  },
  {
    id: "app-promo", name: "App promo", tagline: "A creator shows off your app, thumbnail-style", group: "marketing", tags: ["ugc", "ad", "app"],
    aspect: "9:16", pace: "hype", style: "phone-lofi", inputs: [{ ...product, label: "Your app screen", hint: "A screenshot of the screen to show off." }, { ...character, required: false, label: "Who shows it" }],
    scenes: [
      { prompt: "STAR holds a phone showing PRODUCT up to the camera in a room lit by purple neon and points at it, excited; selfie angle, quick push-in.", seconds: 5 },
      { prompt: "Close-up of the phone screen showing PRODUCT as STAR's finger taps the glowing button; handheld phone camera.", seconds: 5 },
      { prompt: "STAR reacts with an amazed face and a thumbs up, phone with PRODUCT in hand; phone camera, slight shake.", seconds: 5 },
    ],
  },
  {
    id: "fashion-spot", name: "Fashion spot", tagline: "A high-end commercial of your model in your piece", group: "marketing", tags: ["fashion", "ad"],
    aspect: "9:16", pace: "music", style: "cinematic", inputs: [character, { id: "outfit", label: "Your piece", kind: "image", required: true, hint: "The clothing item, flat or on a hanger." }, song(false)],
    scenes: [
      { prompt: "STAR wearing OUTFIT walks toward the camera in a white studio, fabric moving; slow-motion tracking.", seconds: 5 },
      { prompt: "Close-up of OUTFIT's fabric and details on STAR as they turn; slow orbit.", seconds: 5 },
      { prompt: "STAR in OUTFIT strikes a final pose against a bold colour backdrop; push-in, magazine framing.", seconds: 5 },
    ],
  },
];

const templateById = (id: string) => TEMPLATES.find((t) => t.id === id) ?? null;

/** The cast a template's picture inputs make, in the order its prompts name them. */
function castOf(template: Template, inputs: Record<string, string>) {
  return template.inputs.filter((i) => i.kind === "image" && inputs[i.id]).map((i) => ({ ...CAST[i.id as "character" | "product" | "outfit"], image: inputs[i.id] }));
}

/** A scene's prompt with only the names it was given (a missing optional person becomes "someone"). */
function sceneFor(t: TemplateScene, names: string[], seconds: number, extra: Partial<SlopScene> = {}): SlopScene {
  const used = ["STAR", "PRODUCT", "OUTFIT"].filter((n) => t.prompt.includes(n) && names.includes(n));
  const named = names.includes("STAR") ? t.prompt : t.prompt.replaceAll("STAR's", "someone's").replaceAll("STAR", "someone");
  const prompt = (named.charAt(0).toUpperCase() + named.slice(1)).slice(0, 600);
  return { prompt, seconds, ...(used.length ? { with: used } : {}), ...extra };
}

/** The template's estimated price without a song (the quote gives the exact one). */
async function estimate(env: Env, template: Template): Promise<number> {
  const model = await videoModel(env);
  const names = template.inputs.filter((i) => i.kind === "image" && i.required).map((i) => CAST[i.id as "character" | "product" | "outfit"].name);
  return template.scenes.reduce((total, s) => total + sceneCredits(env, sceneFor(s, names, s.seconds), model), 0);
}

export async function listTemplates(env: Env) {
  const previews = new Map((await env.DB.prepare("SELECT p.template_id, m.id, m.ext FROM template_previews p JOIN media m ON m.id = p.media_id").all<{ template_id: string; id: string; ext: string }>()).results.map((r) => [r.template_id, r]));
  return Promise.all(TEMPLATES.map(async (t) => {
    const preview = previews.get(t.id);
    return {
      id: t.id, name: t.name, tagline: t.tagline, group: t.group, tags: t.tags, aspect: t.aspect,
      style: styleById(t.style ?? undefined)?.name ?? null,
      inputs: t.inputs.map(({ id, label, kind, required, hint }) => ({ id, label, kind, required, hint })),
      seconds: t.scenes.reduce((a, s) => a + s.seconds, 0),
      credits: await estimate(env, t),
      preview: preview ? await fileLink(env, "", preview) : null,
      // A still made for the card (cloud/web/templates), shown until and behind the preview video.
      poster: `/templates/${t.id}.webp`,
    };
  }));
}

const tryInput = z.object({ inputs: z.record(z.string(), z.string()), model: z.string().max(100).nullish() }).strict();

/** "Try template": the person's inputs make a plan from the recipe, quoted at its exact price (nothing is spent). */
export async function tryTemplate(env: Env, key: Key, id: string, input: unknown, origin: string) {
  const template = templateById(id);
  if (!template) throw new HttpError(404, "not_found", `no template ${id}`);
  const parsed = tryInput.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "invalid_request", "body must be { inputs: { character?, product?, outfit?, song? } } with media refs");
  const inputs: Record<string, string> = {};
  for (const want of template.inputs) {
    const given = parsed.data.inputs[want.id];
    if (!given) {
      if (want.required) throw new HttpError(400, "missing_input", `${template.name} needs ${want.label.toLowerCase()}`);
      continue;
    }
    inputs[want.id] = `media:${(await ownMedia(env, key, given, want.kind)).id}`;
  }
  const cast = castOf(template, inputs);
  const names = cast.map((c) => c.name);
  const title = template.name;
  let plan: SlopPlan;
  if (inputs.song) {
    // With a song, the planner finds its best part and cuts the scenes on its bars; the recipe gives each its shot.
    const planned = await planReel(env, key, { cast, song: inputs.song, seconds: template.scenes.reduce((a, s) => a + s.seconds, 0), aspect: template.aspect, pace: template.pace, title, ...(template.style ? { style: template.style } : {}) });
    plan = {
      ...planned.plan,
      scenes: planned.plan.scenes.map((s, i) => {
        const shot = template.scenes[i % template.scenes.length];
        const sings = Boolean(shot.sing && names.includes("STAR"));
        return sceneFor(shot, names, s.seconds, { ...(s.cut === undefined ? {} : { cut: s.cut }), ...(s.line ? { line: s.line } : {}), ...(sings ? { lipSync: true, singer: "STAR" } : {}) });
      }),
    };
  } else {
    if (template.scenes.some((s) => s.sing)) throw new HttpError(400, "missing_input", `${template.name} needs your song`);
    plan = { title, aspect: template.aspect, song: null, cast, scenes: template.scenes.map((s) => sceneFor(s, names, s.seconds)), ...(template.style ? { style: template.style } : {}) };
  }
  // A scene names no one when its only reference was an optional input left out: give it the first picture.
  const fallback = cast[0]?.image;
  plan = { ...plan, scenes: plan.scenes.map((s) => (s.with?.length || s.image || !fallback ? s : { ...s, image: fallback })) };
  const reel = await quote(env, key, { ...plan, cast }, origin, parsed.data.model ?? null);
  await env.DB.prepare("INSERT OR IGNORE INTO template_runs (reel_id, template_id, created_at) VALUES (?, ?, ?)").bind(reel.id, template.id, now()).run();
  return { reel: { ...reel, templateId: template.id }, template: template.id };
}

/** Whether this key belongs to one of the studio's operators (OPERATOR_EMAILS). */
export async function isOperatorAccount(env: Env, key: Key): Promise<boolean> {
  const allowed = (env.OPERATOR_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length || !key.accountId) return false;
  const row = await env.DB.prepare("SELECT email FROM accounts WHERE id = ?").bind(key.accountId).first<{ email: string }>();
  return Boolean(row && allowed.includes(row.email.toLowerCase()));
}

/** An operator, signed in on the site, makes their own finished template reel that template's preview. */
export async function setOwnPreview(env: Env, key: Key, reelId: string) {
  if (!(await isOperatorAccount(env, key))) throw new HttpError(403, "operator_only", "only the studio's operators set template previews");
  const run = await env.DB.prepare("SELECT t.template_id FROM template_runs t JOIN reels r ON r.id = t.reel_id WHERE t.reel_id = ? AND r.key_id = ?").bind(reelId, key.id).first<{ template_id: string }>();
  if (!run) throw new HttpError(404, "not_found", `reel ${reelId} is not one of your template reels`);
  return setPreview(env, run.template_id, reelId);
}

/** The operator sets a template's preview to one of their finished reels. */
export async function setPreview(env: Env, id: string, reelId: string) {
  if (!templateById(id)) throw new HttpError(404, "not_found", `no template ${id}`);
  const reel = await env.DB.prepare("SELECT video_media FROM reels WHERE id = ? AND status = 'succeeded'").bind(reelId).first<{ video_media: string | null }>();
  if (!reel?.video_media) throw new HttpError(409, "not_ready", `reel ${reelId} has no finished video`);
  await env.DB.prepare("INSERT INTO template_previews (template_id, media_id, reel_id, set_at) VALUES (?, ?, ?, ?) ON CONFLICT (template_id) DO UPDATE SET media_id = excluded.media_id, reel_id = excluded.reel_id, set_at = excluded.set_at")
    .bind(id, reel.video_media, reelId, now()).run();
  return { template: id, preview: reel.video_media };
}
