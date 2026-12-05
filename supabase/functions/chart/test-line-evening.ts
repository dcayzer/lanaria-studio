// Run: deno test --allow-read supabase/functions/chart/test-line-evening.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { evenStroke } from "./line-evening.ts";

function draw(W: number, H: number, cols: number[][]) {
  const g = new Uint16Array(W * H);
  const s = new Set<number>();
  cols.forEach((xs, y) => xs.forEach((x) => { g[y * W + x] = 1; s.add(y * W + x); }));
  return { g, s };
}
const runs = (g: Uint16Array, W: number, H: number) => {
  // column of the line's left edge per row
  const xs: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y * W + x] === 1) { xs.push(x); break; }
  return xs;
};

Deno.test("evening: jagged sloping single-stitch line becomes an even staircase, same ends", () => {
  const W = 12, H = 24;
  const xs = [3,3,3,4,3,3,4,4,4,3,4,4,5,4,5,5,5,5,6,5,6,6,6,6];
  const { g, s } = draw(W, H, xs.map((x) => [x]));
  evenStroke(g, W, H, s, 1, () => false);
  const out = runs(g, W, H);
  assertEquals(out[0], 3); assertEquals(out[H - 1], 6);
  for (let i = 1; i < H; i++) assert(out[i] >= out[i - 1], "no step backwards");
});

Deno.test("evening: two-stitch line keeps its width and loses its three-wide kinks", () => {
  const W = 12, H = 20;
  const rows: number[][] = [];
  for (let y = 0; y < H; y++) { const x = 2 + Math.floor(y / 7); rows.push(y % 7 === 6 && y < 18 ? [x, x + 1, x + 2] : [x, x + 1]); }
  const { g, s } = draw(W, H, rows);
  evenStroke(g, W, H, s, 1, () => false);
  for (let y = 0; y < H; y++) {
    let n = 0; for (let x = 0; x < W; x++) n += g[y * W + x] === 1 ? 1 : 0;
    assertEquals(n, 2, `row ${y} width`);
  }
});

Deno.test("evening: upright bar is never touched", () => {
  const W = 8, H = 16;
  const rows: number[][] = [];
  for (let y = 0; y < H; y++) rows.push(y === 8 ? [3, 4] : [3]);
  const { g, s } = draw(W, H, rows);
  const before = g.slice();
  const r = evenStroke(g, W, H, s, 1, () => false);
  assertEquals(r.runs, 0); assertEquals([...g], [...before]);
});

Deno.test("evening: protected cells abort the change", () => {
  const W = 12, H = 24;
  const xs = [3,3,3,4,3,3,4,4,4,3,4,4,5,4,5,5,5,5,6,5,6,6,6,6];
  const { g, s } = draw(W, H, xs.map((x) => [x]));
  const before = g.slice();
  evenStroke(g, W, H, s, 1, () => true);
  assertEquals([...g], [...before]);
});
