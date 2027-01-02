// Redraws a flat motif for a small canvas (Delaney, 29 Dec 2026).
//
// The main route shrinks the picture to the grid and then repairs the damage.
// On a small canvas there is too much damage: a line half a stitch wide lands
// on one stitch here and two there, a pair of eyes falls differently on the
// grid and comes out as two different eyes, a nose is swallowed by its
// outline, and moving the picture by a few pixels changes all of it. So a
// small Graphic motif is drawn for the grid instead, as a canvas designer
// would draw it:
//
//   1. The picture is read as flat colours, lines and the ground around it.
//   2. A motif that is the same on both sides has its middle put on the middle
//      of a stitch, and its two sides are charted alike.
//   3. The colours are filled in as though the lines were not there.
//   4. An outlined motif gets an outline one stitch wide, always closed.
//   5. Every other line (a whisker, a mouth, a stem) is drawn as one stroke,
//      one stitch wide, stepping corner to corner on a slope.
//   6. Small parts that stand out (an eye, a nose, spots) always get their
//      stitches.
//
// Before any of that, the picture's straight lines are fitted to the grid
// together (straight.ts), so that a window's panes come out alike.
//
// Pure functions on pixels and grids: no thread brand, no network.

import { mendWindows } from "./small-windows.ts";
import { across as shifted, straights, type Straights } from "./fit-picture.ts";
import { straightShare } from "./silhouette.ts";
import { laySlopes } from "./slopes.ts";
import { fitStraights } from "./straight.ts";

export type RedrawReport = {
  used: boolean;
  why?: string;
  pxPerStitch: number;
  colours?: number;
  lineWidth?: number;
  outlined?: number;
  mirroredAcross?: boolean;
  mirroredDown?: boolean;
  strokes?: number;
  strokesDropped?: number;
  parts?: number;
  /** Windows drawn again because they had come out uneven. */
  windows?: number;
  slopes?: number;
  /** Straight sides fitted to the grid. */
  sides?: number;
};

export type Redrawn = {
  /** Colour index per stitch; GROUND for the ground around the motif. */
  grid: Int16Array;
  /** Stitches drawn on purpose (lines, outline, small parts). */
  placed: Uint8Array;
  colours: Array<[number, number, number]>;
  ground: [number, number, number];
};

export const GROUND = -1;

const MERGE_DE = 9;          // CIELAB: colours closer than this are one colour
const GROUND_DE = 3;         // ...and this close to the ground are the ground
const MIN_COLOUR_SHARE = 0.0002; // a colour must cover this much of the picture...
const MOTIF_SHARE = 4;     // ...or of this many times the motif, where that is less (a fish on a wide canvas keeps its black)
const MAX_REDRAW_COLOURS = 24;
const FRAME_PLAIN = 0.85;    // share of the picture's edge that must be plain ground
const FLAT_SHARE = 0.3;      // share of the motif that must be flat colour
const SOFT_LINE_DE = 24;     // a line with no flat part must be this near its colour, washed out...
const SOFT_LINE_SHOWS = 0.45; // ...by no more than half...
const ONE_LINE = 10;         // ...and is one colour all along where that is no further off than this
const SOFT_LINE_STEP = 18;   // ...and this much darker or paler than what is on both sides
/** Share of the picture's width that is narrow enough to be a line with no flat part to it. */
const NARROW = 0.014;
/** Colours this far apart are two things, and nearer than this are one. */
const NO_MIX = 18;
const FRINGE_DE = 20;        // the rim between two colours is this near one of them
const LINE_MAX = 2.6;        // a line is narrower than this, in stitches
const BOLD_LINE = 1.7;       // from this width a line is charted two stitches wide
const CORNER = 1.45;         // a corner cut by no more than one stitch, side to side, is square
const INK_SHARE = 0.05;      // share of a colour that is line, for it to be an ink
const LEVEL = 0.45;          // a run that climbs by less than this, in stitches, is level
const LINE_DL = 15;          // a dark line is this much darker than what it lies on
const LINE_DE = 20;          // a pale line stands out this much from what it lies on
const OUTLINE_SHARE = 0.6;   // share of a shape's edge that must be line for it to be outlined
const THIN_OUTLINE = 0.45;   // an outline thinner than this, in stitches, may be left off...
const HEAVY_OUTLINE = 0.35;  // ...when it would take this much of the shape
const FILL_STANDS = 22;      // ...and the fill stands out from the ground by itself
const PART_DE = 18;          // a small part must stand out this much
const DOT_DE = 32;           // a dot under a sixth of a stitch must stand out this much
const MIRROR_SHAPE = 0.045;  // share of its shape a mirrored motif may have on one side only
const MIRROR_ODD_DOWN = 0.12; // ...top to bottom, where few things that look alike are
const SET = 0.7;             // share of a stitch that must be one colour for a straight line to settle it
const BESIDE = 0.08;         // share of a stitch that must be line for an outline to be drawn in it, beyond what it goes round
const HOUSE = 0.75;          // share of its outline that runs in straight sides if a motif with a roof is a house
const ROOF = 0.12;           // a slope this much of the picture's width is one (those of a castle's turrets are less)
const WALLS = 17;            // with fewer straight sides than this (the sails of a boat) it is no house
const OUTLINED = 0.6;        // share of a house's edge that is line if it is drawn in outline
const MIRROR_LONE = 0.15;    // share of its lines that may have no twin
const MIRROR_ODD = 0.42;     // share of the motif that may differ from its mirror image

type Lab = [number, number, number];

function labOf(r: number, g: number, b: number): Lab {
  const f1 = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = f1(r), G = f1(g), B = f1(b);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dist = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// ---------------------------------------------------------------- pixel tools

/** Exact distance to the nearest set pixel, and which pixel that is (-1: none). */
function nearest(set: (i: number) => boolean, W: number, H: number): { d2: Float32Array; idx: Int32Array } {
  const N = W * H, INF = 1e9;
  const gy = new Int32Array(N).fill(-1); // nearest set row in this column
  for (let x = 0; x < W; x++) {
    let last = -1;
    for (let y = 0; y < H; y++) { const i = y * W + x; if (set(i)) last = y; gy[i] = last; }
    last = -1;
    for (let y = H - 1; y >= 0; y--) {
      const i = y * W + x;
      if (set(i)) last = y;
      if (last >= 0 && (gy[i] < 0 || last - y < y - gy[i])) gy[i] = last;
    }
  }
  const d2 = new Float32Array(N).fill(INF), idx = new Int32Array(N).fill(-1);
  const v = new Int32Array(W), z = new Float64Array(W + 1), g = new Float64Array(W);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    let k = -1;
    for (let q = 0; q < W; q++) {
      const yy = gy[row + q];
      if (yy < 0) continue;
      g[q] = (yy - y) * (yy - y);
      let s = -INF;
      while (k >= 0) {
        s = (g[q] + q * q - g[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
        if (s > z[k]) break;
        k--;
      }
      if (k < 0) s = -INF;
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    if (k < 0) continue;
    const top = k;
    k = 0;
    for (let q = 0; q < W; q++) {
      while (k < top && z[k + 1] < q) k++;
      const p = v[k];
      d2[row + q] = (q - p) * (q - p) + g[p];
      idx[row + q] = gy[row + p] * W + p;
    }
  }
  return { d2, idx };
}

export const within = (m: Uint8Array, W: number, H: number, r: number): Uint8Array => {
  const { d2 } = nearest((i) => m[i] === 1, W, H), out = new Uint8Array(m.length), r2 = r * r;
  for (let i = 0; i < m.length; i++) out[i] = d2[i] <= r2 ? 1 : 0;
  return out;
};
/** What is left of a mask once a disc of radius r has been slid round inside it. */
function opened(m: Uint8Array, W: number, H: number, r: number): Uint8Array {
  // The picture's edge does not count as an edge of the shape.
  const { d2 } = nearest((i) => m[i] === 0, W, H), core = new Uint8Array(m.length), r2 = r * r;
  let any = false;
  for (let i = 0; i < m.length; i++) if (m[i] && d2[i] > r2) { core[i] = 1; any = true; }
  if (!any) return core;
  const out = within(core, W, H, r);
  for (let i = 0; i < m.length; i++) out[i] &= m[i];
  return out;
}
function closed(m: Uint8Array, W: number, H: number, r: number): Uint8Array {
  const big = within(m, W, H, r), hole = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) hole[i] = big[i] ? 0 : 1;
  const back = within(hole, W, H, r), out = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) out[i] = m[i] || !back[i] ? 1 : 0;
  return out;
}

type Blob = { px: Int32Array; x0: number; x1: number; y0: number; y1: number };
/** Connected parts of equal value (value < 0 is left out). */
function blobs(v: ArrayLike<number>, W: number, H: number, eight: boolean): Blob[] {
  const N = W * H, seen = new Uint8Array(N), stack = new Int32Array(N), out: Blob[] = [];
  for (let s = 0; s < N; s++) {
    if (seen[s] || v[s] < 0) continue;
    let top = 0, n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    const val = v[s];
    stack[top++] = s; seen[s] = 1;
    const cells: number[] = [];
    while (top) {
      const i = stack[--top], x = i % W, y = (i / W) | 0;
      cells.push(i); n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || (!eight && dx && dy)) continue;
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X;
        if (!seen[j] && v[j] === val) { seen[j] = 1; stack[top++] = j; }
      }
    }
    if (n) out.push({ px: Int32Array.from(cells), x0, x1, y0, y1 });
  }
  return out;
}

/** Longest and shortest extent of a part, from its spread about its middle. */
function extents(b: Blob, W: number): { long: number; short: number; cx: number; cy: number; angle: number } {
  let sx = 0, sy = 0; const n = b.px.length;
  for (const i of b.px) { sx += i % W; sy += (i / W) | 0; }
  const cx = sx / n, cy = sy / n;
  let a = 0, c = 0, d = 0;
  for (const i of b.px) { const x = (i % W) - cx, y = ((i / W) | 0) - cy; a += x * x; c += y * y; d += x * y; }
  a = a / n + 1 / 12; c = c / n + 1 / 12; d /= n;
  const m = (a + c) / 2, q = Math.sqrt(((a - c) / 2) ** 2 + d * d);
  return { long: 4 * Math.sqrt(m + q), short: 4 * Math.sqrt(Math.max(0, m - q)), cx, cy, angle: 0.5 * Math.atan2(2 * d, a - c) };
}

/** A part's size with its holes filled in. */
function filled(b: Blob, W: number): number {
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1, r0 = new Int32Array(h).fill(w), r1 = new Int32Array(h).fill(-1), c0 = new Int32Array(w).fill(h), c1 = new Int32Array(w).fill(-1);
  for (const i of b.px) { const x = (i % W) - b.x0, y = ((i / W) | 0) - b.y0; if (x < r0[y]) r0[y] = x; if (x > r1[y]) r1[y] = x; if (y < c0[x]) c0[x] = y; if (y > c1[x]) c1[x] = y; }
  let a = 0, c = 0;
  for (let y = 0; y < h; y++) if (r1[y] >= 0) a += r1[y] - r0[y] + 1;
  for (let x = 0; x < w; x++) if (c1[x] >= 0) c += c1[x] - c0[x] + 1;
  return Math.min(a, c);
}

/** Thins a mask to its centre lines (Zhang-Suen), visiting only its own pixels. */
function centreLines(mask: Uint8Array, W: number, H: number): Uint8Array {
  const m = mask.slice();
  let live: number[] = [];
  for (let i = 0; i < m.length; i++) if (m[i]) live.push(i);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : m[y * W + x]);
  for (let pass = 0; pass < 400; pass++) {
    let changed = false;
    for (let step = 0; step < 2; step++) {
      const drop: number[] = [];
      for (const i of live) {
        if (!m[i]) continue;
        const x = i % W, y = (i / W) | 0;
        const p0 = at(x, y - 1), p1 = at(x + 1, y - 1), p2 = at(x + 1, y), p3 = at(x + 1, y + 1), p4 = at(x, y + 1), p5 = at(x - 1, y + 1), p6 = at(x - 1, y), p7 = at(x - 1, y - 1);
        const B = p0 + p1 + p2 + p3 + p4 + p5 + p6 + p7;
        if (B < 2 || B > 6) continue;
        const A = (+(!p0 && !!p1)) + (+(!p1 && !!p2)) + (+(!p2 && !!p3)) + (+(!p3 && !!p4)) + (+(!p4 && !!p5)) + (+(!p5 && !!p6)) + (+(!p6 && !!p7)) + (+(!p7 && !!p0));
        if (A !== 1) continue;
        if (step === 0 ? (p0 * p2 * p4 || p2 * p4 * p6) : (p0 * p2 * p6 || p0 * p4 * p6)) continue;
        drop.push(i);
      }
      for (const i of drop) m[i] = 0;
      if (drop.length) changed = true;
    }
    if (!changed) break;
    live = live.filter((i) => m[i]);
  }
  return m;
}

/** How wide the lines of a mask usually are, in pixels. */
function widthAlong(line: Uint8Array, W: number, H: number, sk = centreLines(line, W, H)): number {
  const { d2 } = nearest((i) => !line[i], W, H), w: number[] = [];
  for (let i = 0; i < line.length; i++) if (sk[i]) w.push(2 * Math.sqrt(d2[i]) - 1);
  w.sort((a, b) => a - b);
  return w.length ? w[w.length >> 1] : 0;
}

// ------------------------------------------------------------------- reading

type Picture = {
  /** Colour index per pixel; 0 is the ground's colour. */
  colour: Uint8Array;
  labs: Lab[];
  rgbs: Array<[number, number, number]>;
};

/** The picture as a few flat colours, with soft edges given to the nearest one. */
export function readColours(rgb: Uint8Array, W: number, H: number, maxColours: number, anyPicture = false): Picture | string {
  const N = W * H;
  // Take out single-pixel noise.
  const med = rgb.slice();
  for (let c = 0; c < 3; c++) for (let y = 1; y < H - 1; y++) {
    // The middle one of nine, from three columns of three each put in order.
    let l0 = 0, m0 = 0, h0 = 0, l1 = 0, m1 = 0, h1 = 0;
    for (let x = 0, i = y * W * 3 + c; x < W; x++, i += 3) {
      const p = rgb[i - W * 3], q = rgb[i], r = rgb[i + W * 3], a = p < q ? p : q, b = p < q ? q : p;
      const l2 = a < r ? a : r, h2 = b > r ? b : r, m2 = r < a ? a : r > b ? b : r;
      if (x > 1) {
        const l = l0 > l1 ? (l0 > l2 ? l0 : l2) : l1 > l2 ? l1 : l2, h = h0 < h1 ? (h0 < h2 ? h0 : h2) : h1 < h2 ? h1 : h2;
        const u = m0 < m1 ? m0 : m1, v = m0 < m1 ? m1 : m0, m = m2 < u ? u : m2 > v ? v : m2;
        const e = l < m ? l : m, f = l < m ? m : l;
        med[i - 3] = h < e ? e : h > f ? f : h;
      }
      l0 = l1; m0 = m1; h0 = h1; l1 = l2; m1 = m2; h1 = h2;
    }
  }
  const lab = new Float32Array(N * 3), memo = new Map<number, Lab>();
  for (let i = 0; i < N; i++) {
    const r = med[i * 3], g = med[i * 3 + 1], b = med[i * 3 + 2], key = (r << 16) | (g << 8) | b;
    let l = memo.get(key);
    if (!l) { l = labOf(r, g, b); memo.set(key, l); }
    lab[i * 3] = l[0]; lab[i * 3 + 1] = l[1]; lab[i * 3 + 2] = l[2];
  }
  // The ground: the usual colour round the picture's edge.
  const edge: number[] = [];
  for (let x = 0; x < W; x++) edge.push(x, (H - 1) * W + x);
  for (let y = 1; y < H - 1; y++) edge.push(y * W, y * W + W - 1);
  const mid = (c: number) => { const v = edge.map((i) => rgb[i * 3 + c]).sort((a, b) => a - b); return v[v.length >> 1]; };
  const groundRgb: [number, number, number] = [mid(0), mid(1), mid(2)], ground = labOf(...groundRgb);
  let plain = 0;
  for (const i of edge) if (Math.hypot(lab[i * 3] - ground[0], lab[i * 3 + 1] - ground[1], lab[i * 3 + 2] - ground[2]) < 6) plain++;
  if (!anyPicture && plain < edge.length * FRAME_PLAIN) return "no plain ground";
  // Flat pixels vote for colours; the soft edge between two colours does not.
  const flat = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let range = 0;
    for (let c = 0; c < 3; c++) {
      let lo = Infinity, hi = -Infinity;
      for (let Y = Math.max(0, y - 1); Y <= Math.min(H - 1, y + 1); Y++) for (let X = Math.max(0, x - 1); X <= Math.min(W - 1, x + 1); X++) {
        const v = lab[(Y * W + X) * 3 + c];
        if (v < lo) lo = v; if (v > hi) hi = v;
      }
      range += hi - lo;
    }
    if (range < 10) flat[y * W + x] = 1;
  }
  const bins = new Map<number, [number, number, number, number, number, number, number]>();
  let motifPx = 0, motifFlat = 0;
  for (let i = 0; i < N; i++) {
    const far = Math.hypot(lab[i * 3] - ground[0], lab[i * 3 + 1] - ground[1], lab[i * 3 + 2] - ground[2]);
    if (far >= GROUND_DE) { motifPx++; if (flat[i]) motifFlat++; }
    if (!flat[i]) continue;
    const key = (((med[i * 3] / 10) | 0) << 10) | (((med[i * 3 + 1] / 10) | 0) << 5) | ((med[i * 3 + 2] / 10) | 0);
    let b = bins.get(key);
    if (!b) { b = [0, 0, 0, 0, 0, 0, 0]; bins.set(key, b); }
    b[0]++; for (let c = 0; c < 3; c++) { b[1 + c] += lab[i * 3 + c]; b[4 + c] += med[i * 3 + c]; }
  }
  if (motifPx < N * 0.01) return "blank";
  if (!anyPicture && motifFlat < motifPx * FLAT_SHARE) return "not flat artwork";
  const size = Math.min(N, motifPx * MOTIF_SHARE);
  const groups = [...bins.values()].filter((b) => b[0] >= size * 0.00003).sort((a, b) => b[0] - a[0]).slice(0, 240)
    .map((b) => ({ n: b[0], lab: [b[1] / b[0], b[2] / b[0], b[3] / b[0]] as Lab, rgb: [b[4] / b[0], b[5] / b[0], b[6] / b[0]] as [number, number, number] }))
    .filter((g) => dist(g.lab, ground) >= GROUND_DE);
  const mergeClosest = (gap: number): boolean => {
    let bi = -1, bj = -1, bd = gap;
    for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      const d = dist(groups[i].lab, groups[j].lab);
      if (d < bd) { bd = d; bi = i; bj = j; }
    }
    if (bi < 0) return false;
    const a = groups[bi], b = groups[bj], n = a.n + b.n;
    for (let c = 0; c < 3; c++) { a.lab[c] = (a.lab[c] * a.n + b.lab[c] * b.n) / n; a.rgb[c] = (a.rgb[c] * a.n + b.rgb[c] * b.n) / n; }
    a.n = n; groups.splice(bj, 1);
    return true;
  };
  while (mergeClosest(MERGE_DE)) { /* until every colour stands apart */ }
  for (let i = groups.length - 1; i >= 0; i--) if (groups[i].n < size * MIN_COLOUR_SHARE) groups.splice(i, 1);
  if (!groups.length) return "blank";
  if (!anyPicture && groups.length > MAX_REDRAW_COLOURS * 1.5) return "too many colours to be flat artwork";
  while (groups.length > Math.max(1, maxColours) && mergeClosest(Infinity)) { /* down to the number asked for */ }
  const labs: Lab[] = [ground, ...groups.map((g) => g.lab)];
  const rgbs: Array<[number, number, number]> = [groundRgb, ...groups.map((g) => g.rgb.map(Math.round) as [number, number, number])];
  const colour = new Uint8Array(N), sure = new Uint8Array(N), nearMemo = new Map<number, number>();
  for (let i = 0; i < N; i++) {
    const key = (med[i * 3] << 16) | (med[i * 3 + 1] << 8) | med[i * 3 + 2];
    let best = nearMemo.get(key);
    if (best === undefined) {
      let bd = Infinity, bk = 0;
      for (let k = 0; k < labs.length; k++) {
        const d = Math.hypot(lab[i * 3] - labs[k][0], lab[i * 3 + 1] - labs[k][1], lab[i * 3 + 2] - labs[k][2]);
        if (d < bd) { bd = d; bk = k; }
      }
      best = bk; nearMemo.set(key, best);
    }
    colour[i] = best; sure[i] = flat[i];
  }
  // A line can be so thin or so soft that no part of it is flat, and it would be
  // lost. Its middle is still the darkest (or palest) pixel on the way across,
  // which the edge between two colours never is. What is on each side has washed
  // into it, so its own colour is at least as dark (or as pale) as it looks.
  const reach = Math.max(3, Math.round(W / 128)), soft = new Int16Array(N).fill(-1);
  // How far lightness goes on rising (way 1) or falling (way -1) from a pixel.
  let end = 0; // ...and the pixel it stops at
  const climb = (i: number, step: number, room: number, way: number) => {
    let top = lab[i * 3];
    end = i;
    for (let r = 1; r <= reach && r <= room; r++) { const v = lab[(i + step * r) * 3]; if ((v - top) * way < -0.5) break; if (v !== top) end = i + step * r; top = v; }
    return (top - lab[i * 3]) * way;
  };
  // What is seen is the line's own colour washed towards what is either side of
  // it: how far a pixel is from being colour k, washed so.
  const washed = new Int32Array(N * 2);
  const asLine = (i: number, k: number): number => {
    const p = labs[k], q = (c: number) => lab[i * 3 + c], e = (c: number) => (lab[washed[i * 2] * 3 + c] + lab[washed[i * 2 + 1] * 3 + c]) / 2;
    const to = [p[0] - e(0), p[1] - e(1), p[2] - e(2)], at = [q(0) - e(0), q(1) - e(1), q(2) - e(2)];
    const t = Math.min(1, Math.max(0, (to[0] * at[0] + to[1] * at[1] + to[2] * at[2]) / (to[0] ** 2 + to[1] ** 2 + to[2] ** 2 + 1e-6)));
    return t < SOFT_LINE_SHOWS ? Infinity : Math.hypot(at[0] - t * to[0], at[1] - t * to[1], at[2] - t * to[2]) + 8 * (1 - t);
  };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, L = lab[i * 3];
    if (flat[i]) continue;
    let way = 0, e1 = i, e2 = i;
    for (const v of [-1, 1]) for (const [step, before, after] of [[1, x, W - 1 - x], [W, y, H - 1 - y]]) if (!way && climb(i, -step, before, -v) > SOFT_LINE_STEP) {
      e1 = end;
      if (climb(i, step, after, -v) > SOFT_LINE_STEP) { way = v; e2 = end; }
    }
    if (!way) continue;
    washed[i * 2] = e1; washed[i * 2 + 1] = e2;
    let bd = SOFT_LINE_DE, bk = -1;
    for (let k = 0; k < labs.length; k++) {
      if ((labs[k][0] - L) * way < -4) continue;
      const d = asLine(i, k);
      if (d < bd) { bd = d; bk = k; }
    }
    if (bk < 0) continue;
    // The tip of something that is flat close by has its colour already.
    let had = false;
    for (let dy = -4; dy <= 4 && !had; dy += 2) for (let dx = -4; dx <= 4; dx += 2) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && flat[Y * W + X] && colour[Y * W + X] === bk) { had = true; break; } }
    if (!had) soft[i] = bk;
  }
  // In a painted picture a glazing bar has ink down both sides of it, and is
  // neither darkest nor palest. But what lies between two stretches of the same
  // colour and is unlike it is no edge: it is something of its own.
  if (anyPicture) for (const [n, m, line, on] of [[H, W, W, 1], [W, H, 1, W]]) for (let a = 0; a < n; a++) for (let b = 0, last = -1; b < m; b++) {
    const i = a * line + b * on;
    if (!flat[i]) continue;
    const from = a * line + last * on;
    if (last >= 0 && b - last > 1 && b - last <= W * NARROW && dist(labs[colour[from]], labs[colour[i]]) < NO_MIX) for (let j = from + on; j < i; j += on) {
      const p = labs[colour[from]], q = labs[colour[i]], own: Lab = [lab[j * 3], lab[j * 3 + 1], lab[j * 3 + 2]];
      if (soft[j] >= 0 || Math.min(dist(own, p), dist(own, q)) < NO_MIX) continue;
      washed[j * 2] = from; washed[j * 2 + 1] = i;
      let bd = SOFT_LINE_DE, bk = -1;
      for (let k = 0; k < labs.length; k++) { const d = asLine(j, k); if (d < bd) { bd = d; bk = k; } }
      if (bk >= 0) soft[j] = bk;
    }
    last = b;
  }
  // One line is one colour from end to end, whichever suits the whole of it best.
  for (const b of blobs(Int16Array.from(soft, (v) => (v < 0 ? -1 : 0)), W, H, true)) {
    const sum = labs.map((_, k) => b.px.reduce((t, i) => t + Math.min(SOFT_LINE_DE, asLine(i, k)), 0)), k = sum.indexOf(Math.min(...sum));
    for (const i of b.px) if (asLine(i, k) < asLine(i, soft[i]) + ONE_LINE) soft[i] = k;
  }
  // A line, not the odd pixel where three colours meet.
  for (const b of blobs(soft, W, H, true)) if (b.px.length >= W / 100) for (const i of b.px) { colour[i] = soft[i]; sure[i] = 1; }
  const { idx } = nearest((i) => sure[i] === 1, W, H);
  const out = new Uint8Array(N);
  for (let i = 0; i < N; i++) out[i] = colour[idx[i]];
  // Specks of a few pixels, left at soft corners, belong to what is round them.
  const least = Math.max(3, Math.round(N / 150000)), keep = new Uint8Array(N).fill(1);
  let specks = 0;
  for (const b of blobs(out, W, H, true)) if (b.px.length < least) { specks++; for (const i of b.px) keep[i] = 0; }
  if (specks) { const { idx: to } = nearest((i) => keep[i] === 1, W, H); for (let i = 0; i < N; i++) if (!keep[i] && to[i] >= 0) out[i] = out[to[i]]; }
  unfringe(out, W, H, labs);
  return { colour: out, labs, rgbs };
}

/**
 * The soft rim between two colours can pass for a third (a brown frame beside
 * a white pane has a rim the colour of the doorstep). A strip a few pixels
 * wide between two unlike colours, and near one of them, goes to that one. The
 * ground (0) is never a rim.
 */
function unfringe(map: Uint8Array, W: number, H: number, labs: Lab[]) {
  const wide = Math.max(3, Math.round(W / 220));
  for (const [n, m, step, line] of [[H, W, 1, W], [W, H, W, 1]]) for (let a = 0; a < n; a++) {
    const at = (b: number) => a * line + b * step;
    for (let b = 1; b < m; ) {
      let e = b;
      const k = map[at(b)];
      while (e < m && map[at(e)] === k) e++;
      const l = map[at(b - 1)], r = e < m ? map[at(e)] : l;
      if (e - b <= wide && k !== 0 && l !== k && l !== r) {
        const dl = dist(labs[k], labs[l]), dr = dist(labs[k], labs[r]), d = Math.min(dl, dr);
        if (d < FRINGE_DE && d < dist(labs[l], labs[r])) for (let q = b; q < e; q++) map[at(q)] = dl < dr ? l : r;
      }
      b = e;
    }
  }
}

// ------------------------------------------------------------------- strokes

type Stroke = { pts: Array<[number, number]>; closed: boolean; len: number };

/** Centre lines as long strokes: a line carries on through every crossing. */
function strokesOf(sk: Uint8Array, W: number, H: number, s: number, lw: number): Stroke[] {
  const on = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : sk[y * W + x]);
  const NB = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
  const crossings = (i: number) => {
    const x = i % W, y = (i / W) | 0, r = [on(x, y - 1), on(x + 1, y - 1), on(x + 1, y), on(x + 1, y + 1), on(x, y + 1), on(x - 1, y + 1), on(x - 1, y), on(x - 1, y - 1)];
    let a = 0;
    for (let k = 0; k < 8; k++) if (!r[k] && r[(k + 1) % 8]) a++;
    return a;
  };
  // Two lines crossing can also leave a small square with a way out of each corner.
  const square = (i: number) => { const x = i % W, y = (i / W) | 0; return [[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([dx, dy]) => on(x + dx, y) && on(x, y + dy) && on(x + dx, y + dy)); };
  const isJ = new Int32Array(W * H).fill(-1);
  for (let i = 0; i < sk.length; i++) if (sk[i] && (crossings(i) >= 3 || square(i))) isJ[i] = 1;
  const nodes = blobs(isJ, W, H, true).map((b) => { const e = extents(b, W); return { x: e.cx, y: e.cy, px: b.px }; });
  const nodeAt = new Int32Array(W * H).fill(-1);
  nodes.forEach((n, k) => { for (const i of n.px) nodeAt[i] = k; });
  // Branches between crossings.
  type Branch = { pts: number[]; a: number; b: number; ring: boolean };
  let branches: Branch[] = [];
  const used = new Uint8Array(W * H);
  const open = (i: number) => sk[i] && nodeAt[i] < 0 && !used[i];
  const near = (i: number) => {
    const x = i % W, y = (i / W) | 0, out: number[] = [];
    for (const [dx, dy] of NB) if (on(x + dx, y + dy)) out.push((y + dy) * W + x + dx);
    return out;
  };
  const walk = (start: number, from: number): Branch => {
    const pts = [start]; used[start] = 1;
    let b = -1;
    for (let cur = start; ;) {
      const n = near(cur);
      const next = n.find((j) => open(j));
      const node = n.find((j) => nodeAt[j] >= 0 && !(pts.length < 3 && nodeAt[j] === from));
      if (node !== undefined && (next === undefined || pts.length > 1)) { b = nodeAt[node]; break; }
      if (next === undefined) break;
      used[next] = 1; pts.push(next); cur = next;
    }
    return { pts, a: from, b, ring: false };
  };
  nodes.forEach((n, k) => { for (const i of n.px) for (const j of near(i)) if (open(j)) branches.push(walk(j, k)); });
  for (let i = 0; i < sk.length; i++) if (open(i) && near(i).filter((j) => nodeAt[j] < 0).length <= 1) branches.push(walk(i, -1));
  for (let i = 0; i < sk.length; i++) if (open(i)) { const r = walk(i, -1); r.ring = r.pts.length > 6; branches.push(r); }
  // A short loose end is a bump on the line, not a line.
  const spur = Math.max(0.8 * s, 0.9 * lw);
  branches = branches.filter((b) => !((b.a < 0) !== (b.b < 0) && b.pts.length < spur));
  // Crossings a line's width apart are one crossing.
  const root = nodes.map((_, k) => k);
  const find = (k: number): number => (root[k] === k ? k : (root[k] = find(root[k])));
  branches = branches.filter((b) => {
    if (b.a >= 0 && b.b >= 0 && b.a !== b.b && b.pts.length < Math.max(3, 1.1 * lw)) { root[find(b.a)] = find(b.b); return false; }
    return true;
  });
  const mid = new Map<number, { x: number; y: number; n: number }>();
  nodes.forEach((n, k) => { const r = find(k), m = mid.get(r) ?? { x: 0, y: 0, n: 0 }; m.x += n.x; m.y += n.y; m.n++; mid.set(r, m); });
  const nodeXY = (k: number): [number, number] => { const m = mid.get(find(k))!; return [m.x / m.n, m.y / m.n]; };
  // At each crossing, the two ends that run straight on belong together.
  type End = { b: number; side: 0 | 1; dx: number; dy: number };
  const ends = new Map<number, End[]>();
  const xy = (i: number): [number, number] => [i % W, (i / W) | 0];
  branches.forEach((b, k) => {
    for (const side of [0, 1] as const) {
      const node = side ? b.b : b.a;
      if (node < 0) continue;
      const [nx, ny] = nodeXY(node), far = Math.min(b.pts.length - 1, Math.round(1.2 * s + lw / 2));
      const [px, py] = xy(side ? b.pts[b.pts.length - 1 - far] : b.pts[far]);
      const l = Math.hypot(px - nx, py - ny) || 1, r = find(node);
      if (!ends.has(r)) ends.set(r, []);
      ends.get(r)!.push({ b: k, side, dx: (px - nx) / l, dy: (py - ny) / l });
    }
  });
  const link = new Map<string, { b: number; side: 0 | 1 }>();
  for (const list of ends.values()) {
    const pairs: Array<{ c: number; p: End; q: End }> = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const c = list[i].dx * list[j].dx + list[i].dy * list[j].dy;
      if (c < (list.length === 2 ? -0.1 : -0.7) && list[i].b !== list[j].b) pairs.push({ c, p: list[i], q: list[j] });
    }
    pairs.sort((a, b) => a.c - b.c);
    for (const { p, q } of pairs) {
      const kp = `${p.b}:${p.side}`, kq = `${q.b}:${q.side}`;
      if (link.has(kp) || link.has(kq)) continue;
      link.set(kp, { b: q.b, side: q.side }); link.set(kq, { b: p.b, side: p.side });
    }
  }
  const out: Stroke[] = [], done = new Uint8Array(branches.length);
  const follow = (k: number, enter: 0 | 1): Stroke => {
    const pts: Array<[number, number]> = [];
    let len = 0, cur = k, side = enter, closedUp = false;
    for (;;) {
      const b = branches[cur]; done[cur] = 1;
      const first = side ? b.b : b.a, last = side ? b.a : b.b;
      if (first >= 0 && !pts.length) pts.push(nodeXY(first));
      const p = side ? [...b.pts].reverse() : b.pts;
      for (const i of p) pts.push(xy(i));
      len += p.length;
      if (b.ring) { closedUp = true; break; }
      const n = link.get(`${cur}:${side ? 0 : 1}`);
      if (!n) { if (last >= 0) pts.push(nodeXY(last)); break; }
      if (done[n.b]) { closedUp = n.b === k; break; }
      cur = n.b; side = n.side;
    }
    return { pts, closed: closedUp, len };
  };
  for (let k = 0; k < branches.length; k++) {
    if (done[k]) continue;
    const la = link.has(`${k}:0`), lb = link.has(`${k}:1`);
    if (la && lb) continue;
    out.push(follow(k, la ? 1 : 0));
  }
  for (let k = 0; k < branches.length; k++) if (!done[k]) out.push(follow(k, 0));
  return out;
}

/** A stroke as few straight runs, never further than `tol` from the line. */
function straighten(pts: Array<[number, number]>, tol: number, ring: boolean): Array<[number, number]> {
  const keep = new Uint8Array(pts.length);
  const run = (a: number, b: number) => {
    const stack = [[a, b]];
    while (stack.length) {
      const [i, j] = stack.pop()!;
      keep[i] = keep[j] = 1;
      let bd = tol, bk = -1;
      const [x0, y0] = pts[i], [x1, y1] = pts[j], dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy);
      for (let k = i + 1; k < j; k++) {
        const d = l < 1e-6 ? Math.hypot(pts[k][0] - x0, pts[k][1] - y0) : Math.abs((pts[k][0] - x0) * dy - (pts[k][1] - y0) * dx) / l;
        if (d > bd) { bd = d; bk = k; }
      }
      if (bk >= 0) stack.push([i, bk], [bk, j]);
    }
  };
  if (ring && pts.length > 8) { const q = pts.length >> 1; run(0, q); run(q, pts.length - 1); } else run(0, pts.length - 1);
  const out = pts.filter((_, k) => keep[k]);
  if (ring) out.push(pts[0]);
  return out;
}

/**
 * The middle of a line cuts the corner where it turns; where two straight runs
 * meet square, the corner is put back.
 */
function squareUp(pts: Array<[number, number]>, ring: boolean, s: number): Array<[number, number]> {
  let p = pts;
  if (ring && p.length > 3) {
    // Start a ring half way along its longest run, so that no corner is at the join.
    const q = p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1] ? p.slice(0, -1) : p, n = q.length;
    let k = 0, far = -1;
    for (let i = 0; i < n; i++) { const [a, b] = [q[i], q[(i + 1) % n]], l = Math.hypot(a[0] - b[0], a[1] - b[1]); if (l > far) { far = l; k = i; } }
    const a = q[k], b = q[(k + 1) % n], m: [number, number] = [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)];
    p = [m, ...Array.from({ length: n }, (_, i) => q[(k + 1 + i) % n]), m];
  }
  // 1 level, 2 upright, 0 neither.
  const way = (a: [number, number], b: [number, number]) => { const dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]); return dx >= 1.2 * s && dy < 0.35 * s ? 1 : dy >= 1.2 * s && dx < 0.35 * s ? 2 : 0; };
  const out: Array<[number, number]> = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const before = p[i - 1], a = p[i];
    // The run after this one, past the few pixels of the turn.
    let j = i;
    while (j + 2 < p.length && !(j > i && way(p[j], p[j + 1])) && Math.hypot(p[j + 1][0] - a[0], p[j + 1][1] - a[1]) < CORNER * s) j++;
    const w0 = way(before, a), w1 = j > i && j + 1 < p.length ? way(p[j], p[j + 1]) : 0;
    if (w0 && w1 && w0 !== w1) { out.push(w0 === 1 ? [p[j][0], a[1]] : [a[0], p[j][1]]); i = j; }
    else out.push(a);
  }
  // A run that is level or upright, but for a pixel or two at one end, is so all
  // along, past whatever else meets it on the way (the rail of a window, where
  // its glazing bar comes down).
  const runs: Array<{ from: number; to: number; d: 0 | 1; at: number; long: number }> = [];
  const goes = (i: number, d: 0 | 1) => { const l = Math.abs(out[i][d] - out[i - 1][d]); return l >= 1.2 * s && Math.abs(out[i][1 - d] - out[i - 1][1 - d]) < Math.min(LEVEL * s, 0.12 * l); };
  for (let i = 1; i < out.length; i++) for (const d of [0, 1] as const) {
    if (!goes(i, d)) continue;
    const r = { from: i - 1, to: i - 1, d, at: 0, long: 0 }, start = out[i - 1][1 - d];
    for (; i < out.length && goes(i, d) && Math.abs(out[i][1 - d] - start) < LEVEL * s; i++) { const l = Math.abs(out[i][d] - out[i - 1][d]); r.at += l * (out[i][1 - d] + out[i - 1][1 - d]) / 2; r.long += l; r.to = i; }
    r.at /= r.long; runs.push(r); i--;
    break;
  }
  const first = runs[0], last = runs[runs.length - 1];
  if (ring && runs.length > 1 && first.from === 0 && last.to === out.length - 1 && first.d === last.d && Math.abs(first.at - last.at) < LEVEL * s) first.at = last.at = (first.at * first.long + last.at * last.long) / (first.long + last.long);
  for (const r of runs) for (let i = r.from; i <= r.to; i++) out[i] = r.d ? [r.at, out[i][1]] : [out[i][0], r.at];
  if (ring && out.length > 3) out[0] = [...out[out.length - 1]];
  return out;
}

// ------------------------------------------------------------------ redrawing

/** The picture once its straight lines have been fitted: already in place, so it is not moved again. */
type Fitted = Picture & { line: Uint8Array; darkLine: Uint8Array; sides: number; cellX: number | null; cellY: number | null; house: House | null };
/** What is known of a house once its straight lines are fitted: those, and the picture before they were, with white inside it told from the ground. */
type House = { straight: Straights; before: Uint8Array };

export function redrawMotif(
  rgbIn: Uint8Array, W: number, H: number, gridW: number, gridH: number, maxColours = MAX_REDRAW_COLOURS, fitted?: Fitted,
): { drawn: Redrawn | null; report: RedrawReport } {
  const sx = W / gridW, sy = H / gridH, s = (sx + sy) / 2, N = W * H, G = gridW * gridH;
  const report: RedrawReport = { used: false, pxPerStitch: Math.round(s * 10) / 10 };
  const no = (why: string) => { report.why = why; return { drawn: null, report }; };
  if (fitted) report.sides = fitted.sides;
  const read = fitted ?? readColours(rgbIn, W, H, Math.min(maxColours, MAX_REDRAW_COLOURS));
  if (typeof read === "string") return no(read);
  let colour = read.colour;
  const { labs, rgbs } = read, asRead = fitted ? null : colour.slice();
  const K = labs.length; // index K below: the ground's colour inside the motif (a white rabbit, an eye's white)
  const labAt = (k: number) => labs[k === K ? 0 : k];

  // A soft halo round the motif, barely off the ground's colour, is ground.
  const house = fitted?.house ?? null, halo = new Uint8Array(fitted ? 0 : N);
  if (!house) for (let k = 1; k < K; k++) {
    if (dist(labs[k], labs[0]) >= 14) continue;
    const m = new Uint8Array(N);
    for (let i = 0; i < N; i++) m[i] = colour[i] === k ? 1 : 0;
    const body = opened(m, W, H, 0.3 * s);
    for (let i = 0; i < N; i++) if (m[i] && !body[i]) { colour[i] = 0; if (!fitted) halo[i] = 1; }
  }

  // --- 1. Lines: the thin parts of a colour, darker than what they lie on, or
  // a pale line drawn across one colour.
  let line = new Uint8Array(N);
  // A stubby solid mark (an eye, a seed) is a part, never a line: measured with
  // its holes filled, so a glint does not make an eye a ring.
  const stub = new Uint8Array(N), widthOf = new Float64Array(K);
  {
    const v = new Int16Array(N);
    for (let i = 0; i < N; i++) v[i] = colour[i] || -1;
    for (const b of blobs(v, W, H, true)) {
      if (Math.max(b.x1 - b.x0, b.y1 - b.y0) > 5 * s) continue;
      const e = extents(b, W), small = Math.max(b.x1 - b.x0, b.y1 - b.y0) < 2.8 * s;
      if (e.long < 2.6 * e.short && (small ? filled(b, W) : b.px.length) > 0.72 * 0.785 * e.long * e.short) for (const i of b.px) stub[i] = 1;
    }
  }
  // Each colour's own line width is measured first, so the whole of a drawn
  // outline counts as line, and a shape no wider than two stitches does not.
  const thinOf = (k: number): Blob[] => {
    const m = new Uint8Array(N);
    for (let i = 0; i < N; i++) m[i] = colour[i] === k && !stub[i] ? 1 : 0;
    const thinner = (r: number) => { const thick = opened(m, W, H, r), t = new Uint8Array(N); for (let i = 0; i < N; i++) t[i] = m[i] && !thick[i] ? 1 : 0; return t; };
    let t = thinner((LINE_MAX / 2) * s);
    const sk = centreLines(t, W, H), { d2 } = nearest((i) => !m[i], W, H), w: number[] = [];
    for (let i = 0; i < N; i++) if (sk[i]) w.push(2 * Math.sqrt(d2[i]) - 1);
    if (!w.length) return [];
    w.sort((a, b) => a - b);
    const usual = w[w.length >> 1];
    widthOf[k] = usual;
    const r = Math.max(0.5 * s, 0.62 * usual + 1);
    if (r < (LINE_MAX / 2) * s) t = thinner(r);
    const v = new Int8Array(N);
    for (let i = 0; i < N; i++) v[i] = t[i] ? 1 : -1;
    return blobs(v, W, H, true);
  };
  const beside = (b: Blob, k: number, reach: number): Map<number, number> => {
    const t = new Map<number, number>();
    for (const i of b.px) {
      const x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const c = colour[Y * W + X];
        if (c !== k) t.set(c, (t.get(c) ?? 0) + 1);
      }
    }
    return t;
  };
  const pale: Array<{ b: Blob; k: number }> = [];
  for (let k = 1; k < K; k++) {
    for (const b of thinOf(k)) {
      if (b.px.length < 0.12 * s * s) continue;
      if (Math.max(b.x1 - b.x0, b.y1 - b.y0) < 1.4 * s) continue;
      const near = beside(b, k, 3);
      let n = 0, dl = 0;
      for (const [c, w] of near) { n += w; dl += w * (labs[c][0] - labs[k][0]); }
      if (!n) continue;
      if (dl / n >= LINE_DL) for (const i of b.px) line[i] = 1;
      else pale.push({ b, k });
    }
  }
  // Where lines meet there is a wider spot: it is still line, not a shape.
  {
    const v = new Int16Array(N);
    for (let i = 0; i < N; i++) v[i] = colour[i] && !line[i] && !stub[i] ? colour[i] : -1;
    for (const b of blobs(v, W, H, true)) {
      const k = v[b.px[0]], w = widthOf[k];
      if (b.px.length > Math.max(3.2 * s * s, 9 * w * w) || Math.max(b.x1 - b.x0, b.y1 - b.y0) > Math.max(2.4 * s, 4 * w)) continue;
      let n = 0, joined = 0;
      for (const i of b.px) for (const d of [-1, 1, -W, W]) { const j = i + d; if (j < 0 || j >= N || v[j] === k) continue; n++; if (line[j] && colour[j] === k) joined++; }
      if (joined > 0.3 * n) for (const i of b.px) line[i] = 1;
    }
  }
  const darkLine = line.slice();
  for (const { b, k } of pale) {
    const e = extents(b, W);
    const lengthy = (b.px.length / Math.max(1, e.long)) < 1.1 * s; // thin along its whole length
    if (!lengthy) continue;
    const near = beside(b, k, 3);
    let n = 0, top = 0, topK = -1, ink = 0;
    for (const i of b.px) for (const d of [-3, 3, -3 * W, 3 * W]) if (i + d >= 0 && i + d < N && line[i + d]) ink++;
    for (const [c, w] of near) { n += w; if (w > top) { top = w; topK = c; } }
    if (n && top >= 0.75 * n && ink < 0.25 * n && dist(labs[topK], labs[k]) >= LINE_DE) for (const i of b.px) line[i] = 1;
  }

  // Once fitted, the same things are lines as before: a slope is thicker now
  // than the lines beside it, and a pane may be as narrow as one.
  if (fitted) {
    const v = new Int16Array(N), inkOf = new Float64Array(K);
    let all = 0;
    for (let i = 0; i < N; i++) if (fitted.darkLine[i]) { inkOf[colour[i]]++; all++; }
    for (let i = 0; i < N; i++) v[i] = line[i] && !fitted.darkLine[i] ? colour[i] : -1;
    line = fitted.darkLine;
    for (const b of blobs(v, W, H, true)) {
      let was = 0;
      for (const i of b.px) was += fitted.line[i];
      if (was >= 0.4 * b.px.length || inkOf[v[b.px[0]]] > 0.2 * all) for (const i of b.px) line[i] = 1;
    }
  }

  // --- The ground around the motif: what the picture's edge reaches without
  // slipping through a small gap in an outline.
  const isGround = (i: number) => colour[i] === 0 && !line[i];
  let outside = new Uint8Array(N);
  {
    const part = new Int8Array(N); // 1 outside, 2 inside
    const flood = (reach: number, smallest: number) => {
      const sealed = closed(line, W, H, reach * s), v = new Int8Array(N).fill(-1);
      for (let i = 0; i < N; i++) if (isGround(i) && !sealed[i]) v[i] = 1;
      for (const p of blobs(v, W, H, false)) {
        const out = p.x0 === 0 || p.y0 === 0 || p.x1 === W - 1 || p.y1 === H - 1;
        if (!out && p.px.length < smallest * s * s) continue;
        for (const i of p.px) if (part[i] !== 2) part[i] = out ? 1 : 2;
      }
    };
    // A sizeable shape whose outline is left open by a stitch (a
    // snowman drawn with a loose line) is still a shape.
    flood(0.8, 6);
    flood(0.6, 0);
    // What was sealed over goes with the ground it opens on to, not with
    // whatever is nearest across a line (a strip of wall beside a window).
    const queue = new Int32Array(N);
    let end = 0;
    for (let i = 0; i < N; i++) if (part[i] > 0) queue[end++] = i;
    for (let q = 0; q < end; q++) {
      const i = queue[q], x = i % W;
      if (x > 0 && !part[i - 1] && isGround(i - 1)) { part[i - 1] = part[i]; queue[end++] = i - 1; }
      if (x < W - 1 && !part[i + 1] && isGround(i + 1)) { part[i + 1] = part[i]; queue[end++] = i + 1; }
      if (i >= W && !part[i - W] && isGround(i - W)) { part[i - W] = part[i]; queue[end++] = i - W; }
      if (i < N - W && !part[i + W] && isGround(i + W)) { part[i + W] = part[i]; queue[end++] = i + W; }
    }
    const { idx } = nearest((i) => part[i] > 0, W, H);
    for (let i = 0; i < N; i++) if (isGround(i) && (idx[i] < 0 || part[idx[i]] === 1)) outside[i] = 1;
    // A speck shut inside the motif is not a way through to the ground.
    const v = new Int8Array(N).fill(-1);
    for (let i = 0; i < N; i++) if (outside[i]) v[i] = 1;
    for (const p of blobs(v, W, H, true)) if (p.px.length < 0.3 * s * s) for (const i of p.px) outside[i] = 0;
  }

  // --- 2. Is it the same on both sides? If so its middle goes on the middle of
  // a stitch. `odd` marks the parts that differ (a leaf, a patch over one eye).
  const kind = (i: number) => (outside[i] ? 0 : line[i] ? 100 : colour[i] || K);
  const box = () => {
    let x0 = W, x1 = -1, y0 = H, y1 = -1;
    for (let i = 0; i < N; i++) if (!outside[i]) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return { x0, x1, y0, y1 };
  };
  const bx = box();
  if (bx.x1 < 0) return no("blank");
  const { d2: toLine } = nearest((i) => line[i] === 1, W, H);
  const mirrorLine = (down: boolean, known?: number | null): { at: number; odd: Uint8Array } | null => {
    if (known === null) return null; // looked for already, and not found
    // Try mirror lines near the middle, on a coarse sample first.
    const lo = down ? bx.y0 : bx.x0, hi = down ? bx.y1 : bx.x1, c0 = (lo + hi) / 2, st = Math.max(1, Math.round(s / 8));
    const score = (c: number, st: number) => {
      let same = 0, n = 0;
      for (let y = bx.y0; y <= bx.y1; y += st) for (let x = bx.x0; x <= bx.x1; x += st) {
        const X = down ? x : Math.round(2 * c - x), Y = down ? Math.round(2 * c - y) : y;
        const a = kind(y * W + x), b = X < 0 || Y < 0 || X >= W || Y >= H ? 0 : kind(Y * W + X);
        if (!a && !b) continue;
        n++; if (a === b) same++;
      }
      return n ? same / n : 0;
    };
    let best = -1, at = c0;
    const reach = Math.max(0.8 * s, 0.06 * (hi - lo)), fine = Math.max(0.5, s / 12);
    const look = (from: number, to: number, by: number, st: number) => { best = -1; let b = at; for (let c = from; c <= to; c += by) { const v = score(c, st) - Math.abs(c - c0) * 1e-6; if (v > best) { best = v; b = c; } } at = b; };
    if (known !== undefined) { at = (known + 0.5) * (down ? sy : sx) - 0.5; best = score(at, st); }
    else { look(c0 - reach, c0 + reach, 3 * fine, 3 * st); look(at - 4 * fine, at + 4 * fine, fine, st); }
    const settled = known !== undefined; // decided before the lines were fitted
    if (!settled && best < 0.55) return null;
    // Only a difference with some body to it counts: a line a pixel or two off does not.
    const diff = new Uint8Array(N);
    let motif = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const X = down ? x : Math.round(2 * at - x), Y = down ? Math.round(2 * at - y) : y;
      const a = kind(y * W + x), b = X < 0 || Y < 0 || X >= W || Y >= H ? 0 : kind(Y * W + X);
      if (a) motif++;
      if (a !== b) diff[y * W + x] = 1;
    }
    // The shape itself must match, whatever its colours do.
    const shape = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (diff[i]) { const x = i % W, y = (i / W) | 0, X = down ? x : Math.round(2 * at - x), Y = down ? Math.round(2 * at - y) : y; if (!outside[i] !== !(X < 0 || Y < 0 || X >= W || Y >= H || outside[Y * W + X])) shape[i] = 1; }
    const off = opened(shape, W, H, 0.4 * s);
    let offN = 0;
    for (let i = 0; i < N; i++) if (off[i] && !outside[i]) offN++;
    if (!settled && offN > MIRROR_SHAPE * motif) return null;
    const odd = opened(diff, W, H, 0.4 * s);
    let n = 0;
    for (let i = 0; i < N; i++) if (odd[i] && !outside[i]) n++;
    if (!settled && n > (down ? MIRROR_ODD_DOWN : MIRROR_ODD) * motif) return null;
    // Lines must have their twins too (a face is round, but its mouth has none
    // above its eyes). The few that do not are among the parts that differ.
    let lines = 0, alone = 0;
    const lone = new Uint8Array(N), near = (0.8 * s) ** 2;
    for (let i = 0; i < N; i++) if (line[i]) {
      const x = i % W, y = (i / W) | 0, X = down ? x : Math.round(2 * at - x), Y = down ? Math.round(2 * at - y) : y;
      lines++;
      if (X < 0 || Y < 0 || X >= W || Y >= H || toLine[Y * W + X] > near) { alone++; lone[i] = 1; }
    }
    if (!settled && alone > MIRROR_LONE * lines) return null;
    if (alone) { const wide = within(lone, W, H, 0.5 * s); for (let i = 0; i < N; i++) if (wide[i]) odd[i] = 1; }
    return { at, odd };
  };
  const across = mirrorLine(false, fitted?.cellX), down = mirrorLine(true, fitted?.cellY);
  report.mirroredAcross = !!across; report.mirroredDown = !!down;
  const shiftTo = (at: number, step: number, cellNow: number | null | undefined) => {
    if (cellNow !== null && cellNow !== undefined) return { cell: cellNow, by: 0 }; const cell = Math.floor(at / step); return { cell, by: Math.round((cell + 0.5) * step - at - 0.5) }; };
  const ax = across ? shiftTo(across.at, sx, fitted?.cellX) : null, ay = down ? shiftTo(down.at, sy, fitted?.cellY) : null;
  const move = <T extends Uint8Array>(m: T, dx: number, dy: number, blank: number): T => {
    if (!dx && !dy) return m;
    const out = new Uint8Array(N).fill(blank) as T;
    for (let y = 0; y < H; y++) { const Y = y + dy; if (Y < 0 || Y >= H) continue; for (let x = 0; x < W; x++) { const X = x + dx; if (X >= 0 && X < W) out[Y * W + X] = m[y * W + x]; } }
    return out;
  };

  const cellOf = new Int32Array(N);
  for (let y = 0; y < H; y++) { const cy = Math.min(gridH - 1, Math.floor(y / sy)); for (let x = 0; x < W; x++) cellOf[y * W + x] = cy * gridW + Math.min(gridW - 1, Math.floor(x / sx)); }
  const area = new Float64Array(G);
  for (let i = 0; i < N; i++) area[cellOf[i]]++;

  // --- Lines that stick out of the motif (a whisker, a stem) are drawn as
  // lines only, and do not count towards its shape.
  const subject = new Uint8Array(N);
  for (let i = 0; i < N; i++) subject[i] = outside[i] ? 0 : 1;
  const bodyMask = opened(subject, W, H, 0.7 * s), loose = new Uint8Array(N);
  for (let i = 0; i < N; i++) loose[i] = line[i] && !bodyMask[i] ? 1 : 0;

  // The fill, as though the lines were not there: a line's pixels go to the
  // colour beside it, not to a solid shape of its own colour (an eye's pupil
  // would swell by half its rim).
  // Its own colour is never what a line lies on. Nor is another ink (a colour a
  // fair part of which is line) while there is a shape on the other side of it.
  const inLine = new Float64Array(K + 1), all = new Float64Array(K + 1), fillFrom = new Int32Array(N).fill(-1), fillFar = new Float32Array(N);
  for (let i = 0; i < N; i++) { all[colour[i]]++; if (line[i]) inLine[colour[i]]++; }
  const inks = Uint8Array.from(all, (n, k) => (inLine[k] > INK_SHARE * n ? 1 : 0));
  const shape = nearest((i) => !line[i] && !outside[i] && !inks[colour[i]], W, H);
  for (let k = 0; k <= K; k++) if (inLine[k]) {
    const { idx, d2 } = nearest((i) => !line[i] && !outside[i] && colour[i] !== k, W, H);
    for (let i = 0; i < N; i++) if (line[i] && colour[i] === k) {
      const j = idx[i], q = shape.idx[i], x = i % W, y = (i / W) | 0;
      const over = j >= 0 && q >= 0 && inks[colour[j]] && colour[q] !== k && shape.d2[i] <= (2.2 * s) ** 2 && ((j % W) - x) * ((q % W) - x) + (((j / W) | 0) - y) * (((q / W) | 0) - y) < 0;
      fillFrom[i] = over ? q : j; fillFar[i] = over ? shape.d2[i] : d2[i];
    }
  }
  const { idx: anyFrom, d2: anyFar } = nearest((i) => !line[i] && !outside[i], W, H);
  let fill = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!line[i]) { const j = outside[i] ? anyFrom[i] : i; fill[i] = j < 0 ? K : colour[j] || K; continue; }
    const far = (2.2 * s) ** 2;
    // Where a shape is nothing but line, it is the line's own colour.
    fill[i] = fillFrom[i] >= 0 && fillFar[i] <= far ? colour[fillFrom[i]] || K : anyFrom[i] >= 0 && anyFar[i] <= far ? colour[anyFrom[i]] || K : colour[i];
  }

  // --- Where on the grid the motif sits best: the small shift that leaves the
  // fewest stitches split between two colours. A mirrored motif stays put.
  let dx = ax ? ax.by : 0, dy = ay ? ay.by : 0;
  {
    const st = Math.max(1, Math.round(s / 8));
    const tryX = ax || fitted ? [dx] : [-0.33, 0, 0.33].map((v) => Math.round(v * sx)), tryY = ay || fitted ? [dy] : [-0.33, 0, 0.33].map((v) => Math.round(v * sy));
    let best = -1;
    for (const ty of tryY) for (const tx of tryX) {
      if (bx.x0 + tx < 0 || bx.x1 + tx >= W || bx.y0 + ty < 0 || bx.y1 + ty >= H) continue;
      const t = new Uint16Array(G * (K + 1));
      for (let y = bx.y0; y <= bx.y1; y += st) for (let x = bx.x0; x <= bx.x1; x += st) {
        const i = y * W + x, X = x + tx, Y = y + ty;
        t[cellOf[Y * W + X] * (K + 1) + (outside[i] || loose[i] ? 0 : fill[i])]++;
      }
      let v = 0;
      for (let c = 0; c < G; c++) { let m = 0; for (let k = 1; k <= K; k++) m = Math.max(m, t[c * (K + 1) + k]); v += m * m; }
      v *= tx || ty ? 1 : 1.002;
      if (v > best) { best = v; dx = tx; dy = ty; }
    }
  }
  // A house is fitted as the shaded engine fits one (fit-picture.ts), so that
  // its sills, its chimney and the slopes of its roof come out even too.
  function houseOf(): House | null {
    // The halo is only that where it is on the ground: the pale frame of a window is a frame.
    const whole = colour.slice(), v = new Int8Array(N), { d2: fromGround } = nearest((i) => outside[i] === 1 && asRead![i] === 0, W, H);
    for (let i = 0; i < N; i++) v[i] = halo[i] ? 1 : -1;
    for (const b of blobs(v, W, H, true)) { let on = 0; for (const i of b.px) if (fromGround[i] <= (0.35 * s) ** 2) on++; if (on < 0.5 * b.px.length) for (const i of b.px) whole[i] = asRead![i]; }
    let edge = 0, drawn = 0;
    for (let i = W; i < N - W; i++) if (!outside[i] && (outside[i - 1] || outside[i + 1] || outside[i - W] || outside[i + W])) { edge++; drawn += line[i]; }
    const st = straights(new Uint8Array(N * 3), move(whole, dx, dy, 0).slice(), W, H, gridW, gridH, labs, rgbs, () => labs.map(() => 0), move(line, dx, dy, 0), ax ? ax.cell : null, drawn > OUTLINED * edge);
    if (!st || st.sides < WALLS || !st.slopes.some(({ sides: [v] }) => Math.abs(v.b) * (v.y1 - v.y0) >= ROOF * W)) return null;
    // White inside the motif is not ground; what a chimney drawn square left bare is.
    const bare = shifted(move(outside, dx, dy, 1), W, H, st.shift), was = shifted(move(whole, dx, dy, 0), W, H, st.shift), before = st.map.map((k, i) => (k ? k : bare[i] ? 0 : K)), next: number[] = [];
    for (let i = 0; i < N; i++) if (!before[i]) next.push(i);
    for (let i = next.pop(); i !== undefined; i = next.pop()) for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < N && before[j] === K && was[j]) { before[j] = 0; next.push(j); }
    return { straight: st, before };
  }
  // Last of all, every window is looked at, and any that is uneven is drawn again.
  const mended = (r: { drawn: Redrawn | null; report: RedrawReport }, fit: Straights | null = null) => {
    if (asRead && r.drawn) { const n = mendWindows(r.drawn.grid, gridW, gridH, asRead, W, H, labs, K, [dx + (fit ? fit.shift : 0), dy], fit ? fit.cell : ax ? ax.cell : null, fit ? fit.windows : []); if (n) r.report.windows = n; }
    return r;
  };
  if (!fitted) {
    const there = move(colour, dx, dy, 0), lines = move(line, dx, dy, 0), cellX = ax ? ax.cell : null, cellY = ay ? ay.cell : null;
    const again = (f: Omit<Fitted, "labs" | "rgbs" | "cellX" | "cellY">) => redrawMotif(rgbIn, W, H, gridW, gridH, maxColours, { ...f, labs, rgbs, cellX, cellY });
    const built = straightShare(outside, W, H) >= HOUSE ? houseOf() : null;
    if (built) {
      const st = built.straight, by = (m: Uint8Array) => st.fit(shifted(move(m, dx, dy, 0), W, H, st.shift).map((v, i) => (st.redone![i] ? 0 : v)));
      return mended(again({ colour: st.now.slice(), line: by(line), darkLine: by(darkLine), sides: st.sides, house: built }), st);
    }
    const fit = fitStraights(there, lines, W, H, sx, sy, labs.map((l) => l[0]), cellX, cellY);
    if (fit) return mended(again({ colour: fit.map, line: fit.fit(lines), darkLine: fit.fit(move(darkLine, dx, dy, 0)), sides: fit.sides, house: null }));
  }
  colour = move(colour, dx, dy, 0); line = move(line, dx, dy, 0); outside = move(outside, dx, dy, 1); fill = move(fill, dx, dy, 0);
  const looseM = move(loose, dx, dy, 0);
  const oddX = across ? move(across.odd, dx, dy, 0) : null, oddY = down ? move(down.odd, dx, dy, 0) : null;
  const cover = (test: (i: number) => boolean) => { const t = new Float64Array(G); for (let i = 0; i < N; i++) if (test(i)) t[cellOf[i]]++; for (let c = 0; c < G; c++) t[c] /= area[c] || 1; return t; };

  // --- 3. The colours, by what covers most of each stitch.
  const share = new Float64Array(G * (K + 1));
  for (let i = 0; i < N; i++) if (!outside[i] && !looseM[i]) share[cellOf[i] * (K + 1) + fill[i]]++;
  for (let c = 0; c < G; c++) for (let k = 0; k <= K; k++) share[c * (K + 1) + k] /= area[c] || 1;
  const seenHere = share.slice();
  // Both halves of a mirrored motif are read together.
  const mirrorCell = (c: number, isDown: boolean): number => {
    const x = c % gridW, y = (c / gridW) | 0;
    if (!isDown) { const X = 2 * ax!.cell - x; return X < 0 || X >= gridW ? -1 : y * gridW + X; }
    const Y = 2 * ay!.cell - y; return Y < 0 || Y >= gridH ? -1 : Y * gridW + x;
  };
  const oddCell = (o: Uint8Array | null, isDown: boolean): Uint8Array | null => {
    if (!o) return null;
    const v = cover((i) => o[i] === 1), out = new Uint8Array(G);
    for (let c = 0; c < G; c++) if (v[c] > 0.2) { out[c] = 1; const m = mirrorCell(c, isDown); if (m >= 0) out[m] = 1; }
    return out;
  };
  const oddXc = oddCell(oddX, false), oddYc = oddCell(oddY, true);
  const together = (isDown: boolean, odd: Uint8Array) => {
    for (let c = 0; c < G; c++) {
      const m = mirrorCell(c, isDown);
      if (m <= c || odd[c]) continue;
      for (let k = 0; k <= K; k++) { const a = c * (K + 1) + k, b = m * (K + 1) + k, v = (share[a] + share[b]) / 2; share[a] = share[b] = v; }
    }
  };
  if (oddXc) together(false, oddXc);
  if (oddYc) together(true, oddYc);

  const grid = new Int16Array(G).fill(GROUND), inside = new Uint8Array(G);
  for (let c = 0; c < G; c++) {
    let t = 0, bk = -1, bv = 0;
    for (let k = 1; k <= K; k++) { const v = share[c * (K + 1) + k]; t += v; if (v > bv) { bv = v; bk = k; } }
    if (t >= 0.5) { inside[c] = 1; grid[c] = bk; }
  }
  const NB8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= gridW || y >= gridH ? -1 : y * gridW + x);
  // A near tie goes with its neighbours, so an edge steps evenly.
  for (let pass = 0; pass < 3; pass++) {
    const was = grid.slice();
    for (let c = 0; c < G; c++) {
      if (!inside[c]) continue;
      const x = c % gridW, y = (c / gridW) | 0, votes = new Float64Array(K + 1);
      for (const [ddx, ddy] of NB8) { const n = at(x + ddx, y + ddy); if (n >= 0 && was[n] > 0) votes[was[n]] += ddx && ddy ? 0.7 : 1; }
      let t = 0; for (let k = 1; k <= K; k++) t += share[c * (K + 1) + k];
      let bv = -1, bk = was[c];
      for (let k = 1; k <= K; k++) { const v = share[c * (K + 1) + k]; if (v < 0.2) continue; const sc = v / t + 0.035 * votes[k]; if (sc > bv) { bv = sc; bk = k; } }
      grid[c] = bk;
    }
  }

  // A bump of one to three stitches on a long even edge is the curve just
  // catching the next row; a designer leaves it off.
  for (const [ox, oy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const ax2 = oy ? 1 : 0, ay2 = oy ? 0 : 1, runs: number[][] = [];
    for (let c = 0; c < G; c++) {
      const x = c % gridW, y = (c / gridW) | 0;
      const bare = (X: number, Y: number) => { const n = at(X, Y), o = at(X + ox, Y + oy); return n >= 0 && inside[n] === 1 && (o < 0 || !inside[o]); };
      if (!bare(x, y) || bare(x - ax2, y - ay2)) continue;
      const run = [c]; let X = x + ax2, Y = y + ay2;
      while (bare(X, Y)) { run.push(Y * gridW + X); X += ax2; Y += ay2; }
      const before = at(x - ax2, y - ay2), after = at(X, Y);
      if (run.length > 3 || (before >= 0 && inside[before]) || (after >= 0 && inside[after])) continue;
      // The row behind it, either side.
      let l = 0, r = 0;
      for (let k = 1; k < 12; k++) { const n = at(x - ax2 * k - ox, y - ay2 * k - oy), o = at(x - ax2 * k, y - ay2 * k); if (n < 0 || !inside[n] || (o >= 0 && inside[o])) break; l++; }
      for (let k = 0; k < 12; k++) { const n = at(X + ax2 * k - ox, Y + ay2 * k - oy), o = at(X + ax2 * k, Y + ay2 * k); if (n < 0 || !inside[n] || (o >= 0 && inside[o])) break; r++; }
      if (Math.min(l, r) >= (run.length > 2 ? 3 : 2)) runs.push(run);
    }
    for (const run of runs) for (const c of run) { inside[c] = 0; grid[c] = GROUND; }
  }

  // What is built of straight lines is on the stitches already, its lines with
  // it: each stitch there is what the most of it is, and is not drawn again.
  const LOOSE = -2, set = new Int16Array(G).fill(LOOSE), ruled = new Uint8Array(G), lineIn = cover((i) => line[i] === 1);
  if (house) {
    const n = new Uint32Array(K + 1), ends: Array<[number, number]> = [];
    for (let c = 0; c < G; c++) {
      const cx = c % gridW, cy = (c / gridW) | 0;
      if (!house.straight.near[Math.floor((cy + 0.5) * sy) * W + Math.floor((cx + 0.5) * sx)]) continue;
      n.fill(0);
      for (let y = Math.ceil(cy * sy); y < (cy + 1) * sy; y++) for (let x = Math.ceil(cx * sx); x < (cx + 1) * sx; x++) { const i = y * W + x; n[outside[i] ? 0 : colour[i] || K]++; }
      const k = n.indexOf(Math.max(...n));
      // A line too thin to have the stitch is one the straight lines had no room for; it is drawn below.
      if (n[k] < SET * area[c] || (lineIn[c] > 0.12 && lineIn[c] < 0.5)) { if (lineIn[c] >= 0.5 && n[k] >= 0.5 * area[c]) ends.push([c, k]); continue; }
      if (lineIn[c] >= SET) ruled[c] = 1;
      set[c] = k === 0 ? GROUND : k; inside[c] = k === 0 ? 0 : 1; grid[c] = set[c];
    }
    // The end of a line, which it does not quite fill, is the line too.
    for (const [c, k] of ends) if ([1, -1, gridW, -gridW].some((d) => ruled[c + d] && set[c + d] === k && ruled[c + 2 * d] && set[c + 2 * d] === k)) { set[c] = k; inside[c] = 1; grid[c] = k; }
  }

  const drawnOver = new Int16Array(G).fill(-1), placed = new Uint8Array(G), rim = new Uint8Array(G);
  const sk = centreLines(line, W, H), lineWidth = widthAlong(line, W, H, sk);
  report.lineWidth = Math.round((lineWidth / s) * 100) / 100;
  const bold = lineWidth >= BOLD_LINE * s;

  // --- 4. The outline, shape by shape: the rim of the charted shape, one
  // stitch wide and closed all the way round.
  const { d2: fromOutside } = nearest((i) => outside[i] === 1, W, H);
  const nearLine = nearest((i) => line[i] === 1 && !looseM[i], W, H);
  const outlinedPx = new Uint8Array(N);
  let outlinedShapes = 0;
  const beyond = new Map<number, number>();
  {
    const v = new Int8Array(N).fill(-1);
    for (let i = 0; i < N; i++) if (!outside[i] && !looseM[i]) v[i] = 1;
    for (const b of blobs(v, W, H, true)) {
      if (b.px.length < 2 * s * s) continue;
      let edgeN = 0, edgeLine = 0, stands = 0;
      const reach = (0.18 * s + 2) ** 2;
      for (const i of b.px) {
        if (fromOutside[i] > 2) continue;
        edgeN++;
        if (nearLine.d2[i] <= reach) edgeLine++;
        if (dist(labAt(fill[i]), labs[0]) >= FILL_STANDS) stands++;
      }
      if (!edgeN || edgeLine < OUTLINE_SHARE * edgeN) continue;
      const cells = new Map<number, number>();
      for (const i of b.px) cells.set(cellOf[i], (cells.get(cellOf[i]) ?? 0) + 1);
      const mine: number[] = [];
      for (const [c] of cells) if (inside[c]) mine.push(c);
      const ring = mine.filter((c) => {
        const x = c % gridW, y = (c / gridW) | 0;
        return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ddx, ddy]) => { const n = at(x + ddx, y + ddy); return n < 0 || !inside[n]; });
      });
      if (!ring.length) continue;
      if (bold) {
        const first = new Set(ring), own = new Set(mine);
        for (const c of [...first]) { const x = c % gridW, y = (c / gridW) | 0; for (const [ddx, ddy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = at(x + ddx, y + ddy); if (n >= 0 && own.has(n) && !first.has(n)) { first.add(n); ring.push(n); } } }
      }
      // Where the picture leaves its outline open for more than a few
      // stitches (the surface of the wine in a glass) it stays open; a
      // shorter break is closed.
      const bare = new Int8Array(G).fill(-1);
      for (const c of ring) {
        const px = Math.round(((c / gridW | 0) + 0.5) * sy) * W + Math.round((c % gridW + 0.5) * sx);
        if (nearLine.d2[Math.min(N - 1, px)] > ((bold ? 1.6 : 1.05) * s) ** 2) bare[c] = 1;
      }
      const openRim = new Set<number>();
      for (const g of blobs(bare, gridW, gridH, true)) if (g.px.length > 3) for (const c of g.px) openRim.add(c);
      if (lineWidth < THIN_OUTLINE * s && ring.length > HEAVY_OUTLINE * mine.length && stands >= 0.8 * edgeN) continue;
      // A thin part inside it (the front of a chimney's cap) is no ink of its outline.
      const rimInk = new Float64Array(K + 1);
      let rimAll = 0, usual = -1;
      for (const i of b.px) if (line[i] && fromOutside[i] < (0.2 * s) ** 2) { rimInk[colour[i]]++; rimAll++; }
      const most = rimInk.indexOf(Math.max(...rimInk));
      for (const i of b.px) if (line[i] && colour[i] === most) { usual = i; break; }
      if (usual < 0) rimAll = 0;
      outlinedShapes++;
      for (const i of b.px) outlinedPx[i] = 1;
      for (const c of ring) {
        if (openRim.has(c)) continue;
        const px = Math.round(((c / gridW | 0) + 0.5) * sy) * W + Math.round((c % gridW + 0.5) * sx);
        const near = nearLine.idx[Math.min(N - 1, px)], from = !house || rimInk[colour[near]] >= 0.1 * rimAll ? near : usual;
        // Round something that has its stitches already (a doorstep one stitch
        // high) it goes where it is, on the outside.
        if (set[c] !== LOOSE && set[c] !== GROUND && !ruled[c]) {
          const x = c % gridW, y = (c / gridW) | 0, out = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([ddx, ddy]) => at(x + ddx, y + ddy)).filter((n) => n >= 0 && !inside[n] && lineIn[n] >= BESIDE);
          for (const n of out) beyond.set(n, colour[from]);
          if (out.length) continue;
        }
        drawnOver[c] = colour[from]; rim[c] = 1; placed[c] = 1;
      }
    }
  }
  report.outlined = outlinedShapes;
  for (const [c, ink] of beyond) { drawnOver[c] = ink; rim[c] = 1; placed[c] = 1; inside[c] = 1; set[c] = LOOSE; }

  const looseCell = cover((i) => looseM[i] === 1);
  // --- 5. Every other line, longest first, one stitch wide. A line that would
  // run side by side with one already drawn is left out (the strings of a
  // racket, too close to tell apart at this size).
  {
    const looseNear = within(looseM, W, H, 0.7 * s), band = (lineWidth / 2 + 0.55 * s) ** 2;
    for (let i = 0; i < N; i++) if (sk[i] && outlinedPx[i] && !looseNear[i] && fromOutside[i] < band) sk[i] = 0;
    const strokes = strokesOf(sk, W, H, s, lineWidth).filter((t) => t.len >= Math.max(0.8 * s, 0.9 * lineWidth)).sort((a, b) => b.len - a.len);
    let drawn = 0, dropped = 0;
    const inkCells = new Map<number, Float64Array>(), inkIn = (k: number) => { let v = inkCells.get(k); if (!v) inkCells.set(k, (v = cover((i) => line[i] === 1 && colour[i] === k))); return v; };
    for (const t of strokes) {
      const own = new Map<number, number>(), lies = new Float64Array(K + 1);
      let split = 0, sides = 0;
      for (let k = 0; k < t.pts.length; k += 3) {
        const x = Math.round(t.pts[k][0]), y = Math.round(t.pts[k][1]), i = y * W + x;
        if (line[i]) own.set(colour[i], (own.get(colour[i]) ?? 0) + 1);
        const p = t.pts[Math.max(0, k - 4)], q = t.pts[Math.min(t.pts.length - 1, k + 4)], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (l < 1) continue;
        const off = lineWidth / 2 + 0.25 * s, nx = (-(q[1] - p[1]) / l) * off, ny = ((q[0] - p[0]) / l) * off;
        const side = (sgn: number) => { const X = Math.round(x + sgn * nx), Y = Math.round(y + sgn * ny); if (X < 0 || Y < 0 || X >= W || Y >= H) return 0; const j = Y * W + X; return outside[j] ? 0 : line[j] ? -1 : colour[j] || K; };
        const a = side(1), b = side(-1);
        if (a < 0 || b < 0) continue;
        sides++; lies[a]++; lies[b]++;
        if (a !== b && dist(labAt(a), labAt(b)) >= 20) split++;
      }
      if (!own.size) continue;
      const ink = [...own].sort((a, b) => b[1] - a[1])[0][0];
      // A thin line between two colours that already differ adds nothing.
      if (lineWidth < THIN_OUTLINE * s && sides && split >= 0.6 * sides) { dropped++; continue; }
      // A line that comes back to where it began is a ring, whatever spur its corner left.
      const [head, tail] = [t.pts[0], t.pts[t.pts.length - 1]];
      if (!t.closed && t.len > 6 * s && Math.hypot(head[0] - tail[0], head[1] - tail[1]) < 1.2 * s) { t.closed = true; t.pts.push([...head]); }
      const pts = squareUp(straighten(t.pts, 0.38 * s, t.closed), t.closed, s).map(([x, y]) => [Math.min(gridW - 1, Math.max(0, Math.floor((x + 0.5) / sx - (bold ? 0.5 : 0)))), Math.min(gridH - 1, Math.max(0, Math.floor((y + 0.5) / sy - (bold ? 0.5 : 0))))]);
      const path: number[] = [];
      const step = (c: number) => { if (path[path.length - 1] !== c) path.push(c); };
      step(pts[0][1] * gridW + pts[0][0]);
      for (let k = 1; k < pts.length; k++) {
        let [x, y] = pts[k - 1]; const [X, Y] = pts[k];
        const ddx = Math.abs(X - x), ddy = -Math.abs(Y - y), stx = x < X ? 1 : -1, sty = y < Y ? 1 : -1;
        for (let e = ddx + ddy; x !== X || y !== Y;) { const e2 = 2 * e; if (e2 >= ddy) { e += ddy; x += stx; } if (e2 <= ddx) { e += ddx; y += sty; } step(y * gridW + x); }
      }
      // A line that meets the outline in the picture (a stem, a whisker) meets
      // it in the chart: the nearest outline stitch within two, if the picture
      // has line all the way there.
      for (const end of [0, 1]) {
        const tip = end ? path[path.length - 1] : path[0], x = tip % gridW, y = (tip / gridW) | 0;
        if (t.closed || drawnOver[tip] >= 0 || NB8.some(([fx, fy]) => { const n = at(x + fx, y + fy); return n >= 0 && (drawnOver[n] >= 0 || ruled[n]); })) continue;
        const [px, py] = t.pts[end ? t.pts.length - 1 : 0];
        let best: Array<[number, number]> | null = null, bd = Infinity;
        for (let fy = -3; fy <= 3; fy++) for (let fx = -3; fx <= 3; fx++) {
          const n = at(x + fx, y + fy), far = Math.max(Math.abs(fx), Math.abs(fy));
          if (n < 0 || far < 2 || ((!rim[n] || drawnOver[n] < 0) && !ruled[n])) continue;
          const qx = (x + fx + 0.5) * sx, qy = (y + fy + 0.5) * sy, l = Math.hypot(qx - px, qy - py);
          if (l >= bd || l > 4.3 * s) continue; // three stitches, on the slope
          let inLine = 0; const steps = Math.max(2, Math.ceil(l));
          for (let k = 0; k <= steps; k++) { const X = Math.round(px + ((qx - px) * k) / steps), Y = Math.round(py + ((qy - py) * k) / steps); if (X >= 0 && Y >= 0 && X < W && Y < H && line[Y * W + X]) inLine++; }
          if (inLine < 0.75 * (steps + 1)) continue;
          bd = l; best = Array.from({ length: far - 1 }, (_, k) => [Math.round(x + (fx * (k + 1)) / far), Math.round(y + (fy * (k + 1)) / far)] as [number, number]);
        }
        for (const [cx, cy] of best ?? []) { const c = at(cx, cy); if (c < 0) continue; if (end) path.push(c); else path.unshift(c); }
      }
      const whole = path.slice();
      // No corner stitch where the line can step across, but a square corner
      // between two straight runs keeps its own.
      const round = t.closed && path.length > 4 && path[0] === path[path.length - 1];
      const straightRun = (k: number, by: number) => {
        const n = path.length - 1, go = (j: number) => path[round ? (j + n) % n : j], p = path[k], q = go(k + by), r = go(k + 2 * by);
        return r !== undefined && q - p === r - q;
      };
      for (let k = path.length - 2; k > 0; k--) {
        const a = path[k - 1], b = path[k + 1];
        if (straightRun(k, -1) && straightRun(k, 1)) continue;
        if (Math.abs((a % gridW) - (b % gridW)) === 1 && Math.abs(((a / gridW) | 0) - ((b / gridW) | 0)) === 1) path.splice(k, 1);
      }
      const mineSet = new Set(path);
      let crowd = 0, clots = 0, fresh = 0;
      const inked = (c: number) => c >= 0 && (mineSet.has(c) || (drawnOver[c] === ink && !rim[c]));
      for (const c of path) {
        const x = c % gridW, y = (c / gridW) | 0;
        if ([[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([fx, fy]) => inked(at(x + fx, y)) && inked(at(x, y + fy)) && inked(at(x + fx, y + fy)))) clots++;
      }
      for (let k = 0; k < path.length; k++) {
        const a = path[Math.max(0, k - 1)], b = path[Math.min(path.length - 1, k + 1)], x = path[k] % gridW, y = (path[k] / gridW) | 0;
        const ux = Math.sign((b % gridW) - (a % gridW)), uy = Math.sign(((b / gridW) | 0) - ((a / gridW) | 0));
        const flank = ux && uy ? [[ux, 0], [0, uy], [-ux, 0], [0, -uy]] : [[uy, ux], [-uy, -ux]];
        // Stitches it shares with a line already drawn are neither here nor there.
        if (drawnOver[path[k]] >= 0) continue;
        fresh++;
        if (flank.some(([fx, fy]) => { const n = at(x + fx, y + fy); return n >= 0 && !mineSet.has(n) && drawnOver[n] === ink; })) crowd++;
      }
      if (path.length > 1 && (!fresh || crowd > 0.5 * fresh || (!bold && path.length > 4 && clots > 0.4 * path.length))) {
        dropped++;
        // An outline there is no room for leaves its stitches to what it went round, the smaller of the two.
        // One with nothing but lines beside it is its own colour, where the picture has that.
        if (!sides) { const own = inkIn(ink); for (const c of whole) if (drawnOver[c] < 0 && grid[c] !== GROUND && own[c] >= 0.15) grid[c] = ink; continue; }
        const [p, q] = [...lies.keys()].filter((k) => k && lies[k] >= 0.3 * sides).sort((a, b) => all[a % K] - all[b % K]);
        if (q !== undefined && dist(labAt(p), labAt(q)) >= PART_DE) for (const c of whole) if (drawnOver[c] < 0 && grid[c] === q) grid[c] = p;
        continue;
      }
      // One that is not on the stitches with the straight lines is drawn over what is.
      const laid = path.filter((c) => ruled[c] || (set[c] !== LOOSE && [1, -1, gridW, -gridW].some((d) => ruled[c + d]))).length;
      if (laid < 0.5 * path.length) for (const c of path) if (!ruled[c]) set[c] = LOOSE;
      // Nor does its end run on beside a straight line, where there is no line in the picture.
      const spare = (c: number, k: number) => Math.min(k, path.length - 1 - k) < 2 && lineIn[c] < (laid < 0.5 * path.length ? 0.02 : 0.25) && [1, -1, gridW, -gridW].some((d) => ruled[c + d]);
      for (const [k, c] of path.entries()) if (!spare(c, k)) for (const n of bold ? [c, at(c % gridW + 1, (c / gridW) | 0), at(c % gridW, ((c / gridW) | 0) + 1), at(c % gridW + 1, ((c / gridW) | 0) + 1)] : [c]) if (n >= 0 && (inside[n] || looseCell[n] > 0.04)) { drawnOver[n] = ink; placed[n] = 1; }
      drawn++;
    }
    report.strokes = drawn; report.strokesDropped = dropped;
  }

  // --- 6. Small parts that stand out keep their stitches.
  let parts = 0;
  const dots = new Set<number>();
  {
    const v = new Int16Array(N);
    for (let i = 0; i < N; i++) v[i] = outside[i] || line[i] ? -1 : colour[i] || K;
    type Part = { b: Blob; k: number; a: number; cv: Map<number, number>; cx: number; cy: number; dot: boolean; atEdge: boolean; clear: boolean; on: number; long: number; short: number; angle: number; evenX: boolean; evenY: boolean; turns: boolean };
    const small: Part[] = [];
    const cellPx = sx * sy;
    for (const b of blobs(v, W, H, true)) {
      const a = b.px.length / cellPx;
      if (a < 0.04 || a > 14) continue;
      const e = extents(b, W), k = v[b.px[0]];
      if (e.long > 6 * Math.max(1, e.short)) continue;
      // What it lies on: the colours a little way off it, lines included.
      const own = new Set<number>(b.px), t = new Map<number, number>(); let n = 0, edgeOut = 0, touching = 0;
      for (const i of b.px) for (const d of [-3, 3, -3 * W, 3 * W]) { const j = i + d; if (j < 0 || j >= N || own.has(j)) continue; const c = outside[j] ? 0 : colour[j] || K; t.set(c, (t.get(c) ?? 0) + 1); n++; if (outside[j]) edgeOut++; if (line[j]) touching++; }
      if (!n) continue;
      // The gaps between lines (a racket's strings) are not parts.
      if (k === K && touching > 0.5 * n) continue;
      let de = 0; for (const [c, w] of t) de += (w / n) * dist(labAt(c), labAt(k));
      if (de < (a < 0.16 ? DOT_DE : PART_DE)) continue;
      if (a < 0.16 && (e.long > 2.2 * e.short || edgeOut > 0.1 * n)) continue;
      const cv = new Map<number, number>();
      for (const i of b.px) cv.set(cellOf[i], (cv.get(cellOf[i]) ?? 0) + 1 / area[cellOf[i]]);
      // On the stitches already, with the straight lines.
      if (a >= 0.7) { let on = 0; for (const [c, w] of cv) if (set[c] !== LOOSE) on += w; if (on > 0.6 * a) continue; }
      const even = (upDown: boolean, across: boolean) => { let same = 0; for (const i of b.px) { const x = i % W, y = (i / W) | 0; if (own.has((upDown ? b.y0 + b.y1 - y : y) * W + (across ? b.x0 + b.x1 - x : x))) same++; } return same > 0.8 * b.px.length; };
      const on = [...t].sort((p, q) => q[1] - p[1])[0];
      small.push({ b, k, a, cv, cx: e.cx, cy: e.cy, dot: a < 0.7, atEdge: edgeOut > 0.1 * n, clear: touching < 0.25 * n && on[1] > 0.6 * n, on: on[0] || K, long: e.long * 0.88, short: e.short * 0.88, angle: e.angle, evenX: even(false, true), evenY: even(true, false), turns: even(true, true) });
    }
    small.sort((p, q) => q.a - p.a);
    // Parts of a kind (a pair of eyes, buttons, seeds) lying clear on the fill
    // are charted alike: one is fitted to the grid at the position, within
    // half a stitch, where it comes out cleanest, and the others copy it.
    const fitted = new Set<Part>(), owner = new Map<number, Set<number>>(); // stitch -> the part's stitches
    // A small slanting bar (a sprinkle, a seed) is a stitch or two corner to
    // corner, not an L.
    for (const p of small) {
      const slant = Math.abs(Math.sin(2 * p.angle));
      if (!p.clear || p.atEdge || p.short > 0.95 * s || p.long < 1.5 * p.short || p.long < 1.3 * s || slant < 0.6) continue;
      const n = Math.max(2, Math.round((p.long * Math.max(Math.abs(Math.cos(p.angle)), Math.abs(Math.sin(p.angle)))) / s + 0.25));
      const ux = Math.cos(p.angle) >= 0 ? 1 : -1, uy = (Math.sin(p.angle) >= 0 ? 1 : -1);
      const hx = Math.round(p.cx / sx - 0.5 - (ux * (n - 1)) / 2), hy = Math.round(p.cy / sy - 0.5 - (uy * (n - 1)) / 2);
      const cells = Array.from({ length: n }, (_, k) => at(hx + ux * k, hy + uy * k));
      if (cells.some((c) => c < 0 || !inside[c] || rim[c] || owner.has(c))) continue;
      for (const [c] of p.cv) if (grid[c] === p.k && drawnOver[c] < 0 && !placed[c]) grid[c] = p.on;
      const mine = new Set(cells);
      for (const c of cells) { drawnOver[c] = p.k; placed[c] = 1; owner.set(c, mine); }
      fitted.add(p); parts++;
    }
    for (const p of small) {
      if (fitted.has(p) || p.dot || !p.clear || p.atEdge) continue;
      const kin = small.filter((q) => !fitted.has(q) && !q.dot && q.clear && !q.atEdge && q.k === p.k && Math.abs(q.a - p.a) < 0.2 * p.a
        && Math.abs((q.b.x1 - q.b.x0) - (p.b.x1 - p.b.x0)) < 0.25 * s + 1 && Math.abs((q.b.y1 - q.b.y0) - (p.b.y1 - p.b.y0)) < 0.25 * s + 1 && (p.long < 1.4 * p.short || Math.cos(2 * (p.angle - q.angle)) > 0.85));
      let best = -Infinity, shape: Array<[number, number]> = [], ox = 0, oy = 0;
      const homeX = Math.floor(p.cx / sx), homeY = Math.floor(p.cy / sy);
      for (let fy = 0; fy < 6; fy++) for (let fx = 0; fx < 6; fx++) {
        // Put the part's middle at this place inside its home stitch.
        const mx = (homeX + fx / 6) * sx - p.cx, my = (homeY + fy / 6) * sy - p.cy;
        if (kin.length === 1 && (Math.abs(mx) > 0.55 * sx || Math.abs(my) > 0.55 * sy)) continue;
        const t = new Map<number, number>();
        for (const i of p.b.px) { const X = Math.floor(((i % W) + 0.5 + mx) / sx), Y = Math.floor((((i / W) | 0) + 0.5 + my) / sy); const key = Y * 4096 + X; t.set(key, (t.get(key) ?? 0) + 1 / cellPx); }
        const on: Array<[number, number]> = []; let v = 0;
        for (const [key, w] of t) { v -= Math.min(w, 1 - w); if (w >= 0.5) on.push([(key % 4096) - homeX, Math.floor(key / 4096) - homeY]); }
        if (!on.length) continue;
        // A round or upright part comes out even on both sides.
        const has = new Set(on.map(([X, Y]) => X * 64 + Y)), xs = on.map((o) => o[0]), ys = on.map((o) => o[1]);
        const mx2 = Math.min(...xs) + Math.max(...xs), my2 = Math.min(...ys) + Math.max(...ys);
        if (p.evenX && on.some(([X, Y]) => !has.has((mx2 - X) * 64 + Y))) v -= 0.8;
        if (p.evenY && on.some(([X, Y]) => !has.has(X * 64 + my2 - Y))) v -= 0.8;
        if (p.turns && on.some(([X, Y]) => !has.has((mx2 - X) * 64 + my2 - Y))) v -= 0.8;
        v -= 0.6 * (Math.abs(Math.max(...xs) - Math.min(...xs) + 1 - (p.b.x1 - p.b.x0 + 1) / sx) + Math.abs(Math.max(...ys) - Math.min(...ys) + 1 - (p.b.y1 - p.b.y0 + 1) / sy));
        v -= 0.4 * Math.abs(on.length - p.a) / Math.sqrt(p.a) + 0.05 * Math.hypot(fx / 6 - 0.5, fy / 6 - 0.5);
        if (v > best) { best = v; shape = on; ox = fx / 6; oy = fy / 6; }
      }
      if (!shape.length) continue;
      for (const q of kin) {
        const hx = Math.round(q.cx / sx - ox), hy = Math.round(q.cy / sy - oy);
        const cells = shape.map(([X, Y]) => at(hx + X, hy + Y));
        if (cells.some((c) => c < 0 || !inside[c] || rim[c])) continue;
        const under = q.on === K ? K : q.on;
        for (const [c, w] of q.cv) if (w > 0 && grid[c] === q.k && drawnOver[c] < 0 && !placed[c]) grid[c] = under;
        const mine = new Set(cells);
        for (const c of cells) { drawnOver[c] = q.k; placed[c] = 1; owner.set(c, mine); }
        fitted.add(q); parts++;
      }
    }
    for (const p of small) {
      if (fitted.has(p)) continue;
      const now = (c: number) => (drawnOver[c] >= 0 ? drawnOver[c] : grid[c]);
      const want = Math.max(1, Math.round(p.a * (p.atEdge && p.a < 8 ? 1.25 : 1)));
      const order = [...p.cv].sort((a, b) => b[1] - a[1]);
      const have = order.filter(([c, w]) => w > 0.15 && now(c) === p.k).map(([c]) => c);
      if (p.dot) {
        // One stitch each, never touching another dot of its colour.
        if (have.length) { placed[have[0]] = 1; parts++; continue; }
        const home = Math.min(gridH - 1, Math.floor(p.cy / sy)) * gridW + Math.min(gridW - 1, Math.floor(p.cx / sx));
        const tries = [home, ...order.map(([c]) => c)];
        // A glint on an eye goes on the eye or nowhere.
        const onPart = [...tries, ...NB8.map(([ddx, ddy]) => at(home % gridW + ddx, ((home / gridW) | 0) + ddy))].some((c) => c >= 0 && owner.has(c) && now(c) === p.on);
        // First clear of its own colour all round; failing that, not side by side with it.
        const spot = [NB8, [[0, -1], [-1, 0], [1, 0], [0, 1]]].map((ring) => tries.find((c) => {
          // A glint never takes an eye that has only a stitch or two.
          if (owner.has(c) ? owner.get(c)!.size < 4 : onPart) return false;
          if (rim[c] || (!inside[c] && !p.atEdge)) return false;
          const x = c % gridW, y = (c / gridW) | 0;
          return !ring.some(([ddx, ddy]) => { const n = at(x + ddx, y + ddy); return n >= 0 && now(n) === p.k; });
        })).slice(0, p.a >= 0.35 ? 2 : 1).find((c) => c !== undefined);
        if (spot === undefined) continue;
        drawnOver[spot] = p.k; placed[spot] = 1; dots.add(spot); parts++;
        continue;
      }
      const mine = new Set(have);
      for (const c of have) { placed[c] = 1; if (!owner.has(c)) owner.set(c, mine); }
      parts++;
      if (have.length >= 0.7 * want) continue;
      let left = want - have.length;
      for (const [c, w] of order) {
        if (left <= 0) break;
        if (now(c) === p.k || (rim[c] && !p.atEdge) || (owner.has(c) && owner.get(c)!.size < 3)) continue;
        if (w < 0.12 && have.length) break;
        // A fin may take a stitch or two of the ground; a sliver of shading, or a part inside an outline, may not.
        if (!inside[c] && (p.a > 6 || p.long > 3.5 * p.short || NB8.some(([ddx, ddy]) => { const n = at(c % gridW + ddx, ((c / gridW) | 0) + ddy); return n >= 0 && rim[n]; }))) continue;
        drawnOver[c] = p.k; placed[c] = 1; inside[c] = 1; left--; mine.add(c); owner.set(c, mine);
        have.push(c);
      }
    }
  }
  report.parts = parts;

  for (let c = 0; c < G; c++) if (set[c] !== LOOSE && !dots.has(c)) { grid[c] = set[c]; placed[c] = 1; } else if (drawnOver[c] >= 0) grid[c] = drawnOver[c] === 0 ? K : drawnOver[c];

  // A square corner of what is built of straight lines has its stitch, if there is line in it.
  if (house) for (let c = 0; c < G; c++) {
    if (inside[c] || lineIn[c] < BESIDE) continue;
    const x = c % gridW, y = (c / gridW) | 0, ink = (X: number, Y: number) => { const n = at(X, Y); return n >= 0 && placed[n] && grid[n] !== GROUND && (ruled[n] || rim[n]) ? grid[n] : -2; };
    for (const u of [1, -1]) for (const v of [1, -1]) { const k = ink(x + u, y); if (k !== -2 && ink(x + 2 * u, y) === k && ink(x, y + v) === k && ink(x, y + 2 * v) === k && [u, v * gridW].every((d) => [c + d, c + 2 * d].some((n) => ruled[n] || beyond.has(n)))) { grid[c] = k; placed[c] = 1; inside[c] = 1; } }
  }

  const groundShare = cover((i) => outside[i] === 1);
  // --- Stray stitches: a scrap of one or two that nothing above asked for
  // takes the colour beside it.
  for (let pass = 0; pass < 2; pass++) {
    const v = new Int16Array(G);
    for (let c = 0; c < G; c++) v[c] = grid[c] + 1; // the ground too: a pinhole is a scrap
    for (const b of blobs(v, gridW, gridH, true)) {
      if (b.px.length > 2 || [...b.px].some((c) => placed[c])) continue;
      const t = new Map<number, number>(), own = new Set<number>(b.px);
      for (const c of b.px) { const x = c % gridW, y = (c / gridW) | 0; for (const [ddx, ddy] of NB8) { const n = at(x + ddx, y + ddy); if (n >= 0 && !own.has(n)) t.set(grid[n], (t.get(grid[n]) ?? 0) + (ddx && ddy ? 1 : 2) * (placed[n] ? 0.5 : 1)); } }
      // A gap the picture really has (between the strings of a racket) stays.
      if (grid[b.px[0]] === GROUND && [...b.px].every((c) => !inside[c] && groundShare[c] >= 0.45)) continue;
      // So does a gap of colour shut in by lines.
      const k = grid[b.px[0]], shutIn = [...b.px].every((c) => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([ddx, ddy]) => { const n = at(c % gridW + ddx, ((c / gridW) | 0) + ddy); return n < 0 || own.has(n) || placed[n]; }));
      if (k !== GROUND && shutIn && [...b.px].every((c) => share[c * (K + 1) + k] >= 0.45)) continue;
      const to = [...t].sort((a, b) => b[1] - a[1])[0];
      if (to) for (const c of b.px) grid[c] = to[0];
    }
  }

  // --- 2 again. The two sides are made alike, from the side truer to the
  // picture, apart from the parts that differ.
  const truth = cover((i) => line[i] === 1);
  const alike = (isDown: boolean, odd: Uint8Array) => {
    const fit = (c: number) => { const k = grid[c]; if (k === GROUND) return inside[c] ? 0 : 1; return placed[c] ? Math.min(1, truth[c] + share[c * (K + 1) + k]) : share[c * (K + 1) + k]; };
    let first = 0, second = 0;
    for (let c = 0; c < G; c++) { const m = mirrorCell(c, isDown); if (m <= c || odd[c]) continue; first += fit(c); second += fit(m); }
    for (let c = 0; c < G; c++) {
      const m = mirrorCell(c, isDown);
      if (m < 0) continue;
      if (m <= c || odd[c]) continue;
      const [from, to] = first >= second ? [c, m] : [m, c];
      grid[to] = grid[from]; placed[to] = placed[from];
    }
  };
  // The line along the foot of a part that differs (the roof under a chimney)
  // belongs to it: made alike, it would be half rubbed out.
  const withEdge = (isDown: boolean, odd: Uint8Array) => {
    const out = odd.slice(), part = new Int8Array(G).fill(-1), sizeable = new Uint8Array(G);
    for (let c = 0; c < G; c++) if (odd[c] && !placed[c]) part[c] = 1;
    // A chimney, not the glint in an eye.
    for (const b of blobs(part, gridW, gridH, false)) if (b.px.length >= 6) for (const c of b.px) sizeable[c] = 1;
    for (let c = 0; c < G; c++) {
      if (odd[c] || !placed[c] || rim[c]) continue;
      const x = c % gridW, y = (c / gridW) | 0;
      if (!NB8.some(([fx, fy]) => { const n = at(x + fx, y + fy); return n >= 0 && sizeable[n]; })) continue;
      out[c] = 1;
      const m = mirrorCell(c, isDown);
      if (m >= 0) out[m] = 1;
    }
    return out;
  };
  if (oddXc) alike(false, withEdge(false, oddXc));
  if (oddYc) alike(true, withEdge(true, oddYc));

  // The slopes of a roof are whole lines too (slopes.ts). White inside the
  // motif is a colour of its own there, a shade off the ground's.
  if (house) {
    const st = house.straight, bare: [number, number, number] = [labs[0][0] + 0.01, labs[0][1], labs[0][2]], far: [number, number, number] = [-1e4, 0, 0];
    const now = colour.map((k, i) => (outside[i] ? 0 : k || K)), slopes = st.slopes.map((v) => ({ ...v, bands: v.bands.map((b) => (b.k ? b : { ...b, k: K })) }));
    // Straight lines stay where they are, with the short sides that end at a corner of one (a
    // chimney's cap); a stitch or two on its own is only where a slope passes a side.
    const straight = set.map((k, c) => (k > 0 && lineIn[c] >= 0.5 && grid[c] === k ? k : -1)), run = (c: number, d: number) => { const own = [c]; for (const w of [d, -d]) for (let i = c + w; straight[i] === straight[c] && own.length < 9; i += w) own.push(i); return own; };
    const long = straight.map((k, c) => (k < 0 ? 0 : +(run(c, 1).length > 2) + 2 * +(run(c, gridW).length > 2)));
    const firm = straight.map((k, c) => (k < 0 ? 0 : +(long[c] > 0 || run(c, 1).some((i) => long[i] & 2) || run(c, gridW).some((i) => long[i] & 1))));
    report.slopes = laySlopes(grid, gridW, gridH, house.before, W, H, [bare, ...labs.slice(1), labs[0]], slopes, [far, ...labs.slice(1), labs[0]], GROUND, bare, st.cell, now, line, firm);
    // A stitch or three of white that is open to the ground (the nook under a chimney's cap) is ground.
    const v = grid.map((k) => (k === K ? 1 : -1));
    for (const b of blobs(v, gridW, gridH, false)) if (b.px.length <= 3 && b.px.some((c) => { const x = c % gridW, y = (c / gridW) | 0; return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ddx, ddy]) => { const n = at(x + ddx, y + ddy); return n < 0 || grid[n] === GROUND; }); })) for (const c of b.px) grid[c] = GROUND;
  }

  // Nothing is ever added: a stitch in a colour the picture has nowhere near it
  // (a chimney's, on the other side of the house) goes back to what is there.
  {
    const has = new Uint8Array(G * K), kin = labs.map((a) => labs.map((_, j) => j).filter((j) => dist(a, labs[j]) < 20));
    for (let i = 0; i < N; i++) has[cellOf[i] * K + colour[i]] = 1;
    for (let c = 0; c < G; c++) {
      const k = grid[c], x = c % gridW, y = (c / gridW) | 0;
      if (k <= 0 || k >= K) continue;
      let near = false;
      for (let fy = -2; fy <= 2 && !near; fy++) for (let fx = -2; fx <= 2; fx++) { const n = at(x + fx, y + fy); if (n >= 0 && kin[k].some((j) => has[n * K + j])) { near = true; break; } }
      if (near) continue;
      let b = inside[c] ? K : GROUND, bv = 0;
      for (let q = 1; q <= K; q++) if (seenHere[c * (K + 1) + q] > bv) { bv = seenHere[c * (K + 1) + q]; b = q; }
      if (placed[c]) { // a stitch of a line stays one, in the line's own colour
        const inks = new Float64Array(K);
        for (let fy = -1; fy <= 1; fy++) for (let fx = -1; fx <= 1; fx++) if (at(x + fx, y + fy) >= 0) for (let v = Math.ceil((y + fy) * sy); v < Math.min(H, (y + fy + 1) * sy); v++) for (let u = Math.ceil((x + fx) * sx); u < Math.min(W, (x + fx + 1) * sx); u++) if (line[v * W + u]) inks[colour[v * W + u]]++;
        const ink = inks.indexOf(Math.max(...inks));
        if (ink > 0 && inks[ink] > 0.2 * sx * sy) b = ink;
      }
      grid[c] = b;
    }
  }

  report.used = true;
  const colours = [...rgbs, rgbs[0]];
  report.colours = new Set([...grid].filter((k) => k !== GROUND)).size;
  return mended({ drawn: { grid, placed, colours, ground: rgbs[0] }, report });
}
