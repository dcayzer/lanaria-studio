// window-regularise.ts: windows charted as windows (Delaney, 27 Dec 2026).
//
// A house picture's windows came out of the chart all slightly different:
// frames a stitch thicker on one side, panes of uneven sizes, glazing bars
// lost or wandering, and bits of the frame colour left in the glass. Windows
// are geometric: rectangles, with a frame and a surround round them, and
// glazing bars as straight lines across and down that make equal panes.
// Windows that look the same size in the picture should be charted the same.
//
// This finds them in the picture itself (where bars and frames are clear),
// draws one stitch version per kind of window, and puts that same version at
// every window of that kind, lined up in rows and columns and mirrored about
// the house's centre when the picture is.
//
// 1. Windows are found from their glass: rectangles of one colour, in a grid
//    split by thin lines of one other colour (the bars). Glass with no bars
//    counts only when it has a frame round it and the same window appears
//    at least twice. Windows are also found from their frame: one piece of
//    frame and bars whose holes make a full grid of equal panes, whatever the
//    panes show (curtains drawn, a room behind), so long as the glass stands
//    out from the frame (28 Dec 2026: a cottage's curtained windows were
//    missed and charted as broken glass).
// 2. Each window's frame and surround are the bands round the glass, out to
//    the wall (the area that also holds the other windows).
// 3. Windows with the same bars and the same size of glass form one kind.
//    All of a kind are laid over each other (and mirrored, when the window
//    is symmetric) and every pixel takes the colour most of them have there:
//    one clean average window.
// 4. The average window is read as bands across and bands down (a window is
//    made of straight horizontal and vertical bands). Every band gets a whole
//    number of stitches, as near its true width as possible, with these
//    rules: a bar thinner than a stitch gets exactly one stitch; bands that
//    repeat (the panes, the two sides of a frame) get equal stitches, so a
//    single bar sits centred in glass an odd number of stitches across and
//    down; and the window keeps its overall size as closely as it can.
// 5. Each stitch takes the colour of the average window in its band. Each
//    pane is one even colour, and windows of a kind share one glass colour
//    even where the picture lights one more than another.
// 6. The same stitch window goes at every window of that kind. Windows in
//    one row share their rows, windows in one column share their columns,
//    and on a symmetric front the windows are placed as mirror pairs.
//    A stitch is left alone where something stands in front of the window
//    in the picture (a branch, a person), and stray frame colour just
//    outside a window goes back to the wall.

import { unblendSoftEdges } from "./soft-edges.ts";

type Rgb = [number, number, number];

function lab(r: number, g: number, b: number): Rgb {
  const f = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
}

export interface WindowKind {
  windows: number;
  /** Stitch size of the window, frame and surround included. */
  size: [number, number];
  /** Stitch size of the glass. */
  glass: [number, number];
  bars: [number, number];
}

export interface WindowReport {
  found: number;
  kinds: WindowKind[];
  stitches: number;
  /** Each window placed, in stitches, its one-stitch margin included. */
  boxes: { x0: number; y0: number; x1: number; y1: number }[];
}

interface Rect { x0: number; y0: number; x1: number; y1: number }

interface Glass extends Rect {
  label: number;
  /** The shade families of its panes (upper and lower sashes can differ). */
  fams: number[];
  /** Vertical and horizontal bars (count). */
  nv: number; nh: number;
  panes: number;
  /** Its panes hold more than one colour (curtains drawn, a room seen
   *  through): each window then keeps what its own glass shows. */
  own?: boolean;
  /** Where its bars are, in pixels from the glass's left and top edges, when
   *  they were read straight from the picture (glass found by its frame). */
  barsX?: [number, number][]; barsY?: [number, number][];
  /** The frame's thread, for those bars. */
  frameLabel?: number;
}

export interface Band { a: number; b: number; line: boolean }

/** Bands of a 1-D profile of the average window (see step 4). */
export function readBands(
  sigAt: (pos: number) => Int16Array, len: number, stitch: number,
): Band[] {
  if (len <= 0) return [];
  // Where the colour changes across the window, for a fair share of it.
  const change = new Float32Array(len);
  let prev = sigAt(0);
  for (let p = 1; p < len; p++) {
    const cur = sigAt(p);
    let n = 0;
    for (let k = 0; k < cur.length; k++) if (cur[k] !== prev[k]) n++;
    change[p] = n / cur.length;
    prev = cur;
  }
  // A change spread over two or three pixels (an edge that is not quite
  // straight in the average) is one change, at its strongest pixel.
  const cutSet = new Set<number>();
  for (let p = 1; p < len; p++) {
    if (change[p] >= 0.2) { cutSet.add(p); continue; }
    for (const span of [2, 3]) {
      if (p + span - 1 >= len) continue;
      let sum = 0, at = p, top = -1;
      for (let q = p; q < p + span; q++) { sum += change[q]; if (change[q] > top) { top = change[q]; at = q; } }
      if (sum >= 0.1 + 0.1 * span && top >= 0.08) cutSet.add(at);
    }
  }
  const sorted = [...cutSet].sort((a, b) => a - b);
  const cuts: number[] = [0];
  for (const p of sorted) {
    const last = cuts[cuts.length - 1];
    if (last > 0 && p - last <= 1) { if (change[p] > change[last]) cuts[cuts.length - 1] = p; continue; }
    cuts.push(p);
  }
  cuts.push(len);
  let bands: Band[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) if (cuts[i + 1] > cuts[i]) bands.push({ a: cuts[i], b: cuts[i + 1], line: false });

  // Each band's colours along the other direction (per row or column, the
  // colour most of the band has there).
  const sig = (bd: Band): Int16Array => {
    const first = sigAt(bd.a);
    const out = new Int16Array(first.length);
    for (let k = 0; k < first.length; k++) {
      const tally = new Map<number, number>();
      for (let p = bd.a; p < bd.b; p++) { const v = sigAt(p)[k]; tally.set(v, (tally.get(v) ?? 0) + 1); }
      let best = -1, bn = -1;
      for (const [v, n] of tally) if (n > bn) { bn = n; best = v; }
      out[k] = best;
    }
    return out;
  };
  const same = (a: Int16Array, b: Int16Array) => {
    let n = 0;
    for (let k = 0; k < a.length; k++) if (a[k] === b[k]) n++;
    return n / a.length;
  };

  // A narrow band between two bands that match is a bar: it stays, as a
  // line. Any other band narrower than a fifth of a stitch is the soft edge
  // between two colours and joins the side it is more like. (Bands a little
  // wider stay here; a lone one with no partner across the window may still
  // give up its stitch when the widths are chosen.)
  const sliver = Math.max(1.5, stitch * 0.2);
  const lineMax = stitch * 1.5;
  for (let guard = 0; guard < 200; guard++) {
    const sigs = bands.map(sig);
    for (let i = 0; i < bands.length; i++) {
      const w = bands[i].b - bands[i].a;
      // (Thinner than the bands either side: between two bars, the pane is
      // not the line.)
      bands[i].line = i > 0 && i < bands.length - 1 && w < lineMax &&
        w < 0.75 * Math.min(bands[i - 1].b - bands[i - 1].a, bands[i + 1].b - bands[i + 1].a) &&
        same(sigs[i - 1], sigs[i + 1]) >= 0.85 && same(sigs[i], sigs[i - 1]) < 0.75;
    }
    let worst = -1, ww = Infinity;
    for (let i = 0; i < bands.length; i++) {
      const w = bands[i].b - bands[i].a;
      if (!bands[i].line && w < sliver && w < ww && bands.length > 1) { ww = w; worst = i; }
    }
    if (worst < 0) break;
    const i = worst;
    const left = i > 0 ? same(sigs[i], sigs[i - 1]) : -1;
    const right = i < bands.length - 1 ? same(sigs[i], sigs[i + 1]) : -1;
    const into = right > left || (right === left && i < bands.length - 1 && (bands[i + 1].b - bands[i + 1].a) > (i > 0 ? bands[i - 1].b - bands[i - 1].a : -1)) ? i + 1 : i - 1;
    const merged: Band = { a: Math.min(bands[i].a, bands[into].a), b: Math.max(bands[i].b, bands[into].b), line: false };
    bands = bands.filter((_, k) => k !== i && k !== into);
    bands.splice(Math.min(i, into), 0, merged);
  }
  return bands;
}

/**
 * Whole stitches for each band (step 4). Bands that repeat share a width;
 * bars thinner than a stitch get one; the total stays near the true size.
 * Returns null when no layout is possible.
 */
/** CIE94 colour difference with hue counted twice over: a muted green is
 *  better matched by a green than by a grey-brown of its lightness. */
function hueDiff(a: Rgb, b: Rgb): number {
  const dL = a[0] - b[0];
  const C1 = Math.hypot(a[1], a[2]), C2 = Math.hypot(b[1], b[2]), dC = C1 - C2;
  const dH2 = Math.max(0, (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 - dC ** 2);
  return Math.sqrt(dL ** 2 + (dC / (1 + 0.045 * C1)) ** 2 + (2 * dH2) / (1 + 0.015 * C1) ** 2);
}

export function quantise(
  widths: number[], line: boolean[], cls: number[], dropLines: boolean, optional: boolean[], fixed?: (number | undefined)[],
): { k: number[]; cost: number }[] {
  const nc = Math.max(...cls) + 1;
  const n = new Array(nc).fill(0), w = new Array(nc).fill(0), isLine = new Array(nc).fill(false), opt = new Array(nc).fill(true);
  for (let i = 0; i < widths.length; i++) { n[cls[i]]++; w[cls[i]] += widths[i]; if (line[i]) isLine[cls[i]] = true; if (!optional[i]) opt[cls[i]] = false; }
  for (let c = 0; c < nc; c++) w[c] /= n[c];
  const total = widths.reduce((s, x) => s + x, 0);
  const options: number[][] = [];
  const fix: (number | undefined)[] = new Array(nc).fill(undefined);
  if (fixed) for (let i = 0; i < widths.length; i++) if (fixed[i] !== undefined) fix[cls[i]] = fixed[i];
  for (let c = 0; c < nc; c++) {
    if (fix[c] !== undefined) { options.push([fix[c]!]); continue; }
    if (isLine[c]) { options.push(dropLines ? [0] : [1]); continue; }
    const lo = Math.max(1, Math.floor(w[c]) - 1), hi = Math.max(1, Math.ceil(w[c]) + 1);
    const o: number[] = opt[c] ? [0] : [];
    for (let k = lo; k <= hi; k++) o.push(k);
    options.push(o);
  }
  // The few cheapest layouts (the frame's width across is then matched
  // with its width down: see below).
  const KEEP = 8;
  const top: { pick: number[]; cost: number }[] = [];
  const pick = new Array(nc).fill(0);
  const bound = () => (top.length < KEEP ? Infinity : top[top.length - 1].cost);
  const walk = (c: number, cost: number, sum: number) => {
    if (cost >= bound()) return;
    if (c === nc) {
      const t = cost + 1.5 * (sum - total) ** 2;
      if (t < bound()) {
        top.push({ pick: pick.slice(), cost: t });
        top.sort((a, b) => a.cost - b.cost);
        if (top.length > KEEP) top.pop();
      }
      return;
    }
    for (const k of options[c]) {
      pick[c] = k;
      const e = isLine[c] ? 0 : n[c] * (k - w[c]) ** 2;
      walk(c + 1, cost + e, sum + n[c] * k);
    }
  };
  walk(0, 0, 0);
  return top.map((t) => ({ k: widths.map((_, i) => t.pick[cls[i]]), cost: t.cost }));
}

export function regulariseWindows(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, W: number, H: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: (Rgb | null)[],
  usage: Record<string, number>,
  keep?: Uint8Array,
): WindowReport {
  const report: WindowReport = { found: 0, kinds: [], stitches: 0, boxes: [] };
  const P = srcW * srcH;
  const sx = srcW / rw, sy = srcH / rh, stitch = Math.min(sx, sy);
  if (stitch < 3) return report; // the picture is too small to see bars in

  // ---- The picture as the chart's threads (soft edges decided first). ----
  const rgb = unblendSoftEdges(src instanceof Uint8Array ? src : Uint8Array.from(src), srcW, srcH);
  const threads = paletteRgb.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  // The picture's own colour at a pixel (for reading bars straight from it).
  const plabCache = new Map<number, Rgb>();
  const plabAt = (o: number): Rgb => {
    const key = ((rgb[o] >> 2) << 12) | ((rgb[o + 1] >> 2) << 6) | (rgb[o + 2] >> 2);
    let v = plabCache.get(key);
    if (!v) { v = lab(rgb[o], rgb[o + 1], rgb[o + 2]); plabCache.set(key, v); }
    return v;
  };
  if (!threads.length) return report;
  const labs = paletteRgb.map((c) => (c ? lab(c[0], c[1], c[2]) : null));
  const cache = new Map<number, number>();
  const label = new Int16Array(P);
  for (let p = 0; p < P; p++) {
    const r = rgb[p * 3], g = rgb[p * 3 + 1], b = rgb[p * 3 + 2];
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let t = cache.get(key);
    if (t === undefined) {
      const l = lab(r, g, b);
      let best = -1, bd = Infinity;
      for (const i of threads) {
        const m = labs[i]!;
        const d = (l[0] - m[0]) ** 2 + (l[1] - m[1]) ** 2 + (l[2] - m[2]) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      t = best;
      cache.set(key, t);
    }
    label[p] = t;
  }

  // Shades close enough to read as one colour in the picture (the glass and
  // its shadow edge, a frame and its lighter side) count as one while
  // looking for shapes; the stitches still use the exact shades.
  const fam = new Int16Array(paletteRgb.length).fill(-1);
  const famSeed: number[] = [];
  {
    const seen = new Map<number, number>();
    for (let p = 0; p < P; p++) seen.set(label[p], (seen.get(label[p]) ?? 0) + 1);
    const byUse = [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const seeds: number[] = [];
    for (const k of byUse) {
      const a = labs[k]!;
      let joined = -1;
      for (let f = 0; f < seeds.length; f++) {
        const b = labs[seeds[f]]!;
        if ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 < 13 * 13) { joined = f; break; }
      }
      if (joined < 0) { joined = seeds.length; seeds.push(k); famSeed.push(k); }
      fam[k] = joined;
    }
  }
  const flabel = new Int16Array(P);
  for (let p = 0; p < P; p++) flabel[p] = fam[label[p]];

  // ---- Patches of one colour (4-connected). ----
  const comp = new Int32Array(P).fill(-1);
  const cx0: number[] = [], cy0: number[] = [], cx1: number[] = [], cy1: number[] = [], carea: number[] = [], clab: number[] = [];
  {
    const stack = new Int32Array(P);
    for (let s = 0; s < P; s++) {
      if (comp[s] >= 0) continue;
      const id = carea.length, L = flabel[s];
      let top = 0, area = 0, minx = srcW, miny = srcH, maxx = -1, maxy = -1;
      stack[top++] = s; comp[s] = id;
      while (top) {
        const p = stack[--top];
        area++;
        const x = p % srcW, y = (p / srcW) | 0;
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
        if (x > 0 && comp[p - 1] < 0 && flabel[p - 1] === L) { comp[p - 1] = id; stack[top++] = p - 1; }
        if (x < srcW - 1 && comp[p + 1] < 0 && flabel[p + 1] === L) { comp[p + 1] = id; stack[top++] = p + 1; }
        if (y > 0 && comp[p - srcW] < 0 && flabel[p - srcW] === L) { comp[p - srcW] = id; stack[top++] = p - srcW; }
        if (y < srcH - 1 && comp[p + srcW] < 0 && flabel[p + srcW] === L) { comp[p + srcW] = id; stack[top++] = p + srcW; }
      }
      cx0.push(minx); cy0.push(miny); cx1.push(maxx); cy1.push(maxy); carea.push(area); clab.push(L);
    }
  }

  // ---- Step 1: panes, and glass made of panes. ----
  const minSide = Math.max(4, stitch * 0.4);
  const panes: number[] = [];
  for (let c = 0; c < carea.length; c++) {
    const w = cx1[c] - cx0[c] + 1, h = cy1[c] - cy0[c] + 1;
    if (w < minSide || h < minSide) continue;
    if (w > srcW * 0.4 || h > srcH * 0.4) continue;
    if (cx0[c] === 0 || cy0[c] === 0 || cx1[c] === srcW - 1 || cy1[c] === srcH - 1) continue;
    if (carea[c] / (w * h) < 0.85) continue;
    panes.push(c);
  }
  // The colour most of a strip of the picture has, and its share.
  const strip = (x0: number, y0: number, x1: number, y1: number, map: Int16Array = label): [number, number] => {
    const tally = new Map<number, number>();
    let n = 0;
    for (let y = Math.max(0, y0); y <= Math.min(srcH - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(srcW - 1, x1); x++) {
        const v = map[y * srcW + x];
        tally.set(v, (tally.get(v) ?? 0) + 1); n++;
      }
    }
    let best = -1, bn = 0;
    for (const [v, k] of tally) if (k > bn) { bn = k; best = v; }
    return [best, n ? bn / n : 0];
  };
  const parent = panes.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let i = 0; i < panes.length; i++) {
    for (let j = i + 1; j < panes.length; j++) {
      const a = panes[i], b = panes[j];
      // Panes of one window are alike but need not match: the upper sash
      // often catches more light than the lower.
      if (clab[a] !== clab[b]) {
        const A = labs[famSeed[clab[a]]]!, B = labs[famSeed[clab[b]]]!;
        if ((A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2 + (A[2] - B[2]) ** 2 > 30 * 30) continue;
      }
      const wa = cx1[a] - cx0[a] + 1, wb = cx1[b] - cx0[b] + 1, ha = cy1[a] - cy0[a] + 1, hb = cy1[b] - cy0[b] + 1;
      // Side by side: same top and bottom, a thin gap of one colour.
      const tolH = Math.max(2, 0.12 * Math.min(ha, hb));
      if (Math.abs(cy0[a] - cy0[b]) <= tolH && Math.abs(cy1[a] - cy1[b]) <= tolH && Math.min(wa, wb) / Math.max(wa, wb) >= 0.6) {
        const [l, r] = cx0[a] < cx0[b] ? [a, b] : [b, a];
        const gap = cx0[r] - cx1[l] - 1;
        if (gap >= 1 && gap <= 0.5 * Math.min(wa, wb)) {
          const [gl, share] = strip(cx1[l] + 1, Math.max(cy0[a], cy0[b]), cx0[r] - 1, Math.min(cy1[a], cy1[b]), flabel);
          if (share >= 0.75 && gl !== clab[a] && gl !== clab[b]) parent[find(i)] = find(j);
        }
      }
      // One above the other.
      const tolW = Math.max(2, 0.12 * Math.min(wa, wb));
      if (Math.abs(cx0[a] - cx0[b]) <= tolW && Math.abs(cx1[a] - cx1[b]) <= tolW && Math.min(ha, hb) / Math.max(ha, hb) >= 0.6) {
        const [t, u] = cy0[a] < cy0[b] ? [a, b] : [b, a];
        const gap = cy0[u] - cy1[t] - 1;
        if (gap >= 1 && gap <= 0.5 * Math.min(ha, hb)) {
          const [gl, share] = strip(Math.max(cx0[a], cx0[b]), cy1[t] + 1, Math.min(cx1[a], cx1[b]), cy0[u] - 1, flabel);
          if (share >= 0.75 && gl !== clab[a] && gl !== clab[b]) parent[find(i)] = find(j);
        }
      }
    }
  }
  const clusters = new Map<number, number[]>();
  for (let i = 0; i < panes.length; i++) {
    const r = find(i);
    if (!clusters.has(r)) clusters.set(r, []);
    clusters.get(r)!.push(panes[i]);
  }
  const glasses: Glass[] = [];
  const spread = (vals: number[], tol: number): number => {
    const s = [...vals].sort((a, b) => a - b);
    let n = 1;
    for (let i = 1; i < s.length; i++) if (s[i] - s[i - 1] > tol) n++;
    return n;
  };
  for (const members of clusters.values()) {
    const tol = Math.max(2, stitch * 0.2);
    const nc = spread(members.map((c) => cx0[c]), tol);
    const nr = spread(members.map((c) => cy0[c]), tol);
    // A full grid of panes, each place filled once.
    if (nc * nr !== members.length) continue;
    if (spread(members.map((c) => cx1[c]), tol) !== nc || spread(members.map((c) => cy1[c]), tol) !== nr) continue;
    glasses.push({
      x0: Math.min(...members.map((c) => cx0[c])), y0: Math.min(...members.map((c) => cy0[c])),
      x1: Math.max(...members.map((c) => cx1[c])), y1: Math.max(...members.map((c) => cy1[c])),
      label: clab[members[0]], fams: [...new Set(members.map((c) => clab[c]))].sort((a, b) => a - b), nv: nc - 1, nh: nr - 1, panes: members.length,
    });
  }
  // ---- Glass seen through a frame: what one piece of frame encloses, split
  // by bars read straight from the picture, whatever the glass shows
  // (curtains drawn, a plant on the sill, a lit room). The panes are then
  // rectangles of mixed colours, which the look for one-colour panes above
  // cannot see; and in a soft or compressed picture the bars may be broken
  // in places, which a look at whole lines across the glass does not mind. ----
  {
    const lattices: { box: Rect; glass: Glass }[] = [];
    for (let c = 0; c < carea.length; c++) {
      const x0 = cx0[c], y0 = cy0[c], x1 = cx1[c], y1 = cy1[c];
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (Math.min(bw, bh) < minSide + 2) continue;
      if (bw > srcW * 0.4 || bh > srcH * 0.4) continue;
      if (x0 === 0 || y0 === 0 || x1 === srcW - 1 || y1 === srcH - 1) continue;
      // A frame and its bars are mostly holes.
      if (carea[c] > 0.7 * bw * bh) continue;
      // Inside the frame's box: the frame (-1), what reaches the box's edge
      // without crossing the frame (-2), and the holes (1, 2, ...).
      // (The frame's own shades count as frame: a bar in shadow where it
      // meets a curtain is still a bar.)
      const loc = new Int32Array(bw * bh);
      const F = labs[famSeed[clab[c]]]!;
      const nearFrame = paletteRgb.map((_, i) => { const m = labs[i]; return !!m && (m[0] - F[0]) ** 2 + (m[1] - F[1]) ** 2 + (m[2] - F[2]) ** 2 < 20 * 20; });
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const p = y * srcW + x;
        if (comp[p] === c || nearFrame[label[p]]) loc[(y - y0) * bw + (x - x0)] = -1;
      }
      const q = new Int32Array(bw * bh);
      let qh = 0, qt = 0;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        if (x > 0 && y > 0 && x < bw - 1 && y < bh - 1) continue;
        const k = y * bw + x;
        if (loc[k] === 0) { loc[k] = -2; q[qt++] = k; }
      }
      while (qh < qt) {
        const k = q[qh++], x = k % bw, y = (k / bw) | 0;
        for (const n of [x > 0 ? k - 1 : -1, x < bw - 1 ? k + 1 : -1, y > 0 ? k - bw : -1, y < bh - 1 ? k + bw : -1]) {
          if (n >= 0 && loc[n] === 0) { loc[n] = -2; q[qt++] = n; }
        }
      }
      // The glass: what the frame encloses (the bars inside it may be broken
      // where a curtain or the picture's softness runs into them).
      let encl = 0;
      const rowsE = new Int32Array(bh), colsE = new Int32Array(bw);
      const famTally = new Map<number, number>();
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        if (loc[y * bw + x] !== 0) continue;
        encl++; rowsE[y]++; colsE[x]++;
        const f = flabel[(y + y0) * srcW + x + x0];
        famTally.set(f, (famTally.get(f) ?? 0) + 1);
      }
      if (encl < 2 * minSide * minSide) continue;
      let r0 = 0, r1 = bh - 1, c0 = 0, c1 = bw - 1;
      {
        const rM = Math.max(...rowsE), cM = Math.max(...colsE);
        while (r0 < r1 && rowsE[r0] < 0.25 * rM) r0++;
        while (r1 > r0 && rowsE[r1] < 0.25 * rM) r1--;
        while (c0 < c1 && colsE[c0] < 0.25 * cM) c0++;
        while (c1 > c0 && colsE[c1] < 0.25 * cM) c1--;
      }
      const gw0 = c1 - c0 + 1, gh0 = r1 - r0 + 1;
      if (gw0 < minSide || gh0 < minSide) continue;
      {
        let inBox = 0;
        for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) if (loc[y * bw + x] === 0) inBox++;
        if (inBox < 0.6 * gw0 * gh0) continue;
      }
      const fams = [...famTally.entries()].filter(([, n]) => n >= 0.08 * encl).sort((a, b) => b[1] - a[1]);
      if (!fams.length) continue;
      // Glass stands out from its frame (stones set in a lintel do not).
      const G = labs[famSeed[fams[0][0]]]!;
      if (fams.some(([f]) => f === clab[c]) || (F[0] - G[0]) ** 2 + (F[1] - G[1]) ** 2 + (F[2] - G[2]) ** 2 < 25 * 25) continue;
      // Bars: lines straight across or down the glass that are mostly the
      // frame's colour (nearer it than the glass's), read from the picture.
      const colS = new Float32Array(gw0), rowS = new Float32Array(gh0);
      for (let y = 0; y < gh0; y++) for (let x = 0; x < gw0; x++) {
        const pp = ((y + y0 + r0) * srcW + (x + x0 + c0)) * 3;
        const l = plabAt(pp);
        const dF = (l[0] - F[0]) ** 2 + (l[1] - F[1]) ** 2 + (l[2] - F[2]) ** 2;
        const dG = (l[0] - G[0]) ** 2 + (l[1] - G[1]) ** 2 + (l[2] - G[2]) ** 2;
        if (dF < dG && dF < 30 * 30) { colS[x]++; rowS[y]++; }
      }
      for (let x = 0; x < gw0; x++) colS[x] /= gh0;
      for (let y = 0; y < gh0; y++) rowS[y] /= gw0;
      const split = (prof: Float32Array) => {
        const runs: [number, number][] = [];
        let a0 = -1;
        for (let i = 0; i <= prof.length; i++) {
          const on = i < prof.length && prof[i] >= 0.55;
          if (on && a0 < 0) a0 = i;
          if (!on && a0 >= 0) { runs.push([a0, i]); a0 = -1; }
        }
        // (Frame at the glass's edge is no bar.)
        let lo = 0, hi = prof.length;
        if (runs.length && runs[0][0] === 0) lo = runs.shift()![1];
        if (runs.length && runs[runs.length - 1][1] === prof.length) hi = runs.pop()![0];
        const segs: number[] = [];
        let at = lo;
        for (const [ra, rb] of runs) { segs.push(ra - at); at = rb; }
        segs.push(hi - at);
        const minSeg = Math.min(...segs), maxSeg = Math.max(...segs);
        const ok = hi - lo >= minSide && minSeg >= minSide && minSeg / maxSeg >= 0.6 && runs.every(([ra, rb]) => rb - ra <= 0.5 * minSeg);
        return { ok, lo, hi, bars: runs.length, at: runs.map(([ra, rb]) => [ra - lo, rb - lo] as [number, number]) };
      };
      const sx2 = split(colS), sy2 = split(rowS);
      if (!sx2.ok || !sy2.ok || sx2.bars + sy2.bars < 1) continue;
      let frameLabel = -1;
      {
        const t = new Map<number, number>();
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const p = y * srcW + x; if (comp[p] === c) t.set(label[p], (t.get(label[p]) ?? 0) + 1); }
        let bn = 0;
        for (const [k, n] of t) if (n > bn) { bn = n; frameLabel = k; }
      }
      const glass: Glass = {
        x0: x0 + c0 + sx2.lo, y0: y0 + r0 + sy2.lo, x1: x0 + c0 + sx2.hi - 1, y1: y0 + r0 + sy2.hi - 1,
        label: fams[0][0], fams: fams.map(([f]) => f).sort((a, b) => a - b), nv: sx2.bars, nh: sy2.bars, panes: (sx2.bars + 1) * (sy2.bars + 1),
        own: fams.length >= 2, barsX: sx2.at, barsY: sy2.at, frameLabel,
      };
      lattices.push({ box: { x0, y0, x1, y1 }, glass });
    }
    // Glass holds no other window (what a wall encloses is its windows).
    const within = (a: Rect, b: Rect) => a.x0 >= b.x0 && a.x1 <= b.x1 && a.y0 >= b.y0 && a.y1 <= b.y1;
    for (const L of lattices) {
      if (lattices.some((o) => o !== L && within(o.box, L.glass))) continue;
      const g = L.glass;
      // A window already found whole from its panes stays as found, so that
      // windows of one kind are all measured the same way.
      const iou = (a: Rect, b: Rect) => {
        const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1), iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1);
        const inter = ix * iy, ua = (a.x1 - a.x0 + 1) * (a.y1 - a.y0 + 1) + (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) - inter;
        return ua > 0 ? inter / ua : 0;
      };
      const same = glasses.some((o) => iou(o, g) >= 0.5);
      if (!same) glasses.push(g);
    }
  }
  if (!glasses.length) return report;

  // Glass inside another glass (a bar of one window seen as glass) is part
  // of that window.
  // (Give or take a few pixels: a row of panes found on its own sits inside
  // the whole window found from its frame.)
  const tolIn = Math.max(2, 0.35 * stitch);
  const inside = (a: Rect, b: Rect) => a !== b && a.x0 >= b.x0 - tolIn && a.x1 <= b.x1 + tolIn && a.y0 >= b.y0 - tolIn && a.y1 <= b.y1 + tolIn;
  const areaOf = (g: Rect) => (g.x1 - g.x0 + 1) * (g.y1 - g.y0 + 1);
  const glassList = glasses.filter((g, gi) => !glasses.some((o, oi) => inside(g, o) && (areaOf(o) > areaOf(g) || (areaOf(o) === areaOf(g) && oi < gi))));

  // ---- Step 3: kinds of window, by bars and size of glass. ----
  const order = glassList.map((_, i) => i).sort((a, b) => {
    const A = glassList[a], B = glassList[b];
    return (B.x1 - B.x0) * (B.y1 - B.y0) - (A.x1 - A.x0) * (A.y1 - A.y0);
  });
  const kinds: number[][] = [];
  for (const i of order) {
    const g = glassList[i], gw = g.x1 - g.x0 + 1, gh = g.y1 - g.y0 + 1;
    let placed = false;
    for (const k of kinds) {
      const r = glassList[k[0]], w0 = r.x1 - r.x0 + 1, h0 = r.y1 - r.y0 + 1;
      if (r.nv !== g.nv || r.nh !== g.nh) continue;
      // Glass that shows curtains or a room may show them differently in
      // each window: the glass colours of one need only be among the other's.
      const sub = (a: number[], b: number[]) => a.every((f) => b.includes(f));
      // And windows alike in all but the shade of their glass (light falls
      // on one more than the other: Delaney, 28 Dec 2026) are one kind.
      const R = labs[famSeed[r.label]], G2 = labs[famSeed[g.label]];
      const shadeApart = !!R && !!G2 && (R[0] - G2[0]) ** 2 + (R[1] - G2[1]) ** 2 + (R[2] - G2[2]) ** 2 <= 30 * 30;
      if (r.fams.join() !== g.fams.join() && !((r.own || g.own) && (sub(r.fams, g.fams) || sub(g.fams, r.fams))) && !shadeApart) continue;
      if (Math.abs(gw - w0) > Math.max(0.6 * sx, 0.1 * w0) || Math.abs(gh - h0) > Math.max(0.6 * sy, 0.1 * h0)) continue;
      k.push(i); placed = true; break;
    }
    if (!placed) kinds.push([i]);
  }

  const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
  interface Plan {
    members: number[];
    tpl: Int16Array; tw: number; th: number; // template incl. a one-stitch margin
    wall: number;
    colours: Set<number>;
    /** Stitches from the glass centre to the window's centre. */
    shift: [number, number];
    avg: Int16Array; FW: number; ext: number; gw: number; gh: number;
    out: { l: number; r: number; t: number; b: number };
    /** Its glass shows more than one colour (see Glass.own). */
    own: boolean;
    glassFams: Set<number>;
  }
  const plans: Plan[] = [];
  const acrossDone: { widths: number[]; line: boolean[]; k: number[] }[] = [];
  const labelsUsed: number[] = [];
  const idOf = new Map<number, number>();
  for (const members of kinds) {
    const g0 = glassList[members[0]];
    const bars = g0.nv + g0.nh > 0;
    if (!bars && members.length < 2) continue;
    const own = members.some((i) => glassList[i].own);
    const glassFams = new Set(members.flatMap((i) => glassList[i].fams));
    const gwM = Math.round(median(members.map((i) => glassList[i].x1 - glassList[i].x0 + 1)));
    const ghM = Math.round(median(members.map((i) => glassList[i].y1 - glassList[i].y0 + 1)));
    // ---- Average window: every member laid over the others, glass on
    // glass, with room round it for the frame, surround and some wall. ----
    const ext = Math.max(Math.round(2 * stitch), Math.round(0.6 * Math.min(gwM, ghM)));
    const FW = gwM + 2 * ext, FH = ghM + 2 * ext;
    const mapX = (g: Glass, u: number) => {
      const iw = g.x1 - g.x0 + 1;
      if (u < ext) return g.x0 - (ext - u);
      if (u >= ext + gwM) return g.x1 + 1 + (u - ext - gwM);
      return Math.min(g.x1, Math.max(g.x0, Math.round(g.x0 + (u - ext + 0.5) * (iw / gwM) - 0.5)));
    };
    const mapY = (g: Glass, v: number) => {
      const ih = g.y1 - g.y0 + 1;
      if (v < ext) return g.y0 - (ext - v);
      if (v >= ext + ghM) return g.y1 + 1 + (v - ext - ghM);
      return Math.min(g.y1, Math.max(g.y0, Math.round(g.y0 + (v - ext + 0.5) * (ih / ghM) - 0.5)));
    };
    const votesFor = (mirror: boolean) => {
      const tallies: Map<number, number>[] = [];
      for (let q = 0; q < FW * FH; q++) tallies.push(new Map());
      for (const i of members) {
        const g = glassList[i];
        for (let v = 0; v < FH; v++) {
          const y = mapY(g, v);
          if (y < 0 || y >= srcH) continue;
          for (let u = 0; u < FW; u++) {
            const x = mapX(g, u);
            if (x < 0 || x >= srcW) continue;
            const L = label[y * srcW + x];
            const t1 = tallies[v * FW + u];
            t1.set(L, (t1.get(L) ?? 0) + 1);
            if (mirror) {
              const t2 = tallies[v * FW + (FW - 1 - u)];
              t2.set(L, (t2.get(L) ?? 0) + 1);
            }
          }
        }
      }
      const avg = new Int16Array(FW * FH).fill(-1);
      for (let q = 0; q < FW * FH; q++) {
        let best = -1, bn = 0;
        for (const [k, n] of tallies[q]) if (n > bn) { bn = n; best = k; }
        avg[q] = best;
      }
      return avg;
    };
    let avg = votesFor(false);
    // The wall: what the outer edge of that room mostly is.
    let wall = -1;
    {
      const tally = new Map<number, number>();
      const ring = Math.max(2, Math.round(stitch * 0.2));
      for (let v = 0; v < FH; v++) for (let u = 0; u < FW; u++) {
        if (u >= ring && v >= ring && u < FW - ring && v < FH - ring) continue;
        const L = avg[v * FW + u];
        if (L >= 0) tally.set(L, (tally.get(L) ?? 0) + 1);
      }
      let wn = 0;
      for (const [k, n] of tally) if (n > wn) { wn = n; wall = k; }
    }
    if (wall < 0) continue;
    // Frame and surround: out from the glass on each side until the wall
    // starts and carries on.
    const sideOut = (side: "l" | "r" | "t" | "b", run = Math.max(2, Math.round(stitch * 0.4))) => {
      const isWall = (d: number) => {
        let n = 0, w = 0;
        if (side === "l" || side === "r") {
          const u = side === "l" ? ext - d : ext + gwM - 1 + d;
          if (u < 0 || u >= FW) return true;
          const inset = Math.round(ghM * 0.15);
          for (let v = ext + inset; v < ext + ghM - inset; v++) { n++; if (avg[v * FW + u] === wall) w++; }
        } else {
          const v = side === "t" ? ext - d : ext + ghM - 1 + d;
          if (v < 0 || v >= FH) return true;
          const inset = Math.round(gwM * 0.15);
          for (let u = ext + inset; u < ext + gwM - inset; u++) { n++; if (avg[v * FW + u] === wall) w++; }
        }
        return n > 0 && w / n >= 0.6;
      };
      for (let d = 1; d <= ext; d++) {
        let all = true;
        for (let e = d; e < d + run && e <= ext; e++) if (!isWall(e)) { all = false; break; }
        if (all) return d - 1;
      }
      return -1;
    };
    const out = { l: sideOut("l"), r: sideOut("r"), t: sideOut("t"), b: sideOut("b") };
    // Something else close against one side (a band of brick under the
    // eaves just above the top windows): the wall shows there only briefly,
    // or not at all. Then that side is as deep as its opposite, or as the
    // sides either side of it.
    for (const k of ["l", "r", "t", "b"] as const) if (out[k] < 0) out[k] = sideOut(k, 1);
    const across = [out.l, out.r].filter((v) => v >= 0), down = [out.t, out.b].filter((v) => v >= 0);
    if (out.l < 0 && out.r >= 0) out.l = out.r;
    if (out.r < 0 && out.l >= 0) out.r = out.l;
    if (out.t < 0) out.t = across.length ? Math.min(...across) : out.b;
    if (out.b < 0) out.b = down.length && out.t >= 0 ? out.t : across.length ? Math.min(...across) : -1;
    if (out.l < 0 || out.r < 0 || out.t < 0 || out.b < 0) continue; // no wall round it
    const ringed = out.l > 0 && out.r > 0 && out.t > 0 && out.b > 0;
    // Plain glass needs a frame and a twin; glass with bars needs one or the other.
    if (!bars && !(ringed && members.length >= 2)) continue;
    if (bars && !ringed && members.length < 2) continue;
    // A symmetric window is drawn symmetric.
    {
      let agree = 0, n = 0;
      // (Curtains drawn to one side do not make the window itself lopsided.)
      const as = (L: number) => (own && L >= 0 && glassFams.has(fam[L]) ? -2 : L);
      for (let v = ext - out.t; v < ext + ghM + out.b; v++) {
        for (let u = ext - out.l; u < ext + gwM + out.r; u++) {
          n++;
          if (as(avg[v * FW + u]) === as(avg[v * FW + (FW - 1 - u)])) agree++;
        }
      }
      if (n && agree / n >= 0.9) avg = votesFor(true);
    }
    for (const L of avg) if (L >= 0 && !idOf.has(L)) { idOf.set(L, labelsUsed.length); labelsUsed.push(L); }
    // The window's box inside the room, and a one-stitch margin round it.
    const Bw = gwM + out.l + out.r, Bh = ghM + out.t + out.b;
    const bx = ext - out.l, by = ext - out.t;
    const mx = Math.min(bx, Math.round(sx)), my = Math.min(by, Math.round(sy));

    // ---- Step 4: bands across and down, in whole stitches. ----
    // Bands follow the window's colours as the eye groups them (a sill and
    // its shadow are one band); each stitch still takes the exact shade.
    // All the panes' shades count as one: glass is glass, lit or not.
    const famAt = (q: number) => (avg[q] >= 0 ? (glassFams.has(fam[avg[q]]) ? g0.fams[0] : fam[avg[q]]) : -1);
    const colSig = (u: number) => { const s = new Int16Array(Bh); for (let v = 0; v < Bh; v++) s[v] = famAt((v + by) * FW + u + bx); return s; };
    const rowSig = (v: number) => { const s = new Int16Array(Bw); for (let u = 0; u < Bw; u++) s[u] = famAt((v + by) * FW + u + bx); return s; };
    // A thin line outside the glass (a groove in a sill, a line of shade in
    // a lintel) is no glazing bar: it need not take a stitch.
    const barsOnly = (bands: Band[], px: number, glassStart: number, glassLen: number) => bands.map((bd) =>
      bd.line && (bd.b - bd.a) / px < 0.5 && !(bd.a >= glassStart - 2 && bd.b <= glassStart + glassLen + 2) ? { ...bd, line: false } : bd);
    // Glass found by its frame has its bars read from the picture already:
    // those stand, whatever the average window's shades make of them (in a
    // soft or compressed picture a thin bar's shades wander).
    const withBars = (bands: Band[], start: number, len: number, axis: "x" | "y") => {
      const own = members.map((i) => glassList[i]).filter((g) => (axis === "x" ? g.barsX : g.barsY) !== undefined);
      if (!own.length) return bands;
      const n = (axis === "x" ? own[0].barsX! : own[0].barsY!).length;
      const same = own.filter((g) => (axis === "x" ? g.barsX! : g.barsY!).length === n);
      const at: [number, number][] = [];
      for (let k = 0; k < n; k++) {
        let a = 0, b = 0;
        for (const g of same) {
          const size = axis === "x" ? g.x1 - g.x0 + 1 : g.y1 - g.y0 + 1;
          const bar = (axis === "x" ? g.barsX! : g.barsY!)[k];
          a += bar[0] / size; b += bar[1] / size;
        }
        const A = start + Math.round((a / same.length) * len);
        at.push([A, Math.max(A + 1, start + Math.round((b / same.length) * len))]);
      }
      const outB: Band[] = [];
      for (const bd of bands) { if (bd.b <= start) outB.push({ ...bd }); else if (bd.a < start) outB.push({ a: bd.a, b: start, line: false }); }
      let p0 = start;
      for (const [A, B] of at) { if (A > p0) outB.push({ a: p0, b: A, line: false }); outB.push({ a: A, b: B, line: true }); p0 = B; }
      if (start + len > p0) outB.push({ a: p0, b: start + len, line: false });
      for (const bd of bands) { if (bd.a >= start + len) outB.push({ ...bd }); else if (bd.b > start + len) outB.push({ a: start + len, b: bd.b, line: false }); }
      return outB;
    };
    const xb0 = withBars(barsOnly(readBands(colSig, Bw, sx), sx, out.l, gwM), out.l, gwM, "x");
    const yb0 = withBars(barsOnly(readBands(rowSig, Bh, sy), sy, out.t, ghM), out.t, ghM, "y");
    if (xb0.length < 1 || yb0.length < 1) continue;

    // Bands alike in colour and width share a width, and so do bands that
    // mirror each other across the window (the two sides of a frame).
    // Each band's partner across the glass's centre line, if it has one of
    // about its width (the two sides of a frame, whatever their shades).
    const partners = (bands: Band[], glassMid: number) => bands.map((bd, i) => {
      const w = bd.b - bd.a, m = 2 * glassMid - (bd.a + bd.b) / 2;
      // The band on the centre line is its own partner.
      if (Math.abs(m - (bd.a + bd.b) / 2) <= Math.max(2, w * 0.25)) return i;
      for (let j = 0; j < bands.length; j++) {
        if (j === i) continue;
        const o = bands[j];
        if (o.line !== bd.line || m < o.a - 1 || m > o.b + 1) continue;
        const ow = o.b - o.a;
        if (Math.min(w, ow) / Math.max(w, ow) >= 0.6 || Math.abs(w - ow) <= 2) return j;
      }
      return -1;
    });
    // Bands alike in colour and width share a width, and so do partners.
    const classes = (bands: Band[], at: (p: number) => Int16Array, pair: number[], glass?: [number, number]) => {
      const sigs = bands.map((bd) => at(Math.floor((bd.a + bd.b - 1) / 2)));
      const n = bands.length;
      const par = bands.map((_, i) => i);
      const root = (i: number): number => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
      const width = (i: number) => bands[i].b - bands[i].a;
      const alikeWidth = (i: number, j: number) => Math.min(width(i), width(j)) / Math.max(width(i), width(j)) >= 0.7 || Math.abs(width(i) - width(j)) <= 2;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (bands[i].line !== bands[j].line || (pair[i] < 0) !== (pair[j] < 0)) continue;
        let s = 0;
        for (let k = 0; k < sigs[i].length; k++) if (sigs[i][k] === sigs[j][k]) s++;
        if (s / sigs[i].length >= 0.85 && alikeWidth(i, j)) par[root(j)] = root(i);
      }
      for (let i = 0; i < n; i++) if (pair[i] >= 0 && pair[pair[i]] === i) par[root(pair[i])] = root(i);
      // Every pane of the glass is the same size, so the bars sit evenly
      // (even where the picture draws one row of panes taller).
      if (glass && bands.some((bd) => bd.line && bd.a >= glass[0] - 2 && bd.b <= glass[1] + 2)) {
        const panes = bands.map((bd, i) => (!bd.line && bd.a >= glass[0] - 2 && bd.b <= glass[1] + 2 && (bd.b - bd.a) >= 0.3 * (glass[1] - glass[0]) / (bands.filter((o) => o.line).length + 1) ? i : -1)).filter((i) => i >= 0);
        for (const i of panes.slice(1)) par[root(i)] = root(panes[0]);
      }
      const ids = new Map<number, number>();
      return bands.map((_, i) => { const r = root(i); if (!ids.has(r)) ids.set(r, ids.size); return ids.get(r)!; });
    };
    // The glass's bars may be thinned out: every bar, only the middle one
    // (when there is an odd number), or none.
    const barSets = (bands: Band[]): { bands: Band[]; removed: number; none: boolean }[] => {
      const lines = bands.map((bd, i) => (bd.line ? i : -1)).filter((i) => i >= 0);
      const merge = (keep: Set<number>) => {
        const out: Band[] = [];
        for (let i = 0; i < bands.length; i++) {
          const bd = bands[i];
          if (bd.line && !keep.has(i) && out.length && i + 1 < bands.length) {
            // The bar and the bands either side become one band of glass.
            const prev = out.pop()!;
            const next = bands[++i];
            out.push({ a: prev.a, b: next.b, line: false });
          } else out.push({ ...bd });
        }
        return out;
      };
      const sets = [{ bands, removed: 0, none: false }];
      if (lines.length >= 3 && lines.length % 2 === 1) {
        sets.push({ bands: merge(new Set([lines[(lines.length - 1) / 2]])), removed: lines.length - 1, none: false });
      }
      if (lines.length) sets.push({ bands: merge(new Set()), removed: lines.length, none: true });
      return sets;
    };
    const solve = (bands0: Band[], at: (p: number) => Int16Array, px: number, glassStart: number, glassLen: number, paneK?: number) => {
      const glassMid = glassStart + glassLen / 2;
      const all: { bands: Band[]; k: number[]; cost: number }[] = [];
      // (Bars read from the picture all stay.)
      for (const set of paneK !== undefined ? barSets(bands0).slice(0, 1) : barSets(bands0)) {
        const bands = set.bands;
        const widths = bands.map((bd) => (bd.b - bd.a) / px);
        const line = bands.map((bd) => bd.line);
        const pair = partners(bands, glassMid);
        const cls = classes(bands, at, pair, [glassStart, glassStart + glassLen]);
        // A narrow band on one side only (a bevel, a lit edge) may give up
        // its stitch; the frame, the panes and the bars may not.
        const optional = bands.map((bd, i) => !bd.line && pair[i] < 0 && widths[i] < 0.5);
        const glassEnd = glassStart + glassLen;
        // Bars are what make it read as a window: leaving them all out is a
        // last resort; thinning them to the middle one costs less.
        const penalty = set.none ? 6 * set.removed : 1 * set.removed;
        // Panes measured in the picture: each as many stitches as it is wide.
        // (The panes run exactly from the glass's edges to the bars.)
        const fixed = paneK === undefined ? undefined : bands.map((bd) => (!bd.line && bd.a >= glassStart && bd.b <= glassEnd ? paneK : undefined));
        for (const o of quantise(widths, line, cls, false, optional, fixed)) all.push({ bands, k: o.k, cost: o.cost + penalty });
      }
      return all.sort((a, b) => a.cost - b.cost).slice(0, 12);
    };
    // Windows of another kind that are as wide (upstairs and downstairs
    // windows of one front) are given the same widths across.
    const twin = acrossDone.find((d) => d.widths.length === xb0.length &&
      d.widths.every((w, i) => xb0[i].line === d.line[i] && (xb0[i].line || Math.abs(w - (xb0[i].b - xb0[i].a) / sx) <= Math.max(0.35, 0.3 * w))));
    // Glass found by its frame: the panes are measured, so their stitches
    // are known (the glass less a stitch per bar, shared among the panes).
    // Across and down are chosen together so the panes keep their shape (a
    // square pane stays square when its two sizes round different ways).
    let pkx: number | undefined, pky: number | undefined;
    if (g0.barsX !== undefined && g0.barsY !== undefined) {
      const fx = (gwM / sx - g0.barsX.length) / (g0.barsX.length + 1), fy = (ghM / sy - g0.barsY.length) / (g0.barsY.length + 1);
      let best = Infinity;
      for (const kx of [Math.floor(fx), Math.ceil(fx)]) for (const ky of [Math.floor(fy), Math.ceil(fy)]) {
        if (kx < 1 || ky < 1) continue;
        const c = (kx - fx) ** 2 + (ky - fy) ** 2 + 4 * (kx / ky - fx / fy) ** 2;
        if (c < best) { best = c; pkx = kx; pky = ky; }
      }
      if (pkx === undefined) { pkx = Math.max(1, Math.round(fx)); pky = Math.max(1, Math.round(fy)); }
    }
    const xo = twin ? [{ bands: xb0, k: twin.k, cost: 0 }] : solve(xb0, colSig, sx, out.l, gwM, pkx);
    const yo = solve(yb0, rowSig, sy, out.t, ghM, pky);
    // The frame and surround are one ring each: a ring band gets the same
    // stitches across as down, unless its sides really differ (a deep sill).
    const domFam = (bd: Band, across: boolean) => {
      const tally = new Map<number, number>();
      for (let p = bd.a; p < bd.b; p++) {
        const sig = across ? colSig(p) : rowSig(p);
        for (const f of sig) tally.set(f, (tally.get(f) ?? 0) + 1);
      }
      let best = -1, bn = 0;
      for (const [k, n] of tally) if (n > bn) { bn = n; best = k; }
      return best;
    };
    const ringPairsFor = (xb: Band[], yb: Band[]) => {
      const pairs: [number, number][] = [];
      const outerX = (i: number) => xb[i].b <= out.l + 1 || xb[i].a >= out.l + gwM - 1;
      const outerY = (j: number) => yb[j].b <= out.t + 1 || yb[j].a >= out.t + ghM - 1;
      for (const [xi, yj] of [[0, 0], [1, 1], [2, 2], [xb.length - 1, 0], [xb.length - 2, 1], [xb.length - 3, 2], [0, yb.length - 1], [1, yb.length - 2], [2, yb.length - 3]] as [number, number][]) {
        if (xi < 0 || yj < 0 || xi >= xb.length || yj >= yb.length || !outerX(xi) || !outerY(yj)) continue;
        const wx = (xb[xi].b - xb[xi].a) / sx, wy = (yb[yj].b - yb[yj].a) / sy;
        if (Math.min(wx, wy) / Math.max(wx, wy) < 0.65) continue;
        // (A line of shade thinner than half a stitch is no part of a ring.)
        if (Math.min(wx, wy) < 0.5) continue;
        if (domFam(xb[xi], true) === domFam(yb[yj], false)) pairs.push([xi, yj]);
      }
      return pairs;
    };
    // Glass stitches, and how many of them are pane rather than bar.
    const glassOf = (bands: Band[], k: number[], start: number, len: number) => {
      let all = 0, pane = 0;
      bands.forEach((bd, i) => {
        if (bd.a >= start - 1 && bd.b <= start + len + 1) { all += k[i]; if (!bd.line) pane += k[i]; }
      });
      return [all, pane];
    };
    let kx: number[] | null = null, ky: number[] | null = null;
    let xb = xb0, yb = yb0;
    {
      let bestCost = Infinity;
      for (const a of xo) for (const b of yo) {
        let c = a.cost + b.cost;
        for (const [xi, yj] of ringPairsFor(a.bands, b.bands)) c += 2 * Math.abs(a.k[xi] - b.k[yj]);
        // Glass that would be more bar than pane reads as a pattern of dots,
        // not a window.
        const [gxAll, gxPane] = glassOf(a.bands, a.k, out.l, gwM);
        const [gyAll, gyPane] = glassOf(b.bands, b.k, out.t, ghM);
        const share = gxAll && gyAll ? (gxPane * gyPane) / (gxAll * gyAll) : 1;
        c += 30 * Math.max(0, 0.45 - share);
        if (c < bestCost) { bestCost = c; kx = a.k; ky = b.k; xb = a.bands; yb = b.bands; }
      }
    }
    if (!kx || !ky) continue;
    // With its bars left out, the glass is plain glass, and plain glass
    // counts only with a frame and a twin.
    {
      const gBars = xb.filter((bd) => bd.line && bd.a >= out.l - 1 && bd.b <= out.l + gwM + 1).length +
        yb.filter((bd) => bd.line && bd.a >= out.t - 1 && bd.b <= out.t + ghM + 1).length;
      if (!gBars && !(ringed && members.length >= 2)) continue;
    }
    if (!twin && xb.length === xb0.length) acrossDone.push({ widths: xb0.map((bd) => (bd.b - bd.a) / sx), line: xb0.map((bd) => bd.line), k: kx });
    const tw0 = kx.reduce((s, k) => s + k, 0), th0 = ky.reduce((s, k) => s + k, 0);
    if (tw0 < 3 || th0 < 3) continue;

    // ---- Step 5: each stitch takes the average window's colour in its band. ----
    const xs: [number, number][] = [[bx - mx, bx]], ys: [number, number][] = [[by - my, by]];
    // (Which stitches are glazing bars, and which lie across the glass.)
    const xsBar: boolean[] = [false], ysBar: boolean[] = [false], xsIn: boolean[] = [false], ysIn: boolean[] = [false];
    const inGlassX = (bd: Band) => bd.a >= out.l - 1 && bd.b <= out.l + gwM + 1, inGlassY = (bd: Band) => bd.a >= out.t - 1 && bd.b <= out.t + ghM + 1;
    xb.forEach((bd, i) => { for (let k = 0; k < kx[i]; k++) { xs.push([bd.a + bx, bd.b + bx]); xsBar.push(bd.line && inGlassX(bd)); xsIn.push(inGlassX(bd)); } });
    yb.forEach((bd, i) => { for (let k = 0; k < ky[i]; k++) { ys.push([bd.a + by, bd.b + by]); ysBar.push(bd.line && inGlassY(bd)); ysIn.push(inGlassY(bd)); } });
    xs.push([bx + Bw, Math.min(FW, bx + Bw + mx)]); ys.push([by + Bh, Math.min(FH, by + Bh + my)]);
    const tw = xs.length, th = ys.length;
    const tpl = new Int16Array(tw * th).fill(-1);
    for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
      const tally = new Map<number, number>();
      for (let v = ys[j][0]; v < ys[j][1]; v++) for (let u = xs[i][0]; u < xs[i][1]; u++) {
        const L = avg[v * FW + u];
        if (L >= 0) tally.set(L, (tally.get(L) ?? 0) + 1);
      }
      let best = -1, bn = 0;
      for (const [k, n] of tally) if (n > bn) { bn = n; best = k; }
      tpl[j * tw + i] = best;
    }
    // Bars read from the picture are drawn in the frame's thread.
    const frameT = members.map((i) => glassList[i].frameLabel).find((v) => v !== undefined && v >= 0);
    if (frameT !== undefined) {
      for (let j = 1; j < th - 1; j++) for (let i = 1; i < tw - 1; i++) {
        if ((xsBar[i] && ysIn[j]) || (ysBar[j] && xsIn[i])) tpl[j * tw + i] = frameT;
      }
    }
    // Windows of a kind whose glass the picture shades differently get one
    // glass colour: the chart's thread nearest the glass's average colour
    // across them all, hue counted before lightness.
    {
      const mainFams = new Set(members.map((i) => glassList[i].label));
      if (mainFams.size > 1) {
        let sL = 0, sA = 0, sB = 0, n = 0;
        for (const i of members) {
          const g = glassList[i];
          for (let y = g.y0; y <= g.y1; y += 2) for (let x = g.x0; x <= g.x1; x += 2) {
            const p = y * srcW + x;
            if (!mainFams.has(fam[label[p]])) continue;
            const l = plabAt(p * 3);
            sL += l[0]; sA += l[1]; sB += l[2]; n++;
          }
        }
        if (n) {
          const M: Rgb = [sL / n, sA / n, sB / n];
          let best = -1, bd = Infinity;
          const anyUsage = Object.keys(usage).length > 0;
          for (const c of threads) {
            const C = labs[c];
            if (!C || (anyUsage && !(usage[String(c)] > 0))) continue;
            const d = hueDiff(M, C);
            if (d < bd) { bd = d; best = c; }
          }
          if (best >= 0) {
            for (let j = 1; j < th - 1; j++) for (let i = 1; i < tw - 1; i++) {
              const v = tpl[j * tw + i];
              if (v >= 0 && mainFams.has(fam[v]) && xsIn[i] && ysIn[j]) tpl[j * tw + i] = best;
            }
          }
        }
      }
    }
    // Each pane is one even colour: a shade under a quarter of a pane (a
    // gradient, a glint, a picture's speckle) takes the pane's colour.
    {
      const runs = (isIn: boolean[], isBar: boolean[], n: number) => {
        const out: [number, number][] = [];
        let a0 = -1;
        for (let i = 1; i <= n - 1; i++) {
          const on = i < n - 1 && isIn[i] && !isBar[i];
          if (on && a0 < 0) a0 = i;
          if (!on && a0 >= 0) { out.push([a0, i]); a0 = -1; }
        }
        return out;
      };
      const tplBefore = tpl.slice();
      for (const [c0, c1] of runs(xsIn, xsBar, tw)) for (const [r0, r1] of runs(ysIn, ysBar, th)) {
        const tally = new Map<number, number>();
        let cells = 0;
        for (let j = r0; j < r1; j++) for (let i = c0; i < c1; i++) { const v = tpl[j * tw + i]; if (v >= 0) { tally.set(v, (tally.get(v) ?? 0) + 1); cells++; } }
        let maj = -1, mn = 0;
        for (const [k, c] of tally) if (c > mn) { mn = c; maj = k; }
        if (maj < 0) continue;
        // (A line of another shade right along one edge of the pane is the
        // frame's inner edge, and stays.)
        const edgeLine = (v: number, cellsOf: [number, number][]) => cellsOf.filter(([i, j]) => tplBefore[j * tw + i] === v).length >= 0.8 * cellsOf.length;
        const top: [number, number][] = [], bottom: [number, number][] = [], left: [number, number][] = [], right: [number, number][] = [];
        for (let i = c0; i < c1; i++) { top.push([i, r0]); bottom.push([i, r1 - 1]); }
        for (let j = r0; j < r1; j++) { left.push([c0, j]); right.push([c1 - 1, j]); }
        for (let j = r0; j < r1; j++) for (let i = c0; i < c1; i++) {
          const v = tplBefore[j * tw + i];
          if (v < 0 || v === maj || (tally.get(v) ?? 0) >= 0.25 * cells) continue;
          if ((j === r0 && edgeLine(v, top)) || (j === r1 - 1 && edgeLine(v, bottom)) || (i === c0 && edgeLine(v, left)) || (i === c1 - 1 && edgeLine(v, right))) continue;
          tpl[j * tw + i] = maj;
        }
      }
    }
    // Above and below the window the margin is plain wall unless most of it
    // is something else (a shadow line caught under a sill here and there
    // otherwise leaves stitches hanging below it).
    for (const j of [0, th - 1]) {
      let other = 0, all = 0;
      for (let i = 0; i < tw; i++) { const v = tpl[j * tw + i]; if (v < 0) continue; all++; if (v !== wall) other++; }
      if (all && other < 0.5 * all) for (let i = 0; i < tw; i++) if (tpl[j * tw + i] >= 0) tpl[j * tw + i] = wall;
    }
    // Beside the window, the margin carries colour only where a solid band
    // runs right across the window (a sill or a lintel wider than it); beside
    // the glass it is wall. (Frames a little wider in some windows of the
    // picture than others otherwise leave a second frame down one side.)
    for (let j = 0; j < th; j++) {
      let solid = true;
      for (let i = 2; i < tw - 1; i++) if (tpl[j * tw + i] !== tpl[j * tw + 1]) { solid = false; break; }
      if (!solid || j === 0 || j === th - 1) {
        if (j > 0 && j < th - 1) { tpl[j * tw] = wall; tpl[j * tw + tw - 1] = wall; }
      }
      // A side overhang is the same on both sides.
      if (tpl[j * tw] !== tpl[j * tw + tw - 1]) { tpl[j * tw] = wall; tpl[j * tw + tw - 1] = wall; }
    }
    const colours = new Set<number>();
    for (let j = 1; j < th - 1; j++) for (let i = 1; i < tw - 1; i++) if (tpl[j * tw + i] >= 0) colours.add(tpl[j * tw + i]);
    if (own) {
      // Every colour the glass shows in any of these windows is the window's.
      for (const i of members) {
        const g = glassList[i];
        const tally = new Map<number, number>();
        let n = 0;
        for (let y = g.y0; y <= g.y1; y++) for (let x = g.x0; x <= g.x1; x++) {
          const L = label[y * srcW + x];
          if (glassFams.has(fam[L])) { tally.set(L, (tally.get(L) ?? 0) + 1); n++; }
        }
        for (const [L, c] of tally) if (c >= 0.02 * n) colours.add(L);
      }
    }
    let gx = 0, gy = 0;
    xb.forEach((bd, i) => { if (bd.a >= out.l - 1 && bd.b <= out.l + gwM + 1) gx += kx[i]; });
    yb.forEach((bd, i) => { if (bd.a >= out.t - 1 && bd.b <= out.t + ghM + 1) gy += ky[i]; });
    // Glass less than two stitches across or down is no window to draw.
    if (gx < 2 || gy < 2) continue;
    plans.push({ members, tpl, tw, th, wall, colours, shift: [(out.r - out.l) / 2 / sx, (out.b - out.t) / 2 / sy], avg, FW, ext, gw: gwM, gh: ghM, out, own, glassFams });
    report.kinds.push({ windows: members.length, size: [tw - 2, th - 2], glass: [gx, gy], bars: [xb.filter((bd) => bd.line).length, yb.filter((bd) => bd.line).length] });
  }
  if (!plans.length) return report;

  // ---- Windows the first look missed (a pane lost in shading): the same
  // average window, looked for along the rows and columns of the others. ----
  {
    const boxes = (): Rect[] => plans.flatMap((pl) => pl.members.map((i) => {
      const g = glassList[i];
      return { x0: g.x0 - pl.out.l, y0: g.y0 - pl.out.t, x1: g.x1 + pl.out.r, y1: g.y1 + pl.out.b };
    }));
    const overlaps = (a: Rect, b: Rect) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
    for (const pl of plans) {
      const { avg, FW, ext, gw, gh, out } = pl;
      // Only a window with a frame round it is distinctive enough to look
      // for: plain glass would match any dark patch (a roof, a door).
      if (!(out.l > 0 && out.r > 0 && out.t > 0 && out.b > 0)) continue;
      // Sample points over the window's box, and a band of wall just round
      // it (which must be wall in the picture too).
      const pts: number[] = [];
      const step = Math.max(1, Math.round(stitch / 6));
      const rim = Math.max(2, Math.round(stitch * 0.5));
      for (let v = ext - out.t - rim; v < ext + gh + out.b + rim; v += step) {
        for (let u = ext - out.l - rim; u < ext + gw + out.r + rim; u += step) {
          const inBox = v >= ext - out.t && v < ext + gh + out.b && u >= ext - out.l && u < ext + gw + out.r;
          if (!inBox) { pts.push(u - ext, v - ext, fam[pl.wall]); continue; }
          const L = v >= 0 && u >= 0 && v < avg.length / FW && u < FW ? avg[v * FW + u] : -1;
          if (L >= 0) pts.push(u - ext, v - ext, fam[L]);
        }
      }
      if (pts.length < 30) continue;
      const score = (gx0: number, gy0: number) => {
        let n = 0, a = 0;
        for (let k = 0; k < pts.length; k += 3) {
          const x = gx0 + pts[k], y = gy0 + pts[k + 1];
          n++;
          if (x >= 0 && y >= 0 && x < srcW && y < srcH && flabel[y * srcW + x] === pts[k + 2]) a++;
        }
        return n ? a / n : 0;
      };
      const own = pl.members.map((i) => score(glassList[i].x0, glassList[i].y0)).sort((a, b) => a - b);
      const bar = Math.max(0.75, Math.min(0.85, own[0] - 0.05));
      const rows = [...new Set(pl.members.map((i) => glassList[i].y0))];
      const colsX = [...new Set(plans.flatMap((p2) => p2.members.map((i) => Math.round((glassList[i].x0 + glassList[i].x1) / 2 - gw / 2))))];
      const found: { x: number; y: number; s: number }[] = [];
      const scan = (fixedY: number | null, fixedX: number | null) => {
        const coarse = Math.max(1, Math.round(stitch / 8));
        const lim = fixedY !== null ? srcW - gw : srcH - gh;
        let prevBest: { x: number; y: number; s: number } | null = null;
        for (let t = 0; t <= lim; t += coarse) {
          const x = fixedY !== null ? t : fixedX!, y = fixedY !== null ? fixedY : t;
          const s0 = score(x, y);
          if (s0 < bar - 0.1) continue;
          // Settle on the best spot near this one.
          let best = { x, y, s: s0 };
          for (let dy = -2; dy <= 2; dy++) for (let dx = -coarse; dx <= coarse; dx++) {
            const s1 = score(x + dx, y + dy);
            if (s1 > best.s) best = { x: x + dx, y: y + dy, s: s1 };
          }
          if (best.s < bar) continue;
          if (prevBest && Math.abs(prevBest.x - best.x) < gw / 2 && Math.abs(prevBest.y - best.y) < gh / 2) {
            if (best.s > prevBest.s) { prevBest.x = best.x; prevBest.y = best.y; prevBest.s = best.s; }
            continue;
          }
          prevBest = best;
          found.push(best);
        }
      };
      for (const y of rows) scan(y, null);
      for (const x of colsX) scan(null, x);
      found.sort((a, b) => b.s - a.s);
      for (const f of found) {
        const box: Rect = { x0: f.x - out.l, y0: f.y - out.t, x1: f.x + gw - 1 + out.r, y1: f.y + gh - 1 + out.b };
        if (box.x0 < 0 || box.y0 < 0 || box.x1 >= srcW || box.y1 >= srcH) continue;
        if (boxes().some((b) => overlaps(b, box))) continue;
        const g0 = glassList[pl.members[0]];
        glassList.push({ x0: f.x, y0: f.y, x1: f.x + gw - 1, y1: f.y + gh - 1, label: g0.label, fams: g0.fams, nv: g0.nv, nh: g0.nh, panes: g0.panes });
        pl.members.push(glassList.length - 1);
        report.kinds[plans.indexOf(pl)].windows++;
      }
    }
  }

  // ---- Step 6: where each window goes. ----
  // Centre of each window in stitches.
  interface Spot { plan: number; win: number; cx: number; cy: number }
  const spots: Spot[] = [];
  plans.forEach((pl, pi) => {
    for (const i of pl.members) {
      const g = glassList[i];
      const gcx = (g.x0 + g.x1 + 1) / 2, gcy = (g.y0 + g.y1 + 1) / 2;
      spots.push({ plan: pi, win: i, cx: ox + gcx / sx + pl.shift[0], cy: oy + gcy / sy + pl.shift[1] });
    }
  });
  // Rows: windows of one kind at about the same height share it.
  const cluster1 = (vals: number[], tol: number) => {
    const idx = vals.map((_, i) => i).sort((a, b) => vals[a] - vals[b]);
    const out = new Array(vals.length);
    let start = 0;
    for (let k = 1; k <= idx.length; k++) {
      if (k === idx.length || vals[idx[k]] - vals[idx[k - 1]] > tol) {
        const group = idx.slice(start, k);
        const m = group.reduce((s, i) => s + vals[i], 0) / group.length;
        for (const i of group) out[i] = m;
        start = k;
      }
    }
    return out as number[];
  };
  plans.forEach((pl, pi) => {
    const mine = spots.filter((s) => s.plan === pi);
    const ys = cluster1(mine.map((s) => s.cy), Math.max(0.6, (pl.th - 2) * 0.3));
    mine.forEach((s, k) => { s.cy = ys[k]; });
  });
  // Columns: windows one above another share their centre line.
  {
    const xs = cluster1(spots.map((s) => s.cx), 0.75);
    spots.forEach((s, k) => { s.cx = xs[k]; });
  }
  // Mirror pairs about the front's centre, when every column has a partner.
  const cols = [...new Set(spots.map((s) => s.cx))].sort((a, b) => a - b);
  let axis: number | null = null;
  if (cols.length >= 2) {
    let bestA = 0, bestScore = -1, bestErr = Infinity;
    const cands: number[] = [];
    for (let i = 0; i < cols.length; i++) for (let j = i; j < cols.length; j++) cands.push((cols[i] + cols[j]) / 2);
    for (const a of cands) {
      let score = 0, err = 0;
      for (const c of cols) {
        const m = 2 * a - c;
        const d = Math.min(...cols.map((o) => Math.abs(o - m)));
        if (d <= 0.75) { score++; err += d; }
      }
      if (score > bestScore || (score === bestScore && err < bestErr)) { bestScore = score; bestErr = err; bestA = a; }
    }
    if (bestScore === cols.length) axis = Math.round(bestA * 2) / 2;
  }
  // Left and top stitch of each window.
  const placeX = new Map<number, number>();
  if (axis !== null) {
    const a = axis;
    for (const c of cols) {
      if (placeX.has(c)) continue;
      const partner = cols.reduce((p, o) => (Math.abs(o - (2 * a - c)) < Math.abs(p - (2 * a - c)) ? o : p), cols[0]);
      const d = ((a - Math.min(c, partner)) + (Math.max(c, partner) - a)) / 2;
      placeX.set(Math.min(c, partner), a - d);
      placeX.set(Math.max(c, partner), a + d);
    }
  }
  // Which thread the chart uses for each colour of the picture (the
  // picture's nearest thread and the chart's choice can differ: a brick
  // charted in a deeper red). The wall put back round a window uses it.
  const toThread = new Map<number, number>();
  {
    const pairs = new Map<number, Map<number, number>>();
    for (let gy = oy; gy < oy + rh; gy++) for (let gx = ox; gx < ox + rw; gx++) {
      const x0 = Math.max(0, Math.floor((gx - ox) * sx)), x1 = Math.min(srcW - 1, Math.ceil((gx - ox + 1) * sx) - 1);
      const y0 = Math.max(0, Math.floor((gy - oy) * sy)), y1 = Math.min(srcH - 1, Math.ceil((gy - oy + 1) * sy) - 1);
      if (x1 < x0 || y1 < y0) continue;
      const [L, share] = strip(x0, y0, x1, y1);
      if (L < 0 || share < 0.8) continue;
      const g = grid[gy * W + gx];
      if (!pairs.has(L)) pairs.set(L, new Map());
      pairs.get(L)!.set(g, (pairs.get(L)!.get(g) ?? 0) + 1);
    }
    for (const [L, m] of pairs) {
      let best = -1, bn = 0;
      for (const [g, c] of m) if (c > bn) { bn = c; best = g; }
      if (best >= 0 && paletteRgb[best]) toThread.set(L, best);
    }
  }
  const T = (L: number) => (L >= 0 ? toThread.get(L) ?? L : L);
  const farFrom = (c: number, pl: Plan) => {
    const a = labs[c];
    if (!a) return false;
    for (const k of [...pl.colours, pl.wall]) {
      const b = labs[k];
      if (b && (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 < 25 * 25) return false;
    }
    return true;
  };
  let stitches = 0;
  for (const s of spots) {
    const pl = plans[s.plan];
    const bw = pl.tw - 2, bh = pl.th - 2;
    let left: number;
    const cxs = placeX.has(s.cx) ? placeX.get(s.cx)! : s.cx;
    if (axis !== null && placeX.has(s.cx)) {
      // Mirror partners land exactly mirrored.
      if (cxs <= axis) left = Math.round(cxs - bw / 2);
      else left = Math.round(2 * axis - bw - Math.round((2 * axis - cxs) - bw / 2));
    } else left = Math.round(cxs - bw / 2);
    const top = Math.round(s.cy - bh / 2);
    // This window in the picture, in pixels. Where the window has been
    // moved to line up with the others, the stitches over the picture's own
    // window that the stitch window no longer covers go back to the wall.
    const g = glassList[s.win];
    // (Reaching a little past the kind's usual frame: this window's own
    // frame may be a little wider in the picture.)
    const reach = Math.max(2, 0.6 * stitch);
    const own0 = { x0: g.x0 - pl.out.l - reach, y0: g.y0 - pl.out.t - reach, x1: g.x1 + pl.out.r + 1 + reach, y1: g.y1 + pl.out.b + 1 + reach };
    const overOwn = (gx: number, gy: number) => {
      const a0 = (gx - ox) * sx, a1 = (gx - ox + 1) * sx, b0 = (gy - oy) * sy, b1 = (gy - oy + 1) * sy;
      const ix = Math.max(0, Math.min(a1, own0.x1) - Math.max(a0, own0.x0)), iy = Math.max(0, Math.min(b1, own0.y1) - Math.max(b0, own0.y0));
      return (ix * iy) / ((a1 - a0) * (b1 - b0)) >= 0.5;
    };
    // The wall in the chart's own thread for it; the window's own colours
    // stay the picture's (the chart may have merged two shades of glass
    // that the window step brings back).
    const wallT = T(pl.wall);
    const coloursT = new Set([...pl.colours, ...[...pl.colours].map(T)]);
    const toWall = (cell: number) => {
      usage[String(grid[cell])] = Math.max(0, (usage[String(grid[cell])] ?? 0) - 1);
      grid[cell] = wallT;
      usage[String(wallT)] = (usage[String(wallT)] ?? 0) + 1;
      stitches++;
    };
    // Stamp: the window itself, then its one-stitch margin.
    for (let j = 0; j < pl.th; j++) for (let i = 0; i < pl.tw; i++) {
      const gx = left - 1 + i, gy = top - 1 + j;
      if (gx < 0 || gy < 0 || gx >= W || gy >= H) continue;
      const cell = gy * W + gx;
      if (keep && keep[cell]) continue;
      const wantPic = pl.tpl[j * pl.tw + i];
      if (wantPic < 0) continue;
      const margin = i === 0 || j === 0 || i === pl.tw - 1 || j === pl.th - 1;
      // (Glass that shows curtains is charted the same in every window of
      // the kind, as the frame and bars are: Delaney, 28 Dec 2026.)
      const want = wantPic === pl.wall ? wallT : wantPic;
      // What the picture has under this stitch, for this window.
      const px0 = Math.floor((gx - ox) * sx), px1 = Math.ceil((gx - ox + 1) * sx) - 1;
      const py0 = Math.floor((gy - oy) * sy), py1 = Math.ceil((gy - oy + 1) * sy) - 1;
      const [own, ownShare] = strip(px0, py0, px1, py1);
      if (margin) {
        // Just outside the window: stray window colours go back to the wall
        // where the picture there is wall, and so does anything over the
        // picture's own window that the stitch window has moved off.
        if (wantPic === pl.wall) {
          if (grid[cell] !== wallT && ((coloursT.has(grid[cell]) && own === pl.wall && ownShare >= 0.5) || overOwn(gx, gy))) toWall(cell);
        } else if (pl.colours.has(own) && grid[cell] !== want) {
          usage[String(grid[cell])] = Math.max(0, (usage[String(grid[cell])] ?? 0) - 1);
          grid[cell] = want;
          usage[String(want)] = (usage[String(want)] ?? 0) + 1;
          stitches++;
        }
        continue;
      }
      // Something in front of the window in the picture (a colour unlike
      // any of the window's own): leave it.
      if (ownShare >= 0.5 && own >= 0 && farFrom(own, pl)) continue;
      if (grid[cell] === want) continue;
      usage[String(grid[cell])] = Math.max(0, (usage[String(grid[cell])] ?? 0) - 1);
      grid[cell] = want;
      usage[String(want)] = (usage[String(want)] ?? 0) + 1;
      stitches++;
    }
    // One stitch further out: window colours over the picture's own window.
    for (let gy = top - 2; gy <= top - 3 + pl.th + 2; gy++) for (let gx = left - 2; gx <= left - 3 + pl.tw + 2; gx++) {
      if (gx < 0 || gy < 0 || gx >= W || gy >= H) continue;
      if (gx > left - 2 && gx < left - 3 + pl.tw + 2 && gy > top - 2 && gy < top - 3 + pl.th + 2) continue;
      const cell = gy * W + gx;
      if (keep && keep[cell]) continue;
      if (grid[cell] !== wallT && coloursT.has(grid[cell]) && overOwn(gx, gy)) toWall(cell);
    }
    report.found++;
    report.boxes.push({ x0: left - 1, y0: top - 1, x1: left - 2 + pl.tw, y1: top - 2 + pl.th });
  }
  report.stitches = stitches;
  return report;
}
