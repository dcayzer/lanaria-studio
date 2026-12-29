// Small features on a small motif (Delaney, 29 Dec 2026: a trout charted at 3
// inches lost its eye and spots, and its pink fins came out smaller than they
// should be; "they deserved a few extra stitches").
//
// On a small canvas a stitch covers a lot of the picture, and averaging over
// it loses what is smaller than a stitch:
//
//   - a dark dot (an eye, a spot) is blended into the colour round it, so the
//     chart never has the dark at all. Each dot is given a stitch of its own
//     colour, the largest (the eye) first, the rest no closer than a stitch
//     apart so spots read as spots and not as a smear;
//   - a small part standing out from the background (a fin, a tail tip, an
//     ear) loses its edge stitches to the background, because each is part
//     picture, part background. Each small part is given at least the stitches
//     its area in the picture is worth, rounded up, taken only from the
//     background round it, never from the rest of the motif.
//
// It runs only for a small motif (many picture pixels to a stitch); a motif
// charted large keeps its stitches exactly as they were.

export type FeatureReport = {
  applied: boolean;
  pxPerStitch: number;
  dots?: number;
  dotStitches?: number;
  parts?: number;
  partStitches?: number;
};

const SMALL_PPS = 10;       // a motif is small when a stitch covers at least this many pixels across
const DOT_STEP = 45;        // a dot is this much darker (0-255 luminance) than the picture round it
const DOT_MAX = 1.5;        // a dot is at most this many stitches across
const DOT_MIN = 0.04;       // and covers at least this share of a stitch
const SAME = 18;            // CIELAB: a stitch already this close to the dot's colour shows it
const DOT_SHARE = 25;       // CIELAB: dots this alike share one thread
const DOT_OPEN = 0.2;       // a dot has at most this share of background round it
const PART_MIN = 0.5;       // a small part is worth at least this many stitches
const PART_MAX = 30;        // and at most this many
const PART_BONUS = 1.5;     // and is given this much more than its area, rounded up
const PART_COVER = 0.1;     // a background stitch is taken only if the part covers this much of it

function lab(r: number, g: number, b: number): [number, number, number] {
  const f1 = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = f1(r), G = f1(g), B = f1(b);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dE = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function morph(src: Uint8Array, W: number, H: number, r: number, max: boolean): Uint8Array {
  const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  const pick = max ? Math.max : Math.min;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = src[y * W + x];
    for (let d = Math.max(0, x - r); d <= Math.min(W - 1, x + r); d++) v = pick(v, src[y * W + d]);
    tmp[y * W + x] = v;
  }
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) {
    let v = tmp[y * W + x];
    for (let d = Math.max(0, y - r); d <= Math.min(H - 1, y + r); d++) v = pick(v, tmp[d * W + x]);
    out[y * W + x] = v;
  }
  return out;
}

/**
 * `src` is the picture (3 bytes a pixel), laid out in the grid as `rw` x `rh`
 * stitches from (`ox`, `oy`). `prgb` gives each chart colour's rgb (null for
 * entries that are not stitched). `ground` is the background's chart colour.
 * `addThread` returns the chart colour for a thread nearest an rgb, adding it
 * if need be. Every stitch changed is marked in `placed`; the stitches of the
 * largest dot (taken to be an eye) are marked in `eyes` too.
 */
export function rescueSmallFeatures(
  src: Uint8Array, srcW: number, srcH: number,
  grid: Uint16Array, gridW: number, gridH: number,
  rw: number, rh: number, ox: number, oy: number,
  prgb: Array<[number, number, number] | null>,
  ground: number,
  addThread: (rgb: [number, number, number]) => number,
  usage: Record<string, number>,
  placed: Uint8Array,
  eyes?: Uint8Array,
): FeatureReport {
  const sxs = srcW / rw, sys = srcH / rh, pps = Math.min(sxs, sys);
  const report: FeatureReport = { applied: false, pxPerStitch: Math.round(pps * 10) / 10 };
  if (pps < SMALL_PPS || ground < 0) return report;
  report.applied = true;
  const N = srcW * srcH;
  const cellOf = (x: number, y: number) => {
    const gx = ox + Math.min(rw - 1, Math.floor(x / sxs)), gy = oy + Math.min(rh - 1, Math.floor(y / sys));
    return gx >= 0 && gy >= 0 && gx < gridW && gy < gridH ? gy * gridW + gx : -1;
  };
  const set = (c: number, to: number) => {
    const from = grid[c];
    if (from === to) return;
    usage[String(from)] = Math.max(0, (usage[String(from)] ?? 0) - 1);
    usage[String(to)] = (usage[String(to)] ?? 0) + 1;
    grid[c] = to;
    placed[c] = 1;
  };
  const labs = prgb.map((c) => (c ? lab(c[0], c[1], c[2]) : null));

  // Each picture pixel's nearest chart colour, for both steps below.
  const lbl = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    const L = lab(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]);
    let k = -1, best = Infinity;
    for (let c = 0; c < labs.length; c++) { const C = labs[c]; if (C) { const e = dE(C, L); if (e < best) { best = e; k = c; } } }
    lbl[i] = k;
  }

  // ---- Dark dots: eyes and spots.
  const Y = new Uint8Array(N);
  for (let i = 0; i < N; i++) Y[i] = Math.round(0.299 * src[i * 3] + 0.587 * src[i * 3 + 1] + 0.114 * src[i * 3 + 2]);
  const r = Math.max(2, Math.ceil(0.75 * pps));
  const closed = morph(morph(Y, srcW, srcH, r, true), srcW, srcH, r, false);
  const dark = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (closed[i] - Y[i] > DOT_STEP) dark[i] = 1;
  const seen = new Uint8Array(N);
  const dots: Array<{ cell: number; area: number; rgb: [number, number, number] }> = [];
  for (let s = 0; s < N; s++) {
    if (!dark[s] || seen[s]) continue;
    const cells = [s]; seen[s] = 1;
    let x0 = srcW, x1 = 0, y0 = srcH, y1 = 0, sx = 0, sy = 0, R = 0, G = 0, B = 0;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k], x = i % srcW, y = (i / srcW) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      sx += x; sy += y; R += src[i * 3]; G += src[i * 3 + 1]; B += src[i * 3 + 2];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Yy = y + dy;
        if (X < 0 || Yy < 0 || X >= srcW || Yy >= srcH) continue;
        const j = Yy * srcW + X;
        if (dark[j] && !seen[j]) { seen[j] = 1; cells.push(j); }
      }
    }
    const n = cells.length;
    if (x1 - x0 + 1 > DOT_MAX * pps || y1 - y0 + 1 > DOT_MAX * pps || n < DOT_MIN * pps * pps) continue;
    // A dot sits inside the motif (an eye, a spot): the tip of a darker part
    // poking into the background (a beak, a tail) only looks like one.
    const pad = Math.max(2, Math.round(0.15 * pps));
    let ringN = 0, ringBg = 0;
    for (let y = Math.max(0, y0 - pad); y <= Math.min(srcH - 1, y1 + pad); y++) for (let x = Math.max(0, x0 - pad); x <= Math.min(srcW - 1, x1 + pad); x++) {
      const j = y * srcW + x;
      if (dark[j]) continue;
      ringN++;
      if (lbl[j] === ground) ringBg++;
    }
    if (!ringN || ringBg > ringN * DOT_OPEN) continue;
    const cell = cellOf(Math.round(sx / n), Math.round(sy / n));
    if (cell < 0) continue;
    // The dot's own colour: its darkest third, not blended with its fringe.
    const core = cells.slice().sort((a, b) => Y[a] - Y[b]).slice(0, Math.max(1, Math.ceil(n / 3)));
    R = 0; G = 0; B = 0;
    for (const i of core) { R += src[i * 3]; G += src[i * 3 + 1]; B += src[i * 3 + 2]; }
    const m = core.length;
    dots.push({ cell, area: n, rgb: [Math.round(R / m), Math.round(G / m), Math.round(B / m)] });
  }
  dots.sort((a, b) => b.area - a.area);
  const dotAt = new Uint8Array(gridW * gridH);
  const dotThreads: number[] = [];
  let dotStitches = 0, first = true;
  for (const d of dots) {
    const gx = d.cell % gridW, gy = (d.cell / gridW) | 0;
    let crowded = false;
    for (let dy = -1; dy <= 1 && !crowded; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = gx + dx, Yy = gy + dy;
      if (X >= 0 && Yy >= 0 && X < gridW && Yy < gridH && dotAt[Yy * gridW + X]) { crowded = true; break; }
    }
    if (crowded) continue;
    if (grid[d.cell] === ground) continue; // a dot belongs on the motif
    const L = lab(d.rgb[0], d.rgb[1], d.rgb[2]);
    const here = labs[grid[d.cell]];
    if (here && dE(here, L) < SAME) { dotAt[d.cell] = 1; continue; } // already shown
    let to = -1, best = Infinity;
    labs.forEach((c, k) => { if (c && k !== ground) { const e = dE(c, L); if (e < best) { best = e; to = k; } } });
    // Dots alike share one thread: a spot takes the thread an earlier dot
    // brought in when it is near enough, rather than bringing in another.
    if (best > SAME) {
      let shared = -1, sb = Infinity;
      for (const k of dotThreads) { const e = dE(labs[k]!, L); if (e < sb) { sb = e; shared = k; } }
      if (shared >= 0 && sb <= DOT_SHARE) { to = shared; best = sb; }
    }
    if (to < 0 || best > DOT_SHARE) { to = addThread(d.rgb); labs[to] = L; dotThreads.push(to); }
    set(d.cell, to);
    dotAt[d.cell] = 1;
    if (first && eyes) eyes[d.cell] = 1;
    first = false;
    dotStitches++;
  }
  report.dots = dots.length;
  report.dotStitches = dotStitches;

  // ---- Small parts: each picture pixel takes its nearest chart colour; a
  // small solid patch of one colour against the background gets the stitches
  // its area is worth.
  // Near the background: within a few pixels of it, past the soft fringe a
  // part's edge leaves between its colour and the background's.
  const gmask = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (lbl[i] === ground) gmask[i] = 1;
  const nearGround = morph(gmask, srcW, srcH, Math.max(2, Math.round(0.15 * pps)), true);
  const comp = new Int32Array(N).fill(-1);
  let parts = 0, partStitches = 0;
  for (let s = 0; s < N; s++) {
    const c = lbl[s];
    if (c < 0 || c === ground || comp[s] >= 0) continue;
    const cells = [s]; comp[s] = s;
    let edge = 0, touchesGround = false;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k], x = i % srcW, y = (i / srcW) | 0;
      let boundary = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Yy = y + dy;
        if (X < 0 || Yy < 0 || X >= srcW || Yy >= srcH) { boundary = true; continue; }
        const j = Yy * srcW + X;
        if (lbl[j] === c) { if (comp[j] < 0) { comp[j] = s; cells.push(j); } }
        else { boundary = true; if (nearGround[j]) touchesGround = true; }
      }
      if (boundary) edge++;
    }
    const worth = cells.length / (sxs * sys);
    // Solid (not a sliver along another colour's edge), small, against the background.
    if (!touchesGround || worth < PART_MIN || worth > PART_MAX || cells.length / Math.max(1, edge) < Math.max(3, 0.12 * pps)) continue;
    // How much of each stitch the part covers.
    const cover = new Map<number, number>();
    for (const i of cells) { const g = cellOf(i % srcW, (i / srcW) | 0); if (g >= 0) cover.set(g, (cover.get(g) ?? 0) + 1); }
    let have = 0;
    for (const g of cover.keys()) if (grid[g] === c) have++;
    const want = Math.max(1, Math.ceil(worth * PART_BONUS));
    if (have >= want) continue;
    const take = [...cover]
      .filter(([g, n]) => grid[g] === ground && n >= PART_COVER * sxs * sys)
      .sort((a, b) => b[1] - a[1])
      .slice(0, want - have);
    if (!take.length) continue;
    for (const [g] of take) set(g, c);
    parts++;
    partStitches += take.length;
  }
  report.parts = parts;
  report.partStitches = partStitches;
  return report;
}
