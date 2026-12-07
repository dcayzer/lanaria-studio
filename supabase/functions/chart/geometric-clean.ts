// Geometric designs (patchwork, stars, checks, stripes): solid patches with
// straight edges. Photographed fabric adds print, quilting lines and soft
// edges, which chart as specks inside patches, thin fringes along edges and
// ragged outlines.
//
// Each pass looks at the 5x5 square around every stitch. A stitch whose own
// colour fills less than 36% of that square, while another colour fills more
// than half, takes that colour; so does a thin line (a quarter or less of
// the square) lying between two patches, which joins the larger. Straight edges (60% own colour) and square
// corners (36%) are kept; specks, one-stitch fringes and stray bumps go.
// A stitch with three of its four sides in one other colour (a bump or a
// dent on an edge) takes that colour. Passes repeat until nothing changes. Fine lines and small lettering in the
// picture are removed too, so lettering should be added with the app's own
// lettering tools.

export function geometricClean(grid: Uint16Array, W: number, H: number, passes = 6): number {
  let changed = 0;
  const R = 2;
  for (let p = 0; p < passes; p++) {
    const next = grid.slice();
    let thisPass = 0;
    const counts = new Map<number, number>();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const own = grid[i];
        // Star points and diamond tips are made of diagonal steps: keep a
        // stitch that sits in a diagonal line of 4 or more of its colour.
        if (diagonalRun(grid, W, H, x, y, own) >= 4) continue;
        // A one-stitch bump or dent on an edge: three of its four sides are
        // one other colour.
        {
          const side = new Map<number, number>();
          for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
            if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
            const c = grid[Y * W + X];
            side.set(c, (side.get(c) ?? 0) + 1);
          }
          let flip = -1;
          for (const [c, k] of side) if (c !== own && k >= 3) flip = c;
          if (flip >= 0) {
            next[i] = flip;
            thisPass++;
            continue;
          }
        }
        counts.clear();
        let n = 0;
        for (let dy = -R; dy <= R; dy++) {
          const Y = y + dy;
          if (Y < 0 || Y >= H) continue;
          for (let dx = -R; dx <= R; dx++) {
            const X = x + dx;
            if (X < 0 || X >= W) continue;
            const c = grid[Y * W + X];
            counts.set(c, (counts.get(c) ?? 0) + 1);
            n++;
          }
        }
        if ((counts.get(own) ?? 0) >= 0.36 * n) continue;
        let top = own, best = 0;
        for (const [c, k] of counts) if (c !== own && k > best) { best = k; top = c; }
        // Clear majority, or a thin line (a quarter or less of the square)
        // between two patches, which joins the larger one.
        const ownShare = (counts.get(own) ?? 0) / n;
        if (best * 2 > n || (ownShare <= 0.25 && best > (counts.get(own) ?? 0))) {
          next[i] = top;
          thisPass++;
        }
      }
    grid.set(next);
    changed += thisPass;
    if (!thisPass) break;
  }
  return changed;
}

// Length of the diagonal staircase edge through (x, y): stitches of colour c,
// each on the edge of its patch (a side touching another colour).
function diagonalRun(grid: Uint16Array, W: number, H: number, x: number, y: number, c: number): number {
  const onEdge = (X: number, Y: number) =>
    [[X - 1, Y], [X + 1, Y], [X, Y - 1], [X, Y + 1]].some(
      ([a, b]) => a >= 0 && b >= 0 && a < W && b < H && grid[b * W + a] !== c,
    );
  let best = 0;
  for (const [dx, dy] of [[1, 1], [1, -1]]) {
    let n = 1;
    for (let k = 1; ; k++) {
      const X = x + dx * k, Y = y + dy * k;
      if (X < 0 || Y < 0 || X >= W || Y >= H || grid[Y * W + X] !== c || !onEdge(X, Y)) break;
      n++;
    }
    for (let k = 1; ; k++) {
      const X = x - dx * k, Y = y - dy * k;
      if (X < 0 || Y < 0 || X >= W || Y >= H || grid[Y * W + X] !== c || !onEdge(X, Y)) break;
      n++;
    }
    best = Math.max(best, n);
  }
  return best;
}
