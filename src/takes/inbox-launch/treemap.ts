// Squarified treemap (Bruls, Huizing & van Wijk) and the area → folder → file
// layout of a code map. Pure functions of their input: the film lays the map out
// once per render, not per frame.

export type Rect = { x: number; y: number; w: number; h: number };
type Node<T> = { item: T; value: number; area: number };

/** Lays `items` out in `rect`, each with area proportional to its value; zero values are dropped. */
export function squarify<T>(items: { item: T; value: number }[], rect: Rect): { item: T; rect: Rect }[] {
  const out: { item: T; rect: Rect }[] = [];
  const total = items.reduce((s, n) => s + Math.max(0, n.value), 0);
  if (total <= 0 || rect.w <= 0 || rect.h <= 0) return out;
  const scale = (rect.w * rect.h) / total;
  const nodes: Node<T>[] = items.filter((n) => n.value > 0).sort((a, b) => b.value - a.value).map((n) => ({ ...n, area: n.value * scale }));
  const worst = (row: Node<T>[], side: number) => {
    const s = row.reduce((a, n) => a + n.area, 0);
    const max = Math.max(...row.map((n) => n.area));
    const min = Math.min(...row.map((n) => n.area));
    return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
  };
  const place = (row: Node<T>[], r: Rect): Rect => {
    const s = row.reduce((a, n) => a + n.area, 0);
    if (r.w >= r.h) {
      const w = s / r.h;
      let y = r.y;
      for (const n of row) { const h = n.area / w; out.push({ item: n.item, rect: { x: r.x, y, w, h } }); y += h; }
      return { x: r.x + w, y: r.y, w: r.w - w, h: r.h };
    }
    const h = s / r.w;
    let x = r.x;
    for (const n of row) { const w = n.area / h; out.push({ item: n.item, rect: { x, y: r.y, w, h } }); x += w; }
    return { x: r.x, y: r.y + h, w: r.w, h: r.h - h };
  };
  let r = { ...rect };
  let row: Node<T>[] = [];
  let i = 0;
  while (i < nodes.length) {
    const side = Math.min(r.w, r.h);
    if (!row.length || worst([...row, nodes[i]], side) <= worst(row, side)) { row.push(nodes[i]); i += 1; }
    else { r = place(row, r); row = []; }
  }
  if (row.length) place(row, r);
  return out;
}

export type MapFile = [path: string, lines: number, edits: number];
export type MapTile = { path: string; lines: number; edits: number; rect: Rect };
export type MapArea = { name: string; rect: Rect };

/**
 * Areas (first path segment) → folders (second segment) → files, each level squarified.
 * Areas get a label strip of `label` px; folders are inset by `pad`.
 */
export function layoutCodeMap(files: MapFile[], rect: Rect, { label = 20, pad = 2 } = {}): { areas: MapArea[]; tiles: MapTile[] } {
  const group = (list: MapFile[], depth: number) => {
    const groups = new Map<string, MapFile[]>();
    for (const f of list) {
      const parts = f[0].split("/");
      const key = parts.length > depth + 1 ? parts[depth] : `\u0000${parts.slice(depth).join("/")}`;
      groups.set(key, [...(groups.get(key) ?? []), f]);
    }
    return [...groups.entries()].map(([key, members]) => ({ key, members, value: members.reduce((s, f) => s + f[1], 0) }));
  };
  const areas: MapArea[] = [];
  const tiles: MapTile[] = [];
  const inset = (r: Rect, d: number): Rect => ({ x: r.x + d, y: r.y + d, w: Math.max(0, r.w - 2 * d), h: Math.max(0, r.h - 2 * d) });
  for (const { item: area, rect: ar } of squarify(group(files, 0).map((g) => ({ item: g, value: g.value })), rect)) {
    const showLabel = ar.h > label * 2.5 && ar.w > 60;
    areas.push({ name: area.key.startsWith("\u0000") ? area.key.slice(1) : `${area.key}/`, rect: ar });
    const body = inset({ x: ar.x, y: ar.y + (showLabel ? label : 0), w: ar.w, h: ar.h - (showLabel ? label : 0) }, pad);
    for (const { item: folder, rect: fr } of squarify(group(area.members, 1).map((g) => ({ item: g, value: g.value })), body)) {
      for (const { item: file, rect } of squarify(folder.members.map((f) => ({ item: f, value: f[1] })), inset(fr, pad / 2))) {
        tiles.push({ path: file[0], lines: file[1], edits: file[2], rect });
      }
    }
  }
  return { areas, tiles };
}

/** The churn palette, cool to hot: 0 edits is slate blue, the most-edited file is red. */
const STOPS: [number, [number, number, number]][] = [[0, [52, 94, 122]], [0.3, [42, 140, 138]], [0.55, [126, 178, 106]], [0.72, [228, 194, 90]], [0.86, [240, 138, 75]], [1, [234, 70, 94]]];
export function churnColor(edits: number, maxEdits: number): string {
  const k = maxEdits > 0 ? Math.log1p(Math.max(0, edits)) / Math.log1p(maxEdits) : 0;
  for (let i = 1; i < STOPS.length; i += 1) {
    if (k <= STOPS[i][0]) {
      const [k0, c0] = STOPS[i - 1];
      const [k1, c1] = STOPS[i];
      const f = (k - k0) / (k1 - k0);
      return `rgb(${c0.map((c, j) => Math.round(c + (c1[j] - c) * f)).join(",")})`;
    }
  }
  return `rgb(${STOPS[STOPS.length - 1][1].join(",")})`;
}
