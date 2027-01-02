// The patterns an area can be filled with: stripes, gingham, Bargello, polka
// dots, mini hearts, mini flowers, houndstooth and plaid (Delaney, 2 Jan
// 2027). Used by the filled border and by the Background tool, so a pattern
// looks the same in both.
//
// A pattern is worked out as thread slots (0 = first thread, 1 = second, ...)
// on the stitch grid. Two kinds:
//   woven    every stitch has a colour worked out from its place (gingham,
//            houndstooth, plaid, stripes, Bargello)
//   motif    a plain ground with small motifs on it. Only whole motifs are
//            ever drawn: half a heart at the edge of an area looks like a
//            mistake once stitched.

import { bargelloAt, bargelloRepeat, findBargello, scaleBargello } from "./bargello";
import { buildPerimeterPath } from "./perimeter-path";
import { NOT_STITCHABLE_NUM } from "./shape-border";

export type PatternId =
  | "stripes" | "gingham" | "bargello" | "polka-dot" | "mini-heart" | "mini-flower" | "houndstooth" | "plaid";
export type PatternSize = 1 | 2 | 3;
export type StripeWay = "across" | "around" | "diagonal";

export interface PatternInfo {
  id: PatternId;
  name: string;
  /** What each thread is for; patterns with a free number of threads give a
   *  minimum and maximum instead. */
  slots: { label: string; hex: string }[];
  free?: { min: number; max: number };
  about: string;
}

const CREAM = "#F3EAD3", BURGUNDY = "#6B1E2E", BLUSH = "#E3AFB3", GREEN = "#2F6B3C", GOLD = "#C9A04A", NAVY = "#1F3F73", SKY = "#9DB7CF";

export const PATTERNS: PatternInfo[] = [
  {
    id: "stripes", name: "Stripes", free: { min: 2, max: 4 },
    slots: [{ label: "Stripe 1", hex: BURGUNDY }, { label: "Stripe 2", hex: CREAM }],
    about: "Even stripes, worked out so they meet at the corners.",
  },
  {
    id: "gingham", name: "Gingham",
    slots: [{ label: "Base (light)", hex: CREAM }, { label: "Blend (mid)", hex: SKY }, { label: "Check (dark)", hex: NAVY }],
    about: "A woven check: a light base, a dark check and the mid shade where they cross.",
  },
  {
    id: "bargello", name: "Bargello", free: { min: 2, max: 8 },
    slots: [{ label: "Thread 1", hex: CREAM }, { label: "Thread 2", hex: BLUSH }, { label: "Thread 3", hex: "#B5606C" }, { label: "Thread 4", hex: BURGUNDY }],
    about: "Upright stitches in rising and falling rows. Palest thread first.",
  },
  {
    id: "polka-dot", name: "Polka Dot",
    slots: [{ label: "Ground", hex: GREEN }, { label: "Dots", hex: CREAM }],
    about: "Small round dots in staggered rows.",
  },
  {
    id: "mini-heart", name: "Mini Hearts",
    slots: [{ label: "Ground", hex: CREAM }, { label: "Hearts", hex: "#A8323E" }],
    about: "Little hearts in staggered rows, all the right way up.",
  },
  {
    id: "mini-flower", name: "Mini Flowers",
    slots: [{ label: "Ground", hex: GREEN }, { label: "Petals", hex: BLUSH }, { label: "Centres", hex: GOLD }],
    about: "Little flowers in staggered rows.",
  },
  {
    id: "houndstooth", name: "Houndstooth",
    slots: [{ label: "Light", hex: CREAM }, { label: "Dark", hex: "#2F3136" }],
    about: "The classic broken check, as it falls in woven cloth.",
  },
  {
    id: "plaid", name: "Plaid",
    slots: [{ label: "Ground", hex: "#A8323E" }, { label: "Band", hex: "#5E2A33" }, { label: "Where bands cross", hex: "#2F3136" }, { label: "Fine line", hex: GOLD }],
    about: "Broad bands crossing on a plain ground, with a fine line between.",
  },
];
export const patternInfo = (id: string): PatternInfo => PATTERNS.find((p) => p.id === id) ?? PATTERNS[0];
/** The patterns the Background tool did not have before. */
export const NEW_PATTERNS: PatternId[] = ["polka-dot", "mini-heart", "mini-flower", "houndstooth", "plaid"];

/** Stitch sizes for Small, Medium and Large. */
const STRIPE = [2, 4, 6], CHECK = [3, 4, 6], TOOTH = [4, 6, 8];
/** Plaid: broad band, ground each side of the line, fine line. */
const SETT: [number, number, number][] = [[4, 3, 1], [6, 4, 1], [9, 6, 2]];

type Stamp = { s: number; rows: string[]; /** Steps between staggered motifs. */ step: number };
const MOTIFS: Partial<Record<PatternId, Stamp[]>> = {
  "polka-dot": [
    { s: 2, step: 3, rows: ["11", "11"] },
    { s: 4, step: 5, rows: [".11.", "1111", "1111", ".11."] },
    { s: 6, step: 8, rows: ["..11..", ".1111.", "111111", "111111", ".1111.", "..11.."] },
  ],
  "mini-heart": [
    { s: 5, step: 5, rows: [".1.1.", "11111", "11111", ".111.", "..1.."] },
    { s: 7, step: 7, rows: [".11.11.", "1111111", "1111111", ".11111.", "..111..", "...1..."] },
    { s: 9, step: 9, rows: [".111.111.", "111111111", "111111111", "111111111", ".1111111.", "..11111..", "...111...", "....1...."] },
  ],
  "mini-flower": [
    { s: 3, step: 4, rows: [".1.", "121", ".1."] },
    { s: 6, step: 6, rows: ["..11..", ".1111.", "112211", "112211", ".1111.", "..11.."] },
    { s: 7, step: 7, rows: [".11.11.", "1111111", "1112111", ".12221.", "1112111", "1111111", ".11.11."] },
  ],
};
/** For a border too narrow for even the small size. */
const TINY: Partial<Record<PatternId, Stamp>> = { "mini-heart": { s: 3, step: 4, rows: ["1.1", "111", ".1."] } };
export const isMotifPattern = (id: PatternId) => !!MOTIFS[id];

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Thread slot of a woven pattern at (x, y) counted from the pattern's centre. */
export function wovenSlot(id: PatternId, size: PatternSize, x: number, y: number): number {
  const k = size - 1;
  if (id === "gingham") {
    const b = CHECK[k], half = b >> 1;
    const on = (v: number) => mod(Math.floor((v + half) / b), 2) === 0;
    return on(x) && on(y) ? 2 : on(x) || on(y) ? 1 : 0;
  }
  if (id === "houndstooth") {
    // Four dark and four light threads each way in a 2/2 twill; the larger
    // sizes keep the same proportions.
    const n = TOOTH[k];
    const warp = mod(Math.floor(x / n), 2), weft = mod(Math.floor(y / n), 2);
    return mod(x + y, n) < n / 2 ? warp : weft;
  }
  if (id === "plaid") {
    const [band, gap, line] = SETT[k], rep = band + 2 * gap + line;
    const part = (v: number) => {
      const p = mod(v + (band >> 1), rep);
      return p < band ? 1 : p >= band + gap && p < band + gap + line ? 2 : 0;
    };
    const a = part(x), b = part(y);
    return a === 2 || b === 2 ? 3 : a && b ? 2 : a || b ? 1 : 0;
  }
  return 0;
}

/** Draws `stamp` with its top left at (x0, y0) if every stitch of it, and a
 *  clear stitch round it, has room in the area. */
function place(out: Int8Array, w: number, h: number, room: (x: number, y: number) => boolean, st: Stamp, x0: number, y0: number): void {
  const sh = st.rows.length;
  for (let y = 0; y < sh; y++) for (let x = 0; x < st.s; x++) {
    if (st.rows[y][x] === ".") continue;
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]])
      // No room, or it would touch the motif next to it.
      if (!room(x0 + x + dx, y0 + y + dy) || out[(y0 + y + dy) * w + x0 + x + dx] > 0) return;
  }
  for (let y = 0; y < sh; y++) for (let x = 0; x < st.s; x++) {
    const v = st.rows[y][x];
    if (v !== ".") out[(y0 + y) * w + x0 + x] = +v;
  }
}

/**
 * Thread slots for an area of any shape (the Background tool): -1 outside
 * it. Laid out from the middle of the canvas, so two areas filled at
 * different times line up.
 */
export function fillAreaSlots(id: PatternId, size: PatternSize, mask: ReadonlySet<number>, w: number, h: number): Int8Array {
  const out = new Int8Array(w * h).fill(-1);
  const cx = w >> 1, cy = h >> 1;
  const stamps = MOTIFS[id];
  if (!stamps) {
    for (const i of mask) out[i] = wovenSlot(id, size, (i % w) - cx, Math.floor(i / w) - cy);
    return out;
  }
  for (const i of mask) out[i] = 0;
  const st = stamps[size - 1], sh = st.rows.length;
  const room = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h ? false : mask.has(y * w + x);
  const nx = Math.ceil(w / st.step), ny = Math.ceil(h / st.step);
  for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++)
    if (mod(i + j, 2) === 0) place(out, w, h, room, st, cx + i * st.step - (st.s >> 1), cy + j * st.step - (sh >> 1));
  return out;
}

// ── Filled borders ──────────────────────────────────────────────────────────

export interface BorderFill {
  pattern: PatternId;
  /** Width of the border, in inches. */
  widthIn: number;
  size: PatternSize;
  /** Stripes only. */
  stripes?: StripeWay;
  /** Bargello only. */
  bargelloId?: string;
  /** A line in one thread along the inner edge, so the pattern ends cleanly. */
  edge: boolean;
  edgeHex?: string | null;
  /** Threads chosen for each pattern (hex), kept when another is tried. */
  threads?: Partial<Record<PatternId, (string | null)[]>>;
  /** Added round the canvas size chosen, instead of taken from inside it. */
  outside?: boolean;
}
export const DEFAULT_BORDER_FILL: BorderFill = {
  pattern: "gingham", widthIn: 1, size: 2, stripes: "across", bargelloId: "flame", edge: true, edgeHex: null, outside: false,
};
/** A saved border, with anything missing or out of range put right. */
export function readBorderFill(saved: unknown): BorderFill {
  const d = (saved && typeof saved === "object" ? saved : {}) as Partial<BorderFill>;
  return {
    ...DEFAULT_BORDER_FILL,
    ...d,
    pattern: PATTERNS.some((p) => p.id === d.pattern) ? d.pattern! : DEFAULT_BORDER_FILL.pattern,
    widthIn: typeof d.widthIn === "number" && d.widthIn > 0 && d.widthIn <= 12 ? d.widthIn : DEFAULT_BORDER_FILL.widthIn,
    size: d.size === 1 || d.size === 2 || d.size === 3 ? d.size : DEFAULT_BORDER_FILL.size,
  };
}
/** Slot for the edging line in borderSlots' result. */
export const EDGE_SLOT = 100;
/** A border never takes more than this share of the canvas from each side. */
export const MAX_BORDER_SHARE = 0.28;

/** Border width in stitches on a canvas this size. */
export function borderBand(widthIn: number, mesh: number, gridW: number, gridH: number): number {
  const most = Math.max(3, Math.floor(Math.min(gridW, gridH) * MAX_BORDER_SHARE));
  return Math.max(3, Math.min(most, Math.round(widthIn * mesh)));
}

/** The threads a filled border is worked in, unchosen ones in the pattern's
 *  own colours, and the edging thread: unless chosen, the darkest of them, or the motif's own
 *  thread where a dark ground would hide it. */
export function borderThreads(fill: BorderFill): { hexes: string[]; edge: string } {
  const info = patternInfo(fill.pattern);
  const chosen = fill.threads?.[fill.pattern];
  const n = info.free ? Math.max(info.free.min, Math.min(info.free.max, chosen?.length || info.slots.length)) : info.slots.length;
  const hexes = Array.from({ length: n }, (_, i) => chosen?.[i] ?? info.slots[i % info.slots.length].hex);
  const light = (hex: string) => {
    const v = parseInt(hex.replace("#", ""), 16);
    return 0.3 * (v >> 16) + 0.59 * ((v >> 8) & 255) + 0.11 * (v & 255);
  };
  return { hexes, edge: fill.edgeHex ?? (isMotifPattern(fill.pattern) ? hexes[hexes.length - 1] : [...hexes].sort((a, b) => light(a) - light(b))[0]) };
}

/** How far in from the edge each stitch is (0 = the outermost), -1 off the
 *  canvas shape or deeper than `band`. True distance on a curve, so the
 *  border is the same width all the way round. */
function depthMap(w: number, h: number, band: number, mask: boolean[][] | null | undefined): Int16Array {
  const out = new Int16Array(w * h).fill(-1);
  if (!mask) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.min(x, y, w - 1 - x, h - 1 - y);
      if (d < band) out[y * w + x] = d;
    }
    return out;
  }
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !!mask[y]?.[x];
  const best = new Float32Array(w * h).fill(Infinity);
  const seen = new Set<string>();
  const R = band + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!inside(x, y)) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ox = x + dx, oy = y + dy;
      if (inside(ox, oy) || seen.has(`${ox},${oy}`)) continue;
      seen.add(`${ox},${oy}`);
      for (let yy = Math.max(0, oy - R); yy <= Math.min(h - 1, oy + R); yy++)
        for (let xx = Math.max(0, ox - R); xx <= Math.min(w - 1, ox + R); xx++) {
          const d = Math.hypot(xx - ox, yy - oy), i = yy * w + xx;
          if (d < best[i]) best[i] = d;
        }
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!inside(x, y)) continue;
    const d = Math.round(best[i]) - 1;
    if (d < band) out[i] = Math.max(0, d);
  }
  return out;
}

/** Stripe number at `i` along a side of `len`, counted in from either corner,
 *  the stripes eased by a stitch where needed so one sits in the middle and
 *  both corners match. */
function stripeAlong(i: number, len: number, width: number): number {
  const half = len / 2, k = Math.max(0, Math.round(half / width - 0.5));
  return Math.floor((Math.min(i, len - 1 - i) + 0.5) / (half / (k + 0.5)));
}

/** Rows of motifs across a border: where each starts, and the steps between. */
function motifRows(st: Stamp, room: number): { at: number[]; step: number } {
  const free = room - 2 - st.s;
  const n = free < 0 ? 0 : Math.floor(free / st.step) + 1;
  if (n <= 1) return { at: n ? [1 + Math.round(free / 2)] : [], step: st.step };
  const step = Math.floor(Math.min(free / (n - 1), st.step * 1.4));
  const first = 1 + Math.floor((free - step * (n - 1)) / 2);
  return { at: Array.from({ length: n }, (_, k) => first + k * step), step };
}

/**
 * Thread slots for a filled border: -1 where the border isn't, EDGE_SLOT for
 * the edging line. `mask` is the canvas shape (omit for a rectangle).
 */
export function borderSlots(
  fill: BorderFill, threads: number, band: number, w: number, h: number, mask?: boolean[][] | null,
): Int8Array {
  const depth = depthMap(w, h, band, mask);
  const out = new Int8Array(w * h).fill(-1);
  const line = fill.edge ? (band >= 14 ? 2 : 1) : 0;
  const room = band - line; // stitches left for the pattern
  const cx = w >> 1, cy = h >> 1;
  const stamps = MOTIFS[fill.pattern];
  const n = Math.max(1, threads);

  let at: (x: number, y: number, d: number) => number;
  if (stamps) at = () => 0;
  else if (fill.pattern === "stripes") {
    const sw = STRIPE[fill.size - 1];
    const way: StripeWay = fill.stripes === "across" && mask ? "diagonal" : fill.stripes ?? "across";
    if (way === "around") {
      const k = Math.max(1, Math.round(room / sw));
      at = (_x, _y, d) => Math.min(k - 1, Math.floor(((d + 0.5) * k) / room)) % n;
    } else if (way === "diagonal") {
      const run = Math.round(sw * 1.5);
      at = (x, y) => mod(Math.floor((x - cx + y - cy) / run), n);
    } else
      at = (x, y) => {
        const dx = Math.min(x, w - 1 - x), dy = Math.min(y, h - 1 - y);
        return (dy <= dx ? stripeAlong(x, w, sw) : stripeAlong(y, h, sw)) % n;
      };
  } else if (fill.pattern === "bargello") {
    const { pattern, ox, oy } = borderBargello(fill, w, h);
    at = (x, y) => mod(bargelloAt(pattern, x - ox, y - oy).slot, n);
  } else at = (x, y) => wovenSlot(fill.pattern, fill.size, x - cx, y - cy);

  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, d = depth[i];
    if (d >= 0) out[i] = d >= room ? EDGE_SLOT : at(x, y, d);
  }
  if (!stamps) return out;

  // Motifs: the largest size chosen that fits the width.
  let k = fill.size - 1;
  while (k > 0 && motifRows(stamps[k], room).at.length === 0) k--;
  const tiny = TINY[fill.pattern];
  const st = tiny && !motifRows(stamps[k], room).at.length ? tiny : stamps[k];
  const sh = st.rows.length, rows = motifRows(st, room);
  if (!rows.at.length) return out;
  const inPattern = (x: number, y: number) => {
    // Off the edge of the canvas counts as room: the clear stitch is the hem.
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    const d = depth[y * w + x];
    return d >= 0 && d < room;
  };
  const staggered = rows.at.length > 1;
  const pitch = !staggered ? st.s + 3 : rows.at.length > 2 ? rows.step : Math.min(rows.step, st.step * 1.1);
  if (!mask) {
    // One lattice of columns and rows: the border's own rows at each side,
    // and even steps between, so all four corners come out alike.
    const line1 = (len: number, size: number): number[] => {
      const shift = (st.s - size) / 2;
      const first = rows.at.map((a) => Math.round(a + shift));
      const from = first[first.length - 1], to = len - size - from;
      const gap = to - from;
      // Whole-stitch steps, all the same, so the spacing never wavers. What
      // doesn't divide is shared between the two ends, beside the corners;
      // the count and step that leave least over are chosen.
      const every = staggered ? 2 : 1;
      let best = { steps: 0, step: 0, cost: Infinity };
      for (let n = every; n <= Math.max(every, Math.ceil(gap / st.step)); n += every)
        for (const step of [Math.floor(gap / n), Math.ceil(gap / n)]) {
          if (step < (staggered ? st.step : st.s + 1) && n > every) continue;
          const over = Math.abs(gap - n * step) / 2;
          if (n > 1 && step + Math.floor((gap - n * step) / 2) < (staggered ? st.step * 0.8 : st.s + 1)) continue;
          // An odd stitch over would put one side a stitch out from the other.
          const cost = over * 2 + Math.abs(step - pitch) * 1.5 + ((gap - n * step) % 2 ? 5 : 0);
          if (cost < best.cost) best = { steps: n, step, cost };
        }
      const { steps, step } = best;
      const lead = Math.round((gap - steps * step) / 2);
      const between = Array.from({ length: Math.max(0, steps - 1) }, (_, q) => from + lead + (q + 1) * step);
      return [...first, ...between, ...[...first].reverse().map((a) => len - size - a)];
    };
    const xs = line1(w, st.s), ys = line1(h, sh);
    ys.forEach((y0, j) => xs.forEach((x0, i) => {
      if (!staggered || (i + j) % 2 === 0) place(out, w, h, inPattern, st, x0, y0);
    }));
    return out;
  }
  // A shaped canvas: rings of motifs at even steps round the outline. Every
  // ring has the same number, so they stay staggered as the rings shrink.
  const rings = rows.at.map((a) => {
    const mid = a + (st.s >> 1);
    const cells = new Array<number>(w * h);
    for (let i = 0; i < w * h; i++) {
      const d = depth[i];
      const on = mask[Math.floor(i / w)]?.[i % w] && (d < 0 || d >= mid);
      cells[i] = on ? 0 : NOT_STITCHABLE_NUM;
    }
    const pts = buildPerimeterPath({ width: w, height: h, cells }).points, len = pts.length;
    // Distance along the outline as the eye sees it, not in stitch steps,
    // which bunch up where the outline runs in stairs.
    const smooth = pts.map((_, i) => {
      let x = 0, y = 0;
      for (let q = -4; q <= 4; q++) { const t = pts[mod(i + q, len)]; x += t.x; y += t.y; }
      return { x: x / 9, y: y / 9 };
    });
    const along = [0];
    for (let i = 1; i <= len; i++) along.push(along[i - 1] + Math.hypot(smooth[i % len].x - smooth[i - 1].x, smooth[i % len].y - smooth[i - 1].y));
    return { pts, along, total: along[len] ?? 0 };
  }).filter((r) => r.pts.length);
  if (!rings.length) return out;
  let m = Math.max(2, Math.round(Math.min(...rings.map((r) => r.total)) / pitch));
  if (staggered && m % 2) m--;
  rings.forEach(({ pts, along, total }, r) => {
    for (let i = 0, at = 0; i < m; i++) {
      if (staggered && (i + r) % 2) continue;
      while (at < pts.length - 1 && along[at + 1] <= (i * total) / m) at++;
      place(out, w, h, inPattern, st, pts[at].x - (st.s >> 1), pts[at].y - (sh >> 1));
    }
  });
  return out;
}

const BARGELLO_SHIFT = new Map<string, number>();
/** The Bargello in a border: its pattern and where it is laid from, a repeat
 *  centred on the canvas so both sides match. */
export function borderBargello(fill: BorderFill, w: number, h: number) {
  const base = findBargello(fill.bargelloId ?? "flame"), scale = fill.size;
  const pattern = scaleBargello(base, scale);
  const rep = bargelloRepeat(pattern);
  // Slid sideways to where the two sides mirror each other best, with a peak
  // (the highest stitch) nearest the middle.
  const key = `${base.id}|${scale}|${w % (2 * rep.w)}`;
  let shift = BARGELLO_SHIFT.get(key);
  if (shift === undefined) {
    const stepY = Math.max(1, Math.floor(rep.h / 12));
    let least = Infinity;
    shift = 0;
    for (let ox = 0; ox < rep.w; ox++) {
      let odd = 0;
      for (let y = 0; y < rep.h; y += stepY) for (let x = 0; x < rep.w; x++)
        if (bargelloAt(pattern, x - ox, y).slot !== bargelloAt(pattern, w - 1 - x - ox, y).slot) odd++;
      const mid = pattern.kind === "line" ? pattern.tops[mod((w >> 1) - ox, rep.w)] / (rep.h * 1000) : 0;
      if (odd + mid < least) { least = odd + mid; shift = ox; }
    }
    BARGELLO_SHIFT.set(key, shift);
  }
  return { base, pattern, scale, ox: shift, oy: (h >> 1) - (rep.h >> 1) };
}
