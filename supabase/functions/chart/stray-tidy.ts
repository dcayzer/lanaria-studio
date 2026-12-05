// Folds a lone stitch into the shade beside it when the two are so close that
// the single stitch adds a thread change without adding any visible detail.
// Anything with real contrast (an eye, a glint, a letter stroke) is left alone,
// as is anything touching another stitch of its own colour, diagonals included.

const MAX_SHADE_GAP = 22;     // CIELAB distance that still reads as the same shade
const MIN_NEIGHBOURS = 3;     // of the 8 around it

function lab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function tidyStrayStitches(
  grid: Uint16Array,
  gridW: number,
  gridH: number,
  palette: Array<{ hex: string }>,
  usage: Record<string, number>,
  protectedCells?: Set<number>,
): number {
  const labs = palette.map((p) => lab(p.hex));
  const gap = (a: number, b: number) => Math.hypot(...labs[a].map((v, c) => v - labs[b][c]));
  const source = grid.slice();
  let changed = 0;
  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      const i = y * gridW + x;
      if (protectedCells?.has(i)) continue;
      const own = source[i];
      const around = new Map<number, number>();
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if ((!dx && !dy) || nx < 0 || nx >= gridW || ny < 0 || ny >= gridH) continue;
          const n = source[ny * gridW + nx];
          around.set(n, (around.get(n) ?? 0) + 1);
        }
      }
      if (around.has(own)) continue;
      let best = -1, bestGap = MAX_SHADE_GAP;
      for (const [colour, count] of around) {
        const d = gap(own, colour);
        if (count >= MIN_NEIGHBOURS && d <= bestGap) { best = colour; bestGap = d; }
      }
      // Checked against the live grid so two neighbouring strays cannot swap.
      if (best < 0 || grid[i] !== own) continue;
      grid[i] = best;
      usage[String(own)] = Math.max(0, (usage[String(own)] ?? 0) - 1);
      usage[String(best)] = (usage[String(best)] ?? 0) + 1;
      changed++;
    }
  }
  return changed;
}
