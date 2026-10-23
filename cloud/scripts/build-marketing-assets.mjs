// Regenerate responsive marketing posters from the untouched template originals.
// Requires the libwebp cwebp and webpinfo command-line tools.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'web/real/app.js'), 'utf8');
const templateList = app.match(/const templates = \[([\s\S]*?)\n\];/);
if (!templateList) throw new Error('Cannot find featured template list');
const ids = [...templateList[1].matchAll(/\bid: '([a-z0-9-]+)'/g)].map(match => match[1]);
if (!ids.length) throw new Error('No featured templates found');
const out = join(root, 'web/real/previews');
mkdirSync(out, { recursive: true });
const totals = { original: 0, small: 0, large: 0 };
for (const id of ids) {
  const original = join(root, 'web/templates', `${id}.webp`);
  const info = execFileSync('webpinfo', [original], { encoding: 'utf8' });
  const sourceWidth = Number(info.match(/Width:\s+(\d+)/)?.[1]);
  if (!sourceWidth) throw new Error(`Cannot read ${id} width`);
  const result = { id, original: statSync(original).size };
  totals.original += result.original;
  for (const requestedWidth of [320, 576]) {
    const width = Math.min(sourceWidth, requestedWidth);
    const target = join(out, `${id}-${requestedWidth}.webp`);
    execFileSync('cwebp', ['-quiet', '-q', '78', '-m', '6', '-metadata', 'none', '-resize', String(width), '0', original, '-o', target]);
    const size = statSync(target).size;
    result[requestedWidth] = size;
    totals[requestedWidth === 320 ? 'small' : 'large'] += size;
  }
  console.log(JSON.stringify(result));
}
console.log(JSON.stringify({ totals }));
