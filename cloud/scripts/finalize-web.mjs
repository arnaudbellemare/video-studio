// Run after build-seo: retain its studio document at /studio/ and publish the
// designed landing page at /. Also update generated template/guide entry links.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] ?? '.build/public';
const read = path => readFileSync(join(out, path), 'utf8');
const write = (path, content) => writeFileSync(join(out, path), content);
const studio = read('index.html');
const home = read('real/index.html');
if (!studio.includes('<main id="view">') || !home.includes('<h1 id="hero-title">')) {
  throw new Error('finalize-web expects the generated studio and designed homepage; refusing to overwrite');
}
mkdirSync(join(out, 'studio'), { recursive: true });
// Product discovery belongs on the homepage; keep the studio focused on sign-in.
write('studio/index.html', studio
  .replace(/<section class="about" id="about"[^>]*>[\s\S]*?<\/section>\s*/, '')
  .replace('<footer class="legal"><a href="/templates/">Templates</a><a href="/guides/">Guides</a>', '<footer class="legal">')
  .replace(/(<link rel="canonical" href=")https:\/\/slopacc.com\/("\s*\/?>)/, '$1https://slopacc.com/studio/$2')
  .replace('<head>', '<head>\n<meta name="robots" content="noindex,follow">')
  .replace('href="/real/">Enter the real slop/acc', 'href="/">Back to slop/acc'));
write('index.html', home);

function updateGeneratedPages(dir) {
  if (!existsSync(join(out, dir))) return;
  for (const file of readdirSync(join(out, dir), { withFileTypes: true })) {
    const path = join(dir, file.name);
    if (file.isDirectory()) updateGeneratedPages(path);
    else if (file.name.endsWith('.html')) write(path, read(path)
      .replace(/href="\/\?(template|credits)=/g, 'href="/studio/?$1=')
      .replaceAll('<a href="/">Studio</a>', '<a href="/studio/">Studio</a>')
      .replaceAll('<a class="cta" href="/">Open the studio</a>', '<a class="cta" href="/studio/">Open the studio</a>')
      .replaceAll('<li><a href="/">"', '<li><a href="/studio/">"'));
  }
}
updateGeneratedPages('templates');
updateGeneratedPages('guides');
if (existsSync(join(out, 'llms.txt'))) write('llms.txt', read('llms.txt')
  .replace('[Studio](https://slopacc.com/)', '[Studio](https://slopacc.com/studio/)'));
console.log('finalize-web: homepage at /, existing studio at /studio/, generated entry links updated');
