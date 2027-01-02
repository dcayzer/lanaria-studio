// Chart data: the saved shape of a stitch chart and the pure helpers that build
// and change it. No React here, so libraries and tests can use it directly.
// (Moved out of StitchChart.tsx unchanged; StitchChart re-exports the public
// parts so existing imports keep working.)

import type { MotifSizeName } from "@/lib/motif-sizes";
import type { ThreadColor } from "@/data/threadPalettes";
import { NOT_STITCHABLE } from "@/lib/canvas-shape-mask";
import type { StitchLayer } from "@/lib/stitch-types";
import { applyStitch, decodeStitchLayer, isBargelloStitch } from "@/lib/stitch-types";
import { fillAreaSlots, type PatternId, type PatternSize } from "@/lib/fill-patterns";
import { bargelloAnchor, bargelloAt, bargelloStitchId, findBargello, parseBargelloStitchId, scaleBargello } from "@/lib/bargello";
import {
  backgroundEntry,
  isBackground,
  symbolForEntry,
  unchosenBackgroundEntry,
} from "@/lib/background";

export type ChartPaletteEntry = {
  id: string;
  name: string;
  family?: string;
  hex: string;
};

export type ChartSection = {
  name: string;
  paletteIndexes: number[];
};

export type ChartData = {
  width: number;
  height: number;
  palette: ChartPaletteEntry[];
  symMap: Record<string, string> | string[];
  usage: Record<string, number> | number[];
  sections: ChartSection[];
  pixelsRLE: Array<[number, number]>;
  /** Decorative stitch areas (stitch-types.ts); absent = all tent stitch. */
  stitchLayer?: StitchLayer;
  /** The last patterned or plain fill used for the background, with the
   *  Bargello anchor it was laid from, so more stitches can join the same
   *  background later ("Make background") without breaking the pattern. */
  backgroundFill?: FillSpec;
  /** Which stitches that fill covers, under the design as well, so the
   *  Background tool finds the whole background again (background-apply.ts). */
  backgroundArea?: Array<[number, number]>;
  /** Lines stitched over the top (backstitch / outlines), for faces,
   *  lettering and fine detail. Absent = none. */
  lines?: ChartLine[];
  /** Symbols chosen by hand, by thread code. They win over the generated
   *  symMap, and survive edits that rebuild the palette. */
  symbolChoices?: Record<string, string>;
};

/** One outline worked over the stitches: a run of straight stitches from
 *  hole to hole. Points are canvas holes, [x0, y0, x1, y1, ...], where hole
 *  (0, 0) is the top-left corner of stitch (0, 0). The thread is stored on
 *  the line, apart from the chart's palette, so outlines never change the
 *  colours of the stitches underneath. */
export type ChartLine = { id: string; name: string; hex: string; pts: number[] };

/** A positioned grid on the canvas, for hit-testing/dragging. Deliberately
 *  generic -- StitchChart still doesn't know what a "motif" IS (no library,
 *  no Supabase, no brand); it only knows this is a grid of thread codes at an
 *  offset, exactly the same decoupling Tile Fill already uses. */
export type PlacedMotifView = {
  id: string;
  name: string;
  cells: string[][];
  width: number;
  height: number;
  offset: { x: number; y: number };
  scale: number;
  /** Size control value: 1..10 enlarged, 0/-1/-2 = 1/2, 1/3, 1/4. */
  sizeStep?: number;
  keepBackground?: boolean;
  /** The sizes it comes in, smallest first, when there is more than one. */
  sizes?: MotifSizeName[];
  size?: MotifSizeName;
  /** Lettering or a monogram, shown with the motifs so it can be moved. */
  lettering?: boolean;
};

// Bargello patterns live in bargello.ts (upright stitches); re-exported here
// for existing imports.
export { BARGELLO_PATTERNS } from "@/lib/bargello";

export type FillSpec =
  | { type: "solid"; colours: ThreadColor[] }
  | {
      type: "stripes";
      colours: ThreadColor[];
      stripeWidth: number;
      orientation: "horizontal" | "vertical";
    }
  | {
      type: "bargello"; colours: ThreadColor[]; patternId: string; /** 1 = as designed; 2+ = larger */ scale?: number;
      /** Where the pattern is laid from; set by the first fill so later fills line up. */
      anchor?: { ox: number; oy: number };
    }
  | { type: "gingham"; colours: ThreadColor[]; blockSize: number }
  | { type: "pattern"; colours: ThreadColor[]; pattern: PatternId; size: PatternSize };

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
export function expandRLE(rle: Array<[number, number]>, total: number): Uint16Array {
  const out = new Uint16Array(total);
  let i = 0;
  for (const [idx, len] of rle) {
    for (let n = 0; n < len && i < total; n++) out[i++] = idx;
  }
  return out;
}

export function symbolFor(symMap: ChartData["symMap"], idx: number, paletteId: string): string {
  if (Array.isArray(symMap)) return symMap[idx] ?? "";
  return symMap[paletteId] ?? symMap[String(idx)] ?? "";
}

export function usageFor(usage: ChartData["usage"], idx: number, paletteId: string): number {
  if (Array.isArray(usage)) return usage[idx] ?? 0;
  return usage[paletteId] ?? usage[String(idx)] ?? 0;
}

export function normalizeMap<T>(
  src: Record<string, T> | T[],
  length: number,
  fallback: T,
): Record<string, T> {
  const out: Record<string, T> = {};
  for (let i = 0; i < length; i++) {
    if (Array.isArray(src)) out[String(i)] = src[i] ?? fallback;
    else out[String(i)] = src[String(i)] ?? fallback;
  }
  return out;
}

// Rebuild palette / usage / symbols / sections / RLE from a flat index array.
export function rebuildChart(
  width: number,
  height: number,
  oldPalette: ChartPaletteEntry[],
  pxIdx: Uint16Array,
): Pick<ChartData, "palette" | "usage" | "symMap" | "sections" | "pixelsRLE" | "width" | "height"> {
  // first-seen order in pxIdx → new palette
  const seen = new Map<number, number>(); // oldIdx → newIdx
  const newPalette: ChartPaletteEntry[] = [];
  for (let i = 0; i < pxIdx.length; i++) {
    const oi = pxIdx[i];
    if (!seen.has(oi)) {
      seen.set(oi, newPalette.length);
      newPalette.push(oldPalette[oi]);
    }
  }
  const usage: Record<string, number> = {};
  for (let i = 0; i < pxIdx.length; i++) {
    const ni = seen.get(pxIdx[i])!;
    usage[String(ni)] = (usage[String(ni)] ?? 0) + 1;
  }
  const symMap: Record<string, string> = {};
  newPalette.forEach((p, i) => {
    symMap[String(i)] = symbolForEntry(p, i);
  });
  const sectionMap = new Map<string, number[]>();
  newPalette.forEach((p, i) => {
    const fam = p.family ?? "Other";
    const list = sectionMap.get(fam) ?? [];
    list.push(i);
    sectionMap.set(fam, list);
  });
  const sections = [...sectionMap.entries()].map(([name, paletteIndexes]) => ({
    name,
    paletteIndexes,
  }));
  const pixelsRLE: Array<[number, number]> = [];
  if (pxIdx.length > 0) {
    let runIdx = seen.get(pxIdx[0])!;
    let runLen = 1;
    for (let i = 1; i < pxIdx.length; i++) {
      const ni = seen.get(pxIdx[i])!;
      if (ni === runIdx) runLen++;
      else {
        pixelsRLE.push([runIdx, runLen]);
        runIdx = ni;
        runLen = 1;
      }
    }
    pixelsRLE.push([runIdx, runLen]);
  }
  return { width, height, palette: newPalette, usage, symMap, sections, pixelsRLE };
}

export function threadToEntry(c: ThreadColor): ChartPaletteEntry {
  return { id: c.code, name: c.name, family: c.family, hex: c.hex };
}

// Build a blank chart of `width × height` stitches, all filled with a single
// thread colour. Produces the same ChartData shape the chart edge function
// returns, so all existing chart tools work on it unchanged.
export function buildBlankChart(width: number, height: number, fill: ThreadColor): ChartData {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const total = w * h;
  const pxIdx = new Uint16Array(total); // all zeros → palette[0]
  // A blank canvas is all background: its own "B" entry, shown in the
  // suggested ivory until the stitcher chooses a colour.
  const entry = unchosenBackgroundEntry(fill.hex);
  const chart = rebuildChart(w, h, [entry], pxIdx) as ChartData;
  return { ...chart, sections: [{ name: "Background", paletteIndexes: [0] }] };
}

// Swap one palette entry for another colour across the whole chart (with merge).
export function replaceColor(chart: ChartData, oldIdx: number, newColor: ThreadColor): ChartData {
  // The background keeps its own entry and its "B" whatever colour it is
  // given; it never merges into a design thread of the same colour.
  if (isBackground(chart.palette[oldIdx])) {
    const entry = backgroundEntry(newColor);
    if (chart.palette[oldIdx].id === entry.id) return chart;
    return {
      ...chart,
      palette: chart.palette.map((p, i) => (i === oldIdx ? entry : p)),
    };
  }
  const existingNewIdx = chart.palette.findIndex((p) => p.id === newColor.code);
  if (existingNewIdx === oldIdx) return chart;

  const usageObj = normalizeMap<number>(chart.usage, chart.palette.length, 0);
  const symObj = normalizeMap<string>(chart.symMap, chart.palette.length, "");

  let newPalette: ChartPaletteEntry[];
  let oldToNew: number[];

  if (existingNewIdx >= 0) {
    newPalette = chart.palette.filter((_, i) => i !== oldIdx);
    const survivorNewIdx = existingNewIdx > oldIdx ? existingNewIdx - 1 : existingNewIdx;
    oldToNew = chart.palette.map((_, i) => {
      if (i === oldIdx) return survivorNewIdx;
      return i < oldIdx ? i : i - 1;
    });
  } else {
    newPalette = chart.palette.map((p, i) => (i === oldIdx ? threadToEntry(newColor) : p));
    oldToNew = chart.palette.map((_, i) => i);
  }

  const newUsage: Record<string, number> = {};
  const newSym: Record<string, string> = {};
  for (let i = 0; i < chart.palette.length; i++) {
    if (existingNewIdx >= 0 && i === oldIdx) continue;
    const ni = oldToNew[i];
    if (newSym[String(ni)] === undefined) newSym[String(ni)] = symObj[i] ?? "";
  }
  for (let i = 0; i < chart.palette.length; i++) {
    const ni = oldToNew[i];
    newUsage[String(ni)] = (newUsage[String(ni)] ?? 0) + (usageObj[i] ?? 0);
    if (newSym[String(ni)] === undefined) newSym[String(ni)] = symObj[i] ?? "";
  }

  const sectionMap = new Map<string, number[]>();
  newPalette.forEach((p, i) => {
    const fam = p.family ?? "Other";
    const list = sectionMap.get(fam) ?? [];
    list.push(i);
    sectionMap.set(fam, list);
  });
  const sections = [...sectionMap.entries()].map(([name, paletteIndexes]) => ({
    name,
    paletteIndexes,
  }));

  const newRLE: Array<[number, number]> = [];
  for (const [idx, len] of chart.pixelsRLE) {
    const ni = oldToNew[idx];
    const last = newRLE[newRLE.length - 1];
    if (last && last[0] === ni) last[1] += len;
    else newRLE.push([ni, len]);
  }

  return {
    ...chart,
    palette: newPalette,
    usage: newUsage,
    symMap: newSym,
    sections,
    pixelsRLE: newRLE,
  };
}

// Apply a background fill over a mask of stitch indexes. Mirrors prototype's

// applyBackgroundFill: works in flat-pixel space then rebuilds chart metadata.
export function applyBackgroundFill(
  chart: ChartData,
  mask: Set<number>,
  fill: FillSpec,
): ChartData {
  const cols = (fill.colours || []).filter(Boolean);
  if (cols.length === 0 || mask.size === 0) return chart;

  const { width, height } = chart;
  const total = width * height;
  const pxIdx = expandRLE(chart.pixelsRLE, total);

  // Map ThreadColors to existing-or-appended palette indexes.
  const palette = chart.palette.slice();
  const colorIdx = (c: ThreadColor): number => {
    const existing = palette.findIndex((p) => p.id === c.code);
    if (existing >= 0) return existing;
    palette.push(threadToEntry(c));
    return palette.length - 1;
  };
  const colIdxs = cols.map(colorIdx);
  let recorded: FillSpec = fill;
  // Other fills over a bargello area go back to tent stitch there.
  let stitchLayer = chart.stitchLayer;
  if (fill.type !== "bargello") {
    const layer = decodeStitchLayer(chart.stitchLayer, width, height);
    if (layer?.kinds.some(isBargelloStitch)) {
      const back = [...mask].filter((i) => layer.cells[i] && isBargelloStitch(layer.kinds[layer.cells[i] - 1]));
      if (back.length) stitchLayer = applyStitch(chart.stitchLayer, width, height, back, "tent");
    }
  }

  if (fill.type === "solid") {
    for (const idx of mask) pxIdx[idx] = colIdxs[0];
  } else if (fill.type === "stripes") {
    const w = Math.max(1, fill.stripeWidth || 4);
    for (const idx of mask) {
      const row = Math.floor(idx / width);
      const col = idx % width;
      const band = fill.orientation === "vertical" ? Math.floor(col / w) : Math.floor(row / w);
      pxIdx[idx] = colIdxs[band % colIdxs.length];
    }
  } else if (fill.type === "bargello") {
    // Upright stitches: each square takes the colour of the stitch covering
    // it, and the area is marked with the pattern's stitch so the chart, the
    // stitch guide and the PDF show the long stitches.
    const scale = Math.max(1, Math.round(fill.scale ?? 1));
    const pattern = scaleBargello(findBargello(fill.patternId), scale);
    const { ox, oy } = fill.anchor ?? bargelloAnchor(pattern, mask, width);
    recorded = { ...fill, anchor: { ox, oy } };
    const n = colIdxs.length;
    for (const idx of mask) {
      const { slot } = bargelloAt(pattern, (idx % width) - ox, Math.floor(idx / width) - oy);
      pxIdx[idx] = colIdxs[((slot % n) + n) % n];
    }
    stitchLayer = applyStitch(chart.stitchLayer, width, height, mask, bargelloStitchId(findBargello(fill.patternId), ox, oy, scale));
  } else if (fill.type === "gingham") {
    // Classic woven check: two perpendicular bands of "main" alternating with
    // "base" every blockSize stitches. Base+base -> lightest (colIdxs[0]),
    // one band main -> the blend (colIdxs[1]), both bands main -> full main
    // (colIdxs[2]) -- the exact structure of Delaney's own charted gingham
    // motif (4-stitch blocks, Appletons 338/335/331 as base/blend/main).
    const bs = Math.max(1, fill.blockSize || 4);
    for (const idx of mask) {
      const row = Math.floor(idx / width);
      const col = idx % width;
      const hMain = Math.floor(col / bs) % 2 === 1;
      const vMain = Math.floor(row / bs) % 2 === 1;
      const toneIdx = hMain && vMain ? 2 : hMain || vMain ? 1 : 0;
      pxIdx[idx] = colIdxs[Math.min(toneIdx, colIdxs.length - 1)];
    }
  } else if (fill.type === "pattern") {
    const slots = fillAreaSlots(fill.pattern, fill.size, mask, width, height);
    for (const idx of mask) pxIdx[idx] = colIdxs[Math.min(Math.max(0, slots[idx]), colIdxs.length - 1)];
  }

  return { ...chart, ...rebuildChart(width, height, palette, pxIdx), stitchLayer, backgroundFill: recorded };
}

/**
 * The Bargello background a chart already has, read back from its stitch
 * layer (pattern and anchor are saved there for the stitch guide and PDF)
 * and its stitches (which thread each shade of the pattern uses). Lets
 * "Make background" continue the pattern in a design reopened later.
 */
export function backgroundFillFromChart(chart: ChartData): FillSpec | null {
  const { width, height } = chart;
  const layer = decodeStitchLayer(chart.stitchLayer, width, height);
  if (!layer) return null;
  // The bargello kind covering most stitches.
  const counts = new Map<number, number>();
  layer.cells.forEach((v) => { if (v && isBargelloStitch(layer.kinds[v - 1])) counts.set(v, (counts.get(v) ?? 0) + 1); });
  let kind = 0, most = 0;
  for (const [v, n] of counts) if (n > most) { most = n; kind = v; }
  if (!kind) return null;
  const id = layer.kinds[kind - 1];
  const parsed = parseBargelloStitchId(id);
  const m = /^bargello:([a-z0-9-]+):\d+:\d+(?::(\d+))?$/.exec(id);
  if (!parsed || !m) return null;
  const px = expandRLE(chart.pixelsRLE, width * height);
  // Pattern shade -> thread votes. Shades can be negative: the saved anchor
  // is the start position wrapped into one repeat.
  const votes = new Map<number, Map<number, number>>();
  for (let i = 0; i < px.length; i++) {
    if (layer.cells[i] !== kind) continue;
    const { slot } = bargelloAt(parsed.pattern, (i % width) - parsed.ox, Math.floor(i / width) - parsed.oy);
    let v = votes.get(slot);
    if (!v) { v = new Map(); votes.set(slot, v); }
    v.set(px[i], (v.get(px[i]) ?? 0) + 1);
  }
  if (!votes.size) return null;
  const minS = Math.min(...votes.keys()), maxS = Math.max(...votes.keys());
  const seen: (ThreadColor | null)[] = [];
  for (let s = minS; s <= maxS; s++) {
    const v = votes.get(s);
    if (!v) { seen.push(null); continue; }
    let best = -1, top = 0;
    for (const [p, c] of v) if (c > top) { top = c; best = p; }
    const e = chart.palette[best];
    if (!e) return null;
    seen.push({ code: e.id, name: e.name ?? e.id, family: e.family ?? "Other", hex: e.hex } as ThreadColor);
  }
  // The fill gives shade s the thread s mod n; find n from the shades seen.
  const fits = (k: number) => {
    if (k < 2) return false;
    for (let s = 0; s < seen.length; s++) {
      const a = seen[s], b = seen[s % k];
      if (a && (!b || a.code !== b.code)) return false;
    }
    for (let s = 0; s < k; s++) if (!seen[s]) return false;
    return true;
  };
  let n = 0;
  for (let k = 2; k <= seen.length && !n; k++) if (fits(k)) n = k;
  if (!n) return null;
  // seen[t] is shade minS + t; colours[c] must be the thread of shade c.
  const colours = Array.from({ length: n }, (_, c) => seen[(((c - minS) % n) + n) % n]) as ThreadColor[];
  if (colours.some((c) => !c)) return null;
  if (colours.length < 2) return null;
  return { type: "bargello", colours, patternId: m[1], scale: m[2] ? +m[2] : 1, anchor: { ox: parsed.ox, oy: parsed.oy } };
}
