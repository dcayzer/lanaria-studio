import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { redrawSmallLettering } from "./lettering.ts";

const palette = [{ hex: "#FFFFFF" }, { hex: "#101010" }, { hex: "#909090" }];
const W = 400, H = 100, GW = 80, GH = 20;   // 5 pixels per stitch

function run(bars: Array<[number, number, number, number]>) {
  const pixels = new Uint8Array(W * H * 3).fill(255);
  for (const [x0, y0, w, h] of bars) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) pixels.fill(16, (y * W + x) * 3, (y * W + x) * 3 + 3);
  }
  const grid = new Uint16Array(GW * GH);
  grid[0] = 1;
  grid[5 * GW + 5] = 2;
  const usage: Record<string, number> = { "0": GW * GH - 2, "1": 1, "2": 1 };
  const report = redrawSmallLettering(pixels, W, H, grid, GW, GH, palette, usage);
  return { grid, usage, report };
}

// Four "H" shapes, 8 stitches tall.
const letters = [20, 70, 120, 170].flatMap((x): Array<[number, number, number, number]> => [
  [x, 30, 8, 40], [x + 22, 30, 8, 40], [x, 46, 30, 8],
]);

Deno.test("a line of small letters is redrawn in one ink", () => {
  const { grid, usage, report } = run(letters);
  assertEquals(report.lines.length, 1);
  assert(report.changed > 0);
  assertEquals(grid[8 * GW + 4], 1);
  assertEquals(usage["0"] + usage["1"] + usage["2"], GW * GH);
});

Deno.test("two shapes are not treated as lettering", () => {
  assertEquals(run(letters.slice(0, 6)).report.changed, 0);
});

Deno.test("strokes too thin for the stitch size are left as charted", () => {
  const hairlines = [20, 70, 120, 170].flatMap((x): Array<[number, number, number, number]> => [
    [x, 30, 1, 40], [x + 29, 30, 1, 40], [x, 49, 30, 1],
  ]);
  assertEquals(run(hairlines).report.changed, 0);
});
