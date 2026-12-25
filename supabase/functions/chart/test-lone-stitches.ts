// Run: deno test --allow-read supabase/functions/chart/test-lone-stitches.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { tidyLoneStitches } from "./lone-stitches.ts";

const BG = 0;
const W = 30, H = 30;
function blank() { return new Uint16Array(W * H).fill(BG); }
function fill(g: Uint16Array, x0: number, y0: number, x1: number, y1: number, c: number) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * W + x] = c;
}
function usageOf(g: Uint16Array) {
  const u: Record<string, number> = {};
  for (const c of g) u[String(c)] = (u[String(c)] ?? 0) + 1;
  return u;
}
const count = (g: Uint16Array, c: number) => [...g].filter((v) => v === c).length;
const at = (x: number, y: number) => y * W + x;
// background, base red, shadow red, near-black, pale glint, pale halo pink
const PAL = [{ hex: "#FCFCFC" }, { hex: "#C83C32" }, { hex: "#A63025" }, { hex: "#2A1A14" }, { hex: "#F4E8E4" }, { hex: "#EBB4C3" }];

Deno.test("lone: a stitch of a near shade on its own takes the colour round it", () => {
  const g = blank();
  fill(g, 5, 5, 24, 24, 1);
  g[at(10, 10)] = 2; g[at(18, 12)] = 2;
  tidyLoneStitches(g, W, H, PAL, usageOf(g), undefined, BG);
  assertEquals(g[at(10, 10)], 1);
  assertEquals(g[at(18, 12)], 1);
});

Deno.test("lone: a dot that stands out from an even field stays (a glint)", () => {
  const g = blank();
  fill(g, 5, 5, 24, 24, 1);
  g[at(12, 12)] = 4;
  tidyLoneStitches(g, W, H, PAL, usageOf(g), undefined, BG);
  assertEquals(g[at(12, 12)], 4);
});

Deno.test("lone: a diagonal line is a line and stays", () => {
  const g = blank();
  fill(g, 5, 5, 24, 24, 1);
  for (let k = 0; k < 8; k++) g[at(8 + k, 8 + k)] = 2;
  tidyLoneStitches(g, W, H, PAL, usageOf(g), undefined, BG);
  assertEquals(count(g, 2), 8);
});

Deno.test("lone: shading bands are left exactly as they are", () => {
  const g = blank();
  fill(g, 5, 5, 24, 24, 1);
  fill(g, 5, 15, 24, 24, 2);
  const before = g.slice();
  tidyLoneStitches(g, W, H, PAL, usageOf(g), undefined, BG);
  assertEquals([...g], [...before]);
});

Deno.test("lone: a pale fringe round a shape goes to the shape or the background", () => {
  const g = blank();
  fill(g, 6, 6, 23, 23, 5);
  fill(g, 7, 7, 22, 22, 1);
  tidyLoneStitches(g, W, H, PAL, usageOf(g), undefined, BG);
  assertEquals(count(g, 5), 0);
  assertEquals(count(g, 1) + count(g, BG), W * H);
});

Deno.test("lone: a leftover outline stitch on an edge joins the shape", () => {
  const g = blank();
  fill(g, 6, 6, 23, 23, 1);
  g[at(6, 6)] = 3; g[at(15, 23)] = 3;
  fill(g, 14, 2, 15, 5, 3);   // a stalk, a real shape
  tidyLoneStitches(g, W, H, PAL, usageOf(g), undefined, BG);
  assertEquals(g[at(6, 6)], 1);
  assertEquals(g[at(15, 23)], 1);
  assertEquals(count(g, 3), 8, "the stalk stays");
});

Deno.test("lone: a two-stitch speck folds in, a longer run does not", () => {
  const g = blank();
  fill(g, 5, 5, 24, 24, 1);
  g[at(8, 8)] = 2; g[at(9, 8)] = 2;                       // speck
  for (let x = 10; x <= 14; x++) g[at(x, 16)] = 2;        // a short line, five stitches
  tidyLoneStitches(g, W, H, PAL, usageOf(g), undefined, BG);
  assertEquals(g[at(8, 8)], 1);
  assertEquals(g[at(9, 8)], 1);
  assertEquals(count(g, 2), 5);
});

Deno.test("lone: protected stitches stay", () => {
  const g = blank();
  fill(g, 5, 5, 24, 24, 1);
  g[at(10, 10)] = 2;
  tidyLoneStitches(g, W, H, PAL, usageOf(g), new Set([at(10, 10)]), BG);
  assertEquals(g[at(10, 10)], 2);
});

Deno.test("lone: usage counts follow the stitches", () => {
  const g = blank();
  fill(g, 5, 5, 24, 24, 1);
  g[at(10, 10)] = 2;
  const u = usageOf(g);
  tidyLoneStitches(g, W, H, PAL, u, undefined, BG);
  assertEquals(u["2"], 0);
  assertEquals(u["1"], count(g, 1));
  assert(u["0"] === count(g, 0));
});
