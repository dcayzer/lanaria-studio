// Deno test — outlines eased on a small motif (small-outlines.ts).
// Run: deno test --allow-read supabase/functions/chart/test-small-outlines.ts

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { easeSmallOutlines } from "./small-outlines.ts";

const W = 400, H = 400;
type RGB = [number, number, number];
const CREAM: RGB = [247, 241, 208], BROWN: RGB = [122, 108, 81], OLIVE: RGB = [110, 122, 42];
const PINK: RGB = [229, 178, 182], BLACK: RGB = [20, 20, 20], WHITE: RGB = [255, 255, 255];

// A pale disc with a thin brown outline (a cream rabbit on white), and an
// olive panel with a thin black outline, a pink stripe parted from it by a
// thin black line, and a small black dot (an eye).
function picture(): Uint8Array {
  const rgb = new Uint8Array(W * H * 3);
  const put = (x: number, y: number, c: RGB) => { const o = (y * W + x) * 3; rgb[o] = c[0]; rgb[o + 1] = c[1]; rgb[o + 2] = c[2]; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = WHITE;
    const d = Math.hypot(x - 110, y - 200);
    if (d < 90) c = CREAM;
    if (d >= 90 && d < 94) c = BROWN;
    if (x >= 230 && x < 380 && y >= 120 && y < 280) {
      c = y < 200 ? OLIVE : PINK;
      if (y >= 198 && y < 202) c = BLACK;                                  // line between the two fills
      if (x < 234 || x >= 376 || y < 124 || y >= 276) c = BLACK;            // outline round the panel
      if (Math.hypot(x - 300, y - 160) < 4) c = BLACK;                      // the eye
    }
    put(x, y, c);
  }
  return rgb;
}
const at = (rgb: Uint8Array, x: number, y: number): RGB => { const o = (y * W + x) * 3; return [rgb[o], rgb[o + 1], rgb[o + 2]]; };
const dark = (c: RGB) => c[0] + c[1] + c[2] < 200;

Deno.test("on a small motif, lines between colours and round a bold motif go; a pale motif keeps its outline; the eye stays", () => {
  const rgb = picture();
  const r = easeSmallOutlines(rgb, W, H, 20); // 20 stitches across: 20 pixels a stitch, lines a fifth of a stitch
  assert(r.applied, JSON.stringify(r));
  // The line between olive and pink is gone.
  assert(!dark(at(rgb, 300, 199)) && !dark(at(rgb, 300, 200)), "line between fills erased");
  // The black outline round the olive panel is gone.
  assert(!dark(at(rgb, 231, 160)), "bold motif's outline erased");
  // The cream disc keeps an outline, still well apart from the white.
  const o = at(rgb, 110 + 92, 200);
  assert(o[0] + o[1] + o[2] < 600, `pale motif keeps its outline: ${o}`);
  // The eye is untouched.
  assertEquals(at(rgb, 300, 160), BLACK);
});

Deno.test("when the chart is large enough for its lines, nothing changes", () => {
  const rgb = picture();
  const before = rgb.slice();
  const r = easeSmallOutlines(rgb, W, H, 80); // 5 pixels a stitch: a 4 pixel line is most of a stitch
  assertEquals(r.applied, false);
  assertEquals(rgb, before);
});
