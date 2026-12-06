// Chart data: the saved shape of a stitch chart and the pure helpers that build
// and change it. No React here, so libraries and tests can use it directly.
// (Moved out of StitchChart.tsx unchanged; StitchChart re-exports the public
// parts so existing imports keep working.)

import type { ThreadColor } from "@/data/threadPalettes";
import { NOT_STITCHABLE } from "@/lib/canvas-shape-mask";
import type { StitchLayer } from "@/lib/stitch-types";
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
};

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
};

// ─────────────────────────────────────────────────────────────────────────────
// Bargello patterns — numeric step progressions (matches prototype exactly).
// ─────────────────────────────────────────────────────────────────────────────
export const BARGELLO_PATTERNS = [
  {
    id: "flame",
    name: "Classic Flame",
    steps: [1, 1, 1, 1, 2, 2, 2, 2, 1, 1, 1, 1, -1, -1, -1, -1, -2, -2, -2, -2, -1, -1, -1, -1],
    bandHeight: 4,
  },
  { id: "peaks", name: "Sharp Peaks", steps: [2, 2, 2, 2, 2, -2, -2, -2, -2, -2], bandHeight: 3 },
  {
    id: "gentlewave",
    name: "Gentle Wave",
    steps: [1, 1, 1, 0, 1, 1, 1, 0, -1, -1, -1, 0, -1, -1, -1, 0],
    bandHeight: 5,
  },
  { id: "pinnacle", name: "Pinnacle", steps: [1, 2, 3, 2, 1, -1, -2, -3, -2, -1], bandHeight: 3 },
] as const;

export function bargelloColumnOffsets(
  pattern: { steps: readonly number[] },
  width: number,
): number[] {
  const steps = pattern.steps;
  const n = steps.length;
  const offsets = new Array<number>(width);
  let cum = 0;
  for (let col = 0; col < width; col++) {
    offsets[col] = cum;
    cum += steps[col % n];
  }
  const min = Math.min(...offsets);
  for (let col = 0; col < width; col++) offsets[col] -= min;
  return offsets;
}

export type FillSpec =
  | { type: "solid"; colours: ThreadColor[] }
  | {
      type: "stripes";
      colours: ThreadColor[];
      stripeWidth: number;
      orientation: "horizontal" | "vertical";
    }
  | { type: "bargello"; colours: ThreadColor[]; patternId: string }
  | { type: "gingham"; colours: ThreadColor[]; blockSize: number };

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
    const pattern = BARGELLO_PATTERNS.find((p) => p.id === fill.patternId) ?? BARGELLO_PATTERNS[0];
    const offsets = bargelloColumnOffsets(pattern, width);
    const bh = pattern.bandHeight;
    for (const idx of mask) {
      const row = Math.floor(idx / width);
      const col = idx % width;
      const band = Math.floor((row + offsets[col]) / bh);
      pxIdx[idx] = colIdxs[((band % colIdxs.length) + colIdxs.length) % colIdxs.length];
    }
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
  }

  return { ...chart, ...rebuildChart(width, height, palette, pxIdx) };
}
