// Tidy brush: clears speckle only inside the stitches the user brushed over.
//
// A "speck" is a patch of one colour of at most `maxSize` stitches that lies
// wholly inside the brushed area. It becomes the colour around it, but only
// when the two are close enough that the speck adds a thread change without
// adding visible detail. Strong contrast (an eye, a glint, a letter stroke)
// is left alone at either strength, which is what makes the brush safe to
// sweep over a face.

import { findConfetti, dominantSurroundingColour } from "./confetti-cleanup";
import { ciede2000, hexToLab } from "./thread-match";

/** CIEDE2000 limits: below this the speck counts as the same shade family. */
export const TIDY_STRENGTH = { gentle: 12, strong: 25 } as const;
export type TidyStrength = keyof typeof TIDY_STRENGTH;

export function tidyArea(opts: {
  pixels: Uint16Array;
  width: number;
  height: number;
  hexes: string[];
  area: Set<number>;
  maxSize: number;
  strength: TidyStrength;
  sentinel?: number;
}): { pixels: Uint16Array; changed: number } {
  const { pixels, width, height, hexes, area, maxSize, strength, sentinel } = opts;
  const grid = { cells: pixels, width, height };
  const options = sentinel != null && sentinel >= 0 ? { sentinel } : {};
  const labs = new Map<number, ReturnType<typeof hexToLab>>();
  const labOf = (i: number) => {
    let l = labs.get(i);
    if (!l) labs.set(i, (l = hexToLab(hexes[i] ?? "#000000")));
    return l;
  };
  const limit = TIDY_STRENGTH[strength];
  const out = new Uint16Array(pixels);
  let changed = 0;
  for (const region of findConfetti(grid, maxSize, options)) {
    if (!region.cells.every((i) => area.has(i))) continue;
    const dom = dominantSurroundingColour(grid, region.cells, options);
    if (dom == null || dom === region.paletteIdx) continue;
    if (ciede2000(labOf(region.paletteIdx), labOf(dom)) > limit) continue;
    for (const i of region.cells) out[i] = dom;
    changed += region.cells.length;
  }
  return { pixels: out, changed };
}
