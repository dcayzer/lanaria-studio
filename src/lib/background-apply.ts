// Changing the background without lifting the design off it.
//
// The chart is layers: the stitches underneath, and the picture, motifs,
// border and lettering on top. The Background tool works on the chart as it
// looks, and this puts what was chosen into the right layers:
//   - the stitches that show take the fill
//   - so do the background stitches hidden beneath the design, so nothing
//     old shows if a motif is moved later
//   - where a gap is part of a motif (the space between a duck's legs, kept
//     as white wool), the motif is opened there so the background shows
//     through
// What was filled is kept with the chart, so the whole background can be
// found and changed again at any time. (Delaney, 2 Jan 2027: the old way took
// the picture away while filling, and found one colour of a plaid afterwards.)

import { BACKGROUND_CODE } from "./background";
import { applyBackgroundFill, expandRLE, type ChartData, type FillSpec } from "./chart-data";
import type { Layer } from "./layer-model";
import { decodeStitchLayer, encodeStitchLayer, isBargelloStitch, type StitchLayer } from "./stitch-types";

const near = (i: number, w: number, h: number): number[] => {
  const x = i % w, y = (i - x) / w, r: number[] = [];
  if (x > 0) r.push(i - 1);
  if (x < w - 1) r.push(i + 1);
  if (y > 0) r.push(i - w);
  if (y < h - 1) r.push(i + w);
  return r;
};

/** The topmost layer showing at each stitch (index into `layers`), -1 where
 *  the stitches underneath show. */
export function topLayer(layers: readonly Layer[], w: number, h: number, sentinel: string): Int16Array {
  const out = new Int16Array(w * h).fill(-1);
  layers.forEach((l, k) => {
    for (let r = 0; r < l.height; r++) for (let c = 0; c < l.width; c++) {
      if (l.cells[r][c] === sentinel) continue;
      for (let dy = 0; dy < l.scale; dy++) for (let dx = 0; dx < l.scale; dx++) {
        const x = l.offset.x + c * l.scale + dx, y = l.offset.y + r * l.scale + dy;
        if (x >= 0 && y >= 0 && x < w && y < h) out[y * w + x] = k;
      }
    }
  });
  return out;
}

/** Stitches the Background tool must leave alone: the border and lettering. */
export function blockedStitches(layers: readonly Layer[], w: number, h: number, sentinel: string): Uint8Array {
  const top = topLayer(layers, w, h, sentinel);
  return Uint8Array.from(top, (k) => (k >= 0 && (layers[k].kind === "border" || layers[k].id === "text" || layers[k].id === "mono") ? 1 : 0));
}

export function packArea(cells: ReadonlySet<number>, n: number): Array<[number, number]> {
  const rle: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const v = cells.has(i) ? 1 : 0, last = rle[rle.length - 1];
    if (last && last[0] === v) last[1]++;
    else rle.push([v, 1]);
  }
  return rle;
}
export function unpackArea(rle: Array<[number, number]> | undefined, n: number): Set<number> | null {
  if (!rle?.length || rle.reduce((a, [, c]) => a + c, 0) !== n) return null;
  const out = new Set<number>();
  let i = 0;
  for (const [v, c] of rle) { if (v) for (let k = i; k < i + c; k++) out.add(k); i += c; }
  return out;
}

const codes = (c: ChartData) => {
  const px = expandRLE(c.pixelsRLE, c.width * c.height);
  return Array.from(px, (v) => c.palette[v]?.id ?? "");
};

/**
 * The background the chart already has, as it shows: its stitches and its
 * fill. Null when none has been applied. Stitches since painted another
 * colour are left out.
 */
export function currentBackground(
  base: ChartData, shown: ChartData, layers: readonly Layer[], sentinel: string,
): { cells: Set<number>; fill: FillSpec } | null {
  const fill = base.backgroundFill;
  const { width: w, height: h } = base, n = w * h;
  if (!fill || shown.width !== w || shown.height !== h) return null;
  const top = topLayer(layers, w, h, sentinel);
  const now = codes(shown), threads = new Set(fill.colours.map((c) => c.code));
  const area = unpackArea(base.backgroundArea, n) ?? inferArea(base, fill);
  const cells = new Set<number>();
  for (const i of area) if (top[i] < 0 && threads.has(now[i])) cells.add(i);
  return cells.size >= 12 ? { cells, fill } : null;
}

/** For a background filled before its area was kept: the stitches that are
 *  exactly where the pattern would put them, in patches big enough not to be
 *  chance. */
function inferArea(base: ChartData, fill: FillSpec): Set<number> {
  const { width: w, height: h } = base, n = w * h;
  const all = new Set(Array.from({ length: n }, (_, i) => i));
  const have = codes(base), want = codes(applyBackgroundFill(base, all, fill));
  const seen = new Uint8Array(n), out = new Set<number>();
  for (let s = 0; s < n; s++) {
    if (seen[s] || have[s] !== want[s]) continue;
    const piece = [s];
    seen[s] = 1;
    for (let k = 0; k < piece.length; k++) for (const j of near(piece[k], w, h))
      if (!seen[j] && have[j] === want[j]) { seen[j] = 1; piece.push(j); }
    if (piece.length >= Math.max(12, n * 0.005)) for (const i of piece) out.add(i);
  }
  // A dot or flower clipped by the design was left out whole, so it doesn't
  // match: small patches beside the background in its own threads go with it.
  const threads = new Set(fill.colours.map((c) => c.code));
  for (let s = 0; s < n && out.size; s++) {
    if (seen[s] === 1 || have[s] === want[s] || !threads.has(have[s])) continue;
    const piece = [s];
    let beside = false;
    seen[s] = 1;
    for (let k = 0; k < piece.length; k++) for (const j of near(piece[k], w, h)) {
      if (out.has(j)) beside = true;
      if (!seen[j] && have[j] !== want[j] && threads.has(have[j])) { seen[j] = 1; piece.push(j); }
    }
    if (beside && piece.length <= 60) for (const i of piece) out.add(i);
  }
  return out;
}

/**
 * Fills `cells` (as they show on the chart) with `fill`. Returns the new
 * stitches underneath, and for each motif the stitches of it to open so the
 * background shows through, as "row:col" of the layer's own cells.
 */
export function fillBackground(
  base: ChartData, layers: readonly Layer[], sentinel: string, cells: ReadonlySet<number>, fill: FillSpec,
): { base: ChartData; open: Map<string, Set<string>> } {
  const { width: w, height: h } = base, n = w * h;
  const top = topLayer(layers, w, h, sentinel);
  const open = new Map<string, Set<string>>();
  const showing = new Set<number>();
  for (const i of cells) {
    if (top[i] >= 0) {
      const l = layers[top[i]];
      if (!l.id.startsWith("placed-")) continue; // the border and lettering stay
      // Every motif there is opened, not only the top one.
      const x = i % w, y = Math.floor(i / w);
      for (const m of layers) {
        if (!m.id.startsWith("placed-")) continue;
        const c = Math.floor((x - m.offset.x) / m.scale), r = Math.floor((y - m.offset.y) / m.scale);
        if (r < 0 || c < 0 || r >= m.height || c >= m.width || m.cells[r][c] === sentinel) continue;
        let set = open.get(m.id);
        if (!set) open.set(m.id, (set = new Set()));
        set.add(`${r}:${c}`);
      }
    }
    showing.add(i);
  }

  // Hidden stitches go with the nearest one that shows, if they were
  // background too: the same as what is being filled, or filled before.
  const have = codes(base);
  const old = unpackArea(base.backgroundArea, n);
  const same = new Set<string>([BACKGROUND_CODE]);
  for (const i of showing) if (top[i] < 0) same.add(have[i]);
  const side = new Uint8Array(n); // 1 = goes with the fill, 2 = doesn't
  let q: number[] = [];
  for (let i = 0; i < n; i++) if (top[i] < 0 || showing.has(i)) { side[i] = showing.has(i) ? 1 : 2; q.push(i); }
  const whole = new Set(showing);
  while (q.length) {
    const next: number[] = [];
    for (const i of q) for (const j of near(i, w, h)) {
      if (side[j]) continue;
      side[j] = side[i];
      if (side[j] === 1 && (same.has(have[j]) || old?.has(j))) whole.add(j);
      next.push(j);
    }
    q = next;
  }
  // The stitches that show are laid out by themselves, so a pattern's motifs
  // stay whole round the design; those beneath are filled first.
  const under = applyBackgroundFill(base, whole, fill);
  const filled = applyBackgroundFill(under, showing, under.backgroundFill ?? fill);
  return { base: { ...filled, backgroundArea: packArea(whole, n) }, open };
}

/** The decorative stitches as they show: a Bargello background's upright
 *  stitches stop where the design covers them. */
export function hideBargelloUnder(
  layer: StitchLayer | undefined, hidden: Uint8Array, w: number, h: number,
): StitchLayer | undefined {
  if (!layer?.kinds.some(isBargelloStitch)) return layer;
  const d = decodeStitchLayer(layer, w, h);
  if (!d) return layer;
  for (let i = 0; i < d.cells.length; i++) if (hidden[i] && d.cells[i] && isBargelloStitch(d.kinds[d.cells[i] - 1])) d.cells[i] = 0;
  return encodeStitchLayer(d.kinds, d.cells);
}
/** Puts back the upright stitches `hideBargelloUnder` left off, from the
 *  stitches underneath (`under`), so they are there if the design moves. */
export function restoreBargelloUnder(
  layer: StitchLayer | undefined, under: StitchLayer | undefined, hidden: Uint8Array, w: number, h: number,
): StitchLayer | undefined {
  if (!under?.kinds.some(isBargelloStitch)) return layer;
  const old = decodeStitchLayer(under, w, h);
  if (!old) return layer;
  const now = decodeStitchLayer(layer, w, h) ?? { kinds: [] as string[], cells: new Uint8Array(w * h) };
  const kinds = now.kinds.slice();
  for (let i = 0; i < w * h; i++) {
    const v = old.cells[i];
    if (!hidden[i] || now.cells[i] || !v || !isBargelloStitch(old.kinds[v - 1])) continue;
    let at = kinds.indexOf(old.kinds[v - 1]);
    if (at < 0) { kinds.push(old.kinds[v - 1]); at = kinds.length - 1; }
    now.cells[i] = at + 1;
  }
  return encodeStitchLayer(kinds, now.cells);
}

/** A motif with `holes` ("row:col" of it as drawn) opened. `cells` are its
 *  own, before it was turned (`rotation`) or shrunk (`shrink`). */
export function openMotif(
  cells: string[][], holes: ReadonlySet<string>, rotation: number, shrink: number, sentinel: string,
): string[][] {
  const out = cells.map((r) => r.slice());
  const nh = cells.length, nw = cells[0]?.length ?? 0, k = Math.max(1, Math.round(shrink));
  // As drawn, before turning: a shrunk motif has one stitch for each k x k.
  const sh = Math.ceil(nh / k), sw = Math.ceil(nw / k);
  for (const key of holes) {
    const [r, c] = key.split(":").map(Number);
    const [y, x] =
      rotation === 0 ? [r, c] : rotation === 180 ? [sh - 1 - r, sw - 1 - c] : rotation === 90 ? [sh - 1 - c, r] : [c, sw - 1 - r];
    for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++)
      if (out[y * k + dy]?.[x * k + dx] !== undefined) out[y * k + dy][x * k + dx] = sentinel;
  }
  return out;
}
