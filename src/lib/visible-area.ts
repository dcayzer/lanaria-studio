// The Background tool's tap, when motifs or lettering are lifted off.
//
// The tap takes the touching area of one colour that can be seen: stitches a
// motif covers are walls, so tapping inside a frame takes only the space
// inside it, not everything round it as well. Covered stitches of the same
// colour then go to whichever visible area is nearest, so the new colour also
// runs underneath the motif up to its middle and nothing shows if it is moved.

export function visibleAreaAt(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  seed: number,
  covered: ReadonlyMap<number, unknown>,
  notStitchable: number,
): number[] {
  const n = width * height;
  // A tap on a covered stitch starts from the nearest stitch that can be seen.
  if (covered.has(seed)) {
    const seen = new Uint8Array(n);
    let q = [seed];
    seen[seed] = 1;
    let found = -1;
    while (q.length && found < 0) {
      const next: number[] = [];
      for (const i of q) {
        if (!covered.has(i)) { found = i; break; }
        for (const j of around(i, width, height)) if (!seen[j]) { seen[j] = 1; next.push(j); }
      }
      q = next;
    }
    if (found < 0) return [];
    seed = found;
  }
  const target = pixels[seed];
  if (target === notStitchable) return [];
  // 1. The visible area.
  const label = new Uint8Array(n); // 1 = in the area, 2 = another visible stitch
  const stack = [seed];
  label[seed] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    for (const j of around(i, width, height)) {
      if (label[j] || covered.has(j) || pixels[j] !== target) continue;
      label[j] = 1;
      stack.push(j);
    }
  }
  // 2. Covered stitches of the same colour go to the nearest visible stitch.
  let q: number[] = [];
  for (let i = 0; i < n; i++) {
    if (covered.has(i)) continue;
    if (!label[i]) label[i] = 2;
    q.push(i);
  }
  while (q.length) {
    const next: number[] = [];
    for (const i of q) {
      for (const j of around(i, width, height)) {
        if (label[j] || !covered.has(j)) continue;
        // Covered stitches of another colour are left alone and stop the spread.
        label[j] = pixels[j] === target ? label[i] : 2;
        next.push(j);
      }
    }
    q = next;
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (label[i] === 1) out.push(i);
  return out;
}

function around(i: number, w: number, h: number): number[] {
  const x = i % w, y = (i - x) / w;
  const r: number[] = [];
  if (x > 0) r.push(i - 1);
  if (x < w - 1) r.push(i + 1);
  if (y > 0) r.push(i - w);
  if (y < h - 1) r.push(i + w);
  return r;
}
