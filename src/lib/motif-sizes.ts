// A library motif in more than one size (Delaney, 1 Jan 2027).
//
// Most library motifs are 60 to 140 stitches across, and a 5 x 5 inch canvas at
// 14 mesh is only 70. Merging blocks of stitches (shrinkMotif) loses outlines,
// eyes and windows, so the smaller sizes are charted again from the motif's
// original picture, in the motif's own threads, and approved one by one. The
// motif as charted is "large" and is never changed.
//
// The smaller sizes have no background of their own: every empty stitch
// already holds the sentinel, so nothing is left out when they are placed.

export type MotifSizeName = "small" | "medium" | "large";
export const MOTIF_SIZE_ORDER: readonly MotifSizeName[] = ["small", "medium", "large"];
export const MOTIF_SIZE_LABEL: Record<MotifSizeName, string> = { small: "Small", medium: "Medium", large: "Large" };

export interface SizedCells {
  width: number;
  height: number;
  cells: string[][];
}

/** One size as it is stored, in the database and with a saved design: each
 *  stitch is a letter standing for a thread code, "." for an empty stitch.
 *  About a tenth of the space of a grid of codes. */
export interface PackedCells {
  codes: string[];
  rows: string[];
}
export interface PackedSize extends PackedCells {
  width: number;
  height: number;
}
/** Every size a motif comes in; "large" is the motif as charted. */
export type MotifSizes = Partial<Record<MotifSizeName, PackedSize>>;

/** An empty stitch in every grid of thread codes (the same marker the chart
 *  screen uses for its layers). */
export const EMPTY_STITCH = "__LAYER_TRANSPARENT__";

const FIRST = 65; // "A"; "." (46) is an empty stitch

export function packCells(cells: string[][], sentinel: string): PackedSize {
  const codes: string[] = [];
  const at = new Map<string, number>();
  const rows = cells.map((row) =>
    row
      .map((c) => {
        if (c === sentinel) return ".";
        let i = at.get(c);
        if (i === undefined) {
          at.set(c, (i = codes.length));
          codes.push(c);
        }
        return String.fromCharCode(FIRST + i);
      })
      .join(""),
  );
  return { width: cells[0]?.length ?? 0, height: cells.length, codes, rows };
}

/** A stored size, checked; null when it is damaged, so a bad row is skipped. */
export function readPacked(art: unknown): PackedSize | null {
  const a = art as Partial<PackedCells> | null;
  if (!a || !Array.isArray(a.codes) || !Array.isArray(a.rows) || !a.rows.length) return null;
  const { codes, rows } = a as PackedCells;
  const width = typeof rows[0] === "string" ? rows[0].length : 0;
  if (!width || codes.some((c) => typeof c !== "string")) return null;
  for (const r of rows) {
    if (typeof r !== "string" || r.length !== width) return null;
    for (let i = 0; i < width; i++) if (r[i] !== "." && codes[r.charCodeAt(i) - FIRST] === undefined) return null;
  }
  return { width, height: rows.length, codes, rows };
}

export function unpackCells(p: PackedSize, sentinel: string): SizedCells {
  const cells = p.rows.map((r) => Array.from(r, (ch) => (ch === "." ? sentinel : p.codes[ch.charCodeAt(0) - FIRST])));
  return { width: p.width, height: p.height, cells };
}

/** Threads swapped throughout one size. */
export function swapCodes(p: PackedSize, swap: (code: string) => string): PackedSize {
  return { ...p, codes: p.codes.map(swap) };
}

/** The sizes a motif has, smallest first. */
export function sizeNames(sizes: MotifSizes | undefined): MotifSizeName[] {
  return sizes ? MOTIF_SIZE_ORDER.filter((s) => !!sizes[s]) : [];
}

/** The size to offer first: the largest that leaves a little canvas around it,
 *  or the smallest there is. */
export function sizeForCanvas(sizes: MotifSizes, canvasW: number, canvasH: number): MotifSizeName {
  const names = sizeNames(sizes);
  const fits = names.filter((n) => sizes[n]!.width <= canvasW * 0.95 && sizes[n]!.height <= canvasH * 0.95);
  return fits[fits.length - 1] ?? names[0] ?? "large";
}

/** A colour counts as changed when this share of its stitches now show one
 *  other colour (the same rule as sync-motifs-to-chart.ts). */
const CHANGED = 0.6;

/** The colours changed between two versions of the same stitches: a thread
 *  swapped for another, or a colour taken out (the sentinel). */
export function colourChanges(before: string[][], after: string[][], sentinel: string): Map<string, string> {
  const votes = new Map<string, Map<string, number>>();
  before.forEach((row, y) =>
    row.forEach((c, x) => {
      const now = after[y]?.[x];
      if (c === sentinel || now === undefined) return;
      let v = votes.get(c);
      if (!v) votes.set(c, (v = new Map()));
      v.set(now, (v.get(now) ?? 0) + 1);
    }),
  );
  const out = new Map<string, string>();
  for (const [c, v] of votes) {
    let total = 0, best = c, n = 0;
    for (const [to, k] of v) { total += k; if (k > n) { n = k; best = to; } }
    if (best !== c && n / total >= CHANGED) out.set(c, best);
  }
  return out;
}

export interface SizeableMotif {
  cells: string[][];
  width: number;
  height: number;
  offset: { x: number; y: number };
  scale: number;
  rotation?: 0 | 90 | 180 | 270;
  shrink?: number;
  sizes?: MotifSizes;
  size?: MotifSizeName;
}

/**
 * A placed motif at another of its sizes, about the same centre. Colours the
 * stitcher has changed are changed in every size; stitches they have edited by
 * hand stay with the size they were edited in, and are there on going back.
 */
export function atSize<M extends SizeableMotif>(m: M, to: MotifSizeName, sentinel: string): M {
  const from = m.size ?? "large";
  const target = m.sizes?.[to];
  if (!m.sizes || !target || to === from) return m;
  const own = m.sizes[from];
  const changes = own ? colourChanges(unpackCells(own, sentinel).cells, m.cells, sentinel) : new Map<string, string>();
  const sizes: MotifSizes = {};
  for (const n of sizeNames(m.sizes))
    sizes[n] = n === from ? packCells(m.cells, sentinel) : swapCodes(m.sizes[n]!, (c) => changes.get(c) ?? c);
  const next = unpackCells(sizes[to]!, sentinel);
  const turned = m.rotation === 90 || m.rotation === 270;
  const k = (n: number) => Math.ceil(n / (m.shrink ?? 1)) * m.scale;
  const ow = k(turned ? m.height : m.width), oh = k(turned ? m.width : m.height);
  const w = turned ? next.height : next.width, h = turned ? next.width : next.height;
  return {
    ...m, sizes, size: to, cells: next.cells, width: next.width, height: next.height, scale: 1, shrink: 1,
    offset: { x: Math.round(m.offset.x + (ow - w) / 2), y: Math.round(m.offset.y + (oh - h) / 2) },
  };
}

/** The same change made to a motif's stitches in every size (a flip). */
export function everySize<M extends SizeableMotif>(m: M, change: (cells: string[][]) => string[][], sentinel: string): M {
  if (!m.sizes) return { ...m, cells: change(m.cells) };
  const sizes: MotifSizes = {};
  for (const n of sizeNames(m.sizes)) sizes[n] = packCells(change(unpackCells(m.sizes[n]!, sentinel).cells), sentinel);
  return { ...m, sizes, cells: change(m.cells) };
}
