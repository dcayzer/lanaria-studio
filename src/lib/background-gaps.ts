// Gaps: the small pieces of background shut off inside a design (between an
// animal's legs, through a handle, between racket strings).
//
// The Background tool used to open with only the largest area chosen, so
// every gap had to be tapped by hand, and at the zoom that shows the whole
// chart a gap is smaller than a fingertip (Delaney, 1 Jan 2027). Three things
// here deal with that:
//   findGaps     the gaps the chart already knows are background, so they
//                can be chosen along with the main area
//   snapToGap    a tap that lands just beside a gap counts as the gap
//   circledArea  a loose loop drawn round a gap takes the gap inside it, not
//                the legs it crosses
// All of them only ever choose stitches; nothing here changes the chart.

import { BACKGROUND_CODE, isBackground } from "./background";
import { ciede2000, hexToLab } from "./thread-match";

/** Pieces smaller than this may be highlights in the design rather than
 *  gaps, so they are offered, never chosen unasked. */
export const SMALLEST_SURE_GAP = 4;
/** A thread this close to the background colour can be a gap the chart gave
 *  a colour of its own (CIEDE2000). */
const NEAR_BACKGROUND = 9;

export interface GapGrid {
  pixels: ArrayLike<number>;
  width: number;
  height: number;
  palette: { id: string; hex?: string }[];
  /** Palette index of stitches outside the canvas shape. */
  skip?: number;
  /** Only stitches marked 1 count (inside the border). */
  allowed?: Uint8Array | null;
  /** Stitches that can never be background, marked 1 (lettering, a border). */
  blocked?: Uint8Array | null;
}

export interface Gaps {
  /** Every gap of a fair size. */
  gaps: number[][];
  /** Tiny pieces: a gap or a highlight, for the stitcher to say. */
  specks: number[][];
  /** True when the chart itself marks these as background ("B"); false when
   *  they only share the background's thread, so may be part of the design. */
  known: boolean;
  /** Plain pale areas shut inside the design. The chart calls them white
   *  wool, and can't tell a gap between two legs from a white chest, so they
   *  are offered as one choice and never taken unasked. */
  pale: number[][];
}

function around(i: number, w: number, h: number): number[] {
  const x = i % w, y = (i - x) / w, r: number[] = [];
  if (x > 0) r.push(i - 1);
  if (x < w - 1) r.push(i + 1);
  if (y > 0) r.push(i - w);
  if (y < h - 1) r.push(i + w);
  return r;
}

/** Touching pieces of the stitches `same` groups together. */
function pieces(g: GapGrid, groupOf: (i: number) => number): { label: Int32Array; list: number[][] } {
  const n = g.width * g.height;
  const label = new Int32Array(n).fill(-1);
  const list: number[][] = [];
  for (let s = 0; s < n; s++) {
    if (label[s] !== -1) continue;
    const group = groupOf(s);
    if (group < 0) continue;
    const piece = [s];
    label[s] = list.length;
    for (let k = 0; k < piece.length; k++) {
      for (const j of around(piece[k], g.width, g.height)) {
        if (label[j] !== -1 || groupOf(j) !== group) continue;
        label[j] = list.length;
        piece.push(j);
      }
    }
    list.push(piece);
  }
  return { label, list };
}

const usable = (g: GapGrid) => (i: number) =>
  g.pixels[i] !== g.skip && (!g.allowed || g.allowed[i] === 1) && !g.blocked?.[i];

/**
 * The gaps that go with the background area `main` (suggestBackgroundCells).
 * Inside a border, `main` is the field: only gaps within the field count, not
 * the spaces in the border's own pattern.
 */
export function findGaps(g: GapGrid, main: readonly number[]): Gaps {
  const none: Gaps = { gaps: [], specks: [], known: true, pale: [] };
  if (!main.length) return none;
  const { pixels, width, height, palette } = g;
  const n = width * height, ok = usable(g);
  const mainIdx = pixels[main[0]];
  // A patterned fill is ordinary threads, so its leftover "B" pieces are the
  // gaps; otherwise they are more of what the main area is.
  const mainIsB = isBackground(palette[mainIdx]);
  let leftB = false;
  for (let i = 0; i < n && !leftB; i++) leftB = palette[pixels[i]]?.id === BACKGROUND_CODE;
  const known = mainIsB || leftB;
  const inMain = new Uint8Array(n);
  for (const i of main) inMain[i] = 1;

  // A gap is the same background, or background with no colour chosen yet. A
  // piece the stitcher has given its own background colour is left alone.
  const belongs = (p: number) => palette[p]?.id === BACKGROUND_CODE || (p === mainIdx && (mainIsB || !known));
  const { list } = pieces(g, (i) => (ok(i) && !inMain[i] && belongs(pixels[i]) ? pixels[i] : -1));

  // Does the main area reach the edge of the canvas? If not, and it is a
  // real field, it sits inside a border.
  const atEdge = (i: number) => {
    const near = around(i, width, height);
    return near.length < 4 || near.some((j) => pixels[j] === g.skip);
  };
  let within: Uint8Array | null = null;
  if (!g.allowed && main.length >= n * 0.1 && !main.some(atEdge)) {
    // Everything that can be reached from the edge without crossing the field
    // is the border; the rest is inside it.
    const outside = new Uint8Array(n);
    const q: number[] = [];
    for (let i = 0; i < n; i++) if (!inMain[i] && (pixels[i] === g.skip || atEdge(i))) { outside[i] = 1; q.push(i); }
    while (q.length) for (const j of around(q.pop()!, width, height)) if (!outside[j] && !inMain[j]) { outside[j] = 1; q.push(j); }
    within = outside;
  }
  const out: Gaps = { gaps: [], specks: [], known, pale: [] };
  // White as the canvas: the background's own shade while it has one, and
  // white once it has been filled.
  const bare = hexToLab(palette.find((p) => p.id === BACKGROUND_CODE)?.hex ?? "#FCFCFC");
  const white = palette.map((p, i) => i !== mainIdx && !!p.hex && !isBackground(p) && ciede2000(hexToLab(p.hex), bare) <= 3);
  for (const piece of pieces(g, (i) => (ok(i) && !inMain[i] && white[pixels[i]] ? pixels[i] : -1)).list)
    if (piece.length >= SMALLEST_SURE_GAP && piece.length <= Math.max(40, n * 0.1) && !(within && within[piece[0]])) out.pale.push(piece);
  for (const piece of list) {
    if (within && within[piece[0]]) continue;
    (piece.length >= SMALLEST_SURE_GAP ? out.gaps : out.specks).push(piece);
  }
  return out;
}

/** Palette entries close enough to the background to be a gap in disguise. */
function nearBackground(g: GapGrid): boolean[] {
  const bg = g.palette.find((p) => isBackground(p) && p.hex);
  if (!bg) return g.palette.map(() => false);
  const lab = hexToLab(bg.hex!);
  return g.palette.map((p, i) =>
    i !== g.skip && !!p?.hex && !isBackground(p) && ciede2000(hexToLab(p.hex), lab) <= NEAR_BACKGROUND);
}

/**
 * Where a tap was meant for. A fingertip covers several stitches when the
 * whole chart is in view, so a tap on an outline, or on the open background,
 * within `reach` stitches of a small gap means the gap. Zoomed in, `reach`
 * falls below one stitch and the tap is taken exactly.
 */
export function snapToGap(g: GapGrid, seed: number, reach: number): number {
  const r = Math.min(8, Math.floor(reach));
  if (r < 1) return seed;
  const { pixels, width, height, palette } = g;
  const ok = usable(g), n = width * height;
  // Up to a tenth of the canvas: the space under a horse is a gap too. A
  // pale thread has to be smaller, since it may be the animal's own coat.
  const small = Math.max(40, n * 0.1), smallPale = Math.max(40, n * 0.03);
  const near = nearBackground(g);
  const seen = ok;
  const isB = (i: number) => seen(i) && isBackground(palette[pixels[i]]);
  const isNear = (i: number) => seen(i) && near[pixels[i]];
  const size = new Map<number, number>();
  /** Stitches touching `s` of its own colour, counted only up to `small`. */
  const sizeOf = (s: number): number => {
    const had = size.get(s);
    if (had) return had;
    const c = pixels[s], piece = [s], got = new Set(piece);
    for (let k = 0; k < piece.length && piece.length <= small; k++)
      for (const j of around(piece[k], width, height))
        if (!got.has(j) && seen(j) && pixels[j] === c) { got.add(j); piece.push(j); }
    for (const i of piece) size.set(i, piece.length);
    return piece.length;
  };
  if (isB(seed) && sizeOf(seed) <= small) return seed;
  const nearest = (want: (i: number) => boolean, least: number, most: number): number => {
    const sx = seed % width, sy = (seed - sx) / width;
    let best = -1, bestD = Infinity;
    for (let y = Math.max(0, sy - r); y <= Math.min(height - 1, sy + r); y++)
      for (let x = Math.max(0, sx - r); x <= Math.min(width - 1, sx + r); x++) {
        const d = (x - sx) ** 2 + (y - sy) ** 2, i = y * width + x;
        if (d > r * r || d >= bestD || !want(i) || sizeOf(i) < least || sizeOf(i) > most) continue;
        best = i;
        bestD = d;
      }
    return best;
  };
  let gap = nearest(isB, SMALLEST_SURE_GAP, small);
  if (gap < 0) gap = nearest(isB, 1, small);
  if (gap >= 0) return gap;
  if (isB(seed) || isNear(seed)) return seed;
  const pale = nearest(isNear, SMALLEST_SURE_GAP, smallPale);
  return pale >= 0 ? pale : seed;
}

/**
 * What a loop drawn round part of the chart means. Returns the stitches to
 * add to, or take out of, the selection. In order:
 *   1. pieces of background, or near-background, mostly inside the loop: the
 *      gap, whole, even where the loop cut across it
 *   2. the part of the open background inside the loop, if the loop holds
 *      little else
 *   3. the single-colour area in the middle of the loop, or failing that the
 *      largest one shut in by the rest: a gap charted in another colour
 * `whole` is true when the stitches are complete areas.
 */
export function circledArea(
  g: GapGrid,
  loop: ReadonlySet<number>,
  selected: ReadonlySet<number>,
): { add: boolean; cells: number[]; whole: boolean } | null {
  const { pixels, palette } = g;
  const ok = usable(g);
  const near = nearBackground(g);
  const inside = [...loop].filter(ok);
  if (!inside.length) return null;
  const { label, list } = pieces(g, (i) => (ok(i) ? pixels[i] : -1));
  const held = new Map<number, number>();
  for (const i of inside) held.set(label[i], (held.get(label[i]) ?? 0) + 1);

  type Piece = { cells: number[]; b: boolean; near: boolean; on: boolean };
  const whole: Piece[] = [];
  for (const [l, count] of held) {
    const cells = list[l];
    if (count < cells.length * 0.55) continue;
    const p = pixels[cells[0]];
    let on = 0;
    for (const i of cells) if (selected.has(i)) on++;
    whole.push({ cells, b: isBackground(palette[p]), near: near[p], on: on * 2 > cells.length });
  }
  // The biggest gap in the loop says whether this adds or removes; the other
  // gaps of the same kind in the loop go with it. Known background counts
  // for more than a pale thread that may be fur or a highlight.
  const weight = (p: Piece) => p.cells.length * (p.b ? 2 : 1);
  const gaps = whole.filter((p) => p.b || p.near).sort((a, b) => weight(b) - weight(a));
  if (gaps.length) {
    const lead = gaps[0];
    return {
      add: !lead.on,
      whole: true,
      cells: gaps.filter((p) => p.b === lead.b && p.on === lead.on).flatMap((p) => p.cells),
    };
  }
  const ground = inside.filter((i) => isBackground(palette[pixels[i]]));
  let cx = 0, cy = 0;
  for (const i of loop) { cx += i % g.width; cy += Math.floor(i / g.width); }
  const middle = Math.round(cy / loop.size) * g.width + Math.round(cx / loop.size);
  // An outline meets the open background; what it shuts in does not.
  const shutIn = (p: Piece) => !p.cells.some((i) =>
    around(i, g.width, g.height).some((j) => isBackground(palette[pixels[j]]) || (!p.on && selected.has(j))));
  const bySize = [...whole].sort((a, b) => b.cells.length - a.cells.length);
  const best =
    bySize.find((p) => pixels[p.cells[0]] === pixels[middle] && p.cells.includes(middle)) ??
    bySize.find(shutIn) ?? bySize[0];
  if (ground.length && (!best || ground.length > inside.length * 0.5))
    return { add: ground.some((i) => !selected.has(i)), cells: ground, whole: false };
  if (best) return { add: !best.on, cells: best.cells, whole: true };
  return ground.length ? { add: ground.some((i) => !selected.has(i)), cells: ground, whole: false } : null;
}
