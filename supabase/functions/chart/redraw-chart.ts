// Turns a redrawn motif (redraw.ts) into the chart the app expects: threads
// from the chosen brand, symbols, stitch counts and sections, with the ground
// as its own "B" entry (background.ts).
import { ciede2000 } from "./chartability.ts";
import { hexToRgb, nearestPaletteIndex, NEUTRAL_SOURCE_CHROMA, pickThreadInFamily, rgbToLab, type Raw } from "./colour-match.ts";
import { BACKGROUND_CODE, BACKGROUND_SYMBOL, findBackgroundCells } from "./background.ts";
import { GROUND, redrawMotif, type Redrawn, type RedrawReport } from "./redraw.ts";
import { shadePicture, type ShadeReport } from "./shade.ts";

export type RedrawnChart = {
  width: number;
  height: number;
  palette: Array<{ id: string; name: string; family: string; hex: string }>;
  symMap: Record<string, string>;
  usage: Record<string, number>;
  sections: Array<{ name: string; paletteIndexes: number[] }>;
  pixelsRLE: Array<[number, number]>;
  confettiRemoved: number;
  despeckled: number;
};

export function toChart(drawn: Redrawn, width: number, height: number, palette: Raw[], symbols: string[]): RedrawnChart {
  const palRgb = palette.map((p) => hexToRgb(p.hex));
  const count = new Map<number, number>();
  for (const k of drawn.grid) count.set(k, (count.get(k) ?? 0) + 1);
  const out: RedrawnChart = { width, height, palette: [], symMap: {}, usage: {}, sections: [], pixelsRLE: [], confettiRemoved: 0, despeckled: 0 };
  const entryOf = new Map<number, number>(), entryOfThread = new Map<number, number>(), used = new Set<number>();
  const labs = palRgb.map((c) => rgbToLab(c[0], c[1], c[2])), groundLab = rgbToLab(...drawn.ground);
  const groundThread = pickThreadInFamily(drawn.ground, palette, palRgb, new Set());
  // A pale colour the picture tells apart from its ground (a white cup in
  // pale grey) keeps a thread that can be told apart from it too.
  const threadFor = (rgb: [number, number, number]): number => {
    const pick = pickThreadInFamily(rgb, palette, palRgb, used), l = rgbToLab(...rgb);
    if (ciede2000(l, groundLab) < 4 || ciede2000(labs[pick], labs[groundThread]) >= 4) return pick;
    const grey = Math.hypot(l[1], l[2]) < NEUTRAL_SOURCE_CHROMA, no = new Set<number>();
    labs.forEach((t, i) => { if (ciede2000(t, labs[groundThread]) < 4 || (grey && Math.hypot(t[1], t[2]) > NEUTRAL_SOURCE_CHROMA)) no.add(i); });
    const other = nearestPaletteIndex(rgb, palRgb, no);
    return ciede2000(labs[other], l) < 14 ? other : pick;
  };
  // Two colours the picture tells apart (a black eye on a dark grey face) do
  // not share a thread while there is a fair match for each.
  const taken = new Map<number, [number, number, number]>();
  const ownThread = (rgb: [number, number, number]): number => {
    const pick = threadFor(rgb), l = rgbToLab(...rgb), other = taken.get(pick);
    if (other && ciede2000(l, other) >= 8) {
      const alt = nearestPaletteIndex(rgb, palRgb, new Set([...used, groundThread]));
      if (ciede2000(labs[alt], l) < 16 && ciede2000(labs[alt], labs[pick]) >= 4) { taken.set(alt, l); return alt; }
    }
    if (!other) taken.set(pick, l);
    return pick;
  };
  // Commonest colour first, so it has first pick of the threads, after any
  // black, for which a brand has only one or two threads.
  const dark = (k: number) => { const l = rgbToLab(...drawn.colours[k])[0]; return l < 20 ? 20 - l : 0; };
  for (const [k, n] of [...count].filter(([k]) => k !== GROUND).sort((a, b) => dark(b[0]) - dark(a[0]) || b[1] - a[1])) {
    const thread = ownThread(drawn.colours[k]);
    used.add(thread);
    let e = entryOfThread.get(thread);
    if (e === undefined) {
      e = out.palette.length;
      const p = palette[thread];
      out.palette.push({ id: p.id, name: p.n, family: p.f, hex: p.hex });
      entryOfThread.set(thread, e);
      out.symMap[String(e)] = symbols[e % symbols.length];
      out.usage[String(e)] = 0;
      const sec = out.sections.find((s) => s.name === p.f);
      if (sec) sec.paletteIndexes.push(e); else out.sections.push({ name: p.f, paletteIndexes: [e] });
    }
    out.usage[String(e)] += n;
    entryOf.set(k, e);
  }
  if (count.has(GROUND)) addGround(out, entryOf, palette[groundThread].hex, count.get(GROUND)!);
  runs(out, drawn.grid, entryOf);
  return out;
}

/** The whole route: null when the picture is not one this can draw, and the main route should chart it. */
export function redrawChart(
  rgb: Uint8Array, W: number, H: number, gridW: number, gridH: number,
  palette: Raw[], symbols: string[], maxColours?: number,
): { chart: RedrawnChart | null; report: RedrawReport } {
  let { drawn, report } = redrawMotif(rgb, W, H, gridW, gridH, maxColours);
  if (!drawn) return { chart: null, report };
  let chart = toChart(drawn, gridW, gridH, palette, symbols);
  // White inside the motif is one of the colours asked for too.
  const threads = (c: RedrawnChart) => c.palette.filter((p) => p.id !== BACKGROUND_CODE).length;
  if (maxColours && maxColours > 2 && threads(chart) > maxColours) {
    const again = redrawMotif(rgb, W, H, gridW, gridH, maxColours - 1);
    if (again.drawn) { drawn = again.drawn; report = again.report; chart = toChart(drawn, gridW, gridH, palette, symbols); }
  }
  return { chart, report };
}

/**
 * Stray patches of one or two stitches for every stitch of the design. Flat
 * artwork leaves next to none. Many mean the picture was not flat after all (a
 * watercolour on white paper), and it is charted as a shaded picture instead.
 * With `soft` only those a shade off what is beside them count: the spots on a
 * trout are small too, but they stand out, as no stray of shading does.
 */
const SOFT_STRAY = 25;
export function strayShare(chart: RedrawnChart, soft = false): number {
  const { width: W, height: H } = chart, at = new Int16Array(W * H), seen = new Uint8Array(W * H);
  const labs = chart.palette.map((p) => rgbToLab(...hexToRgb(p.hex)));
  let i = 0, design = 0, stray = 0;
  for (const [k, n] of chart.pixelsRLE) { at.fill(k, i, i + n); i += n; if (chart.palette[k].id !== BACKGROUND_CODE) design += n; }
  for (let s = 0; s < at.length; s++) {
    if (seen[s]) continue;
    const p = [s]; seen[s] = 1;
    for (let q = 0; q < p.length; q++) {
      const x = p[q] % W, y = (p[q] / W) | 0;
      for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) {
        const d = (y + v) * W + x + u;
        if (x + u >= 0 && x + u < W && y + v >= 0 && y + v < H && !seen[d] && at[d] === at[s]) { seen[d] = 1; p.push(d); }
      }
    }
    if (p.length < 3 && (!soft || p.some((c) => [c % W ? c - 1 : c, c % W < W - 1 ? c + 1 : c, c - W, c + W].some((d) => d >= 0 && d < at.length && at[d] !== at[s] && ciede2000(labs[at[s]], labs[at[d]]) < SOFT_STRAY)))) stray++;
  }
  return design ? stray / design : 0;
}

/** A shaded picture (shade.ts): its threads are already chosen, so this only writes the chart out. */
export function shadeChart(
  rgb: Uint8Array, W: number, H: number, gridW: number, gridH: number,
  palette: Raw[], symbols: string[], maxColours?: number, eyes: { x: number; y: number }[] = [],
): { chart: RedrawnChart; report: ShadeReport } {
  const { shaded, report } = shadePicture(rgb, W, H, gridW, gridH, palette.map((p) => hexToRgb(p.hex)), maxColours, eyes);
  let grid = shaded.grid;
  if (shaded.ground === null) {
    const g = findBackgroundCells(Uint16Array.from(grid), gridW, gridH);
    if (g) { grid = Int16Array.from(grid); for (const c of g.cells) grid[c] = GROUND; }
    if (g) shaded.ground = shaded.threads[g.colour];
  }
  return { chart: writeChart(grid, shaded.threads, shaded.ground, gridW, gridH, palette, symbols), report };
}

function writeChart(grid: Int16Array, threads: number[], ground: number | null, width: number, height: number, palette: Raw[], symbols: string[]): RedrawnChart {
  const out: RedrawnChart = { width, height, palette: [], symMap: {}, usage: {}, sections: [], pixelsRLE: [], confettiRemoved: 0, despeckled: 0 };
  const count = new Map<number, number>(), entryOf = new Map<number, number>();
  for (const k of grid) count.set(k, (count.get(k) ?? 0) + 1);
  for (const [k, n] of [...count].filter(([k]) => k !== GROUND).sort((a, b) => b[1] - a[1])) {
    const e = out.palette.length, p = palette[threads[k]];
    out.palette.push({ id: p.id, name: p.n, family: p.f, hex: p.hex });
    out.symMap[String(e)] = symbols[e % symbols.length];
    out.usage[String(e)] = n;
    const sec = out.sections.find((s) => s.name === p.f);
    if (sec) sec.paletteIndexes.push(e); else out.sections.push({ name: p.f, paletteIndexes: [e] });
    entryOf.set(k, e);
  }
  if (count.has(GROUND)) addGround(out, entryOf, palette[ground!].hex, count.get(GROUND)!);
  runs(out, grid, entryOf);
  return out;
}

function addGround(out: RedrawnChart, entryOf: Map<number, number>, hex: string, stitches: number) {
  const e = out.palette.length;
  out.palette.push({ id: BACKGROUND_CODE, name: "Background (your choice)", family: "Background", hex });
  out.symMap[String(e)] = BACKGROUND_SYMBOL;
  out.usage[String(e)] = stitches;
  out.sections.push({ name: "Background", paletteIndexes: [e] });
  entryOf.set(GROUND, e);
}

function runs(out: RedrawnChart, grid: ArrayLike<number>, entryOf: Map<number, number>) {
  for (let i = 0; i < grid.length; i++) {
    const e = entryOf.get(grid[i])!, last = out.pixelsRLE[out.pixelsRLE.length - 1];
    if (last && last[0] === e) last[1]++; else out.pixelsRLE.push([e, 1]);
  }
}
