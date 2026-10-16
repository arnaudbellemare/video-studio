// The "How to make an AI ___ video" guides (one per popular format, each built on its template), read by
// build-seo.ts. Written for people and for AI assistants answering the same question: what the format is, how to
// make it here step by step, what makes it work, and ideas to start from. Keep claims to what the studio does.

export type Guide = {
  slug: string;
  template: string;
  title: string;
  /** What someone would type or ask, used in the page's description. */
  query: string;
  intro: string;
  /** What to use as the picture, specific to the format. */
  photo: string;
  tips: string[];
  ideas: string[];
};

export const GUIDES: Guide[] = [
  {
    slug: "ai-cat-soap-opera-video", template: "cat-soap", title: "How to make an AI cat soap opera video",
    query: "make an AI cat soap opera video",
    intro: "The cat soap opera is a short melodrama where every character is a cat: a tearful kitchen scene, a stare out of a rainy window, a dramatic return in sunglasses. It works because the acting is completely serious and the cast is completely cats.",
    photo: "A clear photo of the person, pet or character who plays the lead. Front-facing, good light and one subject in frame give the most recognisable cat version.",
    tips: [
      "Keep the drama straight: the joke lands when nobody in the video knows it is funny.",
      "Three scenes is the sweet spot: the betrayal, the sad moment, the comeback.",
      "Add a slow, sad piano or telenovela track as the song and the cuts follow it.",
      "Post it with on-screen captions in the comments' voice (\"she did NOT deserve that\").",
    ],
    ideas: ["Your cat finds out the treats were for the dog", "A boss cat fires the intern cat, then regrets it", "Twin cats separated at birth meet at a family dinner"],
  },
  {
    slug: "ai-baby-podcast-video", template: "baby-podcast", title: "How to make an AI baby podcast video",
    query: "make an AI baby podcast video",
    intro: "The baby podcast format shows a toddler version of someone hosting a very serious podcast: studio microphone, headphones, deep opinions about naps and snacks. The contrast between the setting and the host is the whole joke.",
    photo: "A front-facing photo of the adult who becomes the toddler host. Clear face, neutral expression; the studio turns it into a baby version of them.",
    tips: [
      "Pick a topic adults argue about and give it to the baby: crypto, gym splits, dating apps.",
      "The template already has the sceptical co-host and the mic-drop ending; your topic goes in the caption.",
      "Pair it with a talking-avatar clip if you want the baby to say your exact script.",
      "Title it like a real episode (\"Ep. 47: why I stopped crawling\").",
    ],
    ideas: ["A baby financial advisor explains why the piggy bank is overvalued", "Two baby hosts disagree about bedtime", "A baby life coach on morning routines"],
  },
  {
    slug: "ai-brainrot-video", template: "brainrot-hybrid", title: "How to make an AI brainrot video",
    query: "make an AI brainrot video",
    intro: "Brainrot videos fuse a character with something absurd (a snack, an object, an animal) and play it with full confidence. The hybrid creature is the hook; fast cuts and a loud track keep people watching.",
    photo: "A photo of the character you want fused. Pets, mascots and people all work; a plain background helps the model keep their face.",
    tips: [
      "The template fuses your character with a croissant; for another snack or object, describe the video to the director in the chat instead.",
      "Use the fast pace and a short, loud song so every scene lands on a beat.",
      "Keep it short: 10 to 15 seconds is plenty for this format.",
      "Give the creature a name in the caption; recurring characters build a following.",
    ],
    ideas: ["Your dog as a croissant that refuses to be eaten", "A friend fused with an energy drink can", "A cat-sushi hybrid running a food truck"],
  },
  {
    slug: "ai-bigfoot-vlog-video", template: "bigfoot-vlog", title: "How to make an AI Bigfoot vlog video",
    query: "make an AI Bigfoot vlog video",
    intro: "The Bigfoot vlog is a selfie-stick vlog in a misty pine forest that keeps getting photobombed by Bigfoot, who freezes behind a tree when spotted. It borrows the look of real vlogs, which is what makes the photobomb funny.",
    photo: "A selfie-style photo of the vlogger, ideally outdoors, at arm's length. It matches the handheld look the template is written for.",
    tips: [
      "The template ends with the two of them taking a selfie together; post it as the payoff, not the thumbnail.",
      "The vertical 9:16 shape and handheld camera moves already match real vlogs.",
      "Add birdsong or a light acoustic track for the cosy-vlog contrast.",
      "Caption it like a real travel vlog and let the comments find Bigfoot.",
    ],
    ideas: ["A morning hike where Bigfoot keeps stealing the trail mix", "A camping cooking vlog with a hungry guest", "A meditation video with an uninvited participant"],
  },
  {
    slug: "ai-street-interview-video", template: "street-interview", title: "How to make an AI street interview video",
    query: "make an AI street interview video",
    intro: "The AI street interview copies the man-on-the-street format: a big fuzzy microphone on a busy sidewalk, wild hand gestures, and a walk-off mid-question. People recognise the format instantly, so the answer is all you need to land.",
    photo: "A photo of the person being interviewed, front-facing and clearly lit. A casual, everyday look sells the street setting.",
    tips: [
      "Write the question as the hook in the caption, so viewers stay for the answer.",
      "Want them to say exact words? Make a talking avatar with your script instead.",
      "The handheld news-camera look is already in the template; you only bring the face and the question.",
      "Series work well: same question, a different character every day.",
    ],
    ideas: ["\"What's the most you've spent on a sandwich?\"", "\"Rate your landlord out of ten\"", "\"What would you do with a free afternoon?\" (the answer is unhinged)"],
  },
  {
    slug: "ai-dog-ceo-video", template: "dog-ceo", title: "How to make an AI dog CEO video",
    query: "make an AI dog CEO video",
    intro: "The dog CEO is a dog in a tailored suit running a company: leading a boardroom meeting with a paw on the chart, signing a deal with a paw print, spinning in a leather chair over the city. Corporate seriousness plus a dog is a reliable laugh, and it doubles as a playful brand video.",
    photo: "A clear photo of the dog (or a person or mascot who becomes the dog). Head and face visible, plain background.",
    tips: [
      "Use your own dog: owners sharing their pet's \"promotion\" spreads well.",
      "For a brand version (your product in the boardroom), describe it to the director in the chat.",
      "A punchy corporate-motivational track fits the cuts.",
      "Caption it with a fake job title (\"Chief Treat Officer\").",
    ],
    ideas: ["The dog announces mandatory nap time for all staff", "A quarterly review where the only metric is walks", "The dog CEO fires the vacuum cleaner"],
  },
  {
    slug: "ai-ugc-product-ad", template: "product-in-hand", title: "How to make an AI UGC product ad",
    query: "make an AI UGC product ad video",
    intro: "A UGC-style ad looks like a customer filmed it on their phone: the product held up in a bright kitchen, used on a sunny balcony, set down with a thumbs up. It feels native on TikTok and Reels in a way that polished studio ads often do not.",
    photo: "Your product on a plain background, well lit, label facing the camera; the clearer the packaging, the more faithfully it comes out. Optionally, a photo of who holds it.",
    tips: [
      "Show the product in use within the first second: that is where people decide to keep watching.",
      "Make two or three versions with different settings and post the one that performs.",
      "For a creator talking about it, add a talking avatar with your script and a consented photo.",
      "Keep claims honest on screen; the video is an ad, label it like one where platforms ask.",
    ],
    ideas: ["A morning coffee routine featuring your can or bottle", "Unboxing on a kitchen counter", "Your product in a gym bag, pulled out mid-workout"],
  },
  {
    slug: "ai-music-video", template: "music-video-star", title: "How to make an AI music video for your song",
    query: "make an AI music video for my song",
    intro: "This makes a short music video where you (or your character) sing your own song: spotlight shots, a rain-wet street at night, a rooftop at golden hour, cut on the beat. The studio reads the song first, so scenes change with the music and the singing shots move with the lyrics.",
    photo: "A front-facing photo of the singer, face clearly visible. It is used as the reference for every shot, so pick one that looks like the artist you want on screen.",
    tips: [
      "Upload the song: it is required here, and the cuts follow its bars.",
      "Choose the strongest 15 to 20 seconds (usually the hook) rather than the intro.",
      "Use it as a teaser for a release, then make one per single.",
      "Only use music you have the rights to; the video carries the audio you upload.",
    ],
    ideas: ["A teaser for your next single's chorus", "A lyric moment acted out in three locations", "A cover performance with your character as the singer"],
  },
];
