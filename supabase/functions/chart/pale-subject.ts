// Keep pale parts of the subject apart from the background.
//
// A cream face, white breeches or a clear glass can be almost the same colour
// as an ivory background. Charted cell by cell they fall into the background
// thread and vanish (Delaney, 8 Dec 2026: a fox lost the white fur on one
// cheek and the whole martini glass). The artwork itself still separates
// them: the subject is drawn with outlines, so background-coloured pixels
// that cannot be reached from the edge of the picture without crossing a
// line belong to the subject. Where such an enclosed area is also a slightly
// different shade from the background, its stitches get their own pale
// thread instead of the background's. Enclosed areas that are the exact
// background colour (the gap between an arm and a body) are left alone.

export type Rgb = [number, number, number];

const NEAR_BG = 16;      // per-channel difference still counted as background-pale
const DISTINCT = 5;      // mean difference that makes an enclosed area its own shade

export function keepPaleSubject(
  src: Uint8Array, srcW: number, srcH: number,
  grid: Uint16Array, gridW: number, gridH: number,
  rw: number, rh: number, ox: number, oy: number,
  bgSet: Set<number>,
  threadFor: (rgb: Rgb) => number, // a thread for this colour that is not the background's
): { components: number; cells: number } {
  const n = srcW * srcH;
  // Background colour: the artwork under the background thread's stitches.
  // The image's own edge may be a plain margin added round the picture, so
  // pixels near that colour also count as outside.
  // One reference colour per background thread.
  const sums = new Map<number, number[]>();
  for (let y = 0; y < srcH; y += 2) for (let x = 0; x < srcW; x += 2) {
    const gx = Math.floor(x * rw / srcW) + ox, gy = Math.floor(y * rh / srcH) + oy;
    if (gx < 0 || gy < 0 || gx >= gridW || gy >= gridH) continue;
    const t = grid[gy * gridW + gx];
    if (!bgSet.has(t)) continue;
    const i = y * srcW + x;
    const a = sums.get(t) ?? [0, 0, 0, 0];
    a[0] += src[i * 3]; a[1] += src[i * 3 + 1]; a[2] += src[i * 3 + 2]; a[3]++;
    sums.set(t, a);
  }
  if (!sums.size) return { components: 0, cells: 0 };
  const refs = [...sums.values()].map((a) => [a[0] / a[3], a[1] / a[3], a[2] / a[3]]);
  // The backdrop proper is the darker (more coloured) reference; a white
  // margin is lighter.
  const bg = refs.reduce((p, q) => (p[0] + p[1] + p[2] <= q[0] + q[1] + q[2] ? p : q));
  const edge: number[][] = [[], [], []];
  const take = (i: number) => { for (let k = 0; k < 3; k++) edge[k].push(src[i * 3 + k]); };
  for (let x = 0; x < srcW; x++) { take(x); take((srcH - 1) * srcW + x); }
  for (let y = 0; y < srcH; y++) { take(y * srcW); take(y * srcW + srcW - 1); }
  const margin = edge.map((a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; });
  const others = [margin, ...refs];
  const near = new Uint8Array(n);
  const outside = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.max(Math.abs(src[i * 3] - bg[0]), Math.abs(src[i * 3 + 1] - bg[1]), Math.abs(src[i * 3 + 2] - bg[2]));
    if (d <= NEAR_BG) near[i] = 1;
    let o = d <= NEAR_BG;
    for (let k = 0; !o && k < others.length; k++) {
      const r = others[k];
      o = Math.max(Math.abs(src[i * 3] - r[0]), Math.abs(src[i * 3 + 1] - r[1]), Math.abs(src[i * 3 + 2] - r[2])) <= NEAR_BG;
    }
    if (o) outside[i] = 1;
  }
  // Flood from the edges through background-pale pixels.
  const reached = new Uint8Array(n);
  const stack: number[] = [];
  const seed = (i: number) => { if (outside[i] && !reached[i]) { reached[i] = 1; stack.push(i); } };
  for (let x = 0; x < srcW; x++) { seed(x); seed((srcH - 1) * srcW + x); }
  for (let y = 0; y < srcH; y++) { seed(y * srcW); seed(y * srcW + srcW - 1); }
  const flood = (mark: Uint8Array | Int32Array, val: number, ok: (i: number) => boolean, out?: number[]) => {
    while (stack.length) {
      const i = stack.pop()!;
      out?.push(i);
      const x = i % srcW;
      if (x > 0) { const j = i - 1; if (!mark[j] && ok(j)) { mark[j] = val; stack.push(j); } }
      if (x < srcW - 1) { const j = i + 1; if (!mark[j] && ok(j)) { mark[j] = val; stack.push(j); } }
      if (i >= srcW) { const j = i - srcW; if (!mark[j] && ok(j)) { mark[j] = val; stack.push(j); } }
      if (i + srcW < n) { const j = i + srcW; if (!mark[j] && ok(j)) { mark[j] = val; stack.push(j); } }
    }
  };
  flood(reached, 1, (j) => outside[j] === 1);

  // Enclosed background-pale areas, each judged as a whole: exactly the
  // background colour means a gap (between an arm and a body), so it counts
  // as outside; a different shade is part of the subject (a glass).
  const comp = new Int32Array(n);
  let components = 0, id = 0;
  for (let s0 = 0; s0 < n; s0++) {
    if (!near[s0] || reached[s0] || comp[s0]) continue;
    id++;
    comp[s0] = id; stack.push(s0);
    const px: number[] = [];
    flood(comp, id, (j) => near[j] === 1 && !reached[j], px);
    let r = 0, g = 0, b = 0;
    for (const i of px) { r += src[i * 3]; g += src[i * 3 + 1]; b += src[i * 3 + 2]; }
    r /= px.length; g /= px.length; b /= px.length;
    const diff = (Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2])) / 3;
    if (diff < DISTINCT) { for (const i of px) reached[i] = 1; continue; }
    components++;
  }

  // A stitch the background thread took although most of its artwork is
  // inside the subject: give it the nearest thread to that artwork instead.
  const G = gridW * gridH;
  const vIn = new Int32Array(G), vAll = new Int32Array(G);
  const vR = new Float64Array(G), vG = new Float64Array(G), vB = new Float64Array(G);
  const colOf = new Int32Array(srcW);
  for (let x = 0; x < srcW; x++) colOf[x] = Math.floor(x * rw / srcW) + ox;
  for (let y = 0; y < srcH; y++) {
    const gy = Math.floor(y * rh / srcH) + oy;
    if (gy < 0 || gy >= gridH) continue;
    for (let x = 0; x < srcW; x++) {
      const gx = colOf[x];
      if (gx < 0 || gx >= gridW) continue;
      const cell = gy * gridW + gx;
      if (!bgSet.has(grid[cell])) continue;
      const i = y * srcW + x;
      vAll[cell]++;
      if (!reached[i]) { vIn[cell]++; vR[cell] += src[i * 3]; vG[cell] += src[i * 3 + 1]; vB[cell] += src[i * 3 + 2]; }
    }
  }
  let cells = 0;
  const cache = new Map<number, number>();
  for (let cell = 0; cell < G; cell++) {
    if (!vAll[cell] || vIn[cell] < vAll[cell] * 0.6) continue;
    const rgb: Rgb = [vR[cell] / vIn[cell], vG[cell] / vIn[cell], vB[cell] / vIn[cell]];
    const key = ((rgb[0] >> 3) << 10) | ((rgb[1] >> 3) << 5) | (rgb[2] >> 3);
    let t = cache.get(key);
    if (t === undefined) { t = threadFor(rgb); cache.set(key, t); }
    if (t < 0 || bgSet.has(t)) continue;
    grid[cell] = t;
    cells++;
  }
  return { components, cells };
}
