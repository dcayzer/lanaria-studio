// rect-structures.ts: rectangles charted as rectangles (Delaney, 28 Dec 2026).
//
// A door, the panel of glass above it, the doorcase round it and the steps
// under it came out with jagged edges and stray colours, because only
// windows were drawn as rectangles; every other stitch was decided by colour
// alone, so a stitch an edge ran through could go either way or to a blend.
//
// This finds shapes in the picture made only of straight edges across and
// down (a door, a panel, a doorcase, steps), set into a larger shape (a door
// in a wall, never lettering or shapes on the plain background), and charts
// each group of touching ones as windows are charted: every band across and
// down gets whole stitches, bands that mirror each other get equal widths,
// a thin line gets one stitch, and every stitch takes the colour of its band
// in the picture.

import { unblendSoftEdges } from "./soft-edges.ts";
import { readBands, quantise, type Band } from "./window-regularise.ts";

type Rgb = [number, number, number];

function lab(r: number, g: number, b: number): Rgb {
  const f = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
}

export interface Structure {
  /** Where it goes, in stitches. */
  x0: number; y0: number; x1: number; y1: number;
  parts: number;
  /** Stitches it changes. */
  changes: number;
}

export interface StructureReport {
  structures: Structure[];
  stitches: number;
  /** Blend stitches round windows and rectangles given the wall's colour. */
  tidied?: number;
  /** Every change, as [cell, from, to] (filled in a dry run only). */
  changes: [number, number, number][];
}

export function rectStructures(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, W: number, H: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: (Rgb | null)[],
  usage: Record<string, number>,
  keep?: Uint8Array,
  dryRun = false,
): StructureReport {
  const report: StructureReport = { structures: [], stitches: 0, changes: [] };
  const P = srcW * srcH;
  const sx = srcW / rw, sy = srcH / rh, stitch = Math.min(sx, sy);
  if (stitch < 3) return report;

  // ---- The picture as the chart's threads, and shade families. ----
  const rgb = unblendSoftEdges(src instanceof Uint8Array ? src : Uint8Array.from(src), srcW, srcH);
  const threads = paletteRgb.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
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
  const fam = new Int16Array(paletteRgb.length).fill(-1);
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
      if (joined < 0) { joined = seeds.length; seeds.push(k); }
      fam[k] = joined;
    }
  }
  const flabel = new Int16Array(P);
  for (let p = 0; p < P; p++) flabel[p] = fam[label[p]];

  // The picture's plain background: what most of its border is.
  let groundFam = -1;
  {
    const tally = new Map<number, number>();
    const add = (p: number) => tally.set(flabel[p], (tally.get(flabel[p]) ?? 0) + 1);
    for (let x = 0; x < srcW; x++) { add(x); add((srcH - 1) * srcW + x); }
    for (let y = 0; y < srcH; y++) { add(y * srcW); add(y * srcW + srcW - 1); }
    let bn = 0;
    for (const [k, n] of tally) if (n > bn) { bn = n; groundFam = k; }
  }

  // ---- Patches of one shade family. ----
  const comp = new Int32Array(P).fill(-1);
  const cx0: number[] = [], cy0: number[] = [], cx1: number[] = [], cy1: number[] = [], carea: number[] = [], cfam: number[] = [];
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
      cx0.push(minx); cy0.push(miny); cx1.push(maxx); cy1.push(maxy); carea.push(area); cfam.push(L);
    }
  }
  const NC = carea.length;

  const ringGround = (x0: number, y0: number, x1: number, y1: number) => {
    let n = 0, g = 0;
    const r = Math.max(2, Math.round(stitch * 0.5));
    for (let y = y0 - r; y <= y1 + r; y++) for (let x = x0 - r; x <= x1 + r; x++) {
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
      n++;
      if (x < 0 || y < 0 || x >= srcW || y >= srcH || flabel[y * srcW + x] === groundFam) g++;
    }
    return n ? g / n : 1;
  };
  // ---- Shapes made only of straight edges across and down. ----
  // A shape passes when cutting it wherever its outline turns (across and
  // down) leaves pieces that are each wholly in or wholly out of it.
  const minSide = Math.max(4, stitch * 1.2);
  const rectilinear = new Uint8Array(NC);
  const bigW = srcW * 0.2, bigH = srcH * 0.2;
  for (let c = 0; c < NC; c++) {
    if (cfam[c] === groundFam) continue;
    const w = cx1[c] - cx0[c] + 1, h = cy1[c] - cy0[c] + 1;
    if (w < minSide || h < minSide || carea[c] < minSide * minSide) continue;
    if (cx0[c] === 0 || cy0[c] === 0 || cx1[c] === srcW - 1 || cy1[c] === srcH - 1) continue;
    const inC = (x: number, y: number) => comp[(cy0[c] + y) * srcW + cx0[c] + x] === c;
    // Where the outline turns: columns (rows) whose filled run differs from the last.
    const cutsOf = (len: number, other: number, at: (i: number, j: number) => boolean) => {
      const cuts = [0];
      let prev: Uint8Array | null = null;
      for (let i = 0; i < len; i++) {
        const cur = new Uint8Array(other);
        for (let j = 0; j < other; j++) cur[j] = at(i, j) ? 1 : 0;
        if (prev) {
          let d = 0;
          for (let j = 0; j < other; j++) if (cur[j] !== prev[j]) d++;
          if (d > Math.max(2, other * 0.08)) cuts.push(i);
        }
        prev = cur;
      }
      cuts.push(len);
      return cuts;
    };
    // Cuts closer than a third of a stitch are one edge (a soft edge turns
    // over two or three pixels). A slope or a curve then leaves boxes half
    // in and half out, and fails below.
    const merge = (cuts: number[], px: number, len: number) => {
      const out = [0];
      let run: number[] = [];
      const flush = () => { if (run.length) { const m = Math.round((run[0] + run[run.length - 1]) / 2); if (m > out[out.length - 1] && m < len) out.push(m); run = []; } };
      for (const c of cuts.slice(1, -1)) {
        if (run.length && c - run[run.length - 1] >= px * 0.35) flush();
        run.push(c);
      }
      flush();
      out.push(len);
      return out;
    };
    const xc = merge(cutsOf(w, h, (i, j) => inC(i, j)), sx, w);
    const yc = merge(cutsOf(h, w, (i, j) => inC(j, i)), sy, h);
    if (xc.length > 16 || yc.length > 16) continue;
    let wrong = 0;
    for (let a = 0; a + 1 < yc.length; a++) for (let b = 0; b + 1 < xc.length; b++) {
      let n = 0, f = 0;
      for (let y = yc[a]; y < yc[a + 1]; y++) for (let x = xc[b]; x < xc[b + 1]; x++) { n++; if (inC(x, y)) f++; }
      wrong += f * 2 >= n ? n - f : f;
    }
    if (wrong > carea[c] * 0.06) continue;
    // The shape the others sit in (a house's wall, with its windows and door
    // as holes, on the plain background) is not one of them.
    if ((w > bigW || h > bigH) && ringGround(cx0[c], cy0[c], cx1[c], cy1[c]) >= 0.35) {
      const seen = new Uint8Array(w * h);
      const stack: number[] = [];
      for (let x = 0; x < w; x++) for (const y of [0, h - 1]) if (!inC(x, y) && !seen[y * w + x]) { seen[y * w + x] = 1; stack.push(y * w + x); }
      for (let y = 0; y < h; y++) for (const x of [0, w - 1]) if (!inC(x, y) && !seen[y * w + x]) { seen[y * w + x] = 1; stack.push(y * w + x); }
      while (stack.length) {
        const q = stack.pop()!, x = q % w, y = (q / w) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const X = x + dx, Y = y + dy;
          if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const k = Y * w + X;
          if (!seen[k] && !inC(X, Y)) { seen[k] = 1; stack.push(k); }
        }
      }
      let holes = 0;
      for (let k = 0; k < w * h; k++) if (!seen[k] && !inC(k % w, (k / w) | 0)) holes++;
      if (holes >= carea[c] * 0.15) continue;
    }
    rectilinear[c] = 1;
  }

  const inWindowPx = (x0: number, y0: number, x1: number, y1: number) => {
    if (!keep) return false;
    const gx0 = Math.floor(ox + x0 / sx), gx1 = Math.floor(ox + x1 / sx), gy0 = Math.floor(oy + y0 / sy), gy1 = Math.floor(oy + y1 / sy);
    let n = 0, k = 0;
    for (let y = Math.max(0, gy0); y <= Math.min(H - 1, gy1); y++) for (let x = Math.max(0, gx0); x <= Math.min(W - 1, gx1); x++) { n++; if (keep[y * W + x]) k++; }
    return n > 0 && k / n > 0.3;
  };

  // ---- Each group: a rectangle set into a larger shape (a door in a
  // wall), and every straight-edged piece close round it (the panel over
  // it, the doorcase, the steps). ----
  const cores = [] as number[];
  for (let c = 0; c < NC; c++) {
    if (!rectilinear[c]) continue;
    const w = cx1[c] - cx0[c] + 1, h = cy1[c] - cy0[c] + 1;
    if (w < 2 * stitch || h < 2 * stitch || w > srcW * 0.7 || h > srcH * 0.7) continue;
    if (ringGround(cx0[c], cy0[c], cx1[c], cy1[c]) > 0.35) continue;
    if (inWindowPx(cx0[c], cy0[c], cx1[c], cy1[c])) continue;
    cores.push(c);
  }
  cores.sort((a, b) => carea[b] - carea[a]);
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const groups: { box: { x0: number; y0: number; x1: number; y1: number } }[] = [];
  for (const c of cores) {
    const mx = (cx0[c] + cx1[c]) / 2, my = (cy0[c] + cy1[c]) / 2;
    if (boxes.some((b) => mx >= b.x0 && mx <= b.x1 && my >= b.y0 && my <= b.y1)) continue;
    const w = cx1[c] - cx0[c] + 1, h = cy1[c] - cy0[c] + 1;
    const ex = Math.round(0.6 * w), ey = Math.round(0.35 * h);
    const X0 = Math.max(0, cx0[c] - ex), X1 = Math.min(srcW - 1, cx1[c] + ex), Y0 = Math.max(0, cy0[c] - ey), Y1 = Math.min(srcH - 1, cy1[c] + ey);
    // The straight-edged pieces in that room, joined to the core.
    let bx0 = cx0[c], by0 = cy0[c], bx1 = cx1[c], by1 = cy1[c];
    {
      const seen = new Uint8Array((X1 - X0 + 1) * (Y1 - Y0 + 1));
      const at = (x: number, y: number) => (y - Y0) * (X1 - X0 + 1) + (x - X0);
      const stack: number[] = [];
      for (let y = cy0[c]; y <= cy1[c]; y++) for (let x = cx0[c]; x <= cx1[c]; x++) if (comp[y * srcW + x] === c) { seen[at(x, y)] = 1; stack.push(y * srcW + x); }
      while (stack.length) {
        const p = stack.pop()!, x = p % srcW, y = (p / srcW) | 0;
        if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const X = x + dx, Y = y + dy;
          if (X < X0 || Y < Y0 || X > X1 || Y > Y1) continue;
          const k = at(X, Y);
          if (seen[k] || !rectilinear[comp[Y * srcW + X]]) continue;
          seen[k] = 1; stack.push(Y * srcW + X);
        }
      }
    }
    const box = { x0: bx0, y0: by0, x1: bx1, y1: by1 };
    boxes.push(box);
    groups.push({ box });
  }
  if ((globalThis as any).RDBG) console.log("cores", JSON.stringify(cores.map((c) => [c, cx0[c], cy0[c], cx1[c], cy1[c]])), "groups", JSON.stringify(groups));

  const inWindow = (x0: number, y0: number, x1: number, y1: number) => {
    if (!keep) return false;
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) if (keep[y * W + x]) return true;
    return false;
  };

  // Stitches stamped by this step (for the tidy-up round them, below).
  const stamped = new Uint8Array(W * H);
  // The chart's background thread (what most of its border is). This step
  // never stitches over the background or takes stitches back to it: where
  // the subject's outline runs is the edge fitting's to decide, and a
  // rectangle at the edge of a wall (a corner brick) must not stick out past
  // the wall.
  let groundThread = -1;
  {
    const tally = new Map<number, number>();
    const add = (i: number) => tally.set(grid[i], (tally.get(grid[i]) ?? 0) + 1);
    for (let x = 0; x < W; x++) { add(x); add((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { add(y * W); add(y * W + W - 1); }
    let bn = 0;
    for (const [k, n] of tally) if (n > bn) { bn = n; groundThread = k; }
  }

  for (const grp of groups) {
    const bb = grp.box;
    const bw = bb.x1 - bb.x0 + 1, bh = bb.y1 - bb.y0 + 1;
    const parts = new Set<number>();
    for (let y = bb.y0; y <= bb.y1; y++) for (let x = bb.x0; x <= bb.x1; x++) { const c = comp[y * srcW + x]; if (rectilinear[c]) parts.add(c); }
    const inGroup = parts;
    // The group's picture: its own pixels' threads, -1 elsewhere.
    const pic = new Int16Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const p = (bb.y0 + y) * srcW + bb.x0 + x;
      pic[y * bw + x] = inGroup.has(comp[p]) ? label[p] : -1;
    }
    const famAt = (q: number) => (pic[q] >= 0 ? fam[pic[q]] : -1);
    const colSig = (u: number) => { const s = new Int16Array(bh); for (let v = 0; v < bh; v++) s[v] = famAt(v * bw + u); return s; };
    const rowSig = (v: number) => { const s = new Int16Array(bw); for (let u = 0; u < bw; u++) s[u] = famAt(v * bw + u); return s; };
    const xb = readBands(colSig, bw, sx), yb = readBands(rowSig, bh, sy);
    if (!xb.length || !yb.length) continue;
    // Bands that mirror each other across the group, and bands alike in
    // colour and width, share a width.
    const layout = (bands: Band[], at: (p: number) => Int16Array, px: number, len: number) => {
      const n = bands.length;
      const par = bands.map((_, i) => i);
      const root = (i: number): number => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
      const width = (i: number) => bands[i].b - bands[i].a;
      const alike = (i: number, j: number) => Math.min(width(i), width(j)) / Math.max(width(i), width(j)) >= 0.7 || Math.abs(width(i) - width(j)) <= 2;
      const sigs = bands.map((bd) => at(Math.floor((bd.a + bd.b - 1) / 2)));
      for (let i = 0; i < n; i++) {
        const m = len - (bands[i].a + bands[i].b) / 2;
        for (let j = 0; j < n; j++) {
          if (j === i || bands[j].line !== bands[i].line) continue;
          if (m >= bands[j].a - 1 && m <= bands[j].b + 1 && alike(i, j)) par[root(j)] = root(i);
        }
      }
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (bands[i].line !== bands[j].line || !alike(i, j)) continue;
        let s = 0;
        for (let k = 0; k < sigs[i].length; k++) if (sigs[i][k] === sigs[j][k]) s++;
        if (s / sigs[i].length >= 0.9) par[root(j)] = root(i);
      }
      const ids = new Map<number, number>();
      const cls = bands.map((_, i) => { const r = root(i); if (!ids.has(r)) ids.set(r, ids.size); return ids.get(r)!; });
      const widths = bands.map((bd) => (bd.b - bd.a) / px);
      // A narrow band with no partner (a bevel) may give up its stitch.
      const optional = bands.map((bd, i) => !bd.line && widths[i] < 0.5 && cls.filter((c) => c === cls[i]).length === 1);
      const opts = quantise(widths, bands.map((bd) => bd.line), cls, false, optional);
      return opts.length ? opts[0].k : null;
    };
    const kx = layout(xb, colSig, sx, bw), ky = layout(yb, rowSig, sy, bh);
    if (!kx || !ky) continue;
    const xs: [number, number][] = [], ys: [number, number][] = [];
    xb.forEach((bd, i) => { for (let k = 0; k < kx[i]; k++) xs.push([bd.a, bd.b]); });
    yb.forEach((bd, i) => { for (let k = 0; k < ky[i]; k++) ys.push([bd.a, bd.b]); });
    const tw = xs.length, th = ys.length;
    if (tw < 1 || th < 1) continue;
    // Each stitch: the thread most of its band of the group has, or left
    // alone where the group hardly covers it.
    const tpl = new Int16Array(tw * th).fill(-1);
    for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
      const tally = new Map<number, number>();
      let n = 0, inside = 0;
      for (let v = ys[j][0]; v < ys[j][1]; v++) for (let u = xs[i][0]; u < xs[i][1]; u++) {
        n++;
        const L = pic[v * bw + u];
        if (L < 0) continue;
        inside++;
        tally.set(L, (tally.get(L) ?? 0) + 1);
      }
      if (!n || inside * 2 < n) continue;
      let best = -1, bn = 0;
      for (const [k, c] of tally) if (c > bn) { bn = c; best = k; }
      tpl[j * tw + i] = best;
    }
    // Each colour of the picture takes the thread the chart already uses for
    // it here (its shading and thread choices stay the chart's own).
    {
      const pairs = new Map<number, Map<number, number>>();
      const gx0 = Math.floor(ox + bb.x0 / sx), gx1 = Math.ceil(ox + (bb.x1 + 1) / sx) - 1;
      const gy0 = Math.floor(oy + bb.y0 / sy), gy1 = Math.ceil(oy + (bb.y1 + 1) / sy) - 1;
      for (let gy = Math.max(0, gy0); gy <= Math.min(H - 1, gy1); gy++) for (let gx = Math.max(0, gx0); gx <= Math.min(W - 1, gx1); gx++) {
        const px0 = Math.max(0, Math.floor((gx - ox) * sx)), px1 = Math.min(srcW - 1, Math.ceil((gx - ox + 1) * sx) - 1);
        const py0 = Math.max(0, Math.floor((gy - oy) * sy)), py1 = Math.min(srcH - 1, Math.ceil((gy - oy + 1) * sy) - 1);
        const tally = new Map<number, number>();
        let n = 0;
        for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1; x++) { n++; const p = y * srcW + x; if (inGroup.has(comp[p])) tally.set(label[p], (tally.get(label[p]) ?? 0) + 1); }
        let L = -1, ln = 0;
        for (const [k, c] of tally) if (c > ln) { ln = c; L = k; }
        if (L < 0 || ln * 2 < n) continue;
        const g = grid[gy * W + gx];
        if (!pairs.has(L)) pairs.set(L, new Map());
        const m = pairs.get(L)!;
        m.set(g, (m.get(g) ?? 0) + 1);
      }
      const toThread = new Map<number, number>();
      for (const [L, m] of pairs) {
        let best = -1, bn = 0, all = 0;
        for (const [g, c] of m) { all += c; if (c > bn) { bn = c; best = g; } }
        if (best >= 0 && paletteRgb[best] && bn >= 2 && bn * 2 >= all) toThread.set(L, best);
      }
      for (let q = 0; q < tpl.length; q++) if (tpl[q] >= 0 && toThread.has(tpl[q])) tpl[q] = toThread.get(tpl[q])!;
    }
    // Placed on its centre in the picture.
    const left = Math.round(ox + (bb.x0 + bb.x1 + 1) / 2 / sx - tw / 2);
    const top = Math.round(oy + (bb.y0 + bb.y1 + 1) / 2 / sy - th / 2);
    if (inWindow(left, top, left + tw - 1, top + th - 1)) continue;
    let changes = 0;
    for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
      const want = tpl[j * tw + i];
      const gx = left + i, gy = top + j;
      if (want < 0 || gx < 0 || gy < 0 || gx >= W || gy >= H) continue;
      const cell = gy * W + gx;
      if (keep && keep[cell]) continue;
      if (grid[cell] === groundThread || want === groundThread) continue;
      stamped[cell] = 1;
      if (grid[cell] === want) continue;
      if (dryRun) report.changes.push([cell, grid[cell], want]);
      changes++;
      if (!dryRun) {
        usage[String(grid[cell])] = Math.max(0, (usage[String(grid[cell])] ?? 0) - 1);
        grid[cell] = want;
        usage[String(want)] = (usage[String(want)] ?? 0) + 1;
      }
    }
    report.structures.push({ x0: left, y0: top, x1: left + tw - 1, y1: top + th - 1, parts: parts.size, changes });
    report.stitches += changes;
  }
  // ---- Round every window and every rectangle: a stitch whose thread
  // hardly any of the picture under it is (a blend of a cream frame and
  // brick, charted as a lighter brick) takes the colour the picture there
  // mostly is, from the stitches beside it. ----
  {
    // Which thread the chart uses for each colour of the picture.
    const pairs = new Map<number, Map<number, number>>();
    const patchOf = (gx: number, gy: number) => ({
      x0: Math.max(0, Math.floor((gx - ox) * sx)), x1: Math.min(srcW - 1, Math.ceil((gx - ox + 1) * sx) - 1),
      y0: Math.max(0, Math.floor((gy - oy) * sy)), y1: Math.min(srcH - 1, Math.ceil((gy - oy + 1) * sy) - 1),
    });
    for (let gy = oy; gy < oy + rh; gy++) for (let gx = ox; gx < ox + rw; gx++) {
      const p = patchOf(gx, gy);
      if (p.x1 < p.x0 || p.y1 < p.y0) continue;
      const tally = new Map<number, number>();
      let n = 0;
      for (let y = p.y0; y <= p.y1; y++) for (let x = p.x0; x <= p.x1; x++) { n++; const L = label[y * srcW + x]; tally.set(L, (tally.get(L) ?? 0) + 1); }
      let L = -1, ln = 0;
      for (const [k, c] of tally) if (c > ln) { ln = c; L = k; }
      if (ln * 10 < n * 8) continue; // only stitches the picture fills with one colour
      const g = grid[gy * W + gx];
      if (!pairs.has(L)) pairs.set(L, new Map());
      pairs.get(L)!.set(g, (pairs.get(L)!.get(g) ?? 0) + 1);
    }
    const toThread = new Map<number, number>();
    for (const [L, m] of pairs) {
      let best = -1, bn = 0;
      for (const [g, c] of m) if (c > bn) { bn = c; best = g; }
      if (best >= 0) toThread.set(L, best);
    }
    const placed = (i: number) => stamped[i] === 1 || (keep ? keep[i] === 1 : false);
    const fixes: [number, number][] = [];
    for (let gy = 1; gy < H - 1; gy++) for (let gx = 1; gx < W - 1; gx++) {
      const i = gy * W + gx;
      if (placed(i)) continue;
      const nb: number[] = [];
      let touches = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const j = (gy + dy) * W + gx + dx;
        if (placed(j)) touches = true; else nb.push(j);
      }
      if (!touches) continue;
      const p = patchOf(gx, gy);
      if (p.x1 < p.x0 || p.y1 < p.y0) continue;
      const share = new Map<number, number>();
      let n = 0;
      for (let y = p.y0; y <= p.y1; y++) for (let x = p.x0; x <= p.x1; x++) {
        n++;
        const t = toThread.get(label[y * srcW + x]) ?? label[y * srcW + x];
        share.set(t, (share.get(t) ?? 0) + 1);
      }
      const g = grid[i];
      if (g === groundThread) continue;
      if ((share.get(g) ?? 0) >= n * 0.25) continue;
      let best = -1, bn = 0;
      for (const j of nb) { const c = grid[j]; const k = share.get(c) ?? 0; if (c !== g && c !== groundThread && k > bn) { bn = k; best = c; } }
      if (best >= 0 && bn >= n * 0.4 && paletteRgb[best]) fixes.push([i, best]);
    }
    for (const [i, c] of fixes) {
      if (dryRun) report.changes.push([i, grid[i], c]);
      report.stitches++;
      if (!dryRun) {
        usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
        grid[i] = c;
        usage[String(c)] = (usage[String(c)] ?? 0) + 1;
      }
    }
    report.tidied = fixes.length;
  }
  return report;
}
