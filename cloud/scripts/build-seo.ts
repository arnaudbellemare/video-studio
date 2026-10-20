// What search engines and AI assistants read about slopacc.com, built from the app's own data so it never drifts:
// the studio page's <head> (description, canonical, share cards, structured data) and a plain-HTML "About" that
// needs no JavaScript; a crawlable template gallery with one page per template; sitemap.xml, robots.txt and
// llms.txt. Run by `npm run build:web` (bundled by esbuild first) on .build/public before it is synced to public/.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
// The Worker first, in its own module order (its modules import each other in a cycle that only resolves from there).
import "../src/worker.ts";
import { join } from "node:path";
import { PACKS, packBonus, packCredits } from "../src/billing.ts";
import type { Env } from "../src/env.ts";
import { TEMPLATES, type Template } from "../src/templates.ts";
import { GUIDES } from "./guides.ts";

const SITE = "https://slopacc.com";
const OUT = process.argv[2] ?? ".build/public";
const TODAY = new Date().toISOString().slice(0, 10);

/** wrangler.jsonc's vars (comments stripped outside strings), for the live pack credits and welcome credits. */
function vars(): Record<string, string> {
  const text = readFileSync("wrangler.jsonc", "utf8");
  let out = "", inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inString) { out += c; if (c === "\\") { out += text[++i]; } else if (c === '"') inString = false; continue; }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i += 1; out += "\n"; continue; }
    out += c;
  }
  return (JSON.parse(out.replace(/,(\s*[}\]])/g, "$1")) as { vars: Record<string, string> }).vars;
}
const env = vars() as unknown as Env;
const welcome = Math.floor(Number(env.SIGNUP_CREDITS) || 0);
const packs = PACKS.map((p) => ({ ...p, dollars: p.cents / 100, credits: packCredits(env, p.cents, p.id), bonus: packBonus(env, p.id) }));

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n: number) => n.toLocaleString("en-US");
const seconds = (t: Template) => t.scenes.reduce((a, s) => a + s.seconds, 0);
const needs = (t: Template) => t.inputs.map((i) => `${i.label.toLowerCase()}${i.required ? "" : " (optional)"}`).join(", ");
const shape = (t: Template) => ({ "9:16": "vertical 9:16", "16:9": "wide 16:9", "1:1": "square 1:1" })[t.aspect];
/** A scene's prompt for people: the cast names read as "your character" and so on, the first letter capitalised. */
const sentence = (prompt: string) => {
  const said = prompt.replace(/\b(STAR|PRODUCT|OUTFIT)\b/g, (m) => ({ STAR: "your character", PRODUCT: "your product", OUTFIT: "the outfit" })[m] as string);
  return said.charAt(0).toUpperCase() + said.slice(1);
};
const jsonLd = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

const DESCRIPTION = "slop/acc is an AI video studio for memes, UGC and short marketing videos: pick a template or describe an idea, add your character, product or song, see the exact price, and get a finished vertical video.";

const FAQ: [string, string][] = [
  ["What is slop/acc?", "An AI video studio in the browser for meme videos, UGC-style ads and short marketing clips. You start from one of its templates or describe an idea to its director, add a photo of your character or product (and a song if you want it cut to the beat), and it makes every scene with an AI video model and cuts them into one video."],
  ["How much does a video cost?", `You pay with credits: 1 credit is 1 cent. Packs are ${packs.map((p) => `$${p.dollars} for ${fmt(p.credits)} credits`).join(", ")}. Most videos cost between about 10 and 45 credits a second depending on the model, and you always see the exact price of a video before you approve it; nothing is charged for a quote.${welcome ? ` Sign in with Google and you get ${welcome} free credits to try it.` : ""}`],
  ["Which AI video models does it use?", "It picks a model for each scene automatically, or you choose one: Hailuo, Kling, Veo, Runway, Wan and Grok Imagine, through OpenRouter."],
  ["Can I put my own face or product in a video?", "Yes: your character, product or outfit goes in as a reference picture. Talking videos and face swaps of a real person need that person's consent, ticked for that photo, and public figures are refused."],
  ["What happens if a scene fails?", "A scene that fails or that the model refuses is refunded automatically, so you only pay for scenes that were made."],
  ["Can I use it from Claude, Cursor or another AI app?", "Yes. slop/acc has an MCP server at https://slopacc.com/mcp: connect it with your own key and an AI app can browse templates, get free quotes, and make videos you approved."],
  ["Do I need to know how to edit video?", "No. Templates come with the scenes, camera moves, pacing and style already written; you add your pictures and approve the price."],
];

/** The studio page: a full <head> and an About section that reads without JavaScript. */
function studioPage(): void {
  const path = join(OUT, "index.html");
  let html = readFileSync(path, "utf8");
  const head = [
    `<title>slop/acc · AI meme, UGC and marketing video studio</title>`,
    `<meta name="description" content="${esc(DESCRIPTION)}">`,
    `<link rel="canonical" href="${SITE}/">`,
    `<link rel="icon" href="/favicon.ico" sizes="48x48">`,
    `<link rel="icon" href="/icon.svg" type="image/svg+xml">`,
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
    `<link rel="manifest" href="/site.webmanifest">`,
    `<meta name="theme-color" content="#16171a">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="slop/acc">`,
    `<meta property="og:title" content="slop/acc · AI meme, UGC and marketing video studio">`,
    `<meta property="og:description" content="${esc(DESCRIPTION)}">`,
    `<meta property="og:url" content="${SITE}/">`,
    `<meta property="og:image" content="${SITE}/og.jpg">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="slop/acc: AI video templates">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    jsonLd({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "Organization", "@id": `${SITE}/#org`, name: "slop/acc", url: `${SITE}/`, logo: `${SITE}/apple-touch-icon.png` },
        { "@type": "WebSite", "@id": `${SITE}/#site`, name: "slop/acc", url: `${SITE}/`, publisher: { "@id": `${SITE}/#org` } },
        {
          "@type": "WebApplication", name: "slop/acc", url: `${SITE}/`, applicationCategory: "MultimediaApplication", operatingSystem: "Web browser",
          description: DESCRIPTION, publisher: { "@id": `${SITE}/#org` },
          offers: { "@type": "AggregateOffer", priceCurrency: "USD", lowPrice: Math.min(...packs.map((p) => p.dollars)), highPrice: Math.max(...packs.map((p) => p.dollars)), offerCount: packs.length },
        },
        { "@type": "FAQPage", mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
      ],
    }),
  ].join("\n");
  html = html.replace(/<title>slop\/acc<\/title>\n<link rel="icon"[^\n]*\n/, `${head}\n`);
  if (!html.includes('rel="canonical"')) throw new Error("build-seo: the studio page's <title> and icon lines changed; update studioPage()");
  const featured = TEMPLATES.slice(0, 12);
  const models = ["Hailuo", "Kling", "Veo", "Runway", "Wan", "Grok Imagine"];
  const steps: [string, string][] = [
    ["Pick a template", `${TEMPLATES.length} ready-made formats, or tell the director what you want.`],
    ["Add your pictures", "Your character, product or outfit, or a starter cast member. A song if it should cut on the beat."],
    ["See the price", "Every scene is priced before anything is paid. A scene that fails is refunded."],
    ["Get the video", "Each scene is made by an AI video model and cut into one vertical video in your browser."],
  ];
  const about = `<section class="about" id="about" aria-labelledby="about-h">
<p class="about-kicker">slop/acc</p>
<h2 id="about-h">AI videos for memes, UGC and marketing</h2>
<p class="about-lede">${esc(DESCRIPTION)}</p>
<div class="about-models" aria-label="Video models">${models.map((m) => `<span>${m}</span>`).join("")}</div>

<h3>How it works</h3>
<ol class="about-steps">${steps.map(([title, text], i) => `<li><span class="about-num">${String(i + 1).padStart(2, "0")}</span><strong>${title}</strong><span>${esc(text)}</span></li>`).join("")}</ol>

<div class="about-head"><h3>Templates</h3><a href="/templates/">All ${TEMPLATES.length} →</a></div>
<ul class="about-tpl">${featured.map((t) => `<li><a href="/templates/${t.id}/"><img src="/templates/${t.id}.webp" alt="" width="576" height="1008" loading="lazy" decoding="async"><strong>${esc(t.name)}</strong><span>${esc(t.tagline)}</span></a></li>`).join("")}</ul>
<p class="about-more"><a href="/guides/">How-to guides</a> for the formats people ask about most.</p>

<h3>Pricing</h3>
<ul class="about-packs">${packs.map((p) => `<li><span class="about-price">$${p.dollars}</span><span>${fmt(p.credits)} credits</span>${p.bonus ? `<em>+${p.bonus}% bonus</em>` : ""}</li>`).join("")}</ul>
<p class="about-note">1 credit = 1 cent. Most videos cost about 10 to 45 credits a second, depending on the model.${welcome ? ` <strong>${welcome} free credits</strong> when you sign in with Google.` : ""} No subscription.</p>

<h3>Questions</h3>
<div class="about-faq">${FAQ.map(([q, a], i) => `<details${i === 0 ? " open" : ""}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>
</section>
`;
  html = html.replace('<footer class="legal">', `${about}<footer class="legal"><a href="/templates/">Templates</a><a href="/guides/">Guides</a>`);
  writeFileSync(path, html);
}

const pageHead = (title: string, description: string, url: string, image: string | null, extra = "") => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#16171a">
<meta property="og:type" content="website">
<meta property="og:site_name" content="slop/acc">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image ?? `${SITE}/og.jpg`}">
<meta name="twitter:card" content="${image ? "summary" : "summary_large_image"}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist+Pixel&family=Inter:wght@400;500;600&display=swap">
<link rel="stylesheet" href="/legal.css">
<link rel="stylesheet" href="/site.css">
${extra}
</head>
<body>
<main>
<a class="home" href="/">← slop/acc</a>
`;
const pageFoot = `<footer><a href="/">Studio</a><a href="/templates/">Templates</a><a href="/guides/">Guides</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/refunds">Refunds</a><a href="/contact">Contact</a></footer>
</main>
</body>
</html>
`;
const crumbs = (items: [string, string][]) => jsonLd({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });

/** The gallery and one page per template. */
function templatePages(): void {
  const groups: [Template["group"], string][] = [["slop", "Meme and slop formats"], ["marketing", "Marketing and UGC"]];
  const card = (t: Template) => `<li><a href="/templates/${t.id}/"><img src="/templates/${t.id}.webp" alt="${esc(`${t.name}: ${t.tagline}`)}" width="576" height="1008" loading="lazy" decoding="async"><strong>${esc(t.name)}</strong><span>${esc(t.tagline)}</span></a></li>`;
  const gallery = pageHead(`AI video templates · slop/acc`, `${TEMPLATES.length} AI video templates for memes, UGC and marketing: add your character, product or song and get a finished vertical video.`, `${SITE}/templates/`, null,
    crumbs([["slop/acc", `${SITE}/`], ["Templates", `${SITE}/templates/`]]) +
    jsonLd({ "@context": "https://schema.org", "@type": "ItemList", itemListElement: TEMPLATES.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/templates/${t.id}/`, name: t.name })) })) +
    `<h1>AI video templates</h1>
<p class="sub">${TEMPLATES.length} ready-made formats. Add your pictures (and a song if you like), see the exact price, approve, and get the video.</p>
${groups.map(([g, title]) => `<h2>${title}</h2><ul class="tpl-cards">${TEMPLATES.filter((t) => t.group === g).map(card).join("")}</ul>`).join("\n")}
<p><a class="cta" href="/">Open the studio</a></p>
` + pageFoot;
  mkdirSync(join(OUT, "templates"), { recursive: true });
  writeFileSync(join(OUT, "templates", "index.html"), gallery);
  for (const t of TEMPLATES) {
    const description = `${t.tagline}. An AI video template on slop/acc: add ${needs(t)}, and get a ${seconds(t)}-second ${shape(t)} video in ${t.scenes.length} scenes.`;
    const others = TEMPLATES.filter((o) => o.id !== t.id && o.group === t.group).slice(0, 6);
    const page = pageHead(`${t.name} AI video template · slop/acc`, description, `${SITE}/templates/${t.id}/`, `${SITE}/templates/${t.id}.webp`,
      crumbs([["slop/acc", `${SITE}/`], ["Templates", `${SITE}/templates/`], [t.name, `${SITE}/templates/${t.id}/`]])) +
      `<div class="top">
<img class="poster" src="/templates/${t.id}.webp" alt="${esc(`${t.name}: ${t.tagline}`)}" width="576" height="1008">
<div>
<p class="eyebrow">Template · ${t.group === "marketing" ? "marketing and UGC" : "meme and slop"}</p>
<h1>${esc(t.name)}</h1>
<p class="sub">${esc(t.tagline)}.</p>
<ul class="facts"><li><b>${seconds(t)} s</b>${shape(t)}</li><li><b>${t.scenes.length}</b>scenes</li><li><b>${t.inputs.filter((i) => i.required).length}</b>${t.inputs.filter((i) => i.required).length === 1 ? "picture needed" : "inputs needed"}</li></ul>
<p><a class="cta" href="/?template=${t.id}">Try ${esc(t.name)}</a></p>
</div>
</div>
<section class="read">
<h2>What you add</h2>
<ul>${t.inputs.map((i) => `<li><strong>${esc(i.label)}</strong>${i.required ? "" : " (optional)"}: ${esc(i.hint)}</li>`).join("")}</ul>
<h2>The scenes</h2>
<ol>${t.scenes.map((s) => `<li>${esc(sentence(s.prompt))} <span class="muted">(${s.seconds} s)</span></li>`).join("")}</ol>
<p class="muted">Each scene is made by an AI video model with your pictures as references. You see the exact price in credits before anything is charged, and a scene that fails is refunded.</p>
${GUIDES.some((g) => g.template === t.id) ? `<p>Step by step: <a href="/guides/${(GUIDES.find((g) => g.template === t.id) as { slug: string }).slug}/">${esc((GUIDES.find((g) => g.template === t.id) as { title: string }).title)}</a></p>` : ""}
</section>
${others.length ? `<h2>More like this</h2><ul class="tpl-cards small">${others.map(card).join("")}</ul>` : ""}
` + pageFoot;
    mkdirSync(join(OUT, "templates", t.id), { recursive: true });
    writeFileSync(join(OUT, "templates", t.id, "index.html"), page);
  }
}

/** The how-to guides: an index and one page each, built on their template (scripts/guides.ts). */
function guidePages(): void {
  const byId = new Map(TEMPLATES.map((t) => [t.id, t]));
  for (const g of GUIDES) if (!byId.has(g.template)) throw new Error(`build-seo: guide ${g.slug} names no template ${g.template}`);
  const cost = (t: Template) => `about $${((seconds(t) * 10) / 100).toFixed(2)} to $${((seconds(t) * 45) / 100).toFixed(2)}`;
  mkdirSync(join(OUT, "guides"), { recursive: true });
  writeFileSync(join(OUT, "guides", "index.html"), pageHead("How to make AI meme and UGC videos · slop/acc", `Step-by-step guides to making AI videos: ${GUIDES.map((g) => g.title.replace(/^How to make an? /, "")).join(", ")}.`, `${SITE}/guides/`, null,
    crumbs([["slop/acc", `${SITE}/`], ["Guides", `${SITE}/guides/`]])) +
    `<h1>How to make AI videos</h1>
<p class="sub">Step-by-step guides for the formats people ask about most, each with its ready-made template.</p>
<ul class="tpl-cards">${GUIDES.map((g) => { const t = byId.get(g.template) as Template; return `<li><a href="/guides/${g.slug}/"><img src="/templates/${t.id}.webp" alt="${esc(t.name)}" width="576" height="1008" loading="lazy" decoding="async"><strong>${esc(g.title)}</strong><span>${esc(t.tagline)}</span></a></li>`; }).join("")}</ul>
` + pageFoot);
  for (const g of GUIDES) {
    const t = byId.get(g.template) as Template;
    const url = `${SITE}/guides/${g.slug}/`;
    const steps = [
      ["Open the template", `Go to the <a href="/templates/${t.id}/">${esc(t.name)}</a> template and press Try it (sign in with Google or an emailed code; signing in with Google gives you ${welcome} free credits).`],
      ["Add your picture", esc(g.photo)],
      ...(t.inputs.some((i) => i.id === "song") ? [["Add a song", t.inputs.find((i) => i.id === "song")?.required ? "Upload the track: the scenes are cut to its beat." : "Optional: upload a track and the scenes are cut to its beat."]] : []),
      ["Check the price and approve", `You see the exact price in credits before anything is charged; a ${seconds(t)}-second video like this one usually costs ${cost(t)}, depending on the model. A scene that fails is refunded.`],
      ["Download and post", `Each of the ${t.scenes.length} scenes is made by an AI video model and cut into one ${shape(t)} video in your browser, ready for TikTok, Reels or Shorts.`],
    ];
    const ld = jsonLd({ "@context": "https://schema.org", "@type": "HowTo", name: g.title, description: g.intro, totalTime: "PT10M",
      estimatedCost: { "@type": "MonetaryAmount", currency: "USD", minValue: (seconds(t) * 10) / 100, maxValue: (seconds(t) * 45) / 100 },
      step: steps.map(([name, text], i) => ({ "@type": "HowToStep", position: i + 1, name, text: text.replace(/<[^>]+>/g, "") })), image: `${SITE}/templates/${t.id}.webp` });
    const page = pageHead(`${g.title} · slop/acc`, `${g.title}: ${g.intro.split(". ")[0]}. Step by step, with tips and ideas.`, url, `${SITE}/templates/${t.id}.webp`,
      crumbs([["slop/acc", `${SITE}/`], ["Guides", `${SITE}/guides/`], [g.title, url]]) + ld) +
      `<div class="top">
<img class="poster" src="/templates/${t.id}.webp" alt="${esc(`${t.name}: ${t.tagline}`)}" width="576" height="1008">
<div>
<p class="eyebrow">Guide · ${esc(t.name)} template</p>
<h1>${esc(g.title)}</h1>
<p class="sub">${esc(g.intro)}</p>
<ul class="facts"><li><b>${seconds(t)} s</b>${shape(t)}</li><li><b>${t.scenes.length}</b>scenes</li><li><b>${cost(t).replace("about ", "")}</b>usual price</li></ul>
<p><a class="cta" href="/?template=${t.id}">Make one now</a></p>
</div>
</div>
<section class="read">
<h2>Step by step</h2>
<ol class="steps">${steps.map(([name, text]) => `<li><strong>${name}</strong><span>${text}</span></li>`).join("")}</ol>
<h2>Get the best result</h2>
<ul>${g.tips.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
<h2>When you post it</h2>
<ul>${g.post.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
<h2>Make your own version</h2>
<p>The template's scenes are fixed. For your own story in this format, open the studio and give the director a line like one of these, with your picture:</p>
<ul class="prompts">${g.ideas.map((x) => `<li><a href="/">"${esc(x)}"</a></li>`).join("")}</ul>
<h2>More guides</h2>
<ul class="more">${GUIDES.filter((o) => o.slug !== g.slug).map((o) => `<li><a href="/guides/${o.slug}/">${esc(o.title)}</a></li>`).join("")}</ul>
</section>
` + pageFoot;
    mkdirSync(join(OUT, "guides", g.slug), { recursive: true });
    writeFileSync(join(OUT, "guides", g.slug, "index.html"), page);
  }
}

/** sitemap.xml, robots.txt and llms.txt. */
function crawlFiles(): void {
  const urls = [`${SITE}/`, `${SITE}/templates/`, ...TEMPLATES.map((t) => `${SITE}/templates/${t.id}/`), `${SITE}/guides/`, ...GUIDES.map((g) => `${SITE}/guides/${g.slug}/`), ...["terms", "privacy", "refunds", "contact"].map((p) => `${SITE}/${p}`)];
  writeFileSync(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc><lastmod>${TODAY}</lastmod></url>`).join("\n")}
</urlset>
`);
  // Content signals (contentsignals.org): search, AI answers that cite the site, and training all allowed (owner's
// choice, 2026-10-16).
  writeFileSync(join(OUT, "robots.txt"), `User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /
Disallow: /v1/
Disallow: /mcp
Disallow: /edit/

Sitemap: ${SITE}/sitemap.xml
`);
  writeFileSync(join(OUT, "llms.txt"), `# slop/acc

> ${DESCRIPTION}

slop/acc (${SITE}) makes short AI videos in the browser: meme and "slop" formats, UGC-style ads, product videos and music videos. Each scene is generated by an AI video model (Hailuo, Kling, Veo, Runway, Wan or Grok Imagine, through OpenRouter) with the person's own pictures as references, then the scenes are cut into one video.

## Pricing

- Credits, 1 credit = 1 US cent, no subscription: ${packs.map((p) => `$${p.dollars} = ${fmt(p.credits)} credits`).join("; ")}.
- Most videos cost about 10 to 45 credits a second depending on the model; the exact price is shown before anything is charged, and failed scenes are refunded.${welcome ? `\n- Signing in with Google gives ${welcome} free credits, once.` : ""}

## Features

- ${TEMPLATES.length} templates: ${TEMPLATES.map((t) => t.name).join(", ")}.
- A director that plans a video from a description.
- Talking avatars and face swaps (recast) with the pictured person's consent; public figures are refused.
- Restyle a video in another look, or continue a clip.
- Free in-browser voices, and paid studio voices.
- An MCP server for AI apps (Claude Code, Cursor and others): ${SITE}/mcp, authenticated with the customer's own key.

## Pages

- [Studio](${SITE}/): sign in with Google or an emailed code
- [Templates](${SITE}/templates/): every template with its scenes
- [Guides](${SITE}/guides/): how to make each popular format, step by step
${GUIDES.map((g) => `- [${g.title}](${SITE}/guides/${g.slug}/)`).join("\n")}
${TEMPLATES.map((t) => `- [${t.name}](${SITE}/templates/${t.id}/): ${t.tagline}`).join("\n")}
- [Terms](${SITE}/terms), [Privacy](${SITE}/privacy), [Refunds](${SITE}/refunds), [Contact](${SITE}/contact)
`);
}

studioPage();
templatePages();
guidePages();
crawlFiles();
console.log(`build-seo: ${TEMPLATES.length} template pages, ${GUIDES.length} guides, sitemap of ${TEMPLATES.length + GUIDES.length + 7} URLs`);
