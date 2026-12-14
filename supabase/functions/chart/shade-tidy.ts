// Shade tidy: the confetti a stitcher sees in shaded areas.
//
// After the single-stitch and pair passes (stray-tidy.ts) a shaded area can
// still be broken up three ways:
//   1. little islands of 2-4 stitches of a neighbouring shade,
//   2. single-stitch chains of a close shade running diagonally through
//      another (each stitch touches its own colour only at a corner),
//   3. one-stitch bumps and notches along the edge between two shade bands.
// Each costs a thread change without adding anything visible. This pass folds
// them into the shade around them, so shading reads as broad bands.
//
// Only CLOSE shades are touched (CIELAB distance <= MAX_SHADE_GAP). Anything
// with real contrast -- an eye, a glint, an outline, a letter stroke -- is left
// exactly as it is, and protected cells (stamped borders, lettering, segments)
// are never changed.

export const MAX_SHADE_GAP = 25;   // CIELAB distance that still reads as a shade step
export const MAX_ISLAND = 4;       // islands up to this many stitches (4-connected)
// Light flecks (paler than the shade around them) are folded up to this wider
// distance: on painted and photographed pictures they are the dappling that
// reads as confetti. Dark flecks keep the tighter limit, because a small dark
// spot is far more often a real feature (an eye, a nostril, a seed).
export const MAX_LIGHT_FLECK_GAP = 38;
const ROUNDS = 3;
// A patch sitting between its shade and a strongly contrasting colour is the
// soft edge of a feature (a letter stroke, an outline, an eye); folding it
// would thin or break that feature, so it stays.
const FEATURE_CONTRAST = 40;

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

export function tidyShading(
  grid: Uint16Array,
  W: number,
  H: number,
  palette: Array<{ hex: string }>,
  usage: Record<string, number>,
  protectedCells?: Set<number>,
): { islands: number; edges: number } {
  const labs = palette.map((p) => lab(p.hex));
  const gapCache = new Map<number, number>();
  const gap = (a: number, b: number) => {
    const k = a * 65536 + b;
    let v = gapCache.get(k);
    if (v === undefined) { v = Math.hypot(...labs[a].map((x, c) => x - labs[b][c])); gapCache.set(k, v); }
    return v;
  };
  const move = (i: number, to: number) => {
    const from = grid[i];
    grid[i] = to;
    usage[String(from)] = Math.max(0, (usage[String(from)] ?? 0) - 1);
    usage[String(to)] = (usage[String(to)] ?? 0) + 1;
  };
  const N = W * H;
  let islands = 0, edges = 0;

  for (let round = 0; round < ROUNDS; round++) {
    let changed = 0;

    // 1 + 2. Small 4-connected islands of a close shade.
    const seen = new Uint8Array(N);
    const region: number[] = [];
    for (let s = 0; s < N; s++) {
      if (seen[s]) continue;
      const id = grid[s];
      region.length = 0;
      const stack = [s];
      seen[s] = 1;
      let big = false;
      while (stack.length) {
        const i = stack.pop()!;
        region.push(i);
        if (region.length > MAX_ISLAND) big = true;
        const y = (i / W) | 0, x = i - y * W;
        const nbs = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
        for (const n of nbs) if (n >= 0 && !seen[n] && grid[n] === id) { seen[n] = 1; stack.push(n); }
      }
      if (big) continue;
      if (protectedCells && region.some((i) => protectedCells.has(i))) continue;
      // Tally the colours along the island's edge (4-neighbours).
      const tally = new Map<number, number>();
      for (const i of region) {
        const y = (i / W) | 0, x = i - y * W;
        const nbs = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
        for (const n of nbs) {
          if (n < 0) continue;
          const c = grid[n];
          if (c !== id) tally.set(c, (tally.get(c) ?? 0) + 1);
        }
      }
      let best = -1, bestN = 0;
      for (const [c, n] of tally) if (n > bestN || (n === bestN && best >= 0 && gap(id, c) < gap(id, best))) { best = c; bestN = n; }
      if (best < 0) continue;
      if (onThinLine(grid, W, H, region, id)) continue;
      let featureEdge = false;
      for (const c of tally.keys()) if (c !== best && gap(best, c) > FEATURE_CONTRAST && gap(id, c) < gap(best, c)) featureEdge = true;
      if (featureEdge) continue;
      const d = gap(id, best);
      const lighter = labs[id][0] >= labs[best][0] - 3;
      if (d > (lighter ? MAX_LIGHT_FLECK_GAP : MAX_SHADE_GAP)) continue;
      for (const i of region) move(i, best);
      islands++;
      changed++;
    }

    // 3. One-stitch bumps and notches on the edge between two shade bands:
    // a stitch touching its own colour on at most one side, with a close
    // shade on three or four sides. Decided on a snapshot so an edge cannot
    // be eaten away stitch by stitch within a round.
    const snap = grid.slice();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (protectedCells?.has(i)) continue;
        const own = snap[i];
        let same = 0;
        const tally = new Map<number, number>();
        const nbs = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
        for (const n of nbs) {
          if (n < 0) continue;
          const c = snap[n];
          if (c === own) same++;
          else tally.set(c, (tally.get(c) ?? 0) + 1);
        }
        if (same > 1) continue;
        let best = -1, bestN = 0;
        for (const [c, n] of tally) if (n > bestN) { best = c; bestN = n; }
        if (best < 0 || bestN < 3 || gap(own, best) > MAX_SHADE_GAP) continue;
        let featureEdge = false;
        for (const c of tally.keys()) if (c !== best && gap(best, c) > FEATURE_CONTRAST && gap(own, c) < gap(best, c)) featureEdge = true;
        if (featureEdge) continue;
        if (grid[i] !== own) continue;
        if (same === 0 && onThinLine(snap, W, H, [i], own)) continue;
        move(i, best);
        edges++;
        changed++;
      }
    }
    if (!changed) break;
  }
  return { islands, edges };
}

// True when the island is part of a deliberate thin line drawn in its colour:
// joined corner to corner to at least MIN_LINE stitches of its own colour, with
// no stitch in that line touching more than two others (a line, not a
// chequered dither, where stitches touch up to four of their own diagonally).
const MIN_LINE = 4;
function onThinLine(grid: Uint16Array, W: number, H: number, region: number[], id: number): boolean {
  const seen = new Set<number>(region);
  const stack = [...region];
  let count = 0;
  while (stack.length && count <= 40) {
    const i = stack.pop()!;
    count++;
    const y = (i / W) | 0, x = i - y * W;
    let own = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (grid[n] !== id) continue;
      own++;
      if (!seen.has(n)) { seen.add(n); stack.push(n); }
    }
    if (own > 2) return false;
  }
  return seen.size >= MIN_LINE;
}
