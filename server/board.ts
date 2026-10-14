// The scene board: a page of the local studio where a person sees every scene of a render
// (still, time, what it shows, its text and pictures), the review's suggestions and the
// music, edits any of it, previews a scene and renders a new version. It talks to the
// /v1/board/<render>/... routes with the signature of its own link (no API key in the page).

export function boardPage(): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Scene board · Video Studio</title>
<style>
  :root { --ink:#1d1d1f; --grey:#6e6e73; --line:rgba(0,0,0,.09); --well:#f5f5f7; --paper:#fbfbfd; --accent:#0071e3; --warn:#b25000; --ok:#1f8a4c; }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.45 -apple-system, "Inter", "Helvetica Neue", sans-serif; color:var(--ink); background:var(--paper); }
  header { position:sticky; top:0; z-index:5; display:flex; gap:16px; align-items:center; padding:14px 24px; background:rgba(251,251,253,.92); backdrop-filter:blur(12px); border-bottom:1px solid var(--line); }
  header h1 { font-size:17px; margin:0; font-weight:650; letter-spacing:-.01em; }
  header .meta { color:var(--grey); font-size:13px; }
  header .spacer { flex:1; }
  button, select, input, textarea { font:inherit; }
  button { border:0; border-radius:999px; padding:8px 16px; background:var(--well); color:var(--ink); cursor:pointer; font-weight:550; }
  button.primary { background:var(--ink); color:#fff; }
  button:disabled { opacity:.45; cursor:default; }
  main { display:grid; grid-template-columns: 340px 1fr; gap:24px; padding:24px; align-items:start; }
  aside { position:sticky; top:76px; display:flex; flex-direction:column; gap:16px; }
  .panel { background:#fff; border:1px solid var(--line); border-radius:18px; padding:16px 18px; }
  .panel h2 { font-size:13px; text-transform:uppercase; letter-spacing:.06em; color:var(--grey); margin:0 0 10px; font-weight:600; }
  .sugg { display:flex; gap:10px; padding:9px 0; border-top:1px solid var(--line); font-size:13.5px; }
  .sugg:first-of-type { border-top:0; }
  .badge { flex:none; height:20px; padding:0 8px; border-radius:999px; font-size:11px; font-weight:650; display:inline-flex; align-items:center; background:var(--well); }
  .badge.fix { background:#fdecdf; color:var(--warn); } .badge.check { background:#eef4ff; color:var(--accent); } .badge.idea { background:#e9f6ef; color:var(--ok); }
  .sugg button { padding:3px 10px; font-size:12px; margin-top:4px; }
  .grid { display:grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap:18px; align-items:start; }
  .card { background:#fff; border:1px solid var(--line); border-radius:18px; overflow:hidden; display:flex; flex-direction:column; }
  .card.focus { outline:2px solid var(--accent); }
  .thumb { position:relative; background:#111; display:flex; align-items:center; justify-content:center; }
  .thumb img { width:100%; max-height:420px; object-fit:contain; display:block; }
  .thumb .time { position:absolute; left:10px; bottom:10px; background:rgba(0,0,0,.6); color:#fff; font-size:12px; border-radius:999px; padding:2px 9px; font-variant-numeric:tabular-nums; }
  .thumb .drop { position:absolute; right:10px; top:10px; background:var(--ink); color:#fff; font-size:11px; border-radius:999px; padding:2px 9px; }
  .body { padding:14px 16px 16px; display:flex; flex-direction:column; gap:10px; }
  .id { font-weight:650; letter-spacing:-.01em; }
  .shows { color:var(--grey); font-size:13px; }
  label { display:block; font-size:12px; color:var(--grey); margin-bottom:3px; word-break:break-all; }
  textarea, input[type=text], select { width:100%; border:1px solid var(--line); border-radius:10px; padding:7px 9px; background:#fff; color:var(--ink); }
  textarea { resize:vertical; min-height:38px; }
  .changed { border-color:var(--accent) !important; background:#f4f8ff !important; }
  .media { display:flex; gap:10px; align-items:center; }
  .media img, .media .ph { width:64px; height:40px; object-fit:cover; border-radius:8px; background:var(--well); flex:none; }
  details summary { cursor:pointer; color:var(--grey); font-size:13px; }
  .row { display:flex; gap:8px; align-items:center; }
  footer { position:sticky; bottom:0; display:flex; gap:12px; align-items:center; justify-content:flex-end; padding:12px 24px; background:rgba(251,251,253,.94); border-top:1px solid var(--line); }
  #status { color:var(--grey); font-size:13px; margin-right:auto; }
  .muted { color:var(--grey); font-size:13px; }
  @media (max-width: 900px) { main { grid-template-columns: 1fr; } aside { position:static; } }
</style></head>
<body>
<header><h1 id="title">Scene board</h1><span class="meta" id="meta"></span><span class="spacer"></span>
  <button id="takeframe">Edit in Takeframe</button><a id="download" download><button>Download</button></a></header>
<main>
  <aside>
    <div class="panel"><h2>What to change</h2><div id="review" class="muted">Reviewing…</div></div>
    <div class="panel"><h2>Music</h2>
      <label for="song">Song (from your library)</label><select id="song"><option value="">Keep the film's music</option></select>
      <div style="height:8px"></div>
      <label for="dropScene">Drop lands on</label><select id="dropScene"><option value="">The biggest moment (automatic)</option></select>
      <div style="height:10px"></div>
      <div class="row"><button id="mix">Mix into a new video</button><button id="songTakeframe">Place in Takeframe</button></div>
      <p class="muted" id="musicNote">The song is placed so its drop lands on the chosen scene and its beats on the cuts.</p>
    </div>
  </aside>
  <section class="grid" id="scenes"></section>
</main>
<footer><span id="status"></span><button id="discard" disabled>Discard changes</button><button id="render" class="primary" disabled>Render new version</button></footer>
<script>
(() => {
  const params = new URLSearchParams(location.search);
  const renderId = location.pathname.split("/").pop();
  const sig = "exp=" + encodeURIComponent(params.get("exp") || "") + "&sig=" + encodeURIComponent(params.get("sig") || "");
  const api = (action, body) => fetch("/v1/board/" + renderId + "/" + action + "?" + sig, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    .then(async (r) => { const data = await r.json().catch(() => ({})); if (!r.ok) throw new Error((data.error && data.error.message) || ("HTTP " + r.status)); return data; });
  const el = (tag, props = {}, ...children) => { const n = document.createElement(tag); Object.assign(n, props); for (const c of children) if (c != null) n.append(c); return n; };
  const changes = new Map();
  const status = document.getElementById("status");
  const renderButton = document.getElementById("render");
  const discardButton = document.getElementById("discard");
  const setChange = (path, value, input, original) => {
    if (JSON.stringify(value) === JSON.stringify(original)) { changes.delete(path); input.classList.remove("changed"); }
    else { changes.set(path, value); input.classList.add("changed"); }
    renderButton.disabled = discardButton.disabled = changes.size === 0;
    status.textContent = changes.size ? changes.size + (changes.size === 1 ? " change" : " changes") + " ready" : "";
  };
  const fmt = (s) => s < 60 ? s.toFixed(1) : Math.floor(s / 60) + ":" + (s % 60).toFixed(1).padStart(4, "0");
  let library = [];
  let scenes = [];

  async function load() {
    const [map, media] = await Promise.all([api("scenes"), api("media")]);
    library = media.media;
    scenes = map.scenes;
    document.getElementById("title").textContent = map.template;
    document.getElementById("meta").textContent = renderId + " · " + map.seconds.toFixed(1) + " s" + (map.parent ? " · edited from " + map.parent : "");
    document.getElementById("download").href = map.video;
    const grid = document.getElementById("scenes");
    grid.replaceChildren();
    const dropScene = document.getElementById("dropScene");
    for (const scene of map.scenes) {
      dropScene.append(el("option", { value: String(scene.start + (scene.end - scene.start) * 0.5), textContent: scene.id + " (" + fmt(scene.start) + ")" }));
      const img = el("img", { src: scene.thumbnail, alt: "Scene " + scene.id });
      const thumb = el("div", { className: "thumb" }, img, el("span", { className: "time", textContent: fmt(scene.start) + "–" + fmt(scene.end) + " s" }));
      const body = el("div", { className: "body" }, el("div", { className: "id", textContent: scene.id }), el("div", { className: "shows", textContent: scene.shows }));
      for (const m of scene.media) {
        const kind = /\\.(mp3|wav|m4a)$/i.test(m.value) ? "audio" : /\\.(mp4|webm|mov)$/i.test(m.value) ? "video" : "image";
        const select = el("select", { id: "f-" + m.path });
        select.append(el("option", { value: m.value, textContent: (m.example ? "Example: " : "Current: ") + m.value.split("/").pop() }));
        for (const item of library.filter((x) => x.kind === kind)) select.append(el("option", { value: item.ref, textContent: item.name }));
        select.addEventListener("change", () => setChange(m.path, select.value, select, m.value));
        const preview = kind === "image" && /^https?:/.test(m.value) ? el("img", { src: m.value }) : el("div", { className: "ph" });
        body.append(el("div", {}, el("label", { htmlFor: "f-" + m.path, textContent: m.path + (m.example ? " — still the example" : "") }), el("div", { className: "media" }, preview, select)));
      }
      const texts = scene.texts.filter((t) => !scene.media.some((m) => m.path === t.path));
      if (texts.length) {
        const details = el("details", { open: texts.length <= 4 }, el("summary", { textContent: "Text (" + texts.length + ")" }));
        for (const t of texts) {
          const area = el("textarea", { id: "f-" + t.path, value: t.value, rows: Math.min(4, Math.ceil(t.value.length / 40)) });
          area.addEventListener("input", () => setChange(t.path, area.value, area, t.value));
          details.append(el("div", { style: "margin-top:8px" }, el("label", { htmlFor: "f-" + t.path, textContent: t.path }), area));
        }
        body.append(details);
      }
      const previewButton = el("button", { textContent: "Preview with changes" });
      previewButton.addEventListener("click", async () => {
        if (!changes.size) { status.textContent = "Make a change first."; return; }
        previewButton.disabled = true; status.textContent = "Previewing " + scene.id + "…";
        try {
          const shot = await api("update", { changes: [...changes].map(([path, value]) => ({ path, value })), previewScene: scene.id });
          img.src = "data:image/jpeg;base64," + shot.jpegBase64; status.textContent = "Preview of " + scene.id + " with your changes.";
        } catch (error) { status.textContent = error.message; }
        previewButton.disabled = false;
      });
      body.append(el("div", { className: "row" }, previewButton));
      grid.append(el("article", { className: "card", id: "scene-" + scene.id }, thumb, body));
    }
    const song = document.getElementById("song");
    for (const item of library.filter((x) => x.kind === "audio")) song.append(el("option", { value: item.ref, textContent: item.name }));
    loadReview();
  }

  async function loadReview() {
    const box = document.getElementById("review");
    try {
      const { suggestions } = await api("review");
      box.replaceChildren();
      if (!suggestions.length) { box.textContent = "Nothing to fix."; return; }
      for (const s of suggestions) {
        const text = el("div", {}, el("div", { textContent: s.message }));
        if (s.path || s.scene) {
          const go = el("button", { textContent: s.path ? "Go to " + s.path.split(".").slice(-2).join(".") : "Go to " + s.scene });
          go.addEventListener("click", () => {
            const field = s.path && document.getElementById("f-" + s.path);
            const card = field ? field.closest(".card") : document.getElementById("scene-" + s.scene);
            if (!card) return;
            document.querySelectorAll(".card.focus").forEach((c) => c.classList.remove("focus"));
            card.classList.add("focus"); card.scrollIntoView({ behavior: "smooth", block: "center" });
            if (field) { const d = field.closest("details"); if (d) d.open = true; field.focus(); }
          });
          text.append(go);
        }
        box.append(el("div", { className: "sugg" }, el("span", { className: "badge " + s.severity, textContent: s.severity }), text));
      }
    } catch (error) { box.textContent = error.message; }
  }

  renderButton.addEventListener("click", async () => {
    renderButton.disabled = true; status.textContent = "Rendering a new version…";
    try {
      const result = await api("update", { changes: [...changes].map(([path, value]) => ({ path, value })) });
      status.textContent = "Rendering " + result.render.id + "…";
      const poll = async () => {
        const r = await api("status/" + result.render.id);
        if (r.status === "succeeded") { location.href = result.board; return; }
        if (r.status === "failed") { status.textContent = "The render failed: " + r.error; renderButton.disabled = false; return; }
        status.textContent = "Rendering " + result.render.id + " · " + (r.stage || r.status) + " " + Math.round((r.progress || 0) * 100) + "%";
        setTimeout(poll, 1500);
      };
      poll();
    } catch (error) { status.textContent = error.message; renderButton.disabled = false; }
  });
  discardButton.addEventListener("click", () => location.reload());
  const songChoice = () => ({ music: document.getElementById("song").value, payoffAt: document.getElementById("dropScene").value ? Number(document.getElementById("dropScene").value) : undefined });
  document.getElementById("mix").addEventListener("click", async () => {
    const { music, payoffAt } = songChoice();
    if (!music) { status.textContent = "Pick a song from your library first (import_media an MP3)."; return; }
    status.textContent = "Fitting the song…";
    try { const r = await api("fit", { music, payoffAt }); status.textContent = "Mixed: the drop lands at " + (r.fit.dropAt ?? "—") + " s, " + Math.round(r.fit.onBeat * 100) + "% of cuts on the beat. Saved as " + r.media.ref + "."; }
    catch (error) { status.textContent = error.message; }
  });
  const openTakeframe = async (withSong) => {
    const { music, payoffAt } = songChoice();
    status.textContent = "Opening Takeframe…";
    try { const r = await api("takeframe", withSong && music ? { music, payoffAt } : {}); status.textContent = "Opened in Takeframe."; window.open(r.opened, "_blank"); }
    catch (error) { status.textContent = error.message; }
  };
  document.getElementById("takeframe").addEventListener("click", () => openTakeframe(false));
  document.getElementById("songTakeframe").addEventListener("click", () => openTakeframe(true));
  load().catch((error) => { document.getElementById("scenes").textContent = error.message; });
})();
</script>
</body></html>`;
}
