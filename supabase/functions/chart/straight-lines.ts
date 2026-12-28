// Thin straight lines kept straight and whole (Delaney, 28 Dec 2026: a
// thatched cottage's eave line came out with stray stitches along it).
//
// In flat artwork a long line one or two stitches thick, running a quarter
// of the way across the chart or more (the dark edge of an eave, the shadow
// under it, an outline down a wall), is stitched as one run.
// Where the picture's line wavers by less than a stitch, the chart breaks it
// with a few stitches of the colour beside it. Those breaks, three stitches
// or shorter, take the line's colour, unless something else crosses the line
// there (a stem through a rail stays), the break is the background, or the
// stitch was placed on purpose (a window, lettering, an eye).

export type StraightReport = { lines: number; stitches: number };

export function straightenThinLines(
  grid: Uint16Array,
  W: number,
  H: number,
  usage: Record<string, number>,
  keep?: Uint8Array,
  ground = -1,
  minSpan = 12,
  maxGap = 3,
): StraightReport {
  const report: StraightReport = { lines: 0, stitches: 0 };
  const snap = grid.slice();
  // One pass along rows (dx=1) and one down columns (dy=1).
  for (const horizontal of [true, false]) {
    const len = horizontal ? W : H, across = horizontal ? H : W;
    // Only long lines: a quarter of the way across the chart at least (an
    // eave, a ground line, a wall's edge), not a letter's stroke.
    const span0 = Math.max(minSpan, Math.round(len * 0.25));
    const at = (t: number, s: number) => (horizontal ? s * W + t : t * W + s);
    for (let s = 0; s < across; s++) {
      // Colours in this line, each looked at as a possible line.
      const seen = new Set<number>();
      for (let t = 0; t < len; t++) seen.add(snap[at(t, s)]);
      for (const M of seen) {
        if (M === ground) continue;
        let t = 0;
        while (t < len) {
          if (snap[at(t, s)] !== M) { t++; continue; }
          // A span of M with gaps of at most maxGap.
          const a = t;
          let b = t, gapRun = 0;
          for (let u = t; u < len; u++) {
            if (snap[at(u, s)] === M) { b = u; gapRun = 0; } else if (++gapRun > maxGap) break;
          }
          t = b + 1;
          const spanLen = b - a + 1;
          if (spanLen < span0) continue;
          let mCount = 0, thick = 0;
          for (let u = a; u <= b; u++) {
            if (snap[at(u, s)] !== M) continue;
            mCount++;
            const m = (d: number) => s + d >= 0 && s + d < across && snap[at(u, s + d)] === M;
            if ((m(-1) && m(1)) || (m(-1) && m(-2)) || (m(1) && m(2))) thick++;
          }
          if (mCount < 0.85 * spanLen || thick > 0.2 * mCount) continue;
          let changed = 0;
          for (let u = a; u <= b; u++) {
            const i = at(u, s), v = snap[i];
            if (v === M || v === ground || keep?.[i]) continue;
            // Something crossing the line goes on through it.
            const side = (d: number) => s + d >= 0 && s + d < across && snap[at(u, s + d)] === v;
            if (side(-1) && side(1)) continue;
            usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
            usage[String(M)] = (usage[String(M)] ?? 0) + 1;
            grid[i] = M;
            changed++;
          }
          if (changed) { report.lines++; report.stitches += changed; }
        }
      }
    }
  }
  return report;
}
