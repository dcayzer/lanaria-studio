// Run: deno test --allow-read supabase/functions/chart/test-silhouette-steps.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { evenSilhouettes } from "./silhouette-steps.ts";

const W = 40, H = 40;
function shapeWithRightEdge(edge: number[]) {
  const g = new Uint16Array(W * H).fill(0);
  edge.forEach((xr, k) => { for (let x = 5; x <= xr; x++) g[(5 + k) * W + x] = 1; });
  return g;
}
const rightEdge = (g: Uint16Array, rows: number) => [...Array(rows)].map((_, k) => { let r = -1; for (let x = 0; x < W; x++) if (g[(5 + k) * W + x]) r = x; return r; });
const reversals = (a: number[]) => a.slice(1, -1).filter((v, i) => (v - a[i]) * (a[i + 2] - v) < 0).length;

Deno.test("silhouette: a gently tapering side wobbling in and out steps evenly", () => {
  // A straight taper from 25 to 21 over 24 rows, charted with one-stitch wobbles.
  const wobbly = [25, 25, 26, 25, 25, 24, 25, 24, 24, 23, 24, 24, 23, 23, 22, 23, 23, 22, 22, 21, 22, 22, 21, 21];
  const g = shapeWithRightEdge(wobbly);
  const res = evenSilhouettes(g, W, H, 0, {});
  assert(res.moved > 0);
  const after = rightEdge(g, wobbly.length);
  assertEquals(reversals(after), 0, `edge: ${after.join(",")}`);
  assertEquals(after[0], 25); assertEquals(after[after.length - 1], 21);
  for (let k = 0; k < after.length; k++) assert(Math.abs(after[k] - wobbly[k]) <= 1);
});

Deno.test("silhouette: a real step bigger than a stitch is kept", () => {
  const edge = [20, 20, 20, 20, 20, 20, 26, 26, 26, 26, 26, 26];
  const g = shapeWithRightEdge(edge);
  evenSilhouettes(g, W, H, 0, {});
  assertEquals(rightEdge(g, edge.length), edge);
});

Deno.test("silhouette: an already even edge is left alone", () => {
  const edge = [24, 24, 24, 23, 23, 23, 22, 22, 22, 21, 21, 21];
  const g = shapeWithRightEdge(edge);
  const before = g.slice();
  evenSilhouettes(g, W, H, 0, {});
  assertEquals([...g], [...before]);
});
