// Lettering on a chart is rebuilt from its settings every time the chart is
// put together. If the stitcher edits it on the chart itself (resizes it
// with Select, moves it, paints over it), rebuilding would draw the original
// back underneath. This keeps what the stitcher left as ordinary stitches
// and reports which lettering layers should stop being drawn.

import type { ChartData, ChartPaletteEntry } from "@/components/StitchChart";
import { chartToCodeGrid, codeGridToChart } from "@/lib/chart-layer-compositor";
import type { Layer } from "@/lib/layer-model";

export function bakeEditedLettering(
  base: ChartData,
  lastComposite: ChartData,
  edited: ChartData,
  layers: readonly Layer[],
  sentinel: string,
  letteringIds: readonly string[],
): { base: ChartData; ids: string[] } {
  if (edited.width !== lastComposite.width || edited.height !== lastComposite.height) return { base, ids: [] };
  const before = chartToCodeGrid(lastComposite);
  const after = chartToCodeGrid(edited);
  let grid: string[][] | null = null;
  const ids: string[] = [];
  for (const l of layers) {
    if (!letteringIds.includes(l.id)) continue;
    const spots: Array<[number, number]> = [];
    let changed = false;
    for (let r = 0; r < l.height; r++)
      for (let c = 0; c < l.width; c++) {
        if (l.cells[r][c] === sentinel) continue;
        for (let dy = 0; dy < l.scale; dy++)
          for (let dx = 0; dx < l.scale; dx++) {
            const X = l.offset.x + c * l.scale + dx, Y = l.offset.y + r * l.scale + dy;
            if (Y < 0 || X < 0 || Y >= after.length || X >= after[0].length) continue;
            spots.push([X, Y]);
            if (before[Y][X] !== after[Y][X]) changed = true;
          }
      }
    if (!changed) continue;
    grid ??= chartToCodeGrid(base);
    for (const [X, Y] of spots) grid[Y][X] = after[Y][X];
    ids.push(l.id);
  }
  if (!grid) return { base, ids };
  const byCode = new Map<string, ChartPaletteEntry>();
  for (const p of base.palette) byCode.set(p.id, p);
  for (const p of edited.palette) if (!byCode.has(p.id)) byCode.set(p.id, p);
  return { base: codeGridToChart(grid, (code) => byCode.get(code)!), ids };
}

// Edits that land on live lettering (a background fill passing under it,
// say) go into the stitches underneath; the lettering stays its own layer
// and keeps drawing on top, like a motif.
export function editsUnderLettering(
  base: ChartData,
  lastComposite: ChartData,
  edited: ChartData,
  layers: readonly Layer[],
  sentinel: string,
  letteringIds: readonly string[],
  skip?: ReadonlySet<number>,
): ChartData {
  if (edited.width !== lastComposite.width || edited.height !== lastComposite.height) return base;
  const before = chartToCodeGrid(lastComposite);
  const after = chartToCodeGrid(edited);
  let grid: string[][] | null = null;
  for (const l of layers) {
    if (!letteringIds.includes(l.id)) continue;
    for (let r = 0; r < l.height; r++)
      for (let c = 0; c < l.width; c++) {
        if (l.cells[r][c] === sentinel) continue;
        for (let dy = 0; dy < l.scale; dy++)
          for (let dx = 0; dx < l.scale; dx++) {
            const X = l.offset.x + c * l.scale + dx, Y = l.offset.y + r * l.scale + dy;
            if (Y < 0 || X < 0 || Y >= after.length || X >= after[0].length) continue;
            if (before[Y][X] === after[Y][X]) continue;
            if (skip?.has(Y * after[0].length + X)) continue;
            grid ??= chartToCodeGrid(base);
            grid[Y][X] = after[Y][X];
          }
      }
  }
  if (!grid) return base;
  const byCode = new Map<string, ChartPaletteEntry>();
  for (const p of base.palette) byCode.set(p.id, p);
  for (const p of edited.palette) if (!byCode.has(p.id)) byCode.set(p.id, p);
  return codeGridToChart(grid, (code) => byCode.get(code)!);
}

// Which lettering layers the stitcher has picked up and moved or resized
// with Select: at least half as many of its thread's stitches have newly
// appeared outside it as it has stitches of its own.
export function letteringCopiedElsewhere(
  lastComposite: ChartData,
  edited: ChartData,
  layers: readonly Layer[],
  sentinel: string,
  letteringIds: readonly string[],
): string[] {
  if (edited.width !== lastComposite.width || edited.height !== lastComposite.height) return [];
  const before = chartToCodeGrid(lastComposite);
  const after = chartToCodeGrid(edited);
  const out: string[] = [];
  for (const l of layers) {
    if (!letteringIds.includes(l.id)) continue;
    const mine = new Set<string>();
    const codes = new Set<string>();
    for (let r = 0; r < l.height; r++)
      for (let c = 0; c < l.width; c++) {
        const v = l.cells[r][c];
        if (v === sentinel) continue;
        codes.add(v);
        for (let dy = 0; dy < l.scale; dy++)
          for (let dx = 0; dx < l.scale; dx++) mine.add(`${l.offset.x + c * l.scale + dx},${l.offset.y + r * l.scale + dy}`);
      }
    let appeared = 0;
    for (let y = 0; y < after.length; y++)
      for (let x = 0; x < after[0].length; x++)
        if (before[y][x] !== after[y][x] && codes.has(after[y][x]) && !mine.has(`${x},${y}`)) appeared++;
    if (mine.size > 0 && appeared * 2 >= mine.size) out.push(l.id);
  }
  return out;
}

// Every stitch of one lettering colour changed to the same new colour (a
// colour swap in the key, a fill, or a change made to a selection): that is
// the lettering being recoloured. The lettering's own colour is changed, so
// the new colour moves with it, instead of the change going underneath it
// and staying behind when the lettering is moved.
export function letteringRecolours(
  lastComposite: ChartData,
  edited: ChartData,
  layers: readonly Layer[],
  sentinel: string,
  letteringIds: readonly string[],
): { swaps: Map<string, Map<string, string>>; cells: Set<number> } {
  const swaps = new Map<string, Map<string, string>>();
  const cells = new Set<number>();
  if (edited.width !== lastComposite.width || edited.height !== lastComposite.height) return { swaps, cells };
  const before = chartToCodeGrid(lastComposite);
  const after = chartToCodeGrid(edited);
  const w = after[0]?.length ?? 0, h = after.length;
  for (const l of layers) {
    if (!letteringIds.includes(l.id)) continue;
    // colour -> { new colours seen, stitch indices }
    const seen = new Map<string, { to: Set<string>; idx: number[] }>();
    for (let r = 0; r < l.height; r++)
      for (let c = 0; c < l.width; c++) {
        const v = l.cells[r][c];
        if (v === sentinel) continue;
        for (let dy = 0; dy < l.scale; dy++)
          for (let dx = 0; dx < l.scale; dx++) {
            const X = l.offset.x + c * l.scale + dx, Y = l.offset.y + r * l.scale + dy;
            if (Y < 0 || X < 0 || Y >= h || X >= w) continue;
            // Only stitches this lettering actually showed (not ones hidden
            // under something drawn above it).
            if (before[Y][X] !== v) continue;
            let e = seen.get(v);
            if (!e) seen.set(v, (e = { to: new Set(), idx: [] }));
            e.to.add(after[Y][X]);
            e.idx.push(Y * w + X);
          }
      }
    const m = new Map<string, string>();
    for (const [from, e] of seen) {
      if (e.to.size !== 1) continue;
      const to = [...e.to][0];
      if (to === from || to === sentinel) continue;
      m.set(from, to);
      for (const i of e.idx) cells.add(i);
    }
    if (m.size) swaps.set(l.id, m);
  }
  return { swaps, cells };
}
