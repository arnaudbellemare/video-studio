// The "How to make an AI ___ video" guides (one per popular format, each built on its template), read by
// build-seo.ts. Written for people and for AI assistants answering the same question. Every tip under `tips` is
// something the person can actually do in the studio with that template (its real inputs: song only where the
// template takes one); posting advice is kept apart in `post`; `ideas` are prompts to paste into the director
// for a version of their own, since a template's scenes are fixed.

export type Guide = {
  slug: string;
  template: string;
  title: string;
  intro: string;
  /** What to use as the picture, specific to the format. */
  photo: string;
  /** What the person controls in the studio for a better result. */
  tips: string[];
  /** For when they post it (outside slop/acc). */
  post: string[];
  /** Prompts for the director chat: their own story in this format. */
  ideas: string[];
};

export const GUIDES: Guide[] = [
  {
    slug: "ai-cat-soap-opera-video", template: "cat-soap", title: "How to make an AI cat soap opera video",
    intro: "The cat soap opera is a short melodrama where every character is a cat: a tearful kitchen scene, a stare out of a rainy window, a dramatic return in sunglasses. It works because the acting is completely serious and the cast is completely cats.",
    photo: "A clear photo of the person, pet or character who plays the lead. Front-facing, good light and one subject in frame give the most recognisable cat version.",
    tips: [
      "The photo is the only thing this template needs, so it decides the result: one face, sharp, well lit.",
      "Starring your own pet? Use a photo that shows its face and markings clearly.",
      "The scenes, the slow pace and the cinematic look come with the template; you only add the lead.",
    ],
    post: ["Add a caption in the voice of the comments (\"she did NOT deserve that\").", "Post the three-scene cut as is: setup, sad moment, comeback is already the arc."],
    ideas: ["A cat soap opera where my cat finds out the treats were for the dog, three scenes, melodramatic", "Two rival cats at a family dinner, one spills the tea, slow dramatic push-ins", "A boss cat fires the intern cat, then begs them to come back"],
  },
  {
    slug: "ai-baby-podcast-video", template: "baby-podcast", title: "How to make an AI baby podcast video",
    intro: "The baby podcast format shows a toddler version of someone hosting a very serious podcast: neon studio, big microphone, a sceptical co-host, a mic-drop ending with a juice box. The contrast between the setting and the host is the whole joke.",
    photo: "A front-facing photo of the adult who becomes the toddler host. Clear face, neutral expression; the studio turns it into a baby version of them.",
    tips: [
      "Optional: add a song and the three scenes are cut on its beat; leave it out for a plain cut.",
      "Pick the photo of whoever the joke is about: the baby keeps their face.",
      "Want the baby to say exact words? Use Talking avatar on the Templates tab with your script and a consented photo.",
    ],
    post: ["Title it like a real episode (\"Ep. 47: why I stopped crawling\").", "Put the hot take in the caption; the video is the reaction."],
    ideas: ["A baby podcast where a toddler explains why the piggy bank is overvalued", "Two toddler hosts argue about bedtime, one storms off", "A baby life coach reviews morning routines, very serious"],
  },
  {
    slug: "ai-brainrot-video", template: "brainrot-hybrid", title: "How to make an AI brainrot video",
    intro: "Brainrot videos fuse a character with something absurd and play it with full confidence. This template makes your character half croissant: strutting a tropical beach in chunky sneakers, posing for staring seagulls, diving into the sea in slow motion.",
    photo: "A photo of the character to fuse. Pets, mascots and people all work; a plain background helps the model keep their face.",
    tips: [
      "Optional: add a short, loud song and the fast cuts land on its beat.",
      "This template's hybrid is always a croissant; for another snack or object, ask the director (ideas below).",
      "A pet or mascot photo usually reads better as a hybrid than a person.",
    ],
    post: ["Give the creature a name in the caption; recurring characters build a following.", "Keep the first second on the creature: it is the hook."],
    ideas: ["A brainrot video of my dog fused with an energy drink can, skateboarding through a city, fast cuts", "My cat as a sushi roll running a food truck, three scenes, hype pace", "A friend fused with a rubber duck, giving a TED talk"],
  },
  {
    slug: "ai-bigfoot-vlog-video", template: "bigfoot-vlog", title: "How to make an AI Bigfoot vlog video",
    intro: "The Bigfoot vlog is a selfie-stick vlog in a misty pine forest that keeps getting photobombed by Bigfoot, who freezes behind a tree when spotted, then joins for a selfie at the end. It borrows the look of real vlogs, which is what makes the photobomb funny.",
    photo: "A selfie-style photo of the vlogger, ideally outdoors at arm's length. It matches the phone-camera look the template is written for.",
    tips: [
      "Optional: add a light acoustic or birdsong track for the cosy-vlog contrast.",
      "Use a real selfie: the template shoots everything as if on a front phone camera.",
      "The phone lo-fi look and the vertical shape come with the template.",
    ],
    post: ["Caption it like an ordinary hiking vlog and let the comments find Bigfoot.", "Keep the end selfie as the payoff, not the thumbnail."],
    ideas: ["A camping cooking vlog where Bigfoot keeps stealing the food, phone camera", "A morning meditation in the woods with an uninvited Bigfoot, three scenes", "A trail run vlog where Bigfoot overtakes me"],
  },
  {
    slug: "ai-street-interview-video", template: "street-interview", title: "How to make an AI street interview video",
    intro: "The AI street interview copies the man-on-the-street format: a big fuzzy microphone on a busy sidewalk, wild hand gestures, a walk-off mid-question and a comeback for one more thing. People recognise the format instantly.",
    photo: "A photo of the person being interviewed, front-facing and clearly lit. A casual, everyday look sells the street setting.",
    tips: [
      "Optional: add a song and the cuts follow its beat.",
      "The handheld news-camera look is built in; you only bring the face.",
      "These scenes are acted, not spoken. For a real spoken answer, use Talking avatar with your script and a consented photo.",
    ],
    post: ["Put the question on screen or in the caption so viewers stay for the answer.", "Same question, a different character every day makes an easy series."],
    ideas: ["A street interview where the person is asked to rate their landlord and walks off furious", "A street interview about the most expensive sandwich they ever bought, wild gestures", "A street interview with a confused tourist asked about the local football team"],
  },
  {
    slug: "ai-dog-ceo-video", template: "dog-ceo", title: "How to make an AI dog CEO video",
    intro: "The dog CEO is a dog in a tailored suit running a company: leading a boardroom meeting with a paw on the chart, signing a deal with a paw print, spinning in a leather chair over the city. Corporate seriousness plus a dog is a reliable laugh, and it doubles as a playful brand video.",
    photo: "A clear photo of the dog (or a person or mascot who becomes the dog). Head and face visible, plain background.",
    tips: [
      "Use your own dog: owners sharing their pet's \"promotion\" is the format.",
      "Optional: a punchy corporate-motivational song and the cuts land on its beat.",
      "For your product or logo in the boardroom, ask the director instead (ideas below).",
    ],
    post: ["Give the dog a fake job title in the caption (\"Chief Treat Officer\").", "Brands: post it as a company announcement, deadpan."],
    ideas: ["A dog CEO presents our new product (my product photo) to a boardroom of confused executives", "A dog CEO announces mandatory nap time for all staff, three scenes", "A dog CEO fires the vacuum cleaner, dramatic"],
  },
  {
    slug: "ai-ugc-product-ad", template: "product-in-hand", title: "How to make an AI UGC product ad",
    intro: "A UGC-style ad looks like a customer filmed it on their phone. This template holds your product up to the camera in a bright kitchen, uses it on a sunny balcony, and sets it down with a thumbs up, all in a phone lo-fi look that feels native on TikTok and Reels.",
    photo: "Your product on a plain background, well lit, label facing the camera; the clearer the packaging, the more faithfully it comes out. Optionally, a photo of who holds it.",
    tips: [
      "The product photo matters most: plain background, label readable, no hands or clutter.",
      "Optional: add a photo of who holds it if you want a specific person in every scene.",
      "For a creator saying a script about it, use Talking avatar with a consented photo.",
    ],
    post: ["Make two or three versions and keep the one that performs.", "Label it as an ad where the platform asks for it."],
    ideas: ["A UGC ad of someone unboxing my product on a kitchen counter, phone camera, three scenes", "A gym bag reveal: my product pulled out mid-workout, handheld", "A morning routine with my product on the bathroom shelf, soft daylight"],
  },
  {
    slug: "ai-music-video", template: "music-video-star", title: "How to make an AI music video for your song",
    intro: "This makes a short music video of you (or your character) singing your own song: a single spotlight, a rain-wet street at night, a rooftop at golden hour and a close-up on the last line. The studio reads the song first, so scenes change with the music and the singing shots move with it.",
    photo: "A front-facing photo of the singer, face clearly visible. It is the reference for every shot, so pick one that looks like the artist you want on screen.",
    tips: [
      "The song is required: upload the track and the four scenes are cut to its bars.",
      "Start from the hook: the video takes about 24 seconds of the song.",
      "Use music you have the rights to; the video carries the audio you upload.",
    ],
    post: ["Post it as a teaser before the release, then one per single.", "Put the song title and link in the caption."],
    ideas: ["A music video for my song in a neon arcade, singing to camera, cut on the beat", "My song performed on a rooftop at night, slow orbit shots", "A lo-fi bedroom performance of my song, phone camera"],
  },
];
