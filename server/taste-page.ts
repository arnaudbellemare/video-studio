// The taste page: the A/B feed on the studio itself (same origin, same key as the studio page; no tunnel). The person
// adds their pictures, picks the one closer to their taste, reads the drafted look and confirms it when it is right.
export function tastePage(): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Your taste · slop/acc</title>
<style>
  :root { --ink:#1d1d1f; --grey:#6e6e73; --line:rgba(0,0,0,.1); --paper:#fbfbfd; --well:#f2f2f5; }
  @media (prefers-color-scheme: dark) { :root { --ink:#f5f5f7; --grey:#a1a1a6; --line:rgba(255,255,255,.14); --paper:#111113; --well:#1c1c1f; } }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.45 -apple-system, "Inter", "Helvetica Neue", sans-serif; color:var(--ink); background:var(--paper); }
  main { max-width:880px; margin:0 auto; padding:24px 16px 48px; }
  h1 { font-size:22px; margin:0 0 4px; } p.lead { color:var(--grey); margin:0 0 20px; }
  .pair { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
  .pair button.pick { padding:0; border:1px solid var(--line); border-radius:14px; overflow:hidden; background:var(--well); cursor:pointer; aspect-ratio:1; }
  .pair img { width:100%; height:100%; object-fit:cover; display:block; }
  .row { display:flex; gap:8px; margin:12px 0; flex-wrap:wrap; }
  button { font:inherit; border:0; border-radius:999px; padding:9px 16px; background:var(--well); color:var(--ink); cursor:pointer; }
  button.primary { background:var(--ink); color:var(--paper); }
  pre { white-space:pre-wrap; background:var(--well); padding:14px; border-radius:12px; font:13px/1.5 ui-monospace, Menlo, monospace; }
  .note { color:var(--grey); font-size:13px; }
</style></head><body><main>
<h1>Your taste</h1>
<p class="lead">Pick the picture closer to the look you want. Your picks shape a look for your reels; nothing is used until you confirm it.</p>
<div class="row"><button id="add">Add my pictures</button><span class="note" id="status"></span></div>
<div class="pair" id="pair"></div>
<div class="row" id="actions" hidden><button id="neither">Neither</button></div>
<h2 style="font-size:17px;margin-top:28px">Drafted look</h2>
<pre id="bible">No look yet.</pre>
<div class="row"><button class="primary" id="confirm" hidden>Use this look for my reels</button></div>
<script>
const key = (() => { try { return localStorage.getItem('vs.key'); } catch (_) { return null; } })();
const status = (t) => { document.getElementById('status').textContent = t; };
async function api(path, method, body) {
  const r = await fetch(path, { method: method || 'GET', headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || ('error ' + r.status));
  return j;
}
let pair = null, draft = null;
async function next() {
  const { pair: p } = await api('/v1/taste/feed/next');
  pair = p;
  const box = document.getElementById('pair');
  box.textContent = '';
  document.getElementById('actions').hidden = !p;
  if (!p) { status('No new pairs: add more pictures, or read your look below.'); return; }
  for (const side of ['left', 'right']) {
    const b = document.createElement('button');
    b.className = 'pick';
    const img = document.createElement('img');
    img.src = p[side].url; img.alt = side === 'left' ? 'Left picture' : 'Right picture';
    b.append(img);
    b.onclick = () => tap(side);
    box.append(b);
  }
}
async function tap(pick) {
  await api('/v1/taste/tap', 'POST', { left: pair.left.item, right: pair.right.item, pick });
  await look();
  await next();
}
async function look() {
  const p = await api('/v1/taste/profile');
  draft = p.draft;
  document.getElementById('bible').textContent = draft ? draft.lookBible + (p.confirmed ? '\\n\\nIn use: version ' + p.confirmed.version : '') : 'No look yet.';
  document.getElementById('confirm').hidden = !draft || (p.confirmed && p.confirmed.version === draft.version);
}
document.getElementById('add').onclick = async () => {
  const { media } = await api('/v1/media');
  const pictures = media.filter((m) => m.kind === 'image').map((m) => m.ref).slice(0, 100);
  if (!pictures.length) { status('Add pictures in the studio first.'); return; }
  const r = await api('/v1/taste/pool', 'POST', { media: pictures });
  status(r.pool + ' pictures in your pool.');
  await next();
};
document.getElementById('neither').onclick = () => tap('neither');
document.getElementById('confirm').onclick = async () => { await api('/v1/taste/profile', 'POST', { version: draft.version }); await look(); };
if (!key) status('Open the studio and sign in first.');
else { next().catch((e) => status(e.message)); look().catch(() => {}); }
</script>
</main></body></html>`;
}
