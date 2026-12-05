// Run: deno test supabase/functions/chart/test-subject-symmetry.ts
import { regularizeSymmetricShapes } from "./subject-symmetry.ts";

const W = 60, H = 60;
const PALETTE = [{ hex: "#FCFCFC" }, { hex: "#38741A" }, { hex: "#162759" }, { hex: "#296F5E" }];
const check = (ok: boolean, msg: string) => { if (!ok) throw new Error(msg); };

/** Build a grid from a left and right half-width per row, centred on column 30. */
function shape(rows: Array<[number, number]>): Uint16Array {
  const g = new Uint16Array(W * H);
  rows.forEach(([l, r], n) => { for (let x = 30 - l; x <= 30 + r; x++) g[(10 + n) * W + x] = 1; });
  return g;
}
const extents = (g: Uint16Array, y: number) => {
  const xs = [...Array(W).keys()].filter((x) => g[y * W + x] !== 0);
  return [30 - xs[0], xs[xs.length - 1] - 30];
};
const run = (g: Uint16Array) => regularizeSymmetricShapes(g, W, H, PALETTE, {});

Deno.test("a nearly symmetrical shape gets identical sides", () => {
  const rows: Array<[number, number]> = Array.from({ length: 36 }, (_, n) => [8 + (n >> 2), 8 + (n >> 2)]);
  rows[9] = [rows[9][0] + 1, rows[9][1]];
  rows[22] = [rows[22][0], rows[22][1] - 1];
  const g = shape(rows);
  run(g);
  for (let n = 0; n < rows.length; n++) {
    const [l, r] = extents(g, 10 + n);
    check(l === r, `row ${n}: ${l} v ${r}`);
  }
});

Deno.test("an uneven shape is left exactly as it was", () => {
  const g = shape(Array.from({ length: 36 }, (_, n) => [6 + (n % 12), 10 + ((n * 7) % 5)]));
  const before = g.slice();
  check(run(g).shapes.length === 0, "should not qualify");
  check(g.every((v, i) => v === before[i]), "grid changed");
});

Deno.test("a slanting shape is left exactly as it was", () => {
  const g = shape(Array.from({ length: 36 }, (_, n) => [10 - (n >> 2), 6 + (n >> 2)]));
  const before = g.slice();
  run(g);
  check(g.every((v, i) => v === before[i]), "grid changed");
});

Deno.test("stray colours in a dark outline join it, and the fill is untouched", () => {
  const g = shape(Array.from({ length: 36 }, () => [10, 10]));
  for (let y = 10; y < 46; y++) { g[y * W + 20] = 2; g[y * W + 40] = 2; }
  g[20 * W + 20] = 3;
  g[25 * W + 30] = 3; // interior detail
  run(g);
  check(g[20 * W + 20] === 2, "outline unified");
  check(g[25 * W + 30] === 3, "interior detail kept");
});
