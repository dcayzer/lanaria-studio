import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { thinChartedLines } from "./thin-lines.ts";

// A thin black diagonal line on white, 60 stitches long at 20 px a stitch,
// charted two stitches wide (as an area-average resize leaves it).
function scene() {
  const S = 60, pps = 20, W = S * pps;
  const src = new Uint8Array(W * W * 3).fill(255);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    if (Math.abs(x - y) <= 5) { const i = (y * W + x) * 3; src[i] = src[i + 1] = src[i + 2] = 0; }
  }
  const palette = [{ hex: "#FCFCFC", id: "BG" }, { hex: "#2F3136", id: "998" }];
  const grid = new Uint16Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (Math.abs(x - y) <= 1 && (x === y || (x + y) % 2 === 0 || x === y + 1)) grid[y * S + x] = 1;
  const usage: Record<string, number> = { "0": 0, "1": 0 };
  for (const v of grid) usage[String(v)]++;
  return { src, W, S, grid, palette, usage };
}

Deno.test("a thin diagonal line charted in a band is redrawn one stitch wide, corner to corner", () => {
  const { src, W, S, grid, palette, usage } = scene();
  const placed = new Uint8Array(S * S);
  const r = thinChartedLines(src, W, W, grid, S, S, S, S, 0, 0, palette, usage, undefined, placed);
  assert(r.applied, JSON.stringify(r));
  // Every row holds exactly one stitch of the line, on the diagonal or next to it.
  for (let y = 1; y < S - 1; y++) {
    let n = 0;
    for (let x = 0; x < S; x++) if (grid[y * S + x] === 1) { n++; assert(Math.abs(x - y) <= 1); }
    assertEquals(n, 1, `row ${y}`);
  }
  // Drawn stitches are kept by later tidying; the counts add up.
  assert(placed.some((v) => v === 1));
  assertEquals(usage["0"] + usage["1"], S * S);
});

Deno.test("a small motif with only a dark mark or two is left alone", () => {
  const S = 60, pps = 20, W = S * pps;
  const src = new Uint8Array(W * W * 3).fill(255);
  for (let y = 400; y < 420; y++) for (let x = 400; x < 404; x++) { const i = (y * W + x) * 3; src[i] = src[i + 1] = src[i + 2] = 0; }
  const grid = new Uint16Array(S * S);
  grid[20 * S + 20] = 1;
  const usage = { "0": S * S - 1, "1": 1 };
  const before = grid.slice();
  const r = thinChartedLines(src, W, W, grid, S, S, S, S, 0, 0, [{ hex: "#FCFCFC", id: "BG" }, { hex: "#2F3136", id: "998" }], usage);
  assert(!r.applied);
  assertEquals(grid, before);
});
