// Turns a redrawn motif (redraw.ts) into the chart the app expects: threads
// from the chosen brand, symbols, stitch counts and sections, with the ground
// as its own "B" entry (background.ts).
import { ciede2000 } from "./chartability.ts";
import { hexToRgb, nearestPaletteIndex, NEUTRAL_SOURCE_CHROMA, pickThreadInFamily, rgbToLab, type Raw } from "./colour-match.ts";
import { BACKGROUND_CODE, BACKGROUND_SYMBOL } from "./background.ts";
import { GROUND, redrawMotif, type Redrawn, type RedrawReport } from "./redraw.ts";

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
  if (count.has(GROUND)) {
    const e = out.palette.length, p = palette[groundThread];
    out.palette.push({ id: BACKGROUND_CODE, name: "Background (your choice)", family: "Background", hex: p.hex });
    out.symMap[String(e)] = BACKGROUND_SYMBOL;
    out.usage[String(e)] = count.get(GROUND)!;
    out.sections.push({ name: "Background", paletteIndexes: [e] });
    entryOf.set(GROUND, e);
  }
  for (const k of drawn.grid) {
    const e = entryOf.get(k)!, last = out.pixelsRLE[out.pixelsRLE.length - 1];
    if (last && last[0] === e) last[1]++; else out.pixelsRLE.push([e, 1]);
  }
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
