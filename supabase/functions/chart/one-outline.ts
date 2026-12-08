// One outline, one thread (Delaney, 8 Dec 2026: a dog's outline alternated
// between burgundy and charcoal). A drawn outline is one ink colour; when the
// chart splits it between two dark threads, every patch of the less-used dark
// thread that lies on the line (touches the main line thread and is itself
// line-like, bordering lighter stitches) takes the main thread. Dark patches
// off the line (an eye, a nose) and solid dark areas keep their colour.

const lum = (p: [number, number, number]) => 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];

export function unifyOutline(grid: Uint16Array, W: number, H: number, rgb: ([number, number, number] | null)[]): number {
  const dark = new Set<number>();
  rgb.forEach((p, i) => { if (p && lum(p) < 70) dark.add(i); });
  if (dark.size < 2) return 0;
  // How line-like each dark thread is, and how much it is used.
  const count = new Map<number, number>(), edgeCount = new Map<number, number>();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = grid[y * W + x];
    if (!dark.has(c)) continue;
    count.set(c, (count.get(c) ?? 0) + 1);
    let light = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (!dark.has(grid[ny * W + nx])) light = true;
    }
    if (light) edgeCount.set(c, (edgeCount.get(c) ?? 0) + 1);
  }
  const lineLike = [...dark].filter((c) => (count.get(c) ?? 0) > 0 && (edgeCount.get(c) ?? 0) / (count.get(c) ?? 1) >= 0.6);
  if (lineLike.length < 2) return 0;
  lineLike.sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
  const main = lineLike[0];
  let changed = 0;
  const seen = new Uint8Array(W * H);
  for (let s = 0; s < W * H; s++) {
    const c = grid[s];
    if (c === main || !lineLike.includes(c) || seen[s]) continue;
    const comp: number[] = [], st = [s];
    seen[s] = 1;
    let touchMain = 0;
    while (st.length) {
      const i = st.pop()!, x = i % W, y = (i / W) | 0;
      comp.push(i);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (grid[j] === main) touchMain++;
        if (grid[j] === c && !seen[j]) { seen[j] = 1; st.push(j); }
      }
    }
    if (touchMain > 0 && comp.length <= Math.max(40, (count.get(main) ?? 0) * 0.5)) {
      for (const i of comp) grid[i] = main;
      changed += comp.length;
    }
  }
  return changed;
}
