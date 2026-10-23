const templates = [
  { id: 'rave-celebration', title: 'Rave celebration', category: 'Memes', description: 'Your character. A neon rave. Zero inhibitions.' },
  { id: 'music-video-star', title: 'Music video star', category: 'Music', description: 'Your song deserves a main character.' },
  { id: 'tiny-world', title: 'Tiny plush world', category: 'Cinematic', description: 'A smaller you. A much bigger adventure.' },
  { id: 'product-360', title: 'Product 360', category: 'Ads & UGC', description: 'Give your product the spotlight.' },
  { id: 'anime-opening', title: 'Anime opening', category: 'Cinematic', description: 'Finally, the opening credits you deserve.' },
  { id: 'brainrot-hybrid', title: 'Brainrot hybrid', category: 'Memes', description: 'Your character meets the deeply unserious.' },
  { id: 'viral-dance', title: 'Viral dance', category: 'Music', description: 'One character. Three places. All the energy.' },
  { id: 'product-in-hand', title: 'Product in hand', category: 'Ads & UGC', description: 'Put your product in the conversation.' },
  { id: 'cat-soap', title: 'Cat soap opera', category: 'Memes', description: 'The drama is real. The cast is cats.' },
  { id: 'vhs-memory', title: '90s home video', category: 'Cinematic', description: 'An old tape from a life you haven’t lived.' },
  { id: 'fashion-spot', title: 'Fashion spot', category: 'Ads & UGC', description: 'Your outfit. Its own campaign.' },
  { id: 'drip-cartoon', title: 'Drip cartoon', category: 'Memes', description: 'Iced out. Animated. Completely you.' },
];
const grid = document.querySelector('#template-grid');
const preview = document.querySelector('#template-dialog');
const search = document.querySelector('#search-dialog');
const input = document.querySelector('#template-search');
let activeFilter = 'All';
function imageFor(template, width = 576) { return `/real/previews/${template.id}-${width}.webp`; }
function posterAttributes(template, sizes, loading = 'lazy') {
  return `src="${imageFor(template, 320)}" srcset="${imageFor(template, 320)} 320w, ${imageFor(template, 576)} 576w" sizes="${sizes}" alt="" width="576" height="1008" loading="${loading}" decoding="async"`;
}
function showPreview(template) {
  document.querySelector('#preview-img').src = imageFor(template);
  document.querySelector('#preview-img').alt = template.title;
  document.querySelector('#preview-title').textContent = template.title;
  document.querySelector('#preview-category').textContent = template.category;
  document.querySelector('#preview-description').textContent = template.description;
  document.querySelector('#preview-start').href = `/studio/?template=${template.id}`;
  document.querySelector('#preview-details').href = `/templates/${template.id}/`;
  preview.showModal();
}
function renderGrid() {
  const visible = templates.filter(t => activeFilter === 'All' || t.category === activeFilter);
  grid.replaceChildren(...visible.map(t => {
    const card = document.createElement('button');
    card.className = 'template-card';
    card.setAttribute('aria-label', `Preview ${t.title}`);
    card.innerHTML = `<div class="poster"><img ${posterAttributes(t, '(max-width: 600px) calc((100vw - 52px) / 2), (max-width: 800px) calc((100vw - 74px) / 3), (max-width: 1340px) calc((100vw - 134px) / 4), 302px')}><span class="poster-tag">${t.category}</span><span class="play" aria-hidden="true">▶</span></div><span class="card-title">${t.title}<span aria-hidden="true">↗</span></span><span class="card-description">${t.description}</span>`;
    card.addEventListener('click', () => showPreview(t));
    return card;
  }));
}
function setFilter(category) {
  activeFilter = category;
  document.querySelectorAll('[data-filter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === category)));
  renderGrid();
}
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => setFilter(button.dataset.filter)));
document.querySelectorAll('[data-category]').forEach(link => link.addEventListener('click', () => setFilter(link.dataset.category)));
const wall = document.querySelector('#wall');
// Phones get a staggered template mosaic; larger screens keep the decorative wall.
const phoneWall = window.matchMedia('(max-width: 600px)');
function renderWall() {
  const shell = wall.parentElement;
  shell.setAttribute('aria-hidden', String(!phoneWall.matches));
  if (phoneWall.matches) {
    renderMobileWall();
    return;
  }
  const groups = [[4,8,0,4], [2,5,9,2], [3,1,11,3]];
  wall.replaceChildren(...groups.map(indices => {
    const column = document.createElement('div');
    column.className = 'wall-column';
    indices.forEach((index, position) => {
      const t = templates[index];
      const card = document.createElement('div');
      card.className = 'wall-card';
      const loading = phoneWall.matches || position > 0 ? 'lazy' : 'eager';
      card.innerHTML = `<span>${t.title}</span><img ${posterAttributes(t, '(max-width: 600px) 156px, 280px', loading)}>`;
      column.append(card);
    });
    return column;
  }));
}
function renderMobileWall() {
  const gallery = document.createElement('a');
  gallery.className = 'mobile-wall-gallery';
  gallery.href = '#templates';
  gallery.setAttribute('aria-label', 'Explore video templates');
  [[4, 6, 3], [2, 10, 8], [0, 5, 11]].forEach(indices => {
    const column = document.createElement('div');
    column.className = 'mobile-wall-column';
    indices.forEach(index => {
      const card = document.createElement('div');
      card.className = 'mobile-wall-card';
      card.innerHTML = `<img ${posterAttributes(templates[index], '(max-width: 600px) calc((100vw + 16px) / 3), 200px')}>`;
      column.append(card);
    });
    gallery.append(column);
  });
  wall.replaceChildren(gallery);
}
phoneWall.addEventListener('change', renderWall);
renderWall();
function renderSearch() {
  const query = input.value.trim().toLowerCase();
  const found = templates.filter(t => `${t.title} ${t.category} ${t.description}`.toLowerCase().includes(query));
  const results = document.querySelector('#search-results');
  results.replaceChildren(...found.slice(0, 6).map(t => {
    const a = document.createElement('a'); a.className = 'search-result'; a.href = `/templates/${t.id}/`;
    a.innerHTML = `<img src="${imageFor(t, 320)}" alt="" width="42" height="52" decoding="async"><span><strong>${t.title}</strong><small>${t.category}</small></span><span aria-hidden="true">↗</span>`;
    return a;
  }));
  if (!found.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'No matching templates. Try “music”, “anime”, or “product”.'; results.append(p); }
}
function openSearch() { renderSearch(); search.showModal(); input.focus(); }
document.querySelector('#search-open').addEventListener('click', openSearch);
input.addEventListener('input', renderSearch);
document.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (preview.open) preview.close();
    if (search.open) search.close(); else openSearch();
  }
});
document.querySelectorAll('dialog').forEach(dialog => {
  dialog.querySelector('.close-dialog').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    const rect = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
  });
});
const menuButton = document.querySelector('.menu-toggle');
const menu = document.querySelector('#mobile-menu');
function closeMenu() { menu.hidden = true; menuButton.setAttribute('aria-expanded', 'false'); menuButton.setAttribute('aria-label', 'Open menu'); }
menuButton.addEventListener('click', () => {
  menu.hidden = !menu.hidden;
  menuButton.setAttribute('aria-expanded', String(!menu.hidden));
  menuButton.setAttribute('aria-label', menu.hidden ? 'Open menu' : 'Close menu');
});
document.querySelector('#mobile-search').addEventListener('click', () => { closeMenu(); openSearch(); });
document.addEventListener('pointerdown', event => {
  if (!menu.hidden && !event.target.closest('.nav')) closeMenu();
});
menu.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(); });
renderGrid();

// Play only while the feature is visible. The poster remains the first paint,
// and reduced-motion visitors choose when to start the animation themselves.
function setupPlushVideo() {
  const video = document.querySelector('#plush-video');
  const button = document.querySelector('#plush-playback');
  if (!video || !button) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let wantsPlayback = !motion.matches && !navigator.connection?.saveData;
  let visible = false;
  let failed = false;
  let observer;
  video.muted = true;
  button.hidden = false;
  function sync() {
    if (failed) return;
    button.textContent = wantsPlayback ? 'Pause animation' : 'Play animation';
    if (!wantsPlayback || !visible || document.hidden) { video.pause(); return; }
    if (!video.hasAttribute('src')) { video.src = video.dataset.src; video.load(); }
    const started = video.play();
    if (started) started.catch(error => {
      if (error.name === 'AbortError') return;
      // A pause while play() is pending is expected when scrolling offscreen.
      if (!visible || !wantsPlayback || document.hidden || failed) return;
      wantsPlayback = false;
      button.textContent = 'Play animation';
    });
  }
  button.addEventListener('click', () => { wantsPlayback = !wantsPlayback; sync(); });
  motion.addEventListener('change', () => { wantsPlayback = !motion.matches && !navigator.connection?.saveData; sync(); });
  document.addEventListener('visibilitychange', sync);
  video.addEventListener('error', () => {
    if (failed) return;
    failed = true;
    observer?.disconnect();
    const poster = document.createElement('img');
    poster.src = video.poster;
    poster.alt = 'A tiny plush character in a cinematic world';
    poster.width = 576;
    poster.height = 1008;
    video.replaceWith(poster);
    button.hidden = true;
  });
  observer = new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    sync();
  }, { threshold: 0.15 });
  observer.observe(video);
  sync();
}
setupPlushVideo();
