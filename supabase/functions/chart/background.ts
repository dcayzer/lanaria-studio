// Background as "B" (engine side; the app's src/lib/background.ts holds the
// matching rules for codes and symbols).
//
// The plain area round a design is usually the stitcher's own choice, so it is
// given its own palette entry, code "BG", shown with a bold "B" and kept apart
// from every thread in the design. It is shown in the colour found there until
// the stitcher picks one.
//
// What counts as background: the colour whose patches reach the edge of the
// chart over the largest area, provided those patches touch at least three
// sides and cover at least MIN_SHARE of the chart. Only patches connected to
// the edge are taken: a white of the same thread inside the subject (a shirt,
// a highlight) stays a design colour. A design that fills the canvas edge to
// edge with artwork gets no background entry.

export const BACKGROUND_CODE = "BG";
export const BACKGROUND_SYMBOL = "B";
const MIN_SHARE = 0.08;

export function findBackgroundCells(grid: Uint16Array, W: number, H: number): { colour: number; cells: number[] } | null {
  const N = W * H;
  const seen = new Uint8Array(N);
  const byColour = new Map<number, { cells: number[]; sides: Set<string> }>();
  const starts: number[] = [];
  for (let x = 0; x < W; x++) starts.push(x, (H - 1) * W + x);
  for (let y = 1; y < H - 1; y++) starts.push(y * W, y * W + W - 1);
  for (const s of starts) {
    if (seen[s]) continue;
    const colour = grid[s];
    const rec = byColour.get(colour) ?? { cells: [], sides: new Set<string>() };
    byColour.set(colour, rec);
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      rec.cells.push(i);
      const x = i % W, y = (i / W) | 0;
      if (y === 0) rec.sides.add("t");
      if (y === H - 1) rec.sides.add("b");
      if (x === 0) rec.sides.add("l");
      if (x === W - 1) rec.sides.add("r");
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const n of nb) if (n >= 0 && !seen[n] && grid[n] === colour) { seen[n] = 1; stack.push(n); }
    }
  }
  let best: { colour: number; cells: number[] } | null = null;
  for (const [colour, rec] of byColour) {
    if (rec.sides.size < 3 || rec.cells.length < N * MIN_SHARE) continue;
    if (!best || rec.cells.length > best.cells.length) best = { colour, cells: rec.cells };
  }
  return best;
}
