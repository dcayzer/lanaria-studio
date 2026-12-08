// Folds a lone stitch into the shade beside it when the two are so close that
// the single stitch adds a thread change without adding any visible detail.
// Anything with real contrast (an eye, a glint, a letter stroke) is left alone,
// as is anything touching another stitch of its own colour, diagonals included.

const MAX_SHADE_GAP = 22;     // CIELAB distance that still reads as the same shade
const MIN_NEIGHBOURS = 3;     // of the 8 around it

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

export function tidyStrayStitches(
  grid: Uint16Array,
  gridW: number,
  gridH: number,
  palette: Array<{ hex: string }>,
  usage: Record<string, number>,
  protectedCells?: Set<number>,
): number {
  const labs = palette.map((p) => lab(p.hex));
  const gap = (a: number, b: number) => Math.hypot(...labs[a].map((v, c) => v - labs[b][c]));
  const source = grid.slice();
  let changed = 0;
  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      const i = y * gridW + x;
      if (protectedCells?.has(i)) continue;
      const own = source[i];
      const around = new Map<number, number>();
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if ((!dx && !dy) || nx < 0 || nx >= gridW || ny < 0 || ny >= gridH) continue;
          const n = source[ny * gridW + nx];
          around.set(n, (around.get(n) ?? 0) + 1);
        }
      }
      if (around.has(own)) continue;
      let best = -1, bestGap = MAX_SHADE_GAP;
      for (const [colour, count] of around) {
        const d = gap(own, colour);
        if (count >= MIN_NEIGHBOURS && d <= bestGap) { best = colour; bestGap = d; }
      }
      // Checked against the live grid so two neighbouring strays cannot swap.
      if (best < 0 || grid[i] !== own) continue;
      grid[i] = best;
      usage[String(own)] = Math.max(0, (usage[String(own)] ?? 0) - 1);
      usage[String(best)] = (usage[String(best)] ?? 0) + 1;
      changed++;
    }
  }
  changed += tidyStrayPairs(grid, gridW, gridH, gap, usage, protectedCells);
  return changed;
}

// The same rule for a pair: two touching stitches (diagonals included) with
// nothing else of their colour round them, in a shade barely different from
// what surrounds them. On sketched and painted artwork these pairs are the
// bulk of the speckle a stitcher sees as needless thread changes; a pair with
// real contrast (a glint, an eye) stays.
const MIN_PAIR_RING = 5; // of the up-to-10 stitches round a pair

function tidyStrayPairs(
  grid: Uint16Array,
  gridW: number,
  gridH: number,
  gap: (a: number, b: number) => number,
  usage: Record<string, number>,
  protectedCells?: Set<number>,
): number {
  const source = grid.slice();
  const done = new Uint8Array(gridW * gridH);
  let changed = 0;
  const near = (x: number, y: number): number[] => {
    const out: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((dx || dy) && nx >= 0 && ny >= 0 && nx < gridW && ny < gridH) out.push(ny * gridW + nx);
    }
    return out;
  };
  for (let i = 0; i < source.length; i++) {
    if (done[i] || protectedCells?.has(i)) continue;
    const own = source[i];
    const x = i % gridW, y = (i / gridW) | 0;
    const mates = near(x, y).filter((n) => source[n] === own);
    if (mates.length !== 1) continue;
    const j = mates[0];
    if (protectedCells?.has(j)) continue;
    const jx = j % gridW, jy = (j / gridW) | 0;
    if (near(jx, jy).filter((n) => source[n] === own).length !== 1) continue;
    done[i] = done[j] = 1;
    const ring = new Map<number, number>();
    for (const n of new Set([...near(x, y), ...near(jx, jy)])) {
      if (n === i || n === j) continue;
      ring.set(source[n], (ring.get(source[n]) ?? 0) + 1);
    }
    let best = -1, bestN = 0;
    for (const [colour, count] of ring) if (count > bestN) { bestN = count; best = colour; }
    if (best < 0 || bestN < MIN_PAIR_RING || gap(own, best) > MAX_SHADE_GAP) continue;
    if (grid[i] !== own || grid[j] !== own) continue;
    for (const c of [i, j]) {
      grid[c] = best;
      usage[String(own)] = Math.max(0, (usage[String(own)] ?? 0) - 1);
      usage[String(best)] = (usage[String(best)] ?? 0) + 1;
      changed++;
    }
  }
  return changed;
}
