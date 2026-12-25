// Lone stitches in a painted (Heritage) chart, tidied without touching the
// picture.
//
// A painted picture charted stitch by stitch keeps every shade the painting
// has, and that is what gives it its quality, so the shades are left exactly
// as they are. What makes it hard to stitch is the stitches standing on their
// own: a thread change for a single stitch. Three kinds are folded into the
// colour round them:
//
//   1. The soft edge a painting has round each shape, which charts as a
//      fringe of in-between shades and odd single stitches along the outline.
//   2. A stitch with nothing of its colour round it, not even corner to
//      corner. A diagonal line is a line and stays; so does a dot that sits in
//      an even field of one other colour and stands well apart from it (a
//      glint, a seed, a dot of pattern), and anything protected (lettering,
//      stamped borders). Eyes are placed after this pass (eyes.ts).
//   3. A speck of two stitches inside a shade a step away from its own.

const SPECK_GAP = 20;   // CIELAB: a two-stitch speck this close to the shade round it is folded in
const DOT_GAP = 30;     // CIELAB: a lone dot this far from the even field round it is a detail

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


export type LoneReport = { fringe: number; folded: number };

export function tidyLoneStitches(
  grid: Uint16Array,
  W: number,
  H: number,
  palette: Array<{ hex: string }>,
  usage: Record<string, number>,
  protectedCells?: Set<number>,
  background?: number,
): LoneReport {
  const report: LoneReport = { fringe: 0, folded: 0 };
  const N = W * H;
  const labs = palette.map((p) => lab(p.hex));
  const gap = (a: number, b: number) => Math.hypot(labs[a][0] - labs[b][0], labs[a][1] - labs[b][1], labs[a][2] - labs[b][2]);
  const move = (i: number, to: number) => {
    const from = grid[i];
    if (from === to) return;
    grid[i] = to;
    usage[String(from)] = Math.max(0, (usage[String(from)] ?? 0) - 1);
    usage[String(to)] = (usage[String(to)] ?? 0) + 1;
  };
  const bg = background ?? -1;
  const n4 = (i: number) => {
    const x = i % W;
    return [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i + W < N ? i + W : -1].filter((j) => j >= 0);
  };

  // 1. The soft edge a painted picture has round each shape charts as a
  // fringe of in-between shades (pale pink round a rose, tan round a
  // carrot): a stitch at the edge of a shape whose colour lies between the
  // background and the shape beside it goes to whichever of the two it is
  // nearer, when it is a lone stitch or its colour is used mostly along edges.
  if (bg >= 0) {
    const edgeUse = new Map<number, number>(), allUse = new Map<number, number>();
    for (let i = 0; i < N; i++) {
      const c = grid[i];
      if (c === bg) continue;
      allUse.set(c, (allUse.get(c) ?? 0) + 1);
      if (n4(i).some((j) => grid[j] === bg)) edgeUse.set(c, (edgeUse.get(c) ?? 0) + 1);
    }
    const fringeColour = (c: number) => (edgeUse.get(c) ?? 0) >= (allUse.get(c) ?? 1) * 0.7;
    const snap = grid.slice();
    for (let i = 0; i < N; i++) {
      const c = snap[i];
      if (c === bg || protectedCells?.has(i)) continue;
      const nb = n4(i);
      if (!nb.some((j) => snap[j] === bg)) continue;
      const lone = !nb.some((j) => snap[j] === c);
      if (!lone && !fringeColour(c)) continue;
      // The shape beside it: the commonest other non-background colour round it.
      const tally = new Map<number, number>();
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = (i % W) + dx, y = ((i / W) | 0) + dy;
        if ((!dx && !dy) || x < 0 || y < 0 || x >= W || y >= H) continue;
        const v = snap[y * W + x];
        if (v !== bg && v !== c) tally.set(v, (tally.get(v) ?? 0) + 1);
      }
      let inner = -1, top = 0;
      for (const [v, n] of tally) if (n > top) { top = n; inner = v; }
      if (inner < 0) { if (lone) { move(i, bg); report.fringe++; } continue; }
      const between = gap(bg, c) + gap(c, inner) <= gap(bg, inner) * 1.2 + 4;
      // A single stitch on the edge with nothing like it round it, even
      // corner to corner, is a leftover of a soft outline, whatever its colour.
      let stray = lone;
      for (let dy = -1; dy <= 1 && stray; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = (i % W) + dx, y = ((i / W) | 0) + dy;
        if ((dx || dy) && x >= 0 && y >= 0 && x < W && y < H && snap[y * W + x] === c) { stray = false; break; }
      }
      if (!between && !stray) continue;
      move(i, gap(c, bg) < gap(c, inner) ? bg : inner);
      report.fringe++;
    }
  }

  // 2. A stitch with nothing of its colour round it, not even corner to corner
  // (a diagonal line is a line, not lone stitches), takes the colour most
  // of the stitches round it have. A dot sitting in an even field of one
  // other colour and standing well apart from it (a glint, a berry's
  // highlight, a dot of pattern) is a detail and stays.
  {
    const snap = grid.slice();
    for (let i = 0; i < N; i++) {
      const c = snap[i];
      if (c === bg || protectedCells?.has(i)) continue;
      const x = i % W, y = (i / W) | 0;
      const tally = new Map<number, number>();
      let alone = true, around = 0;
      for (let dy = -1; dy <= 1 && alone; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const v = snap[Y * W + X];
        if (v === c) { alone = false; break; }
        tally.set(v, (tally.get(v) ?? 0) + 1);
        around++;
      }
      if (!alone || !around) continue;
      let top = -1, topN = 0;
      for (const [v, n] of tally) if (n > topN || (n === topN && top >= 0 && gap(c, v) < gap(c, top))) { top = v; topN = n; }
      if (top < 0) continue;
      if (topN >= around * 0.75 && top !== bg && gap(c, top) >= DOT_GAP) continue;
      move(i, top);
      report.folded++;
    }
  }
  // 3. Specks of two stitches inside a shade a step away from theirs.
  const seen = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    if (seen[s]) continue;
    const id = grid[s], region = [s];
    seen[s] = 1;
    // Traced corner to corner too: stitches of a diagonal line are not specks.
    for (let k = 0; k < region.length; k++) {
      const i = region[k], x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X;
        if (!seen[j] && grid[j] === id) { seen[j] = 1; region.push(j); }
      }
    }
    if (id === bg || region.length > 2 || region.some((i) => protectedCells?.has(i))) continue;
    const inRegion = new Set(region);
    const tally = new Map<number, number>();
    let edge = 0;
    for (const i of region) for (const j of n4(i)) if (!inRegion.has(j)) { tally.set(grid[j], (tally.get(grid[j]) ?? 0) + 1); edge++; }
    let top = -1, topN = 0;
    for (const [c, n] of tally) if (n > topN) { top = c; topN = n; }
    if (top < 0 || top === bg || topN < edge * 0.75 || gap(id, top) > SPECK_GAP) continue;
    for (const i of region) move(i, top);
    report.folded++;
  }
  return report;
}
