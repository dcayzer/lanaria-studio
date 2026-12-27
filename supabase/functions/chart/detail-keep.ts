// Every detail of a flat picture is kept, even where it is thinner or
// smaller than a stitch (Delaney, 26 Dec 2026, of a jeep that lost its
// steering wheel and charted its two wheels differently: "think hard about
// how to capture detail even if there isn't technically enough space ... it
// needs to look at the whole picture as a whole to ensure details are met").
//
// Charting stitch by stitch lets the larger colour in each stitch win, so a
// line half a stitch wide, a light the size of a stitch, or a gap between
// two dark parts can vanish or run together. Here the finished chart is
// checked against the whole picture, part by part:
//
//  1. The picture is read at full size as flat parts: every pixel takes the
//     chart thread nearest its colour (the soft blended pixels along an edge
//     go to one side or the other), and touching pixels of one thread form a
//     part: a steering wheel, a door line, a hub, a tail light.
//  2. A part thinner than a stitch (a line) should show as a line one stitch
//     wide along its middle; a small part (a dot) as at least one stitch. One
//     that is missing or broken is drawn back.
//  3. Where a line's colour has spread into stitches round it that the
//     picture shows as something else, those stitches go back to what the
//     picture shows, so the line reads as a line and parts that are apart in
//     the picture stay apart (a steering wheel inside a windscreen frame).
//  4. A small part in a colour the chart has no thread for (an orange
//     indicator, a red tail light) gets its own thread.
//  5. Parts that are the same in the picture (two wheels) are charted the
//     same: the better charted one is copied to the others.

type Rgb = [number, number, number];

export interface DetailReport {
  lines: number; lineStitches: number; dots: number; cleared: number;
  accents: number; repeats: number; repeatStitches: number; openings: number;
}

const THIN = 0.9;          // thinner than this (stitches) is a line
const MIN_AREA = 0.3;      // smaller than this (stitch areas) is ignored
const DOT_MAX = 2.5;       // a part up to this size (stitch areas) is a dot
const MIN_DOT = 0.5;       // and at least this size, unless its colour is an accent
const MIN_LINE = 1.5;      // a line at least this long (stitches)
const MIN_CONTRAST = 10;   // Lab distance a line needs from what is round it
const DOT_CONTRAST = 35;   // and a dot
const ACCENT_DE = 22;      // Lab distance from every chart thread that needs a new thread
const MAX_ACCENTS = 3;
const HOLE_MIN = 1.5;      // an opening at least this big (stitch areas) is kept open
const PRESENT = 0.8;       // share of a detail's stitches that counts as shown
const SPREAD = 0.5;        // share of a stitch the picture gives a line's colour, below which it has spread there

function lab(r: number, g: number, b: number): Rgb {
  const f = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
}
const dE = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function keepDetails(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, W: number, H: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: (Rgb | null)[],
  ground: number,
  usage: Record<string, number>,
  threadFor: (rgb: Rgb) => number,
  // Stitches not to change (shapes evened or stood up straight by
  // mirror-parts.ts, which no longer line up with the picture).
  locked?: Uint8Array,
): DetailReport {
  const out: DetailReport = { lines: 0, lineStitches: 0, dots: 0, cleared: 0, accents: 0, repeats: 0, repeatStitches: 0, openings: 0 };
  const N = W * H, P = srcW * srcH;
  const sx = srcW / rw, sy = srcH / rh, s = Math.sqrt(sx * sy);
  const cellOf = new Int32Array(P);
  for (let y = 0; y < srcH; y++) {
    const gy = Math.min(rh - 1, Math.floor(y / sy)) + oy;
    for (let x = 0; x < srcW; x++) {
      const gx = Math.min(rw - 1, Math.floor(x / sx)) + ox;
      cellOf[y * srcW + x] = gx >= 0 && gy >= 0 && gx < W && gy < H ? gy * W + gx : -1;
    }
  }
  const set = (i: number, c: number) => {
    if (grid[i] === c) return false;
    usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
    usage[String(c)] = (usage[String(c)] ?? 0) + 1;
    grid[i] = c;
    return true;
  };

  // ---- 1. The picture as flat parts --------------------------------------
  const threads: number[] = [];
  paletteRgb.forEach((p, i) => { if (p) threads.push(i); });
  if (!threads.length || !paletteRgb[ground]) return out;
  const tLab = new Map<number, Rgb>(threads.map((i) => [i, lab(...paletteRgb[i]!)]));
  // Thread nearest each colour (cached on 6 bits a channel); -1 when no
  // thread is near (an accent colour the chart has no thread for).
  const cache = new Int16Array(1 << 18).fill(-2);
  const nearest = (r: number, g: number, b: number) => {
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    if (cache[k] !== -2) return cache[k];
    const L = lab(r, g, b);
    let best = -1, bd = Infinity;
    for (const i of threads) { const d = dE(L, tLab.get(i)!); if (d < bd) { bd = d; best = i; } }
    cache[k] = bd > ACCENT_DE ? -1 : best;
    return cache[k];
  };
  const raw = new Int16Array(P);
  for (let p = 0; p < P; p++) raw[p] = nearest(src[p * 3], src[p * 3 + 1], src[p * 3 + 2]);
  // A pixel blended from the colours two pixels either side of it (the soft
  // edge between two parts) goes to the nearer of the two.
  const label = Int16Array.from(raw);
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (let y = 2; y < srcH - 2; y++) for (let x = 2; x < srcW - 2; x++) {
    const p = y * srcW + x, a = raw[p];
    for (const [dx, dy] of dirs) {
      const q1 = p - 2 * (dy * srcW + dx), q2 = p + 2 * (dy * srcW + dx);
      const b = raw[q1], c = raw[q2];
      if (b === c || a === b || a === c) continue;
      const o = p * 3, o1 = q1 * 3, o2 = q2 * 3;
      const d = [src[o1] - src[o2], src[o1 + 1] - src[o2 + 1], src[o1 + 2] - src[o2 + 2]];
      const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      if (dd < 2500) continue;
      const t = Math.max(0, Math.min(1, ((src[o] - src[o2]) * d[0] + (src[o + 1] - src[o2 + 1]) * d[1] + (src[o + 2] - src[o2 + 2]) * d[2]) / dd));
      const res = Math.hypot(src[o] - (src[o2] + t * d[0]), src[o + 1] - (src[o2 + 1] + t * d[1]), src[o + 2] - (src[o2 + 2] + t * d[2]));
      if (res > 20) continue;
      label[p] = t >= 0.5 ? b : c;
      break;
    }
  }

  // Parts: 8-connected pixels of one thread (accent pixels group together
  // whatever their colour, and are split by colour below).
  const comp = new Int32Array(P).fill(-1);
  type Part = { label: number; n: number; x0: number; y0: number; x1: number; y1: number; sx: number; sy: number; sr: number; sg: number; sb: number; maxDt: number };
  const parts: Part[] = [];
  const stack: number[] = [];
  for (let p0 = 0; p0 < P; p0++) {
    if (comp[p0] >= 0 || cellOf[p0] < 0) continue;
    const id = parts.length, L = label[p0];
    const part: Part = { label: L, n: 0, x0: srcW, y0: srcH, x1: 0, y1: 0, sx: 0, sy: 0, sr: 0, sg: 0, sb: 0, maxDt: 0 };
    comp[p0] = id; stack.push(p0);
    while (stack.length) {
      const p = stack.pop()!, x = p % srcW, y = (p / srcW) | 0;
      part.n++; part.sx += x; part.sy += y;
      part.sr += src[p * 3]; part.sg += src[p * 3 + 1]; part.sb += src[p * 3 + 2];
      if (x < part.x0) part.x0 = x; if (x > part.x1) part.x1 = x;
      if (y < part.y0) part.y0 = y; if (y > part.y1) part.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= srcW || Y >= srcH) continue;
        const q = Y * srcW + X;
        if (comp[q] < 0 && label[q] === L && cellOf[q] >= 0) { comp[q] = id; stack.push(q); }
      }
    }
    parts.push(part);
  }
  // How thick each part is: distance to the nearest pixel of another part
  // (chamfer 3-4, so 3 a pixel).
  const dt = new Uint16Array(P);
  for (let p = 0; p < P; p++) {
    const x = p % srcW, y = (p / srcW) | 0;
    const k = comp[p];
    dt[p] = x === 0 || y === 0 || x === srcW - 1 || y === srcH - 1 || comp[p - 1] !== k || comp[p + 1] !== k || comp[p - srcW] !== k || comp[p + srcW] !== k ? 0 : 65535;
  }
  for (let y = 1; y < srcH - 1; y++) for (let x = 1; x < srcW - 1; x++) {
    const p = y * srcW + x;
    if (!dt[p]) continue;
    dt[p] = Math.min(dt[p], dt[p - 1] + 3, dt[p - srcW] + 3, dt[p - srcW - 1] + 4, dt[p - srcW + 1] + 4);
  }
  for (let y = srcH - 2; y > 0; y--) for (let x = srcW - 2; x > 0; x--) {
    const p = y * srcW + x;
    if (!dt[p]) continue;
    dt[p] = Math.min(dt[p], dt[p + 1] + 3, dt[p + srcW] + 3, dt[p + srcW + 1] + 4, dt[p + srcW - 1] + 4);
  }
  for (let p = 0; p < P; p++) if (comp[p] >= 0 && dt[p] > parts[comp[p]].maxDt) parts[comp[p]].maxDt = dt[p];

  // Each stitch's share of each thread in the picture.
  const nT = paletteRgb.length;
  const cellPix = new Uint16Array(N);
  const cellLab = new Map<number, Uint16Array>();
  const share = (c: number, t: number) => (cellPix[c] ? (cellLab.get(t)?.[c] ?? 0) / cellPix[c] : 0);
  for (let p = 0; p < P; p++) {
    const c = cellOf[p];
    if (c < 0) continue;
    cellPix[c]++;
    const t = label[p];
    if (t < 0) continue;
    let a = cellLab.get(t);
    if (!a) { a = new Uint16Array(N); cellLab.set(t, a); }
    a[c]++;
  }
  const pictureThread = (c: number) => {
    let best = -1, bn = 0;
    for (const [t, a] of cellLab) if (a[c] > bn) { bn = a[c]; best = t; }
    return best;
  };

  // ---- 4. Accent parts: a colour with no thread near it --------------------
  let accents = 0;
  const accentThreads = new Set<number>();
  for (let id = 0; id < parts.length; id++) {
    const pt = parts[id];
    if (pt.label !== -1 || accents >= MAX_ACCENTS) continue;
    const area = pt.n / (s * s);
    if (area < MIN_AREA || area > DOT_MAX * 4) continue;
    // Its colour from the pixels inside its soft edge.
    let cr = 0, cg = 0, cb = 0, cn = 0;
    for (let y = pt.y0; y <= pt.y1; y++) for (let x = pt.x0; x <= pt.x1; x++) {
      const p = y * srcW + x;
      if (comp[p] !== id || dt[p] < 3) continue;
      cr += src[p * 3]; cg += src[p * 3 + 1]; cb += src[p * 3 + 2]; cn++;
    }
    if (cn < 4) continue;
    const rgb: Rgb = [cr / cn, cg / cn, cb / cn];
    // One even colour, not a blend or a gradient.
    let v = 0, m = 0;
    for (let y = pt.y0; y <= pt.y1; y++) for (let x = pt.x0; x <= pt.x1; x++) {
      const p = y * srcW + x;
      if (comp[p] !== id || dt[p] < 3) continue;
      v += dE(lab(src[p * 3], src[p * 3 + 1], src[p * 3 + 2]), lab(...rgb)); m++;
    }
    if (v / m > 8) continue;
    const t = threadFor(rgb.map(Math.round) as Rgb);
    if (t < 0 || !paletteRgb[t]) { paletteRgb[t] = hexless(rgb); }
    pt.label = t;
    accentThreads.add(t);
    let a = cellLab.get(t);
    if (!a) { a = new Uint16Array(N); cellLab.set(t, a); }
    for (let y = pt.y0; y <= pt.y1; y++) for (let x = pt.x0; x <= pt.x1; x++) {
      const p = y * srcW + x;
      if (comp[p] === id) { label[p] = t; a[cellOf[p]]++; }
    }
    accents++;
  }

  // ---- 2. Lines and dots ---------------------------------------------------
  // A line can hang off a thicker part of the same thread (a steering
  // column off a windscreen frame), so lines are found by thickness, not by
  // part: a pixel is thick when it lies inside a disc THIN stitches across
  // that fits in its part; the rest of the part is line.
  const R = Math.round((THIN * s) / 2 * 3);
  const near = new Uint16Array(P).fill(65535);
  // Where lines meet, or a line bends, a disc that wide can just fit; only
  // a real body of thick pixels counts.
  {
    const seen = new Uint8Array(P), minCore = 0.6 * s * s;
    for (let p0 = 0; p0 < P; p0++) {
      if (seen[p0] || comp[p0] < 0 || dt[p0] < R) continue;
      const body = [p0]; seen[p0] = 1;
      for (let k = 0; k < body.length; k++) {
        const p = body[k], x = p % srcW;
        for (const q of [p - 1, p + 1, p - srcW, p + srcW, p - srcW - 1, p - srcW + 1, p + srcW - 1, p + srcW + 1]) {
          if (q < 0 || q >= P || Math.abs((q % srcW) - x) > 1 || seen[q] || dt[q] < R || comp[q] !== comp[p0]) continue;
          seen[q] = 1; body.push(q);
        }
      }
      if (body.length >= minCore) for (const p of body) near[p] = 0;
    }
  }
  for (let y = 1; y < srcH - 1; y++) for (let x = 1; x < srcW - 1; x++) {
    const p = y * srcW + x, k = comp[p];
    if (k < 0 || !near[p]) continue;
    let v = near[p];
    if (comp[p - 1] === k) v = Math.min(v, near[p - 1] + 3);
    if (comp[p - srcW] === k) v = Math.min(v, near[p - srcW] + 3);
    if (comp[p - srcW - 1] === k) v = Math.min(v, near[p - srcW - 1] + 4);
    if (comp[p - srcW + 1] === k) v = Math.min(v, near[p - srcW + 1] + 4);
    near[p] = v;
  }
  for (let y = srcH - 2; y > 0; y--) for (let x = srcW - 2; x > 0; x--) {
    const p = y * srcW + x, k = comp[p];
    if (k < 0 || !near[p]) continue;
    let v = near[p];
    if (comp[p + 1] === k) v = Math.min(v, near[p + 1] + 3);
    if (comp[p + srcW] === k) v = Math.min(v, near[p + srcW] + 3);
    if (comp[p + srcW + 1] === k) v = Math.min(v, near[p + srcW + 1] + 4);
    if (comp[p + srcW - 1] === k) v = Math.min(v, near[p + srcW - 1] + 4);
    near[p] = v;
  }
  const isThin = (p: number) => comp[p] >= 0 && near[p] > R + 2;
  // Pieces of line: touching thin pixels of one part.
  const piece = new Int32Array(P).fill(-1);
  type Piece = { part: number; px: number[] };
  const pieces: Piece[] = [];
  for (let p0 = 0; p0 < P; p0++) {
    if (piece[p0] >= 0 || !isThin(p0)) continue;
    const k = comp[p0], pc: Piece = { part: k, px: [] };
    piece[p0] = pieces.length; stack.push(p0);
    while (stack.length) {
      const p = stack.pop()!, x = p % srcW, y = (p / srcW) | 0;
      pc.px.push(p);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= srcW || Y >= srcH) continue;
        const q = Y * srcW + X;
        if (piece[q] < 0 && comp[q] === k && isThin(q)) { piece[q] = pieces.length; stack.push(q); }
      }
    }
    pieces.push(pc);
  }

  type Detail = { label: number; cells: number[]; contrast: number; kind: "line" | "dot" };
  const details: Detail[] = [];
  const consider = (L: number, px: number[], kind: "line" | "dot") => {
    if (L < 0 || L === ground || !paletteRgb[L]) return;
    // Stitches it touches, with how much of each it covers, and its middle
    // (pixels at least as deep as every neighbour in it).
    const inIt = new Set(px);
    const cover = new Map<number, number>(), mid = new Map<number, number>();
    let x0 = srcW, y0 = srcH, x1 = 0, y1 = 0;
    for (const p of px) {
      const x = p % srcW, y = (p / srcW) | 0, c = cellOf[p];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      cover.set(c, (cover.get(c) ?? 0) + 1);
      let ridge = true;
      for (let dy = -1; dy <= 1 && ridge; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q = p + dy * srcW + dx;
        if (inIt.has(q) && dt[q] > dt[p]) { ridge = false; break; }
      }
      if (ridge) mid.set(c, (mid.get(c) ?? 0) + 1);
    }
    let cells: number[];
    if (kind === "line") {
      if (Math.hypot(x1 - x0 + 1, y1 - y0 + 1) / s < MIN_LINE) return;
      cells = thinCells([...mid.keys()].filter((c) => (mid.get(c) ?? 0) >= Math.max(2, s * 0.25)), W, cover);
      if (cells.length < 2) return;
      // Stitches touching only at a corner read as a broken line in tent
      // stitch, so each corner step gets the stitch beside it the line
      // covers more.
      const on = new Set(cells);
      for (const c of cells) {
        const x = c % W;
        for (const [dx, dy] of [[1, 1], [-1, 1]]) {
          const X = x + dx, d = c + dy * W + dx;
          if (X < 0 || X >= W || d >= N || !on.has(d)) continue;
          const a = c + dx, b = c + dy * W;
          if (on.has(a) || on.has(b)) continue;
          on.add((cover.get(a) ?? 0) >= (cover.get(b) ?? 0) ? a : b);
        }
      }
      cells = [...on];
    } else {
      const best = [...cover.entries()].sort((a, b) => b[1] - a[1]);
      cells = best.filter(([, n]) => n / (sx * sy) >= 0.5).map(([c]) => c);
      if (!cells.length) cells = [best[0][0]];
    }
    // What it sits on: the commonest other thread in and round its stitches.
    const round = new Map<number, number>();
    for (const c of cells) for (const n of [c, c - 1, c + 1, c - W, c + W]) {
      if (n < 0 || n >= N) continue;
      for (const [t, a] of cellLab) if (t !== L && a[n]) round.set(t, (round.get(t) ?? 0) + a[n]);
    }
    const under = [...round.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const la = tLab.get(L) ?? lab(...paletteRgb[L]!);
    const contrast = under !== undefined && paletteRgb[under] ? dE(la, tLab.get(under) ?? lab(...paletteRgb[under]!)) : 100;
    if (contrast < MIN_CONTRAST) return;
    if (kind === "dot" && !accentThreads.has(L)) {
      // A dot is a feature (a hub, a button, a light), not a fleck of
      // shading: it stands well apart from one even colour round it.
      if (contrast < DOT_CONTRAST || !under) return;
      const total = [...round.values()].reduce((a, b) => a + b, 0);
      if ((round.get(under) ?? 0) < 0.75 * total) return;
    }
    details.push({ label: L, cells, contrast, kind });
  };
  for (const pc of pieces) {
    if (pc.px.length / (s * s) < MIN_AREA) continue;
    consider(parts[pc.part].label, pc.px, "line");
  }
  for (let id = 0; id < parts.length; id++) {
    const pt = parts[id], area = pt.n / (s * s);
    if (area < (accentThreads.has(pt.label) ? MIN_AREA : MIN_DOT) || area > (accentThreads.has(pt.label) ? DOT_MAX * 4 : DOT_MAX)) continue;
    // A part that is all line is drawn as a line above.
    if ((2 * pt.maxDt / 3 + 1) / s < THIN) continue;
    const px: number[] = [];
    for (let y = pt.y0; y <= pt.y1; y++) for (let x = pt.x0; x <= pt.x1; x++) { const p = y * srcW + x; if (comp[p] === id) px.push(p); }
    consider(pt.label, px, "dot");
  }
  // The stitches each thread's details need.
  const needed = new Map<number, Set<number>>();
  for (const d of details) {
    let st = needed.get(d.label);
    if (!st) { st = new Set(); needed.set(d.label, st); }
    for (const c of d.cells) st.add(c);
  }
  // The most striking details are drawn last, so they win a shared stitch.
  details.sort((a, b) => a.contrast - b.contrast);
  for (const d of details) {
    const shown = d.cells.filter((c) => grid[c] === d.label).length / d.cells.length;
    if (shown >= PRESENT) continue;
    let n = 0;
    for (const c of d.cells) if (!locked?.[c] && set(c, d.label)) n++;
    if (!n) continue;
    if (d.kind === "line") { out.lines++; out.lineStitches += n; } else out.dots++;
  }

  // ---- 2b. Openings ----------------------------------------------------------
  // A gap the picture shows in the ground's colour inside the design (the
  // space inside a bent stem, between a wheel's spokes) is kept open, as
  // long as it is at least about a stitch: smaller ones are pinholes that
  // the chart rightly fills.
  const gLab = tLab.get(ground)!;
  for (let id = 0; id < parts.length; id++) {
    const pt = parts[id];
    if (pt.label !== ground || pt.x0 === 0 || pt.y0 === 0 || pt.x1 === srcW - 1 || pt.y1 === srcH - 1) continue;
    if (pt.n / (s * s) < HOLE_MIN) continue;
    const cover = new Map<number, number>();
    for (let y = pt.y0; y <= pt.y1; y++) for (let x = pt.x0; x <= pt.x1; x++) {
      const p = y * srcW + x;
      if (comp[p] === id) cover.set(cellOf[p], (cover.get(cellOf[p]) ?? 0) + 1);
    }
    let cells = [...cover.entries()].filter(([c, n]) => n / cellPix[c] >= 0.5).map(([c]) => c);
    if (!cells.length) {
      const [c, n] = [...cover.entries()].sort((a, b) => b[1] - a[1])[0];
      if (n / cellPix[c] >= 0.4) cells = [c];
    }
    for (const c of cells) {
      const now = grid[c], rgb = paletteRgb[now];
      if (now === ground || locked?.[c] || !rgb) continue;
      // A near-white chosen on purpose for a white inside the design is left.
      if (dE(tLab.get(now) ?? lab(...rgb), gLab) < 12) continue;
      if (share(c, now) >= 0.5) continue;
      if (set(c, ground)) out.openings++;
    }
  }

  // ---- 3. Keep parts apart -------------------------------------------------
  // Where a line's colour has spread into a mass round it (a steering wheel
  // inside a windscreen frame charted as one dark block), the stitches the
  // picture gives mostly to something else take that again, so the line
  // reads as a line and the parts stay apart. A single extra row along a
  // line (a stem charted two stitches wide so it stitches well) is a band,
  // not a mass, and is left as charted.
  const lineIn = new Map<number, Set<number>>();
  for (const d of details) if (d.kind === "line") {
    let st = lineIn.get(d.label);
    if (!st) { st = new Set(); lineIn.set(d.label, st); }
    for (const c of d.cells) st.add(c);
  }
  for (const [L, cellsOfLine] of lineIn) {
    const keep = needed.get(L)!;
    const extra = (c: number) => grid[c] === L && !keep.has(c) && !locked?.[c] && share(c, L) < SPREAD;
    const seen = new Uint8Array(N);
    for (const c0 of cellsOfLine) {
      const x0 = c0 % W, y0 = (c0 / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x0 + dx, Y = y0 + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const s0 = Y * W + X;
        if (seen[s0] || !extra(s0)) continue;
        // The run of spread stitches this one belongs to.
        const run = [s0]; seen[s0] = 1;
        for (let k = 0; k < run.length; k++) {
          const c = run[k], x = c % W, y = (c / W) | 0;
          for (let ey = -1; ey <= 1; ey++) for (let ex = -1; ex <= 1; ex++) {
            const XX = x + ex, YY = y + ey;
            if (XX < 0 || YY < 0 || XX >= W || YY >= H) continue;
            const n = YY * W + XX;
            if (!seen[n] && extra(n)) { seen[n] = 1; run.push(n); }
          }
        }
        const inRun = new Set(run);
        const mass = run.some((c) => {
          const x = c % W, y = (c / W) | 0;
          let m = 0;
          for (let ey = -1; ey <= 1; ey++) for (let ex = -1; ex <= 1; ex++) if ((ex || ey) && inRun.has((y + ey) * W + x + ex)) m++;
          return m >= 4;
        });
        if (!mass) continue;
        for (const c of run) {
          let t = -1, bn = 0;
          for (const [u, a] of cellLab) if (u !== L && a[c] > bn) { bn = a[c]; t = u; }
          if (t >= 0 && paletteRgb[t] && set(c, t)) out.cleared++;
        }
      }
    }
  }

  // ---- 5. Parts that are the same are charted the same --------------------
  // For pairing, every pixel takes its nearest chart thread, however far:
  // two bells shaded deeper than any thread still read as one colour.
  const anyCache = new Int16Array(1 << 18).fill(-1);
  const coarse = new Int16Array(P);
  for (let p = 0; p < P; p++) {
    if (label[p] >= 0) { coarse[p] = label[p]; continue; }
    const r = src[p * 3], g = src[p * 3 + 1], b = src[p * 3 + 2];
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    if (anyCache[k] < 0) {
      const L = lab(r, g, b);
      let best = threads[0], bd = Infinity;
      for (const i of threads) { const d = dE(L, tLab.get(i)!); if (d < bd) { bd = d; best = i; } }
      anyCache[k] = best;
    }
    coarse[p] = anyCache[k];
  }
  repeatParts(src, srcW, srcH, grid, W, H, cellOf, s, sx, sy, ox, paletteRgb, cellLab, cellPix, ground, set, locked, out, coarse);

  out.accents = accents;
  return out;
}

// Two wheels, two eyes, a pair of shoes, the two bells either side of a
// stem: parts that are the same shape in the picture, or mirror images of
// each other, land on the stitch grid at different fractions of a stitch, so
// they chart differently. They are found in the picture twice over, by its
// own colours (finer than the chart's threads, so a black tyre is told from
// the dark arch above it) and by the chart's threads (so two bells shaded a
// little differently still pair), grouped by the step or the mirror line
// between them (a wheel's tyre and hub move together; both bells and both
// leaves mirror across one stem), and the better charted side is copied,
// or mirrored, to the other.
function repeatParts(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, W: number, H: number, cellOf: Int32Array, s: number, sx: number, sy: number, ox: number,
  paletteRgb: (Rgb | null)[], cellLab: Map<number, Uint16Array>, cellPix: Uint16Array, ground: number,
  set: (i: number, c: number) => boolean, locked: Uint8Array | undefined, out: DetailReport, threadMap: Int16Array,
) {
  const P = srcW * srcH, N = W * H;
  // The picture's own colours: each 6-bit colour joins the first commoner
  // colour within 6 (Lab), so near shades stay apart but soft edges do not
  // make colours of their own.
  const hist = new Map<number, number>();
  const key = (p: number) => ((src[p * 3] >> 2) << 12) | ((src[p * 3 + 1] >> 2) << 6) | (src[p * 3 + 2] >> 2);
  for (let p = 0; p < P; p++) { const k = key(p); hist.set(k, (hist.get(k) ?? 0) + 1); }
  const centres: { lab: Rgb; n: number }[] = [];
  const of = new Map<number, number>();
  for (const [k, n] of [...hist.entries()].sort((a, b) => b[1] - a[1])) {
    const L = lab(((k >> 12) & 63) * 4 + 2, ((k >> 6) & 63) * 4 + 2, (k & 63) * 4 + 2);
    let best = -1, bd = 6;
    for (let i = 0; i < centres.length; i++) { const d = dE(L, centres[i].lab); if (d < bd) { bd = d; best = i; } }
    if (best < 0 && n >= 40 && centres.length < 64) { centres.push({ lab: L, n }); best = centres.length - 1; }
    of.set(k, best);
  }
  const fine = new Int16Array(P);
  for (let p = 0; p < P; p++) fine[p] = of.get(key(p)) ?? -1;

  // Parts in a colour map, away from the picture's edge.
  type Part = { c: number; n: number; x0: number; y0: number; x1: number; y1: number; cx: number; cy: number; px: number[] };
  const minN = 5 * s * s;
  const segment = (map: Int16Array, skip: number) => {
    const comp = new Int32Array(P).fill(-1), parts: Part[] = [], stack: number[] = [];
    for (let p0 = 0; p0 < P; p0++) {
      if (comp[p0] >= 0 || map[p0] < 0 || map[p0] === skip) continue;
      const id = parts.length, c = map[p0];
      const pt: Part = { c, n: 0, x0: srcW, y0: srcH, x1: 0, y1: 0, cx: 0, cy: 0, px: [] };
      comp[p0] = id; stack.push(p0);
      while (stack.length) {
        const p = stack.pop()!, x = p % srcW, y = (p / srcW) | 0;
        pt.n++; pt.cx += x; pt.cy += y; pt.px.push(p);
        if (x < pt.x0) pt.x0 = x; if (x > pt.x1) pt.x1 = x; if (y < pt.y0) pt.y0 = y; if (y > pt.y1) pt.y1 = y;
        for (const q of [p - 1, p + 1, p - srcW, p + srcW]) {
          if (q < 0 || q >= P || (q === p - 1 && x === 0) || (q === p + 1 && x === srcW - 1)) continue;
          if (comp[q] < 0 && map[q] === c) { comp[q] = id; stack.push(q); }
        }
      }
      pt.cx /= pt.n; pt.cy /= pt.n;
      if (pt.n < minN || pt.x0 === 0 || pt.y0 === 0 || pt.x1 === srcW - 1 || pt.y1 === srcH - 1) pt.px = [];
      parts.push(pt);
    }
    return { comp, parts };
  };
  const segs = [segment(fine, -1), segment(threadMap, ground)];

  // Pairs: same colour, same size, and the same shape (overlap at least 85%)
  // when one is moved onto the other, or mirrored left to right onto it.
  type Pair = { seg: number; a: number; b: number; mirror: boolean; dx: number; dy: number; sum: number };
  const pairs: Pair[] = [];
  segs.forEach(({ comp, parts }, si) => {
    const big = parts.map((p, i) => i).filter((i) => parts[i].px.length);
    for (let u = 0; u < big.length; u++) for (let v = u + 1; v < big.length; v++) {
      const A = parts[big[u]], B = parts[big[v]];
      if (A.c !== B.c || Math.max(A.n, B.n) / Math.min(A.n, B.n) > 1.15) continue;
      const wa = A.x1 - A.x0 + 1, ha = A.y1 - A.y0 + 1, wb = B.x1 - B.x0 + 1, hb = B.y1 - B.y0 + 1;
      if (Math.max(wa, wb) / Math.min(wa, wb) > 1.12 || Math.max(ha, hb) / Math.min(ha, hb) > 1.12) continue;
      const dx = B.cx - A.cx, dy = B.cy - A.cy;
      if (Math.hypot(dx, dy) < 2 * s) continue;
      const ib = big[v];
      for (const mirror of [false, true]) {
        let both = 0;
        for (const p of A.px) {
          const px = p % srcW, py = (p / srcW) | 0;
          const x = Math.round(mirror ? A.cx + B.cx - px : px + dx), y = Math.round(py + dy);
          if (x >= 0 && y >= 0 && x < srcW && y < srcH && comp[y * srcW + x] === ib) both++;
        }
        if (both / (A.n + B.n - both) >= 0.85) { pairs.push({ seg: si, a: big[u], b: ib, mirror, dx, dy, sum: A.cx + B.cx }); break; }
      }
    }
  });
  if (!pairs.length) return;
  // Group pairs that move by the same step, or mirror across the same line
  // (within half a stitch): the parts of one thing.
  const groups: Pair[][] = [];
  for (const pr of pairs) {
    const g = groups.find((g) => g[0].mirror === pr.mirror && (pr.mirror
      ? Math.abs(g[0].sum - pr.sum) < s && Math.abs(Math.abs(g[0].dy) - Math.abs(pr.dy)) < s / 2
      : Math.hypot(g[0].dx - pr.dx, g[0].dy - pr.dy) < s / 2));
    if (g) g.push(pr); else groups.push([pr]);
  }
  const partOf = (pr: Pair, id: number) => segs[pr.seg].parts[id];
  // The biggest things first; a stitch is settled by the first copy that
  // writes it.
  const area = (g: Pair[]) => g.reduce((a, p) => a + partOf(p, p.a).n, 0);
  groups.sort((a, b) => area(b) - area(a));
  const written = new Uint8Array(N);
  for (const g of groups) {
    const g0 = g[0];
    // Where a stitch on one side lands on the other.
    const dc = Math.round(g0.dx / sx), dr = Math.round(g0.dy / sy);
    const S = Math.round(g0.sum / sx - 1) + 2 * ox;
    const across = (c: number, forward: boolean) => {
      const x = c % W, y = (c / W) | 0;
      const X = g0.mirror ? S - x : x + (forward ? dc : -dc), Y = y + (forward ? dr : -dr);
      return X >= 0 && Y >= 0 && X < W && Y < H ? Y * W + X : -1;
    };
    // Each side's stitches: those at least half covered by its parts, and
    // all those it touches.
    const side = (ids: [Pair, number][]) => {
      const cnt = new Map<number, number>();
      const seen = new Set<number>();
      for (const [pr, id] of ids) for (const p of partOf(pr, id).px) {
        if (seen.has(p)) continue;
        seen.add(p);
        const c = cellOf[p];
        if (c >= 0) cnt.set(c, (cnt.get(c) ?? 0) + 1);
      }
      const solid = new Set<number>(), touched = new Set<number>();
      for (const [c, n] of cnt) { touched.add(c); if (n / cellPix[c] >= 0.5) solid.add(c); }
      return { solid, touched };
    };
    const A = side(g.map((p) => [p, p.a] as [Pair, number])), B = side(g.map((p) => [p, p.b] as [Pair, number]));
    // Threads the thing is charted in. Only these and the ground are
    // written, and only over these and the ground, so what is round the
    // thing (a window's frame, a car's body) is never touched.
    const threads = new Set<number>();
    for (const c of A.solid) threads.add(grid[c]);
    for (const c of B.solid) threads.add(grid[c]);
    threads.delete(ground);
    const free = (t: number) => threads.has(t) || t === ground;
    const pictureThread = (c: number) => { let best = -1, bn = 0; for (const [t, a] of cellLab) if (a[c] > bn) { bn = a[c]; best = t; } return best; };
    const miss = (S: Set<number>) => [...S].filter((c) => grid[c] !== pictureThread(c)).length / Math.max(1, S.size);
    const aBetter = miss(A.touched) <= miss(B.touched);
    const from = aBetter ? A : B, to = aBetter ? B : A;
    // The copy covers the thing and the stitches round it, so the other
    // side ends up the same stitch for stitch (a stem charted two wide stays
    // two wide).
    const around = (S: Set<number>) => {
      const r = new Set<number>();
      for (const c of S) {
        const x = c % W, y = (c / W) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && Y >= 0 && X < W && Y < H) r.add(Y * W + X);
        }
      }
      return r;
    };
    const fromAll = around(from.touched), toAll = around(to.touched);
    if ([...fromAll].some((c) => across(c, aBetter) < 0)) continue;
    const change = new Map<number, number>();
    for (const c of fromAll) {
      const t = across(c, aBetter), v = grid[c];
      if (!free(v) || !free(grid[t]) || locked?.[t] || written[t]) continue;
      change.set(t, v);
    }
    // What the other side showed of the thing beyond the copy goes back to
    // the ground, where the picture has ground there.
    for (const c of toAll) {
      if (change.has(c) || !threads.has(grid[c]) || locked?.[c] || written[c]) continue;
      let best = -1, bn = 0;
      for (const [t, a] of cellLab) if (!threads.has(t) && a[c] > bn) { bn = a[c]; best = t; }
      if (best === ground && !threads.has(pictureThread(c))) change.set(c, ground);
    }
    // It must fit the picture nearly as well as what is there: a copy can
    // sit up to half a stitch from where the picture has the thing, which
    // costs a few edge stitches and no more.
    const fitNow = [...change.keys()].filter((c) => grid[c] === pictureThread(c)).length;
    const fitNew = [...change.entries()].filter(([c, t]) => t === pictureThread(c)).length;
    if (fitNew < fitNow - Math.max(1, change.size * 0.15)) continue;
    let n = 0;
    for (const [c, t] of change) { if (set(c, t)) n++; written[c] = 1; }
    if (n) { out.repeats++; out.repeatStitches += n; }
  }
}

function hexless(rgb: Rgb): Rgb { return [Math.round(rgb[0]), Math.round(rgb[1]), Math.round(rgb[2])]; }

// A set of stitches thinned to a line one stitch wide (8-connected), keeping
// the stitches the part covers most (Zhang-Suen on the stitch grid).
function thinCells(cells: number[], W: number, cover: Map<number, number>): number[] {
  if (cells.length < 3) return cells;
  const on = new Set(cells);
  const xs = cells.map((c) => c % W), ys = cells.map((c) => (c / W) | 0);
  const x0 = xs.reduce((a, b) => Math.min(a, b)) - 1, y0 = ys.reduce((a, b) => Math.min(a, b)) - 1, x1 = xs.reduce((a, b) => Math.max(a, b)) + 1, y1 = ys.reduce((a, b) => Math.max(a, b)) + 1;
  const at = (x: number, y: number) => (x < x0 || y < y0 || x > x1 || y > y1 ? 0 : on.has(y * W + x) ? 1 : 0);
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of [0, 1]) {
      const del: number[] = [];
      for (const c of on) {
        const x = c % W, y = (c / W) | 0;
        const n = [at(x, y - 1), at(x + 1, y - 1), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1), at(x - 1, y), at(x - 1, y - 1)];
        const B = n.reduce((a, b) => a + b, 0);
        if (B < 2 || B > 6) continue;
        let A = 0;
        for (let k = 0; k < 8; k++) if (!n[k] && n[(k + 1) % 8]) A++;
        if (A !== 1) continue;
        if (step === 0 ? n[0] * n[2] * n[4] || n[2] * n[4] * n[6] : n[0] * n[2] * n[6] || n[0] * n[4] * n[6]) continue;
        del.push(c);
      }
      // Lightly covered stitches go first.
      del.sort((a, b) => (cover.get(a) ?? 0) - (cover.get(b) ?? 0));
      for (const c of del) { on.delete(c); changed = true; }
    }
  }
  return [...on];
}
