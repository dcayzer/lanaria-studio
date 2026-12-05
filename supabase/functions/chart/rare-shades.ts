// A thread used for only a handful of stitches, with a close shade already in
// the chart, is not worth buying: fold it into that shade. Whites are never
// touched (paper and highlights are separate on purpose), and a rare colour
// that stands out, such as an eye or a glint, is kept.

const MAX_RARE_STITCHES = 20;
const MAX_SHADE_GAP = 14;     // CIELAB distance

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

export function foldRareShades(
  grid: Uint16Array,
  palette: Array<{ hex: string }>,
  usage: Record<string, number>,
): Array<{ from: string; to: string; stitches: number }> {
  const counts = new Map<number, number>();
  for (const c of grid) counts.set(c, (counts.get(c) ?? 0) + 1);
  const labs = palette.map((p) => lab(p.hex));
  const white = (i: number) => labs[i][0] > 90 && Math.hypot(labs[i][1], labs[i][2]) < 8;
  const folded: Array<{ from: string; to: string; stitches: number }> = [];
  // Rarest first, so two rare neighbours end up in one of them, not swapped.
  for (const [colour] of [...counts].sort((a, b) => a[1] - b[1])) {
    const n = counts.get(colour)!;
    if (n === 0 || n > MAX_RARE_STITCHES || white(colour)) continue;
    let best = -1, bestGap = MAX_SHADE_GAP;
    for (const [other, m] of counts) {
      if (other === colour || m < n || white(other)) continue;
      const gap = Math.hypot(...labs[colour].map((v, k) => v - labs[other][k]));
      if (gap <= bestGap) { best = other; bestGap = gap; }
    }
    if (best < 0) continue;
    for (let i = 0; i < grid.length; i++) if (grid[i] === colour) grid[i] = best;
    counts.set(best, counts.get(best)! + n);
    counts.set(colour, 0);
    usage[String(colour)] = 0;
    usage[String(best)] = (usage[String(best)] ?? 0) + n;
    folded.push({ from: palette[colour].hex, to: palette[best].hex, stitches: n });
  }
  return folded;
}
