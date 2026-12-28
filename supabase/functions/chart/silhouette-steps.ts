// A shape's outer edge follows the picture's own outline (Delaney, 25 Dec
// 2026: "the stitch progression and steps on the boot's right outer edge is
// not smooth for the shape that it is", and then, of an edge straightened
// from the chart alone: "it's not even steps, it's just become no steps").
//
// Charting stitch by stitch decides each edge stitch from its colour, so an
// edge stitch that is half boot and half white can go either way and the
// edge wobbles in and out where the picture's edge is a clean line or curve.
// Straightening the charted edge loses the shape instead (a calf narrowing to
// the ankle and the heel standing out again were drawn as one straight side).
//
// Here the edge of each outlined shape is taken from the picture: each stitch on or next to a
// shape's edge is in the shape when at least half of its patch of the picture
// is the subject, and out of it when less than half is. A straight side of
// the picture then steps as evenly as stitches allow, a curve's steps
// lengthen and shorten in order, and every real bump (a heel, a cuff's lip)
// is kept because it is in the picture. Only the edge changes, by a stitch at
// most; thin parts (a stalk, a whisker) and anything locked are never thinned,
// and two shapes are never joined.

const MIN_SHAPE = 60;    // shapes smaller than this are left alone
const MIN_CONTRAST = 60; // the shape's edge must stand this far from the ground (RGB distance)
const HALF = 0.5;        // share of a stitch's patch that makes it part of the shape
const GROUND_TOL = 40;   // RGB distance from the ground within which a pixel is the ground

export function fitSilhouettes(
  src: Uint8Array | Uint8ClampedArray, srcW: number, srcH: number,
  grid: Uint16Array, W: number, H: number,
  rw: number, rh: number, ox: number, oy: number,
  paletteRgb: ([number, number, number] | null)[],
  ground: number,
  usage: Record<string, number>,
  locked?: Set<number>,
  // Only shapes with a stitch marked here: the outlined shapes, where every
  // step of the edge shows (outline-close.ts).
  only?: Uint8Array,
  // Or every shape except those with a stitch marked here (the outlined
  // ones, fitted already). Edge stitches of these shapes that came out as a
  // blend of the shape and the ground (a pale fringe along a brick wall)
  // also take the shape's own colour there.
  skip?: Uint8Array,
  // Leave out any shape with a dark outline most of the way round (flat
  // art's drawn outlines: their stitches are not the edge's to move).
  skipOutlined = false,
): { shapes: number; added: number; removed: number; recoloured: number } {
  const out = { shapes: 0, added: 0, removed: 0, recoloured: 0 };
  const N = W * H;
  const sx = srcW / rw, sy = srcH / rh;
  const n4 = (i: number) => {
    const x = i % W;
    return [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i + W < N ? i + W : -1].filter((j) => j >= 0);
  };
  const n8 = (i: number) => {
    const x = i % W, y = (i / W) | 0, r: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy;
      if ((dx || dy) && X >= 0 && Y >= 0 && X < W && Y < H) r.push(Y * W + X);
    }
    return r;
  };
  const patch = (i: number) => {
    const gx = (i % W) - ox, gy = ((i / W) | 0) - oy;
    if (gx < 0 || gy < 0 || gx >= rw || gy >= rh) return null;
    const x0 = Math.floor(gx * sx), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * sx));
    const y0 = Math.floor(gy * sy), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * sy));
    return { x0, x1: Math.min(x1, srcW), y0, y1: Math.min(y1, srcH) };
  };
  const set = (i: number, c: number) => {
    if (grid[i] === c) return;
    usage[String(grid[i])] = Math.max(0, (usage[String(grid[i])] ?? 0) - 1);
    usage[String(c)] = (usage[String(c)] ?? 0) + 1;
    grid[i] = c;
  };

  // The ground's colour in the picture: the median of the picture under the
  // ground stitches.
  const gs: number[][] = [[], [], []];
  for (let i = 0; i < N; i += 7) {
    if (grid[i] !== ground) continue;
    const p = patch(i);
    if (!p) continue;
    const o = (((p.y0 + p.y1) >> 1) * srcW + ((p.x0 + p.x1) >> 1)) * 3;
    gs[0].push(src[o]); gs[1].push(src[o + 1]); gs[2].push(src[o + 2]);
  }
  if (gs[0].length < 20) return out;
  const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
  const G = [med(gs[0]), med(gs[1]), med(gs[2])];
  const dist = (r: number, g: number, b: number) => Math.hypot(r - G[0], g - G[1], b - G[2]);

  // Each stitch's share of the subject in the picture.
  const coverage = (i: number, cut: number) => {
    const p = patch(i);
    if (!p) return 0;
    let n = 0, all = 0;
    for (let y = p.y0; y < p.y1; y++) for (let x = p.x0; x < p.x1; x++) {
      const o = (y * srcW + x) * 3;
      all++;
      if (dist(src[o], src[o + 1], src[o + 2]) >= cut) n++;
    }
    return all ? n / all : 0;
  };

  // Where the picture's own edge is straight (a wall, a roof's slope): its
  // edge pixels within a few stitches of a stitch lie on one line. Shapes
  // with no outline have their edges fitted only there; a curved or pointed
  // edge (a holly leaf) keeps the stitches charting gave it.
  const straightCache = new Map<number, boolean>();
  const edgeCut = GROUND_TOL;
  const isSubjectPx = (x: number, y: number) => {
    const o = (y * srcW + x) * 3;
    return dist(src[o], src[o + 1], src[o + 2]) >= edgeCut;
  };
  const straightAt = (i: number) => {
    const hit = straightCache.get(i);
    if (hit !== undefined) return hit;
    const gx = (i % W) - ox + 0.5, gy = ((i / W) | 0) - oy + 0.5;
    const cx = gx * sx, cy = gy * sy, R = 2 * Math.max(sx, sy);
    const xs: number[] = [], ys: number[] = [];
    const x0 = Math.max(1, Math.floor(cx - R)), x1 = Math.min(srcW - 2, Math.ceil(cx + R));
    const y0 = Math.max(1, Math.floor(cy - R)), y1 = Math.min(srcH - 2, Math.ceil(cy + R));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!isSubjectPx(x, y)) continue;
      if (isSubjectPx(x - 1, y) && isSubjectPx(x + 1, y) && isSubjectPx(x, y - 1) && isSubjectPx(x, y + 1)) continue;
      xs.push(x); ys.push(y);
    }
    let ok = false;
    if (xs.length >= 2.5 * Math.max(sx, sy)) {
      const n = xs.length;
      const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
      let sxx = 0, syy = 0, sxy = 0;
      for (let k = 0; k < n; k++) { const dx = xs[k] - mx, dy = ys[k] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
      // Spread across the best-fitting line (the smaller principal axis).
      const tr = sxx + syy, det = sxx * syy - sxy * sxy;
      const small = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
      ok = Math.sqrt(small / n) <= 0.15 * Math.min(sx, sy) + 0.75;
    }
    straightCache.set(i, ok);
    return ok;
  };

  const owner = new Int32Array(N).fill(-1);
  const shapes: number[][] = [];
  for (let s = 0; s < N; s++) {
    if (owner[s] >= 0 || grid[s] === ground) continue;
    const id = shapes.length, shape = [s];
    owner[s] = id;
    for (let k = 0; k < shape.length; k++) for (const j of n8(shape[k])) {
      if (owner[j] < 0 && grid[j] !== ground) { owner[j] = id; shape.push(j); }
    }
    shapes.push(shape);
  }

  // A stitch is part of a thin piece (a stalk, a whisker, a line) when the
  // shape is not at least two stitches deep behind every side it has open to
  // the ground; thin pieces keep every stitch. A single stitch sticking out
  // of a solid edge is not thin: the stitch behind it is in the body.
  const thin = (i: number, id: number) => {
    const x = i % W, y = (i / W) | 0;
    const inShape = (X: number, Y: number) => X >= 0 && Y >= 0 && X < W && Y < H && owner[Y * W + X] === id;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const open = dirs.filter(([dx, dy]) => !inShape(x + dx, y + dy));
    const closed = dirs.filter(([dx, dy]) => inShape(x + dx, y + dy));
    if (!open.length) return true;
    if (closed.length === 1) {
      const [dx, dy] = closed[0], X = x + dx, Y = y + dy;
      return dirs.filter(([ex, ey]) => inShape(X + ex, Y + ey)).length < 3;
    }
    if (closed.length === 2 && closed[0][0] === -closed[1][0] && closed[0][1] === -closed[1][1]) return true;
    for (const [dx, dy] of open) {
      if (!inShape(x - dx, y - dy) || !inShape(x - 2 * dx, y - 2 * dy)) return true;
    }
    return false;
  };

  // Edge stitches paler than the shape just inside them (a blend of the
  // shape and the ground: a pale fringe, a lighter column down a brick wall)
  // take the colour of the stitch behind them, when that colour matches the
  // picture under the stitch about as well as its own does. A darker edge
  // (a rim, a shadow) is the picture's own and stays.
  const recolourBlends = (id: number, cut: number) => {
    const isEdge = (i: number) => n4(i).length < 4 || n4(i).some((j) => grid[j] === ground);
    const changes: [number, number][] = [];
    for (let k = 0; k < N; k++) {
      if (owner[k] !== id || !isEdge(k) || locked?.has(k)) continue;
      const cur = paletteRgb[grid[k]];
      if (!cur) continue;
      const x = k % W, y = (k / W) | 0;
      const behind = new Map<number, number>();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy;
        const open = X < 0 || Y < 0 || X >= W || Y >= H || grid[Y * W + X] === ground;
        const bx = x - dx, by = y - dy;
        if (!open || bx < 0 || by < 0 || bx >= W || by >= H) continue;
        const b = by * W + bx;
        if (owner[b] === id && grid[b] !== ground) behind.set(grid[b], (behind.get(grid[b]) ?? 0) + 1);
      }
      const inner = [...behind.entries()].sort((p, q) => q[1] - p[1])[0]?.[0];
      if (inner === undefined || inner === grid[k] || !paletteRgb[inner]) continue;
      const inRgb = paletteRgb[inner]!;
      if (dist(...cur) >= dist(...inRgb)) continue; // not paler than inside
      const p = patch(k);
      if (!p) continue;
      const rs: number[] = [], gs2: number[] = [], bs: number[] = [];
      for (let yy = p.y0; yy < p.y1; yy++) for (let xx = p.x0; xx < p.x1; xx++) {
        const o = (yy * srcW + xx) * 3;
        if (dist(src[o], src[o + 1], src[o + 2]) >= cut) { rs.push(src[o]); gs2.push(src[o + 1]); bs.push(src[o + 2]); }
      }
      if (rs.length < 3) continue;
      const m = [med(rs), med(gs2), med(bs)];
      const d = (q: [number, number, number]) => Math.hypot(q[0] - m[0], q[1] - m[1], q[2] - m[2]);
      if (d(inRgb) <= d(cur) + 12) changes.push([k, inner]);
    }
    for (const [k, c] of changes) { set(k, c); out.recoloured++; }
    return changes.length;
  };

  for (let id = 0; id < shapes.length; id++) {
    const shape = shapes[id];
    if (shape.length < MIN_SHAPE) continue;
    if (only && !shape.some((i) => only[i])) continue;
    if (skip && shape.some((i) => skip[i])) continue;
    if (skipOutlined) {
      const rimT = new Map<number, number>();
      let rimN = 0;
      for (const i of shape) {
        const x = i % W, y = (i / W) | 0;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || grid[i - 1] === ground || grid[i + 1] === ground || grid[i - W] === ground || grid[i + W] === ground) {
          rimN++; rimT.set(grid[i], (rimT.get(grid[i]) ?? 0) + 1);
        }
      }
      let dark = 0;
      for (const [c, n] of rimT) { const q = paletteRgb[c]; if (q && 0.299 * q[0] + 0.587 * q[1] + 0.114 * q[2] < 100) dark += n; }
      if (rimN && dark >= rimN * 0.6) continue;
    }
    const isEdge = (i: number) => n4(i).length < 4 || n4(i).some((j) => grid[j] === ground);
    const edge = shape.filter(isEdge);
    // The shape's rim: its commonest edge colour.
    const rimCount = new Map<number, number>();
    for (const i of edge) rimCount.set(grid[i], (rimCount.get(grid[i]) ?? 0) + 1);
    const [rim, rimN] = [...rimCount.entries()].sort((a, b) => b[1] - a[1])[0];
    const rimRgb = paletteRgb[rim];
    if (!rimRgb) continue;
    const contrast = dist(...rimRgb);
    if (contrast < MIN_CONTRAST) continue;
    // A pixel is the subject unless it is close to the ground's colour, so
    // a pale lining or highlight inside the outline still counts.
    const cut = Math.min(contrast / 2, GROUND_TOL);
    const rimShare = rimN / edge.length;

    // Each pass decides every candidate from the shape as it stands, then
    // changes them together, so the result does not depend on the order of
    // the stitches. A stitch added is at least half subject and one taken
    // away less than half, so nothing goes back and forth; a later pass only
    // reaches stitches the earlier one opened up.
    let changed = skip ? recolourBlends(id, cut) : 0;
    for (let pass = 0; pass < 4; pass++) {
      const edgeNow = [...owner.keys()].filter((k) => owner[k] === id && isEdge(k));
      const add: number[] = [], drop: number[] = [];
      const looked = new Set<number>();
      for (const i of edgeNow) {
        for (const j of n4(i)) {
          if (grid[j] !== ground || looked.has(j) || locked?.has(j)) continue;
          looked.add(j);
          // Never join another shape.
          if (n8(j).some((k) => owner[k] >= 0 && owner[k] !== id)) continue;
          if (skip && !straightAt(j)) continue;
          if (coverage(j, cut) >= HALF) add.push(j);
        }
        if (locked?.has(i)) continue;
        if (skip && !straightAt(i)) continue;
        // Where the picture's edge is one straight line there is no stalk to
        // keep: a stitch sticking out of it goes when the picture covers
        // less than half of it. (A real stalk's two sides close together
        // do not make one straight line, so it never gets here.)
        if (!skip && thin(i, id)) continue;
        if (coverage(i, cut) < HALF) drop.push(i);
      }
      if (!add.length && !drop.length) break;
      for (const j of add) {
        // A stitch added to the edge takes the colour of the edge beside it.
        const cnt = new Map<number, number>();
        for (const k of n4(j)) if (owner[k] === id) cnt.set(grid[k], (cnt.get(grid[k]) ?? 0) + 1);
        const c = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (c === undefined) continue;
        set(j, c); owner[j] = id;
        out.added++; changed++;
      }
      for (const i of drop) {
        if (!skip && thin(i, id)) continue;
        // The rim moves in with the edge, so an outline stays whole: the
        // stitch behind each open side takes it.
        if (grid[i] === rim && rimShare >= 0.5) {
          const x = i % W, y = (i / W) | 0;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const X = x + dx, Y = y + dy;
            const isOpen = X < 0 || Y < 0 || X >= W || Y >= H || owner[Y * W + X] !== id;
            const bx = x - dx, by = y - dy, b = by * W + bx;
            if (isOpen && bx >= 0 && by >= 0 && bx < W && by < H && owner[b] === id && !locked?.has(b)) set(b, rim);
          }
        }
        set(i, ground); owner[i] = -1;
        out.removed++; changed++;
      }
    }
    if (skip) changed += recolourBlends(id, cut);
    if (!changed) continue;
    out.shapes++;
  }
  return out;
}
