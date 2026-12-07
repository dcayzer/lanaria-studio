// Stitch types per area.
//
// Every stitch in a chart is a tent stitch (basketweave or continental, the
// project-wide choice made in the shopping list) unless an area has been given
// a decorative stitch. Decorative stitches are stored per stitch as a small
// run-length layer on the chart, so they save, undo and reload with it.
//
// Each decorative stitch is described as a repeating tile of thread lines
// between canvas holes (hole (0,0) is the top-left corner of stitch (0,0)).
// The same description draws the texture on the chart, the diagram in the
// stitch guide, and decides which lines fit inside an area: a line is only
// drawn where every stitch it crosses belongs to the area, so the pattern
// stops cleanly at the edge (the gaps are where compensation stitches go).

export type Segment = [number, number, number, number]; // x1, y1, x2, y2 in holes

import { bargelloRepeat, bargelloSegments, parseBargelloStitchId } from "./bargello";

export interface DecorativeStitch {
  id: string;
  name: string;
  /** One line: what it looks like and where it suits. */
  description: string;
  tileW: number;
  tileH: number;
  segments: Segment[];
}

export const DECORATIVE_STITCHES: DecorativeStitch[] = [
  {
    id: "scotch",
    name: "Scotch",
    description:
      "Squares of five slanted stitches over 1, 2, 3, 2, 1. Crisp texture for grounds and borders.",
    tileW: 3,
    tileH: 3,
    segments: [
      [0, 1, 1, 0],
      [0, 2, 2, 0],
      [0, 3, 3, 0],
      [1, 3, 3, 1],
      [2, 3, 3, 2],
    ],
  },
  {
    id: "mosaic",
    name: "Mosaic",
    description:
      "Small squares of three slanted stitches over 1, 2, 1. A fine, even texture for small areas.",
    tileW: 2,
    tileH: 2,
    segments: [
      [0, 1, 1, 0],
      [0, 2, 2, 0],
      [1, 2, 2, 1],
    ],
  },
  {
    id: "cashmere",
    name: "Cashmere",
    description:
      "Rectangles of four slanted stitches over 1, 2, 2, 1. A woven look for backgrounds.",
    tileW: 2,
    tileH: 3,
    segments: [
      [0, 1, 1, 0],
      [0, 2, 2, 0],
      [0, 3, 2, 1],
      [1, 3, 2, 2],
    ],
  },
  {
    id: "slanted-gobelin",
    name: "Slanted Gobelin",
    description:
      "Rows of slanted stitches over two rows. Quick to work, good for borders and stripes.",
    tileW: 1,
    tileH: 2,
    segments: [[0, 2, 1, 0]],
  },
  {
    id: "upright-gobelin",
    name: "Upright Gobelin",
    description: "Rows of upright stitches over two rows. A ridged, corded look for borders.",
    tileW: 1,
    tileH: 2,
    segments: [[0.5, 0, 0.5, 2]],
  },
  {
    id: "brick",
    name: "Brick",
    description:
      "Upright stitches over two, each column offset by one, like brickwork. A classic background.",
    tileW: 2,
    tileH: 2,
    segments: [
      [0.5, 0, 0.5, 2],
      [1.5, 1, 1.5, 3],
    ],
  },
  {
    id: "smyrna",
    name: "Smyrna cross",
    description:
      "A cross topped with an upright cross over two by two. Raised and bumpy, for accents.",
    tileW: 2,
    tileH: 2,
    segments: [
      [0, 2, 2, 0],
      [0, 0, 2, 2],
      [1, 0, 1, 2],
      [0, 1, 2, 1],
    ],
  },
];

/** Bargello stitches are made on demand from their pattern and anchor
 *  ("bargello:<pattern>:<ox>:<oy>"), so any pattern and starting point
 *  saves, draws and prints like the fixed stitches. */
function bargelloStitch(id: string): DecorativeStitch | undefined {
  const parsed = parseBargelloStitchId(id);
  if (!parsed) return undefined;
  const { pattern: p, ox, oy } = parsed;
  const { w, h } = bargelloRepeat(p);
  const wrap = (v: number, n: number) => ((v % n) + n) % n;
  // Shift to the anchor and wrap back into the tile, so each line starts
  // inside its own tile (lines may run on below it).
  const segments = bargelloSegments(p).map(([x1, y1, , y2]): Segment => {
    const x = wrap(x1 - 0.5 + ox, w) + 0.5;
    const y = wrap(y1 + oy, h);
    return [x, y, x, y + (y2 - y1)];
  });
  const lengths =
    p.kind === "line" ? [...new Set(p.rows)].join(" and ") : `${p.length}`;
  return {
    id,
    name: `Bargello: ${p.name}`,
    description: `${p.about} Upright stitches over ${lengths} threads. Work the first row from the middle out to each side, then each row below it following the same line, in the shades shown on the chart.`,
    tileW: w,
    tileH: h,
    segments,
  };
}

class StitchRegistry extends Map<string, DecorativeStitch> {
  get(id: string): DecorativeStitch | undefined {
    const st = super.get(id);
    if (st) return st;
    const made = bargelloStitch(id);
    if (made) this.set(id, made);
    return made;
  }
}

export const STITCH_BY_ID: Map<string, DecorativeStitch> = new StitchRegistry(
  DECORATIVE_STITCHES.map((s) => [s.id, s]),
);

export function isBargelloStitch(id: string): boolean {
  return id.startsWith("bargello:");
}

/** Stored on ChartData. Value 0 is tent; value n is kinds[n - 1]. */
export interface StitchLayer {
  kinds: string[];
  rle: Array<[number, number]>;
}

/** Per-stitch values (0 = tent), or null if the chart has no decorative areas. */
export function decodeStitchLayer(
  layer: StitchLayer | undefined | null,
  width: number,
  height: number,
): { kinds: string[]; cells: Uint8Array } | null {
  if (!layer || !layer.kinds?.length) return null;
  const n = width * height;
  const cells = new Uint8Array(n);
  let i = 0;
  for (const [v, count] of layer.rle) {
    const end = Math.min(n, i + count);
    if (v) cells.fill(v, i, end);
    i = end;
    if (i >= n) break;
  }
  // A layer from before the chart was resized no longer lines up: drop it
  // rather than put stitches in the wrong places.
  if (i !== n) return null;
  return { kinds: layer.kinds, cells };
}

/** Pack per-stitch values back into a layer, dropping kinds no longer used. */
export function encodeStitchLayer(kinds: string[], cells: Uint8Array): StitchLayer | undefined {
  const used = new Set<number>();
  for (const v of cells) if (v) used.add(v);
  if (used.size === 0) return undefined;
  const keep = kinds.map((_, i) => i + 1).filter((v) => used.has(v));
  const remap = new Map(keep.map((v, i) => [v, i + 1]));
  const rle: Array<[number, number]> = [];
  for (const raw of cells) {
    const v = raw ? remap.get(raw)! : 0;
    const last = rle[rle.length - 1];
    if (last && last[0] === v) last[1]++;
    else rle.push([v, 1]);
  }
  return { kinds: keep.map((v) => kinds[v - 1]), rle };
}

/** Set stitch `id` ("tent" clears) on the given stitches; returns the new layer. */
export function applyStitch(
  layer: StitchLayer | undefined,
  width: number,
  height: number,
  idxs: Iterable<number>,
  id: string,
): StitchLayer | undefined {
  const cur = decodeStitchLayer(layer, width, height) ?? {
    kinds: [] as string[],
    cells: new Uint8Array(width * height),
  };
  const kinds = cur.kinds.slice();
  let v = 0;
  if (id !== "tent") {
    v = kinds.indexOf(id) + 1;
    if (!v) {
      kinds.push(id);
      v = kinds.length;
    }
  }
  const cells = cur.cells;
  for (const i of idxs) if (i >= 0 && i < cells.length) cells[i] = v;
  return encodeStitchLayer(kinds, cells);
}

/** Which stitches each line of the tile crosses, relative to the tile origin. */
function segmentCells(seg: Segment): Array<[number, number]> {
  const [x1, y1, x2, y2] = seg;
  const out = new Map<string, [number, number]>();
  const n = 20;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const x = Math.floor(x1 + (x2 - x1) * t);
    const y = Math.floor(y1 + (y2 - y1) * t);
    out.set(`${x},${y}`, [x, y]);
  }
  return [...out.values()];
}
const cellCache = new Map<string, Array<Array<[number, number]>>>();
export function tileSegmentCells(st: DecorativeStitch) {
  let c = cellCache.get(st.id);
  if (!c) {
    c = st.segments.map(segmentCells);
    cellCache.set(st.id, c);
  }
  return c;
}

/**
 * The thread lines of every decorative area within a window of stitches,
 * in hole coordinates. `cells` is the decoded per-stitch layer.
 */
export function visibleStitchLines(
  layer: { kinds: string[]; cells: Uint8Array },
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Array<{ kind: number; seg: Segment }> {
  const lines: Array<{ kind: number; seg: Segment }> = [];
  const { cells } = layer;
  layer.kinds.forEach((id, k) => {
    const st = STITCH_BY_ID.get(id);
    if (!st) return;
    const v = k + 1;
    const segCells = tileSegmentCells(st);
    // Lines start up to the longest stitch before the window.
    let reach = 3;
    for (const [a, b, c, d] of st.segments) reach = Math.max(reach, Math.ceil(Math.abs(c - a)), Math.ceil(Math.abs(d - b)));
    const tx0 = Math.floor((x0 - reach) / st.tileW) * st.tileW;
    const ty0 = Math.floor((y0 - reach) / st.tileH) * st.tileH;
    for (let ty = ty0; ty < y1; ty += st.tileH) {
      for (let tx = tx0; tx < x1; tx += st.tileW) {
        st.segments.forEach((seg, s) => {
          for (const [cx, cy] of segCells[s]) {
            const x = tx + cx,
              y = ty + cy;
            if (x < 0 || y < 0 || x >= width || y >= height) return;
            if (cells[y * width + x] !== v) return;
          }
          lines.push({ kind: v, seg: [seg[0] + tx, seg[1] + ty, seg[2] + tx, seg[3] + ty] });
        });
      }
    }
  });
  return lines;
}

/** Stitch counts per (palette index, stitch id) -- "tent" for plain areas. */
export function countsByColourAndStitch(
  pixels: ArrayLike<number>,
  layer: { kinds: string[]; cells: Uint8Array } | null,
): Map<number, Map<string, number>> {
  const out = new Map<number, Map<string, number>>();
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i];
    const id = layer && layer.cells[i] ? layer.kinds[layer.cells[i] - 1] : "tent";
    let m = out.get(p);
    if (!m) out.set(p, (m = new Map()));
    m.set(id, (m.get(id) ?? 0) + 1);
  }
  return out;
}

/** Decorative stitches per palette index, or null if the chart has none. */
export function decorativeByPaletteIndex(chart: {
  width: number;
  height: number;
  pixelsRLE: Array<[number, number]>;
  stitchLayer?: StitchLayer;
}): Map<number, number> | null {
  const layer = decodeStitchLayer(chart.stitchLayer, chart.width, chart.height);
  if (!layer) return null;
  const out = new Map<number, number>();
  let k = 0;
  for (const [idx, len] of chart.pixelsRLE) {
    for (let j = 0; j < len && k < layer.cells.length; j++, k++)
      if (layer.cells[k]) out.set(idx, (out.get(idx) ?? 0) + 1);
  }
  return out;
}
