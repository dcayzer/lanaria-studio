// Bargello (Florentine work): rows of upright straight stitches.
//
// A bargello pattern is described the way it is worked: every stitch is
// upright and covers a set number of canvas threads, and each column steps
// up or down from the last. The same description gives both the colour of
// every stitch square on the chart (and so the printed canvas) and the
// stitch lines drawn over it, so the two always agree.
//
// Two kinds:
//  - "line": one contour repeated across the canvas; every row below it
//    follows the same contour (flame, zigzag, curves, spires).
//  - "diamond": rings of stitches stepping out from a centre, the diamonds
//    meeting in a lattice.
//
// Coordinates: x = stitch column, y = stitch row on the chart. A stitch
// "over 4 threads" covers 4 chart rows. Patterns are anchored at (ox, oy) so
// a fill starts in the middle of the area, as bargello is worked.

import type { Segment } from "./stitch-types";

type Common = {
  id: string;
  name: string;
  /** Other names the same pattern goes by. */
  aka?: string[];
  /** How it is worked, for the picker and the stitch guide. */
  about: string;
  /** Shades the pattern is designed around. */
  shades: number;
};

export type LinePattern = Common & {
  kind: "line";
  /** Top of the first row in each column of one repeat, in chart rows (smaller = higher). */
  tops: number[];
  /** Stitch length (threads) of each row, repeating downwards. */
  rows: number[];
};

export type DiamondPattern = Common & {
  kind: "diamond";
  /** Stitch length in threads. */
  length: number;
  /** Rise between steps, in threads. */
  step: number;
  /** Stitches side by side at each height. */
  group: number;
  /** Rings from the outline to the centre. */
  rings: number;
};

export type BargelloPattern = LinePattern | DiamondPattern;

/** Columns of one repeat from [stitches at this height, then move by] pairs. */
function fromMoves(moves: Array<[number, number]>): number[] {
  const tops: number[] = [];
  let h = 0;
  for (const [count, delta] of moves) {
    for (let i = 0; i < count; i++) tops.push(h);
    h += delta;
  }
  if (h !== 0) throw new Error("bargello repeat does not close");
  const min = Math.min(...tops);
  return tops.map((t) => t - min);
}

/** Columns of one repeat from per-column steps (the older pattern format). */
function fromSteps(steps: number[]): number[] {
  return fromMoves(steps.map((s) => [1, s] as [number, number]));
}

const up = (n: number, step: number, group = 1): Array<[number, number]> =>
  Array.from({ length: n }, () => [group, -step] as [number, number]);
const down = (n: number, step: number, group = 1): Array<[number, number]> =>
  Array.from({ length: n }, () => [group, step] as [number, number]);

export const BARGELLO_PATTERNS: BargelloPattern[] = [
  {
    id: "flame-stitch",
    name: "Flame Stitch",
    aka: ["Punto fiamma", "Zigzag"],
    about: "Sharp zigzag. Single upright stitches over 4 threads, each a step of 2 higher or lower than the last.",
    shades: 5,
    kind: "line",
    tops: fromMoves([...up(8, 2), ...down(8, 2)]),
    rows: [4],
  },
  {
    id: "florentine-flame",
    name: "Florentine Flame",
    aka: ["Irish stitch", "Hungarian point"],
    about:
      "A flickering flame with tall and short peaks. Stitches over 4 threads in steps of 2, some worked in pairs or threes at the same height.",
    shades: 8,
    kind: "line",
    tops: fromMoves([
      [2, -2], [1, -2], [1, -2], [2, -2], [1, -2], [1, -2],
      [1, 2], [1, 2], [2, 2], [1, 2],
      [1, -2], [2, -2],
      [1, 2], [1, 2], [2, 2], [2, 2],
    ]),
    rows: [4],
  },
  {
    id: "florentine-points",
    name: "Florentine Points",
    aka: ["Curved flame", "Pomegranate points"],
    about:
      "Curves that rise to a point. Stitches over 6 threads in steps of 3, worked in blocks of 4, 3, 2 and then single stitches as the curve steepens.",
    shades: 5,
    kind: "line",
    tops: fromMoves([[4, -3], [3, -3], [2, -3], [1, -3], [1, -3], [1, -3], [1, 3], [1, 3], [1, 3], [2, 3], [3, 3], [4, 3]]),
    rows: [6],
  },
  {
    id: "gothic-towers",
    name: "Gothic Towers",
    aka: ["Spires", "Cathedral flame"],
    about:
      "Tall, pointed towers with a small pinnacle between each. Upright stitches over 4 threads climbing steeply in steps of 3 to a sharp point, easing to steps of 1 and 2 at the base. Shade from dark at the base to light at the peak.",
    shades: 6,
    kind: "line",
    tops: fromMoves([
      [2, -1], [1, -2], [1, -3], [1, -3], [1, -3], [1, -3],
      [1, 3], [1, 3], [1, 3], [1, 3], [1, 2], [2, 1],
      [1, -3], [1, -3], [1, 3], [1, 3],
    ]),
    rows: [4],
  },
  {
    id: "diamond-lattice",
    name: "Diamond Lattice",
    aka: ["Lozenge", "Diamond motif"],
    about:
      "Shaded diamonds in a lattice. Pairs of stitches over 4 threads in steps of 2; outline every diamond in the palest shade, then fill inwards to the darkest at the centre.",
    shades: 5,
    kind: "diamond",
    length: 4,
    step: 2,
    group: 2,
    rings: 5,
  },
  // The original four, now worked as upright stitches. Ids kept so earlier
  // choices still resolve.
  {
    id: "flame",
    name: "Classic Flame",
    about: "Rounded flame. Stitches over 4 threads in steps of 1 and 2.",
    shades: 4,
    kind: "line",
    tops: fromSteps([1, 1, 1, 1, 2, 2, 2, 2, 1, 1, 1, 1, -1, -1, -1, -1, -2, -2, -2, -2, -1, -1, -1, -1]),
    rows: [4],
  },
  {
    id: "peaks",
    name: "Sharp Peaks",
    about: "Short, sharp peaks. Stitches over 3 threads in steps of 2.",
    shades: 4,
    kind: "line",
    tops: fromSteps([2, 2, 2, 2, 2, -2, -2, -2, -2, -2]),
    rows: [3],
  },
  {
    id: "gentlewave",
    name: "Gentle Wave",
    about: "Soft waves. Stitches over 5 threads in steps of 1, with a pair at each turn.",
    shades: 4,
    kind: "line",
    tops: fromSteps([1, 1, 1, 0, 1, 1, 1, 0, -1, -1, -1, 0, -1, -1, -1, 0]),
    rows: [5],
  },
  {
    id: "pinnacle",
    name: "Pinnacle",
    about: "Pointed arches. Stitches over 4 threads in steps of 1, 2 and 3.",
    shades: 4,
    kind: "line",
    tops: fromSteps([1, 2, 3, 2, 1, -1, -2, -3, -2, -1]),
    rows: [4],
  },
];

export function findBargello(id: string): BargelloPattern {
  return BARGELLO_PATTERNS.find((p) => p.id === id) ?? BARGELLO_PATTERNS[0];
}

/**
 * The same pattern drawn larger: every stitch covers k times the threads,
 * every step is k times higher and every column is k stitches wide, so the
 * shape keeps its proportions.
 */
export function scaleBargello(p: BargelloPattern, k: number): BargelloPattern {
  const n = Math.max(1, Math.min(6, Math.round(k)));
  if (n === 1) return p;
  if (p.kind === "line") {
    const tops: number[] = [];
    for (const t of p.tops) for (let i = 0; i < n; i++) tops.push(t * n);
    return { ...p, tops, rows: p.rows.map((r) => r * n) };
  }
  return { ...p, length: p.length * n, step: p.step * n, group: p.group * n };
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Size of one repeat, in stitches, across and down. */
export function bargelloRepeat(p: BargelloPattern): { w: number; h: number } {
  if (p.kind === "line") return { w: p.tops.length, h: p.rows.reduce((a, b) => a + b, 0) };
  const hh = p.rings * p.length;
  return { w: 2 * Math.round((p.group * hh) / p.step), h: 2 * hh };
}

/**
 * The stitch covering chart square (x, y): its colour slot (count from 0;
 * the fill takes it modulo the threads chosen) and a key that is the same
 * for every square of one stitch and different from its neighbours'.
 */
export function bargelloAt(p: BargelloPattern, x: number, y: number): { slot: number; key: string } {
  if (p.kind === "line") {
    const { w, h } = bargelloRepeat(p);
    const top = p.tops[mod(x, w)];
    const t = y - top;
    const k = Math.floor(t / h);
    let r = t - k * h;
    let j = 0;
    while (r >= p.rows[j]) r -= p.rows[j++];
    const slot = k * p.rows.length + j;
    return { slot, key: `${slot}` };
  }
  // Diamonds: two interleaved lattices of rings; each square belongs to the
  // one in which it lies inside the outline.
  const { w, h } = bargelloRepeat(p);
  const hw = w / 2, hh = h / 2;
  for (const [sx, sy, lat] of [[0, 0, "a"], [hw, hh, "b"]] as const) {
    const cx = mod(x + sx, w) - hw;
    const cy = mod(y + sy, h) - hh;
    const dx = cx >= 0 ? cx : -cx - 1;
    const half = cy >= 0 ? 1 : 0;
    const dy = cy >= 0 ? cy : -cy - 1;
    const rise = p.step * Math.floor(dx / p.group);
    const ring = Math.floor((dy + rise) / p.length);
    if (ring < p.rings) {
      const cellX = Math.floor((x + sx) / w), cellY = Math.floor((y + sy) / h);
      return { slot: p.rings - 1 - ring, key: `${lat}${cellX},${cellY},${ring},${half}` };
    }
  }
  return { slot: 0, key: "edge" };
}

/** Upright stitch lines of one repeat (tile origin at the anchor), in canvas holes. */
export function bargelloSegments(p: BargelloPattern): Segment[] {
  const { w, h } = bargelloRepeat(p);
  const segs: Segment[] = [];
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      const k = bargelloAt(p, x, y).key;
      if (bargelloAt(p, x, y - 1).key === k) continue; // not the top of its stitch
      let end = y + 1;
      while (bargelloAt(p, x, end).key === k) end++;
      segs.push([x + 0.5, y, x + 0.5, end]);
    }
  }
  return segs;
}

/** Stitch-layer id for a pattern anchored at (ox, oy). */
export function bargelloStitchId(p: BargelloPattern, ox: number, oy: number, scale = 1): string {
  const { w, h } = bargelloRepeat(scaleBargello(p, scale));
  const base = `bargello:${p.id}:${mod(ox, w)}:${mod(oy, h)}`;
  return scale > 1 ? `${base}:${Math.round(scale)}` : base;
}

/** The same stitch in a filled border. Marked apart from a background so the
 *  Background tool never takes the border for the background's pattern. */
export const BORDER_BARGELLO = "bargello-border:";
export function borderBargelloStitchId(p: BargelloPattern, ox: number, oy: number, scale = 1): string {
  return bargelloStitchId(p, ox, oy, scale).replace("bargello:", BORDER_BARGELLO);
}

/** Pattern (already scaled) and anchor for a bargello stitch id. */
export function parseBargelloStitchId(id: string): { pattern: BargelloPattern; ox: number; oy: number } | null {
  const m = /^bargello(?:-border)?:([a-z0-9-]+):(\d+):(\d+)(?::(\d+))?$/.exec(id);
  if (!m) return null;
  const pattern = BARGELLO_PATTERNS.find((p) => p.id === m[1]);
  return pattern ? { pattern: scaleBargello(pattern, m[4] ? +m[4] : 1), ox: +m[2], oy: +m[3] } : null;
}

/**
 * Where to anchor a pattern so it starts in the middle of an area, as
 * bargello is worked: a peak (line) or a diamond centre on the middle column,
 * and a row starting at the top of the area.
 */
export function bargelloAnchor(p: BargelloPattern, cells: Iterable<number>, width: number): { ox: number; oy: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity;
  for (const i of cells) {
    const x = i % width, y = (i / width) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
  }
  if (!Number.isFinite(x0)) return { ox: 0, oy: 0 };
  const mid = Math.floor((x0 + x1) / 2);
  if (p.kind === "diamond") {
    const { w, h } = bargelloRepeat(p);
    return { ox: mid - w / 2, oy: y0 - h / 2 };
  }
  const peak = p.tops.indexOf(0);
  return { ox: mid - peak, oy: y0 };
}
