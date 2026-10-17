// What crawlers and AI assistants get, built from the app's own data: the studio page's head and plain-HTML About,
// a page per template, and sitemap.xml, robots.txt and llms.txt that list exactly those pages.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
// Every template has its poster in web/templates (the Worker's modules are not importable outside a bundle).
const TEMPLATES = readdirSync("web/templates").filter((f) => f.endsWith(".webp")).map((f) => ({ id: f.slice(0, -5) }));

let out = "";
before(() => {
  out = mkdtempSync(join(tmpdir(), "slopacc-seo-"));
  copyFileSync("web/studio/studio.html", join(out, "index.html"));
  execFileSync("npx", ["esbuild", "scripts/build-seo.ts", "--bundle", "--platform=node", "--format=esm", "--log-level=warning", "--loader:.wasm=empty", `--outfile=${join(out, "build-seo.mjs")}`]);
  execFileSync("node", [join(out, "build-seo.mjs"), out]);
});
after(() => rmSync(out, { recursive: true, force: true }));
const read = (path: string) => readFileSync(join(out, path), "utf8");

test("the studio page has a description, canonical, share card and valid structured data, and reads without JavaScript", () => {
  const html = read("index.html");
  assert.match(html, /<meta name="description" content="slop\/acc is an AI video studio/);
  assert.match(html, /<link rel="canonical" href="https:\/\/slopacc.com\/">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/slopacc.com\/og.jpg">/);
  const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1] ?? "null");
  assert.deepEqual(ld["@graph"].map((n: { "@type": string }) => n["@type"]), ["Organization", "WebSite", "WebApplication", "FAQPage"]);
  assert.equal(ld["@graph"][2].offers.lowPrice, 10);
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");
  assert.ok(text.replace(/\s+/g, " ").length > 2500, "the About section is in the HTML itself");
  assert.equal((html.match(/<title>/g) ?? []).length, 1);
});

test("every template has its own page, and the sitemap and llms.txt list exactly the site's pages", () => {
  for (const t of TEMPLATES) assert.match(read(`templates/${t.id}/index.html`), /<h1>[^<]+<\/h1>/, t.id);
  assert.match(read("templates/index.html"), new RegExp(`${TEMPLATES.length} AI video templates`));
  const urls = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const guides = readdirSync(join(out, "guides"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.ok(guides.length >= 8, "the how-to guides are built");
  assert.equal(urls.length, TEMPLATES.length + guides.length + 7);
  assert.ok(guides.every((g) => urls.includes(`https://slopacc.com/guides/${g}/`)));
  for (const g of guides) {
    const html = read(`guides/${g}/index.html`);
    assert.equal(JSON.parse([...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)][1]?.[1] ?? "null")["@type"], "HowTo", g);
    assert.match(html, /href="\/\?template=[a-z0-9-]+"/, `${g} links into the studio`);
  }
  assert.match(read("robots.txt"), /^Content-Signal: search=yes, ai-input=yes, ai-train=yes$/m);
  assert.ok(TEMPLATES.every((t) => urls.includes(`https://slopacc.com/templates/${t.id}/`)));
  assert.match(read("robots.txt"), /^Sitemap: https:\/\/slopacc.com\/sitemap.xml$/m);
  assert.match(read("robots.txt"), /^Disallow: \/v1\/$/m);
  const llms = read("llms.txt");
  assert.match(llms, /^# slop\/acc\n\n> /);
  assert.ok(TEMPLATES.every((t) => llms.includes(`(https://slopacc.com/templates/${t.id}/)`)));
});
