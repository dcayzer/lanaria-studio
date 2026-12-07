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
