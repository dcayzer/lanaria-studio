// No patch smaller than three stitches (Delaney, 28 Dec 2026: a competitor's
// tulip came out with no single stitches at all, ours with around sixty).
//
// The tidy passes before this one each catch a kind of stray, but the steps
// that run after them (edges fitted to the picture, windows, background) can
// leave a stitch or two of a colour on its own again, mostly along the edge
// of a shape. This runs last, so it is the one place that decides: every
// patch of fewer than three stitches takes the colour of the stitches round
// it, except
//
//   - a stitch placed there on purpose by an earlier step (eyes, lettering,
//     lines thinner than a stitch, kept details, stamped borders, windows),
//     passed in as `keep`;
//   - a dot that sits in an even field of one other colour, stands well
//     apart from it and has no more of its colour within two stitches (the
//     glint in an eye, a seed); a dot whose colour turns up again close by
//     is a broken-up streak and is folded.
//
// Patches are traced corner to corner, so a diagonal line is one patch and
// is never broken up. A stitch at a shape's edge goes to the colour it
// touches most, side by side, so an outline is filled in rather than nibbled.

const DOT_GAP = 30;        // CIELAB: a dot this far from the even field round it is a detail
const EVEN_FIELD = 0.875;  // share of the stitches round a dot that must be the one field colour
const FEATURE_GAP = 25;    // CIELAB: in flat artwork, a small patch further than this from its surround may be a feature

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

// The number of colours the stitcher asked for is kept where it can be
// (Delaney, 28 Dec 2026: asked for 10, got 12). Steps after the colour limit
// (kept details, drawn lines, pale parts) may each bring in a thread; if that
// takes the chart over the limit, the two closest shades are merged, the one
// with fewer stitches taking the other's colour, until the count is met. Only
// a near shade used for under 2% of the design is merged: a colour that
// stands apart (a duck's white collar) or a shaded area of its own (its
// chest) stays, even if the chart then has a colour more than asked. An eye's thread and the background are never merged.
export type CountReport = { before: number; after: number; folded: Array<{ from: number; to: number; stitches: number }> };

export function holdColourCount(
  grid: Uint16Array,
  palette: Array<{ hex: string; id?: string } | null | undefined>,
  usage: Record<string, number>,
  limit: number,
  eyeCells?: Uint8Array,
  maxGap = 12,
  maxShare = 0.02,
): CountReport {
  const counts = new Map<number, number>();
  const nonEye = new Map<number, number>();
  for (let i = 0; i < grid.length; i++) {
    counts.set(grid[i], (counts.get(grid[i]) ?? 0) + 1);
    if (!eyeCells?.[i]) nonEye.set(grid[i], (nonEye.get(grid[i]) ?? 0) + 1);
  }
  const stitchable = (c: number) => {
    const p = palette[c];
    return !!p && /^#[0-9a-f]{6}$/i.test(p.hex) && !String(p.id ?? "").includes("NOT_STITCHABLE");
  };
  const used = [...counts.keys()].filter(stitchable);
  const report: CountReport = { before: used.length, after: used.length, folded: [] };
  if (used.length <= limit) return report;
  const labs = new Map(used.map((c) => [c, lab(palette[c]!.hex)]));
  // The background ("B") counts as a colour but is never merged, nor merged
  // into; an eye's thread is never merged and takes no place in the count.
  const fixed = (c: number) => palette[c]?.id === "BG" || !nonEye.has(c);
  const keep = new Set(used);
  const budget = limit + used.filter((c) => palette[c]?.id !== "BG" && !nonEye.has(c)).length;
  const live = new Map(counts);
  // Only a colour used for a sliver of the design is merged: a shaded area
  // of its own (a duck's chest) stays, however close its shade.
  let design = 0;
  for (const [c, n] of counts) if (palette[c]?.id !== "BG") design += n;
  const small = (c: number) => (live.get(c) ?? 0) < design * maxShare;
  while (keep.size > budget) {
    let from = -1, to = -1, best = Infinity;
    const free = [...keep].filter((c) => !fixed(c));
    for (let a = 0; a < free.length; a++) for (let b = a + 1; b < free.length; b++) {
      const A = labs.get(free[a])!, B = labs.get(free[b])!;
      const d = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
      const fewer = (live.get(free[a]) ?? 0) <= (live.get(free[b]) ?? 0);
      if (!small(fewer ? free[a] : free[b])) continue;
      if (d < best) {
        best = d;
        from = fewer ? free[a] : free[b];
        to = fewer ? free[b] : free[a];
      }
    }
    if (from < 0 || best > maxGap) break;
    keep.delete(from);
    live.set(to, (live.get(to) ?? 0) + (live.get(from) ?? 0));
    for (const f of report.folded) if (f.to === from) f.to = to;
    report.folded.push({ from, to, stitches: counts.get(from) ?? 0 });
  }
  const map = new Map<number, number>();
  for (const f of report.folded) map.set(f.from, f.to);
  for (let i = 0; i < grid.length; i++) {
    const to = map.get(grid[i]);
    if (to === undefined) continue;
    usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
    usage[String(to)] = (usage[String(to)] ?? 0) + 1;
    grid[i] = to;
  }
  report.after = keep.size;
  return report;
}

export type MinPatchReport = { folded: number; stitches: number; keptOnPurpose: number; keptDots: number; keptFeatures: number };

export function enforceMinimumPatch(
  grid: Uint16Array,
  W: number,
  H: number,
  palette: Array<{ hex: string } | null | undefined>,
  usage: Record<string, number>,
  keep?: Uint8Array,
  background?: number,
  minSize = 3,
  // "strict" (a photograph or painting): every small patch but a lone glint
  // is folded. "features" (flat artwork): a small patch inside a shape that
  // stands well apart from what is round it may be a feature (a nostril, a
  // beak, an eye the eye finder missed), so only near shades and stitches on
  // a shape's edge are folded.
  regime: "strict" | "features" = "strict",
): MinPatchReport {
  const report: MinPatchReport = { folded: 0, stitches: 0, keptOnPurpose: 0, keptDots: 0, keptFeatures: 0 };
  const N = W * H;
  const labs = palette.map((p) => (p && /^#[0-9a-f]{6}$/i.test(p.hex) ? lab(p.hex) : null));
  const gap = (a: number, b: number) => {
    const A = labs[a], B = labs[b];
    return A && B ? Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) : Infinity;
  };
  const bg = background ?? -1;
  const decided = new Set<string>(); // patches already kept, so later rounds do not count them twice

  for (let round = 0; round < 4; round++) {
    // Trace every patch, corner to corner.
    const comp = new Int32Array(N).fill(-1);
    const patches: number[][] = [];
    for (let s = 0; s < N; s++) {
      if (comp[s] >= 0) continue;
      const id = grid[s], cells = [s];
      comp[s] = patches.length;
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k], x = i % W, y = (i / W) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if ((!dx && !dy) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const j = Y * W + X;
          if (comp[j] < 0 && grid[j] === id) { comp[j] = patches.length; cells.push(j); }
        }
      }
      // Traced to the end: a big patch only part traced could leave its far
      // end looking like a small one.
      patches.push(cells.length >= minSize ? [] : cells);
    }

    let changed = 0;
    // Streak bits are judged against the round's starting grid, so folding
    // one bit does not make its neighbour look like a lone detail.
    const snap = grid.slice();
    // Smallest first, so a single stitch beside a pair joins the field, not the pair.
    const small = patches.filter((p) => p.length > 0 && p.length < minSize).sort((a, b) => a.length - b.length);
    for (const cells of small) {
      const id = grid[cells[0]];
      if (cells.some((i) => grid[i] !== id)) continue; // changed earlier this round
      const key = cells.slice().sort((a, b) => a - b).join(",");
      if (keep && cells.some((i) => keep[i])) {
        if (!decided.has(key)) { decided.add(key); report.keptOnPurpose++; }
        continue;
      }
      const inPatch = new Set(cells);
      const side = new Map<number, number>(), ring = new Map<number, number>();
      let around = 0;
      for (const i of cells) {
        const x = i % W, y = (i / W) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if ((!dx && !dy) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const j = Y * W + X;
          if (inPatch.has(j)) continue;
          const v = grid[j];
          ring.set(v, (ring.get(v) ?? 0) + 1);
          around++;
          if (!dx || !dy) side.set(v, (side.get(v) ?? 0) + 1);
        }
      }
      if (!around) continue;
      // A dot in an even field, well apart from it, is a detail.
      let field = -1, fieldN = 0;
      for (const [v, n] of ring) if (n > fieldN) { field = v; fieldN = n; }
      // A dot of a colour that turns up again within two stitches is a
      // broken-up streak (veins in a petal), not a detail standing alone
      // (the glint in an eye).
      let repeats = false;
      for (const i of cells) {
        const x = i % W, y = (i / W) | 0;
        for (let dy = -2; dy <= 2 && !repeats; dy++) for (let dx = -2; dx <= 2; dx++) {
          const X = x + dx, Y = y + dy;
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const j = Y * W + X;
          if (!inPatch.has(j) && snap[j] === id) { repeats = true; break; }
        }
      }
      if (!repeats && field !== bg && fieldN >= around * EVEN_FIELD && gap(id, field) >= DOT_GAP) {
        if (!decided.has(key)) { decided.add(key); report.keptDots++; }
        continue;
      }
      // Otherwise the colour it touches most side by side; ties go to the
      // nearer shade, then to a design colour over the background.
      const tally = side.size ? side : ring;
      let to = -1, toN = -1;
      for (const [v, n] of tally) {
        if (to < 0 || n > toN || (n === toN && (gap(id, v) < gap(id, to) || (gap(id, v) === gap(id, to) && to === bg)))) { to = v; toN = n; }
      }
      if (to < 0 || to === id) continue;
      if (regime === "features" && !ring.has(bg) && gap(id, to) > FEATURE_GAP) {
        if (!decided.has(key)) { decided.add(key); report.keptFeatures++; }
        continue;
      }
      for (const i of cells) {
        grid[i] = to;
        usage[String(id)] = Math.max(0, (usage[String(id)] ?? 0) - 1);
        usage[String(to)] = (usage[String(to)] ?? 0) + 1;
      }
      report.folded++;
      report.stitches += cells.length;
      changed++;
    }
    if (!changed) break;
  }
  return report;
}

// Minor shades folded (Delaney, 28 Dec 2026): in a picture the stitcher
// uploads, a shade used for only a sliver of the design is a skein bought for
// a handful of stitches. When nobody chose a number of colours, a shade under
// `share` of the design's stitches takes its nearest colour in the chart,
// if that colour is a near shade of it. A rare colour that stands apart (a
// ladybird's spot), the background, an eye's thread and a thread placed
// mostly on purpose (lettering, fine lines) are kept.
export type MinorReport = { before: number; after: number; folded: Array<{ from: number; to: number; stitches: number }> };

export function foldMinorShades(
  grid: Uint16Array,
  palette: Array<{ hex: string; id?: string } | null | undefined>,
  usage: Record<string, number>,
  share = 0.005,
  maxGap = 20,
  eyeCells?: Uint8Array,
  placed?: Uint8Array,
  /** A shade with a patch at least this many stitches is a part of the
   *  picture (a door, a chimney), not a sliver, and stays. Needs W. */
  keepPatch = Infinity,
  W = 0,
): MinorReport {
  const counts = new Map<number, number>(), onPurpose = new Map<number, number>(), eye = new Map<number, number>();
  let design = 0;
  for (let i = 0; i < grid.length; i++) {
    const c = grid[i];
    counts.set(c, (counts.get(c) ?? 0) + 1);
    if (palette[c]?.id !== "BG") design++;
    if (placed?.[i]) onPurpose.set(c, (onPurpose.get(c) ?? 0) + 1);
    if (eyeCells?.[i]) eye.set(c, (eye.get(c) ?? 0) + 1);
  }
  const ok = (c: number) => {
    const p = palette[c];
    return !!p && /^#[0-9a-f]{6}$/i.test(p.hex) && !String(p.id ?? "").includes("NOT_STITCHABLE");
  };
  const used = [...counts.keys()].filter(ok);
  const report: MinorReport = { before: used.length, after: used.length, folded: [] };
  const labs = new Map(used.map((c) => [c, lab(palette[c]!.hex)]));
  const fixed = (c: number) =>
    palette[c]?.id === "BG" || (eye.get(c) ?? 0) > 0 || (onPurpose.get(c) ?? 0) >= (counts.get(c) ?? 0) * 0.5;
  const limit = design * share;
  const keep = new Set(used);
  // The largest patch of each colour, side by side.
  const bigPatch = new Map<number, number>();
  if (Number.isFinite(keepPatch) && W > 0) {
    const H = grid.length / W, seen = new Uint8Array(grid.length), q = new Int32Array(grid.length);
    for (let s0 = 0; s0 < grid.length; s0++) {
      if (seen[s0]) continue;
      const c = grid[s0];
      let qh = 0, qt = 0, n = 0;
      q[qt++] = s0; seen[s0] = 1;
      while (qh < qt) {
        const i = q[qh++]; n++;
        const x = i % W, y = (i / W) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
          if (j >= 0 && !seen[j] && grid[j] === c) { seen[j] = 1; q[qt++] = j; }
        }
      }
      if (n > (bigPatch.get(c) ?? 0)) bigPatch.set(c, n);
    }
  }
  const order = used.filter((c) => !fixed(c) && (counts.get(c) ?? 0) < limit && (bigPatch.get(c) ?? 0) < keepPatch).sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0));
  for (const c of order) {
    const L = labs.get(c)!;
    let to = -1, best = Infinity;
    for (const k of keep) {
      if (k === c || palette[k]?.id === "BG") continue;
      // Into a shade that is itself staying (not minor), so folds do not chain.
      if ((counts.get(k) ?? 0) < limit && !fixed(k)) continue;
      const M = labs.get(k)!;
      const d = Math.hypot(L[0] - M[0], L[1] - M[1], L[2] - M[2]);
      if (d < best) { best = d; to = k; }
    }
    if (to < 0 || best > maxGap) continue;
    keep.delete(c);
    report.folded.push({ from: c, to, stitches: counts.get(c) ?? 0 });
  }
  const map = new Map(report.folded.map((f) => [f.from, f.to]));
  for (let i = 0; i < grid.length; i++) {
    const to = map.get(grid[i]);
    if (to === undefined) continue;
    usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
    usage[String(to)] = (usage[String(to)] ?? 0) + 1;
    grid[i] = to;
  }
  report.after = keep.size;
  return report;
}
