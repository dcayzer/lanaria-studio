// Geometric designs are built from straight and diagonal lines: squares,
// rectangles, half-square triangles, diamonds, stars. After the patches are
// cleaned (geometric-clean.ts), each patch's outline is redrawn as the
// polygon it is meant to be:
//   1. trace the patch's outer outline along the stitch grid;
//   2. simplify it to a few corners (Douglas-Peucker, 1.2 stitches);
//   3. turn every side to the nearest of horizontal, vertical or 45°
//      when it is within 15° of one, meeting at new exact corners;
//   4. fill the polygon: every stitch whose centre lies inside it.
// So a square's sides become exactly straight (as many rows as columns when
// the picture's square was square), a half-square triangle's long side an
// exact one-stitch staircase, a star's points true 45° steps.
// Patches are redrawn largest first, so a patch inside another (the blue
// centre of a red star) is drawn on top. A patch whose polygon would change
// more than 8% of its stitches is not geometric (a printed motif, say) and
// is left as it was. The background (touching every edge) is never redrawn.

type Pt = [number, number];

export function fitShapes(grid: Uint16Array, W: number, H: number, minCells = 12): number {
  const label = new Int32Array(W * H).fill(-1);
  const regions: { colour: number; cells: number[] }[] = [];
  for (let s = 0; s < W * H; s++) {
    if (label[s] !== -1) continue;
    const colour = grid[s];
    const cells: number[] = [];
    const stack = [s];
    label[s] = regions.length;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      const x = i % W, y = (i / W) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1])
        if (j >= 0 && label[j] === -1 && grid[j] === colour) {
          label[j] = regions.length;
          stack.push(j);
        }
    }
    regions.push({ colour, cells });
  }
  const out = grid.slice();
  let changed = 0;
  const order = regions.map((_, k) => k).sort((a, b) => regions[b].cells.length - regions[a].cells.length);
  for (const k of order) {
    const { colour, cells } = regions[k];
    if (cells.length < minCells) continue;
    let touches = 0;
    for (const i of cells) {
      const x = i % W, y = (i / W) | 0;
      if (x === 0) touches |= 1;
      if (x === W - 1) touches |= 2;
      if (y === 0) touches |= 4;
      if (y === H - 1) touches |= 8;
    }
    if (touches === 15) continue; // background
    const loop = outerLoop(label, k, W, H);
    if (!loop || loop.length < 4) continue;
    const corners = simplify(loop, 1.2);
    if (corners.length < 3) continue;
    const poly = snapSides(loop, corners);
    if (!poly) continue;
    // Stitches inside the fitted polygon, compared with the patch as found.
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (const [x, y] of poly) {
      x0 = Math.min(x0, Math.floor(x)); x1 = Math.max(x1, Math.ceil(x));
      y0 = Math.min(y0, Math.floor(y)); y1 = Math.max(y1, Math.ceil(y));
    }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
    const inside: number[] = [];
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) if (pointIn(poly, x + 0.5, y + 0.5)) inside.push(y * W + x);
    const own = new Set(cells);
    // Count against the patch plus anything it encloses (its holes).
    let added = 0, kept = 0, far = false;
    // Simple shapes (up to 8 corners: squares, triangles, diamonds) may
    // move an edge stitch by up to 1.5; detailed shapes such as stars only
    // by less than one, so a short point is never cut off.
    const limit = poly.length <= 8 ? 1.5 : 0.9;
    const tooFar = (i: number) => distToPoly(poly, (i % W) + 0.5, ((i / W) | 0) + 0.5) > limit;
    for (const i of inside) {
      if (own.has(i)) kept++;
      else if (label[i] !== k && regions[label[i]].cells.length >= cells.length) {
        added++;
        if (tooFar(i)) far = true;
      }
    }
    const lost = cells.length - kept;
    if (!far && lost) {
      const inSet0 = new Set(inside);
      for (const i of cells) if (!inSet0.has(i) && tooFar(i)) { far = true; break; }
    }
    // Only edges are tidied: if a whole point or corner would be cut off or
    // added (a stitch more than 1.5 from the new outline), leave the patch.
    if (far) continue;
    if (poly.length > 8 && added + lost > 0.04 * cells.length) continue;
    if (added + lost > 0.08 * cells.length) continue;
    for (const i of inside) {
      // Leave smaller patches inside alone; they are redrawn after this one.
      if (out[i] !== colour && regions[label[i]].cells.length < cells.length && label[i] !== k) continue;
      if (out[i] !== colour) { out[i] = colour; changed++; }
    }
    // Stitches of the patch that fall outside its shape take the colour
    // around them.
    const inSet = new Set(inside);
    for (const i of cells) {
      if (inSet.has(i)) continue;
      const x = i % W, y = (i / W) | 0;
      const counts = new Map<number, number>();
      for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X;
        if (label[j] === k) continue;
        counts.set(out[j], (counts.get(out[j]) ?? 0) + 1);
      }
      let pick = -1, best = 0;
      for (const [c, n] of counts) if (n > best) { best = n; pick = c; }
      if (pick >= 0 && out[i] !== pick) { out[i] = pick; changed++; }
    }
  }
  grid.set(out);
  return changed;
}

/** Outer outline of region k, as corner points of the stitch grid. */
function outerLoop(label: Int32Array, k: number, W: number, H: number): Pt[] | null {
  const inR = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && label[y * W + x] === k;
  // Directed boundary edges, region on the right: key "x,y" -> next corner.
  const next = new Map<string, Pt[]>();
  const add = (a: Pt, b: Pt) => {
    const key = `${a[0]},${a[1]}`;
    (next.get(key) ?? next.set(key, []).get(key)!).push(b);
  };
  let start: Pt | null = null;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!inR(x, y)) continue;
      if (!inR(x, y - 1)) { add([x, y], [x + 1, y]); start ??= [x, y]; }
      if (!inR(x + 1, y)) add([x + 1, y], [x + 1, y + 1]);
      if (!inR(x, y + 1)) add([x + 1, y + 1], [x, y + 1]);
      if (!inR(x - 1, y)) add([x, y + 1], [x, y]);
    }
  if (!start) return null;
  // The first top edge found (topmost, leftmost) lies on the outer outline.
  const loop: Pt[] = [start];
  let cur: Pt = start;
  let prevDir: Pt = [1, 0];
  for (let guard = 0; guard < 4 * W * H; guard++) {
    const options = next.get(`${cur[0]},${cur[1]}`);
    if (!options || !options.length) return null;
    // At a pinch point prefer the sharpest right turn, keeping to the outside.
    let pickIdx = 0;
    if (options.length > 1) {
      const score = (p: Pt) => {
        const d: Pt = [p[0] - cur[0], p[1] - cur[1]];
        const cross = prevDir[0] * d[1] - prevDir[1] * d[0];
        return cross; // right turn (in screen coordinates) is positive
      };
      pickIdx = options.map(score).reduce((bi, s, i, arr) => (s > arr[bi] ? i : bi), 0);
    }
    const nxt = options.splice(pickIdx, 1)[0];
    prevDir = [nxt[0] - cur[0], nxt[1] - cur[1]];
    cur = nxt;
    if (cur[0] === start[0] && cur[1] === start[1]) return loop;
    loop.push(cur);
  }
  return null;
}

/** Corner indexes into the loop after simplifying (Douglas-Peucker). */
function simplify(loop: Pt[], tol: number): number[] {
  // Start from an extreme point (a real corner, never a one-stitch bump),
  // then split at the point farthest from it and simplify each half.
  let lo = 0;
  for (let i = 1; i < loop.length; i++)
    if (loop[i][0] + loop[i][1] < loop[lo][0] + loop[lo][1]) lo = i;
  const n = loop.length;
  const at = (k: number) => loop[(lo + k) % n];
  let b = 0, far = -1;
  for (let k = 0; k < n; k++) {
    const d = (at(k)[0] - at(0)[0]) ** 2 + (at(k)[1] - at(0)[1]) ** 2;
    if (d > far) { far = d; b = k; }
  }
  const keep = new Set<number>([0, b]);
  const dpIdx = (i: number, j: number) => {
    if (j - i < 2) return;
    const [ax, ay] = at(i), [bx, by] = at(j);
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let idx = -1, max = 0;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs((bx - ax) * (ay - at(k)[1]) - (ax - at(k)[0]) * (by - ay)) / len;
      if (d > max) { max = d; idx = k; }
    }
    if (max > tol) { keep.add(idx); dpIdx(i, idx); dpIdx(idx, j); }
  };
  dpIdx(0, b);
  dpIdx(b, n);
  return [...keep].sort((x, y) => x - y).map((k) => (lo + k) % n);
}

/** Turn sides within 15° of 0/45/90/135° to exactly that, re-meeting at new corners. */
function snapSides(loop: Pt[], idx: number[]): Pt[] | null {
  const n = idx.length;
  const poly = idx.map((k) => loop[k]);
  const lines: { p: Pt; d: Pt }[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const ang = Math.atan2(dy, dx);
    const snapped = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    const useAng = Math.abs(ang - snapped) <= (15 * Math.PI) / 180 ? snapped : ang;
    // The side runs through the middle of the outline it replaces: for a
    // staircase, halfway between its inner and outer step corners.
    let sx = 0, sy = 0, m = 0;
    for (let k = idx[i]; ; k = (k + 1) % loop.length) {
      sx += loop[k][0]; sy += loop[k][1]; m++;
      if (k === idx[(i + 1) % n]) break;
    }
    lines.push({ p: [sx / m, sy / m], d: [Math.cos(useAng), Math.sin(useAng)] });
  }
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i - 1 + n) % n], L2 = lines[i];
    const den = L1.d[0] * L2.d[1] - L1.d[1] * L2.d[0];
    if (Math.abs(den) < 1e-6) { out.push(poly[i]); continue; }
    const t = ((L2.p[0] - L1.p[0]) * L2.d[1] - (L2.p[1] - L1.p[1]) * L2.d[0]) / den;
    const q: Pt = [L1.p[0] + t * L1.d[0], L1.p[1] + t * L1.d[1]];
    // A corner flung far away means the fit broke down.
    if (Math.hypot(q[0] - poly[i][0], q[1] - poly[i][1]) > 3) return null;
    // Corners on whole or half stitches, so edges land cleanly on the grid.
    out.push([Math.round(q[0] * 2) / 2, Math.round(q[1] * 2) / 2]);
  }
  return out;
}

function pointIn(poly: Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Thin slivers (fringes along a diagonal edge, left by a soft photo edge):
 * patches no more than about one stitch thick and under 60 stitches, and
 * any speck under 6 stitches, take the colour most of their neighbours have.
 */
export function removeSlivers(grid: Uint16Array, W: number, H: number): number {
  const seen = new Uint8Array(W * H);
  let changed = 0;
  for (let s = 0; s < W * H; s++) {
    if (seen[s]) continue;
    const colour = grid[s];
    const cells: number[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      const x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const j = Y * W + X;
          if (!seen[j] && grid[j] === colour) { seen[j] = 1; stack.push(j); }
        }
    }
    if (cells.length >= 60) continue;
    // Thick if any stitch has a full 2x2 block of its colour.
    const set = new Set(cells);
    const thick = cells.some((i) => {
      const x = i % W;
      return x < W - 1 && set.has(i + 1) && set.has(i + W) && set.has(i + W + 1);
    });
    // Tiny specks (under 6 stitches) go whatever their shape.
    if (thick && cells.length >= 6) continue;
    const counts = new Map<number, number>();
    for (const i of cells) {
      const x = i % W, y = (i / W) | 0;
      for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const c = grid[Y * W + X];
        if (c !== colour) counts.set(c, (counts.get(c) ?? 0) + 1);
      }
    }
    let pick = -1, best = 0;
    for (const [c, n] of counts) if (n > best) { best = n; pick = c; }
    if (pick < 0) continue;
    for (const i of cells) grid[i] = pick;
    changed += cells.length;
  }
  return changed;
}

function distToPoly(poly: Pt[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}
