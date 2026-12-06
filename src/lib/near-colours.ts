// Near-identical colours: pairs of threads in a chart that will read as the
// same shade once stitched, so one can be dropped to save a thread change.
//
// Measured with CIEDE2000, the standard for how different two colours look.
// Each pair also reports how often the two sit side by side: colours that
// touch a lot are often a deliberate shading step, which the stitcher may
// want to keep even when they are close.

import { ciede2000, hexToLab } from "./thread-match";

export const SIMILARITY = { "very close": 4, close: 7, similar: 10 } as const;
export type Similarity = keyof typeof SIMILARITY;

export interface NearPair {
  a: number; // palette index with more stitches (kept by default)
  b: number; // palette index with fewer stitches
  difference: number; // CIEDE2000
  touching: number; // side-by-side contacts between the two colours
}

export function describeDifference(d: number): string {
  if (d < 2) return "Indistinguishable when stitched";
  if (d < 4) return "Barely different";
  if (d < 7) return "Very close";
  return "Close";
}

export function findNearPairs(opts: {
  pixels: ArrayLike<number>;
  width: number;
  height: number;
  hexes: (string | null)[]; // null = not eligible (background, outside the shape)
  limit: number;
}): NearPair[] {
  const { pixels, width, height, hexes, limit } = opts;
  const counts = new Map<number, number>();
  for (let i = 0; i < pixels.length; i++) counts.set(pixels[i], (counts.get(pixels[i]) ?? 0) + 1);
  const used = [...counts.keys()].filter((i) => hexes[i]);
  const labs = new Map(used.map((i) => [i, hexToLab(hexes[i]!)]));
  const pairs: NearPair[] = [];
  for (let x = 0; x < used.length; x++) {
    for (let y = x + 1; y < used.length; y++) {
      const d = ciede2000(labs.get(used[x])!, labs.get(used[y])!);
      if (d > limit) continue;
      const [a, b] =
        (counts.get(used[x]) ?? 0) >= (counts.get(used[y]) ?? 0)
          ? [used[x], used[y]]
          : [used[y], used[x]];
      pairs.push({ a, b, difference: d, touching: 0 });
    }
  }
  if (pairs.length) {
    const key = (p: number, q: number) => (p < q ? p * 65536 + q : q * 65536 + p);
    const byKey = new Map(pairs.map((p) => [key(p.a, p.b), p]));
    const touch = (i: number, j: number) => {
      const p = pixels[i],
        q = pixels[j];
      if (p === q) return;
      const pair = byKey.get(key(p, q));
      if (pair) pair.touching++;
    };
    for (let yy = 0; yy < height; yy++) {
      for (let xx = 0; xx < width; xx++) {
        const i = yy * width + xx;
        if (xx + 1 < width) touch(i, i + 1);
        if (yy + 1 < height) touch(i, i + width);
      }
    }
  }
  return pairs.sort((p, q) => p.difference - q.difference);
}
