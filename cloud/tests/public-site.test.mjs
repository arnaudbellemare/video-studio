import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const cloud = fileURLToPath(new URL('../', import.meta.url));
function builtSite(run) {
  const out = mkdtempSync(join(tmpdir(), 'slopacc-routes-'));
  try {
    cpSync(join(cloud, 'web/real'), join(out, 'real'), { recursive: true });
    writeFileSync(join(out, 'index.html'), '<!doctype html><html><head><link rel="canonical" href="https://slopacc.com/"></head><body><main id="view"><h1>Studio login</h1></main><section class="about" id="about" aria-labelledby="about-h"><h2 id="about-h">AI videos for memes, UGC and marketing</h2><div class="about-tpl">Template gallery</div><div class="about-faq"><details><summary>What is slop/acc?</summary><p>Marketing description</p></details></div></section>\n<footer class="legal"><a href="/templates/">Templates</a><a href="/guides/">Guides</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a></footer></body></html>');
    const template = join(out, 'templates/rave-celebration/index.html');
    mkdirSync(dirname(template), { recursive: true });
    writeFileSync(template, '<a class="home" href="/">Home</a><a class="cta" href="/?template=rave-celebration">Try it</a><footer><a href="/">Studio</a></footer>');
    execFileSync(process.execPath, [join(cloud, 'scripts/finalize-web.mjs'), out]);
    run(out);
  } finally { rmSync(out, { recursive: true, force: true }); }
}

test('public build makes the new design the homepage and sends creation links to studio', () => {
  builtSite(out => {
    const home = readFileSync(join(out, 'index.html'), 'utf8');
    assert.match(home, /<h1 id="hero-title">/);
    assert.match(home, /rel="canonical" href="https:\/\/slopacc.com\/"/);
    assert.match(home, /href="\/studio\/">Make your first video/);
    assert.match(home, /href="\/studio\/">Start creating/);
    assert.match(home, /href="\/">[\s\S]*?slop/);
    const studio = readFileSync(join(out, 'studio/index.html'), 'utf8');
    assert.match(studio, /<main id="view"><h1>Studio login<\/h1>/);
    assert.match(studio, /rel="canonical" href="https:\/\/slopacc.com\/studio\/"/);
  });
});

test('generated template links still enter the correct studio template', () => {
  builtSite(out => {
    const page = readFileSync(join(out, 'templates/rave-celebration/index.html'), 'utf8');
    assert.match(page, /href="\/studio\/\?template=rave-celebration"/);
    assert.match(page, /href="\/studio\/">Studio/);
    assert.match(page, /class="home" href="\/">Home/);
  });
});

function redirect(search, hash, pathname = '/') {
  let target = null;
  const location = { pathname, search, hash, replace(value) { target = value; } };
  runInNewContext(readFileSync(join(cloud, 'web/real/entry.js'), 'utf8'), { location, URLSearchParams });
  return target;
}

test('legacy Google, payment, and template returns reach studio without losing their payload', () => {
  for (const [search, hash] of [
    ['', '#signin=vs_test_key&n=test_nonce'],
    ['', '#signin_error=google_cancelled'],
    ['?credits=success', ''],
    ['?credits=cancel', ''],
    ['?template=rave-celebration', ''],
    ['?template=rave-celebration', '#signin_error=google_expired'],
  ]) assert.equal(redirect(search, hash), `/studio/${search}${hash}`);
});

test('ordinary homepage sections and studio visits do not redirect', () => {
  assert.equal(redirect('', ''), null);
  assert.equal(redirect('?utm_source=launch', '#templates'), null);
  assert.equal(redirect('', '#faq'), null);
  assert.equal(redirect('?template=rave-celebration', '', '/studio/'), null);
});


test('studio login omits the marketing section while retaining sign-in and legal links', () => {
  builtSite(out => {
    const studio = readFileSync(join(out, 'studio/index.html'), 'utf8');
    assert.doesNotMatch(studio, /id="about"|Template gallery|What is slop\/acc\?|Marketing description/);
    assert.doesNotMatch(studio, /href="\/(templates|guides)\/"/);
    assert.match(studio, /<main id="view"><h1>Studio login<\/h1><\/main>/);
    assert.match(studio, /<footer class="legal"><a href="\/terms">Terms<\/a><a href="\/privacy">Privacy/);
    assert.equal(readFileSync(join(out, 'index.html'), 'utf8'), readFileSync(join(cloud, 'web/real/index.html'), 'utf8'));
  });
});


test('homepage and design alias publish a consistent large social preview', () => {
  builtSite(out => {
    for (const path of ['index.html', 'real/index.html']) {
      const html = readFileSync(join(out, path), 'utf8');
      const meta = (key) => {
        const tags = [...html.matchAll(/<meta\s+[^>]*>/g)].map(([tag]) => tag).filter(tag => tag.includes(`property="${key}"`) || tag.includes(`name="${key}"`));
        assert.equal(tags.length, 1, `${path}: one ${key} tag`);
        return tags[0].match(/content="([^"]*)"/)[1];
      };
      assert.equal(meta('og:type'), 'website');
      assert.equal(meta('og:url'), 'https://slopacc.com/');
      assert.equal(meta('og:site_name'), 'slop/acc');
      assert.ok(meta('og:title').includes('slop/acc'));
      assert.ok(meta('og:description').length > 20);
      assert.equal(meta('og:image'), 'https://slopacc.com/og-home-v2.jpg');
      assert.equal(meta('og:image:type'), 'image/jpeg');
      assert.equal(meta('og:image:width'), '1200');
      assert.equal(meta('og:image:height'), '630');
      assert.ok(meta('og:image:alt').includes('slop/acc'));
      assert.equal(meta('twitter:card'), 'summary_large_image');
      assert.equal(meta('twitter:title'), meta('og:title'));
      assert.equal(meta('twitter:description'), meta('og:description'));
      assert.equal(meta('twitter:image'), meta('og:image'));
      assert.equal(meta('twitter:image:alt'), meta('og:image:alt'));
    }
  });
});


test('homepage uses valid local critical fonts and defers the legacy callback script', () => {
  builtSite(out => {
    const home = readFileSync(join(out, 'index.html'), 'utf8');
    assert.doesNotMatch(home, /https:\/\/(?:api\.fontshare\.com|fonts\.googleapis\.com)/);
    for (const font of ['geist-latin-variable', 'satoshi-variable']) {
      const path = `/real/fonts/${font}.woff2`;
      assert.ok(home.includes(`rel="preload" href="${path}" as="font"`), `preload ${font}`);
      assert.equal(readFileSync(join(out, path)).subarray(0, 4).toString(), 'wOF2', `${font} is a valid WOFF2 asset`);
    }
    assert.match(home, /<script src="\/real\/entry\.js" defer><\/script>/);
    assert.ok(home.indexOf('/real/entry.js') < home.indexOf('/real/app.js'), 'legacy callbacks run before homepage setup');
  });
});
