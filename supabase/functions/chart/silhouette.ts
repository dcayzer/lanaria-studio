// Whether a motif is built of straight sides, by its outline alone (Delaney,
// 31 Dec 2026: the house work, in Graphic).
//
// A house, a shed or a tower has an outline of a few straight sides. A car, a
// mug or a racket has a few inside it, but a curved outline, and is better
// drawn as it was.
//
// A pure function on a mask: no thread brand, no network.

/** A side may stray this far from straight, and is one from this length, in thousandths of the picture's width. */
const STRAY = 2, SIDE = 90;

/** How much of the outline of the largest thing that is not `outside` runs in straight sides, from 0 to 1. */
export function straightShare(outside: Uint8Array, W: number, H: number): number {
  // The largest patch, and the first of its pixels.
  const of = new Int32Array(W * H), todo = new Int32Array(W * H);
  let best = 0, size = 0, first = -1, n = 0;
  for (let s = 0; s < W * H; s++) {
    if (outside[s] || of[s]) continue;
    let end = 0;
    todo[end++] = s; of[s] = ++n;
    for (let q = 0; q < end; q++) {
      const i = todo[q], x = i % W;
      for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && !outside[j] && !of[j]) { of[j] = n; todo[end++] = j; }
    }
    if (end > size) { size = end; best = n; first = s; }
  }
  if (first < 0) return 0;
  // Round it, corner by corner, with the patch always on the right.
  const own = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && of[y * W + x] === best;
  const pts: Array<[number, number]> = [], x0 = first % W, y0 = (first / W) | 0;
  let x = x0, y = y0, d = 0; // 0 right, 1 down, 2 left, 3 up; (x, y) is a corner between pixels
  do {
    pts.push([x, y]);
    [x, y] = d === 0 ? [x + 1, y] : d === 1 ? [x, y + 1] : d === 2 ? [x - 1, y] : [x, y - 1];
    const ahead = ([[[0, -1], [0, 0]], [[0, 0], [-1, 0]], [[-1, 0], [-1, -1]], [[-1, -1], [0, -1]]] as const)[d]; // left and right of the way on
    const left = own(x + ahead[0][0], y + ahead[0][1]), right = own(x + ahead[1][0], y + ahead[1][1]);
    d = left ? (d + 3) % 4 : right ? d : (d + 1) % 4;
  } while ((x !== x0 || y !== y0) && pts.length < 40 * (W + H));
  const k = W / 1000, far = STRAY * k, long = SIDE * k;
  let all = 0, straight = 0;
  const split = (i: number, j: number) => {
    const [ax, ay] = pts[i], [bx, by] = pts[j], l = Math.hypot(bx - ax, by - ay);
    let m = -1, off = far;
    for (let q = i + 1; q < j; q++) { const e = l ? Math.abs((pts[q][0] - ax) * (by - ay) - (pts[q][1] - ay) * (bx - ax)) / l : Math.hypot(pts[q][0] - ax, pts[q][1] - ay); if (e > off) { off = e; m = q; } }
    if (m > 0) { split(i, m); split(m, j); return; }
    all += l;
    if (l >= long) straight += l;
  };
  const half = pts.length >> 1;
  split(0, half); split(half, pts.length - 1);
  return all ? straight / all : 0;
}
