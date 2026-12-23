// Run: bun run src/lib/test-border-tiling.ts
// Every hand-charted border, at many square and rectangular sizes:
//  - never larger than the canvas (so it is never cut off)
//  - reads the same from both corners (mirror-symmetric), for every border
//    whose motifs are themselves symmetric
//  - no gaps along the band for the solid borders
import { HAND_BORDERS } from "../data/hand-charted-borders";
import { tileHandBorder } from "./hand-charted-border-tiling";

// Motifs that face one way round the frame, so a mirror image is not expected.
const DIRECTIONAL = new Set(["small-flowers", "oak-and-acorn", "large-waves", "small-wave", "scroll", "hellenic"]);
const SOLID = new Set(["spades", "oak-and-acorn", "large-waves", "small-wave", "hellenic"]);
let failed = 0;
const fail = (m: string) => {
  failed++;
  console.log("FAIL", m);
};
for (const b of HAND_BORDERS) {
  for (let w = 40; w <= 200; w += 7) {
    for (const h of [w, w + 23, Math.max(40, w - 19)]) {
      const g = tileHandBorder(b, w, h);
      const H = g.length,
        W = g[0].length;
      const minSide = 2 * b.corner.width + 30;
      if ((W > w && w >= minSide) || (H > h && h >= minSide))
        fail(`${b.id} ${w}x${h} -> ${W}x${H} too big`);
      if (!DIRECTIONAL.has(b.id)) {
        let m = 0;
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++)
            if (g[y][x] !== g[y][W - 1 - x] || g[y][x] !== g[H - 1 - y][x]) m++;
        if (m) fail(`${b.id} ${w}x${h} not symmetric (${m} stitches)`);
      }
      if (SOLID.has(b.id)) {
        const ch = b.corner.height;
        let z = 0;
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++)
            if ((y < ch || y >= H - ch || x < ch || x >= W - ch) && !g[y][x]) z++;
        if (z) fail(`${b.id} ${w}x${h} ${z} gaps in the band`);
      }
    }
  }
}
console.log(failed ? `${failed} failed` : `all ${HAND_BORDERS.length} borders pass`);
if (failed) process.exit(1);
