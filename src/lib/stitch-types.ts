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

const DECORATIVE_STITCHES_ALL: DecorativeStitch[] = [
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
  // The decorative stitches US painted-canvas stitchers reach for most.
  // Tiles checked so every canvas diagonal is covered end to end, no gaps.
  {
    id: "corduroy",
    name: "Corduroy",
    description:
      "Columns of tent stitch alternating with columns of long slanted stitches over two, making ribs like corduroy fabric. Quick for big backgrounds.",
    tileW: 3,
    tileH: 1,
    segments: [
      [0, 1, 1, 0],
      [1, 2, 3, 0],
    ],
  },
  {
    id: "nobuko",
    name: "Nobuko",
    description:
      "Slanted stitches alternating over one and over three, worked in rows that interlock. A soft, even texture for skies, water and backgrounds.",
    tileW: 2,
    tileH: 4,
    segments: [
      [0, 2, 1, 1], [0, 3, 3, 0],
      [1, 4, 2, 3], [1, 5, 4, 2],
    ],
  },
  {
    id: "diagonal-mosaic",
    name: "Diagonal Mosaic",
    description:
      "Slanted stitches alternating over one and over two in diagonal rows, long meeting short from row to row. A favourite first decorative stitch.",
    tileW: 3,
    tileH: 3,
    segments: [
      [0, 2, 2, 0], [1, 2, 2, 1],
      [1, 3, 3, 1], [2, 3, 3, 2],
      [2, 4, 4, 2], [3, 4, 4, 3],
    ],
  },
  {
    id: "diagonal-triple-parisian",
    name: "Diagonal Triple Parisian",
    description:
      "Groups of three slanted stitches over four alternating with groups of three over two, rows interlocking long against short. Lovely for skies, especially in variegated thread.",
    tileW: 6,
    tileH: 3,
    segments: [
      [0, 4, 4, 0], [1, 4, 5, 0], [2, 4, 6, 0],
      [4, 3, 6, 1], [5, 3, 7, 1], [6, 3, 8, 1],
    ],
  },
  {
    id: "encroaching-gobelin",
    name: "Gobelin (encroaching)",
    description:
      "Slanted stitches over one across and three down, each row reaching up between the stitches of the row above. Smooth and blended for leaves, ribbons and feathers.",
    tileW: 1,
    tileH: 2,
    segments: [[0, 3, 1, 0]],
  },
  {
    id: "byzantine",
    name: "Byzantine",
    description:
      "Slanted stitches over two worked in steps, three across and three down with a shared corner stitch, making zigzag stairs. For water, roofs and borders.",
    tileW: 8,
    tileH: 8,
    segments: [
      [0, 2, 2, 0], [1, 2, 3, 0], [2, 2, 4, 0], [3, 2, 5, 0],
      [4, 2, 6, 0], [4, 3, 6, 1], [4, 4, 6, 2], [4, 5, 6, 3],
      [2, 8, 4, 6], [3, 8, 5, 6], [4, 8, 6, 6], [5, 8, 7, 6],
      [6, 8, 8, 6], [6, 9, 8, 7], [6, 10, 8, 8], [6, 11, 8, 9],
      [4, 6, 6, 4], [5, 6, 7, 4], [6, 6, 8, 4], [7, 6, 9, 4],
      [8, 6, 10, 4], [8, 7, 10, 5], [8, 8, 10, 6], [8, 9, 10, 7],
      [6, 4, 8, 2], [7, 4, 9, 2], [8, 4, 10, 2], [9, 4, 11, 2],
      [10, 4, 12, 2], [10, 5, 12, 3], [10, 6, 12, 4], [10, 7, 12, 5],
    ],
  },
  {
    id: "milanese",
    name: "Milanese",
    description:
      "Triangles of four slanted stitches over one, two, three and four in diagonal rows, each row reversed so the smallest stitch meets the largest. Geometric texture for clothing and patterns.",
    tileW: 20,
    tileH: 20,
    segments: [
      [0, 1, 1, 0], [0, 2, 2, 0], [0, 3, 3, 0], [0, 4, 4, 0],
      [-5, 1, -4, 0], [-6, 1, -4, -1], [-7, 1, -4, -2], [-8, 1, -4, -3],
      [1, 12, 2, 11], [1, 13, 3, 11], [1, 14, 4, 11], [1, 15, 5, 11],
      [-4, 12, -3, 11], [-5, 12, -3, 10], [-6, 12, -3, 9], [-7, 12, -3, 8],
      [2, 3, 3, 2], [2, 4, 4, 2], [2, 5, 5, 2], [2, 6, 6, 2],
      [-3, 3, -2, 2], [-4, 3, -2, 1], [-5, 3, -2, 0], [-6, 3, -2, -1],
      [3, 14, 4, 13], [3, 15, 5, 13], [3, 16, 6, 13], [3, 17, 7, 13],
      [-2, 14, -1, 13], [-3, 14, -1, 12], [-4, 14, -1, 11], [-5, 14, -1, 10],
      [4, 5, 5, 4], [4, 6, 6, 4], [4, 7, 7, 4], [4, 8, 8, 4],
      [-1, 5, 0, 4], [-2, 5, 0, 3], [-3, 5, 0, 2], [-4, 5, 0, 1],
      [5, 16, 6, 15], [5, 17, 7, 15], [5, 18, 8, 15], [5, 19, 9, 15],
      [0, 16, 1, 15], [-1, 16, 1, 14], [-2, 16, 1, 13], [-3, 16, 1, 12],
      [6, 7, 7, 6], [6, 8, 8, 6], [6, 9, 9, 6], [6, 10, 10, 6],
      [1, 7, 2, 6], [0, 7, 2, 5], [-1, 7, 2, 4], [-2, 7, 2, 3],
      [7, 18, 8, 17], [7, 19, 9, 17], [7, 20, 10, 17], [7, 21, 11, 17],
      [2, 18, 3, 17], [1, 18, 3, 16], [0, 18, 3, 15], [-1, 18, 3, 14],
      [8, 9, 9, 8], [8, 10, 10, 8], [8, 11, 11, 8], [8, 12, 12, 8],
      [3, 9, 4, 8], [2, 9, 4, 7], [1, 9, 4, 6], [0, 9, 4, 5],
      [9, 20, 10, 19], [9, 21, 11, 19], [9, 22, 12, 19], [9, 23, 13, 19],
      [4, 20, 5, 19], [3, 20, 5, 18], [2, 20, 5, 17], [1, 20, 5, 16],
      [10, 11, 11, 10], [10, 12, 12, 10], [10, 13, 13, 10], [10, 14, 14, 10],
      [5, 11, 6, 10], [4, 11, 6, 9], [3, 11, 6, 8], [2, 11, 6, 7],
      [11, 2, 12, 1], [11, 3, 13, 1], [11, 4, 14, 1], [11, 5, 15, 1],
      [6, 2, 7, 1], [5, 2, 7, 0], [4, 2, 7, -1], [3, 2, 7, -2],
      [12, 13, 13, 12], [12, 14, 14, 12], [12, 15, 15, 12], [12, 16, 16, 12],
      [7, 13, 8, 12], [6, 13, 8, 11], [5, 13, 8, 10], [4, 13, 8, 9],
      [13, 4, 14, 3], [13, 5, 15, 3], [13, 6, 16, 3], [13, 7, 17, 3],
      [8, 4, 9, 3], [7, 4, 9, 2], [6, 4, 9, 1], [5, 4, 9, 0],
      [14, 15, 15, 14], [14, 16, 16, 14], [14, 17, 17, 14], [14, 18, 18, 14],
      [9, 15, 10, 14], [8, 15, 10, 13], [7, 15, 10, 12], [6, 15, 10, 11],
      [15, 6, 16, 5], [15, 7, 17, 5], [15, 8, 18, 5], [15, 9, 19, 5],
      [10, 6, 11, 5], [9, 6, 11, 4], [8, 6, 11, 3], [7, 6, 11, 2],
      [16, 17, 17, 16], [16, 18, 18, 16], [16, 19, 19, 16], [16, 20, 20, 16],
      [11, 17, 12, 16], [10, 17, 12, 15], [9, 17, 12, 14], [8, 17, 12, 13],
      [17, 8, 18, 7], [17, 9, 19, 7], [17, 10, 20, 7], [17, 11, 21, 7],
      [12, 8, 13, 7], [11, 8, 13, 6], [10, 8, 13, 5], [9, 8, 13, 4],
      [18, 19, 19, 18], [18, 20, 20, 18], [18, 21, 21, 18], [18, 22, 22, 18],
      [13, 19, 14, 18], [12, 19, 14, 17], [11, 19, 14, 16], [10, 19, 14, 15],
      [19, 10, 20, 9], [19, 11, 21, 9], [19, 12, 22, 9], [19, 13, 23, 9],
      [14, 10, 15, 9], [13, 10, 15, 8], [12, 10, 15, 7], [11, 10, 15, 6],
    ],
  },
  {
    id: "herringbone",
    name: "Herringbone",
    description:
      "Slanted stitches over two crossing each other along the row, down and up, stepping one thread at a time. A woven, tweedy texture for foliage, feathers and tweed.",
    tileW: 1,
    tileH: 2,
    segments: [
      [0, 0, 2, 2],
      [1, 2, 3, 0],
    ],
  },
  // Added December 2026: more of the stitches US stitchers use for texture.
  {
    id: "reversed-mosaic",
    name: "Reversed Mosaic",
    description:
      "Mosaic squares that alternate direction, like a woven check. Lovely for grounds and gingham-style fills.",
    tileW: 4,
    tileH: 4,
    segments: [
      [0, 1, 1, 0], [0, 2, 2, 0], [1, 2, 2, 1],
      [4, 1, 3, 0], [4, 2, 2, 0], [3, 2, 2, 1],
      [2, 3, 1, 2], [2, 4, 0, 2], [1, 4, 0, 3],
      [2, 3, 3, 2], [2, 4, 4, 2], [3, 4, 4, 3],
    ],
  },
  {
    id: "scotch-checker",
    name: "Checker",
    description:
      "Scotch squares alternating with squares of tent stitch. A classic chequerboard texture for backgrounds.",
    tileW: 6,
    tileH: 6,
    segments: [
      [0, 1, 1, 0], [0, 2, 2, 0], [0, 3, 3, 0], [1, 3, 3, 1], [2, 3, 3, 2],
      [3, 4, 4, 3], [3, 5, 5, 3], [3, 6, 6, 3], [4, 6, 6, 4], [5, 6, 6, 5],
      [3, 1, 4, 0], [4, 1, 5, 0], [5, 1, 6, 0],
      [3, 2, 4, 1], [4, 2, 5, 1], [5, 2, 6, 1],
      [3, 3, 4, 2], [4, 3, 5, 2], [5, 3, 6, 2],
      [0, 4, 1, 3], [1, 4, 2, 3], [2, 4, 3, 3],
      [0, 5, 1, 4], [1, 5, 2, 4], [2, 5, 3, 4],
      [0, 6, 1, 5], [1, 6, 2, 5], [2, 6, 3, 5],
    ],
  },
  {
    id: "cross",
    name: "Cross",
    description: "A small cross over every stitch. Firm and pebbly, good for small accents and tiny lettering.",
    tileW: 1,
    tileH: 1,
    segments: [
      [0, 1, 1, 0],
      [0, 0, 1, 1],
    ],
  },
  {
    id: "upright-cross",
    name: "Upright Cross",
    description: "Little plus-shaped crosses over two, interlocking. A firm, beaded texture for fur, foliage and grounds.",
    tileW: 2,
    tileH: 2,
    segments: [
      [1, 0, 1, 2], [0, 1, 2, 1],
      [2, 1, 2, 3], [1, 2, 3, 2],
    ],
  },
  {
    id: "rice",
    name: "Rice",
    description: "A large cross over two with each arm tied down by a small stitch. Rich texture, often in two colours.",
    tileW: 2,
    tileH: 2,
    segments: [
      [0, 2, 2, 0], [0, 0, 2, 2],
      [0, 1, 1, 0], [1, 0, 2, 1], [2, 1, 1, 2], [1, 2, 0, 1],
    ],
  },
  {
    id: "algerian-eye",
    name: "Algerian Eye",
    description: "Eight stitches pulled into one centre hole, making a little star with an open eye. For flowers, snow and sparkle.",
    tileW: 2,
    tileH: 2,
    segments: [
      [1, 1, 0, 0], [1, 1, 1, 0], [1, 1, 2, 0], [1, 1, 2, 1],
      [1, 1, 2, 2], [1, 1, 1, 2], [1, 1, 0, 2], [1, 1, 0, 1],
    ],
  },
  {
    id: "hungarian",
    name: "Hungarian",
    description: "Little diamonds of upright stitches over 2, 4, 2, the rows interlocking. A pretty, light background.",
    tileW: 4,
    tileH: 4,
    segments: [
      [0.5, 1, 0.5, 3], [1.5, 0, 1.5, 4], [2.5, 1, 2.5, 3],
      [2.5, 3, 2.5, 5], [3.5, 2, 3.5, 6], [0.5, 3, 0.5, 5],
    ],
  },
  {
    id: "parisian",
    name: "Parisian",
    description: "Upright stitches alternating over one and three, the rows fitting together. A fine, smooth ground.",
    tileW: 2,
    tileH: 4,
    segments: [
      [0.5, 0, 0.5, 3], [0.5, 3, 0.5, 4],
      [1.5, 1, 1.5, 2], [1.5, 2, 1.5, 5],
    ],
  },
  {
    id: "satin",
    name: "Long stitch (satin)",
    description: "Long upright stitches over four rows. Smooth and shiny in silk, for ribbons, stripes and borders.",
    tileW: 1,
    tileH: 4,
    segments: [[0.5, 0, 0.5, 4]],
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

/** The stitches offered in the Stitches tool, in this order: the decorative
 *  stitches US painted-canvas stitchers use most, plus cross stitch. Tent
 *  (basketweave or continental) is the standard, not a decorative stitch.
 *  Older stitches stay defined above so saved charts that use them still
 *  draw, count and print, but are no longer offered. */
const OFFERED_STITCH_IDS = [
  "mosaic", "scotch", "cashmere", "brick", "parisian", "nobuko", "encroaching-gobelin",
  "hungarian", "byzantine", "milanese", "herringbone", "satin", "corduroy",
  "diagonal-mosaic", "diagonal-triple-parisian", "cross",
];
const ALL_STITCHES = DECORATIVE_STITCHES_ALL;
export const DECORATIVE_STITCHES: DecorativeStitch[] = OFFERED_STITCH_IDS.map(
  (id) => ALL_STITCHES.find((st) => st.id === id)!,
).filter(Boolean);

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
  DECORATIVE_STITCHES_ALL.map((s) => [s.id, s]),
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
