// Deno test — the final three-stitch minimum and the colour count (min-patch.ts).
// Run: deno test --allow-read supabase/functions/chart/test-min-patch.ts

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { enforceMinimumPatch, foldMinorShades, holdColourCount } from "./min-patch.ts";

const PAL = [
  { hex: "#FFFFFF", id: "BG" }, // 0 ground
  { hex: "#6E7A2A" },           // 1 leaf green
  { hex: "#7A8634" },           // 2 a shade from the green
  { hex: "#202020" },           // 3 near black
  { hex: "#CC515B" },           // 4 red
];

function grid(rows: string[]): { g: Uint16Array; W: number; H: number } {
  const H = rows.length, W = rows[0].length;
  const g = new Uint16Array(W * H);
  rows.forEach((r, y) => [...r].forEach((c, x) => { g[y * W + x] = Number(c); }));
  return { g, W, H };
}
const usageOf = (g: Uint16Array) => {
  const u: Record<string, number> = {};
  for (const v of g) u[String(v)] = (u[String(v)] ?? 0) + 1;
  return u;
};

Deno.test("a stray stitch of a near shade inside a field takes the field's colour", () => {
  const { g, W, H } = grid(["11111", "11211", "11111"]);
  const u = usageOf(g);
  const r = enforceMinimumPatch(g, W, H, PAL, u, undefined, 0);
  assertEquals(r.folded, 1);
  assert(g.every((v) => v === 1));
  assertEquals(u["2"], 0);
  assertEquals(u["1"], 15);
});

Deno.test("a two-stitch speck is folded, a three-stitch patch stays", () => {
  const { g, W, H } = grid(["1111111", "1221111", "1111221", "1111121"]);
  enforceMinimumPatch(g, W, H, PAL, usageOf(g), undefined, 0);
  assertEquals(g[1 * 7 + 1], 1);
  assertEquals(g[1 * 7 + 2], 1);
  assertEquals(g[2 * 7 + 4], 2);
  assertEquals(g[3 * 7 + 5], 2);
});

Deno.test("a diagonal line one stitch wide is one patch and is kept", () => {
  const { g, W, H } = grid(["10000", "01000", "00100", "00010", "00001"]);
  const before = g.slice();
  const r = enforceMinimumPatch(g, W, H, PAL, usageOf(g), undefined, 0);
  assertEquals(r.folded, 0);
  assertEquals([...g], [...before]);
});

Deno.test("stitches placed on purpose (an eye, a full stop) are kept", () => {
  const { g, W, H } = grid(["11111", "11311", "11111"]);
  const keep = new Uint8Array(W * H);
  keep[1 * 5 + 2] = 1;
  const r = enforceMinimumPatch(g, W, H, PAL, usageOf(g), keep, 0);
  assertEquals(r.keptOnPurpose, 1);
  assertEquals(g[1 * 5 + 2], 3);
});

Deno.test("a dot well apart from an even field is a detail; on the ground it is a stray", () => {
  const field = grid(["44444", "44344", "44444"]);
  enforceMinimumPatch(field.g, field.W, field.H, PAL, usageOf(field.g), undefined, 0);
  assertEquals(field.g[1 * 5 + 2], 3);
  const ground = grid(["00000", "00300", "00000"]);
  enforceMinimumPatch(ground.g, ground.W, ground.H, PAL, usageOf(ground.g), undefined, 0);
  assertEquals(ground.g[1 * 5 + 2], 0);
});

Deno.test("a dot whose colour turns up again close by is a broken streak and is folded", () => {
  // Brown veining broken into bits in a red field: each bit has another two stitches away.
  const { g, W, H } = grid(["4444444", "4434344", "4444444"]);
  enforceMinimumPatch(g, W, H, PAL, usageOf(g), undefined, 0);
  assert(g.every((v) => v === 4));
});

Deno.test("a lone stitch on a shape's edge goes to the colour it touches most, side by side", () => {
  // The 2 at the leaf's edge touches green on two sides and the ground on two.
  // Equal: the nearer shade (green) wins, so the edge is filled, not nibbled.
  const { g, W, H } = grid(["0000", "0021", "0111", "0111"]);
  enforceMinimumPatch(g, W, H, PAL, usageOf(g), undefined, 0);
  assertEquals(g[1 * 4 + 2], 1);
});

Deno.test("cleanup leaves no patch under three stitches anywhere", () => {
  const rows: string[] = [];
  let s = 7;
  for (let y = 0; y < 40; y++) {
    let r = "";
    for (let x = 0; x < 40; x++) { s = (s * 1103515245 + 12345) & 0x7fffffff; r += String(1 + (s % 3 === 0 ? 1 : 0)); }
    rows.push(r);
  }
  const { g, W, H } = grid(rows);
  enforceMinimumPatch(g, W, H, PAL, usageOf(g), undefined, 0);
  const seen = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (seen[i]) continue;
    const cells = [i]; seen[i] = 1;
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k], x = c % W, y = (c / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, j = Y * W + X;
        if (X >= 0 && Y >= 0 && X < W && Y < H && !seen[j] && g[j] === g[i]) { seen[j] = 1; cells.push(j); }
      }
    }
    assert(cells.length >= 3, `patch of ${cells.length} at ${i}`);
  }
});

Deno.test("the colour count asked for is the count given; the fewest-stitch thread folds to the nearest", () => {
  // A real-sized design: 2 stitches of the near shade 2 among 300 of green and red.
  const { g } = grid([...Array(10)].map((_, y) => "0000" + "1".repeat(15) + "4".repeat(15) + (y < 2 ? "2" : "1")));
  const u = usageOf(g);
  const r = holdColourCount(g, PAL, u, 3);
  assertEquals(r.before, 4);
  assertEquals(r.after, 3);
  assertEquals(r.folded, [{ from: 2, to: 1, stitches: 2 }]);
  assertEquals(u["2"], 0);
  assert(!g.includes(2));
});

Deno.test("an eye's thread and the background are never folded to hold the count", () => {
  const { g } = grid([...Array(10)].map((_, y) => "0000" + "1".repeat(15) + "4".repeat(15) + (y === 0 ? "3" : y < 3 ? "2" : "1")));
  const eyes = new Uint8Array(g.length);
  eyes[34] = 1; // the 3 is an eye
  const r = holdColourCount(g, PAL, usageOf(g), 3, eyes);
  assert(g.includes(3), "eye kept");
  assert(g.includes(0), "background kept");
  assertEquals(r.folded.map((f) => f.from), [2]);
});

Deno.test("in flat artwork a dark speck inside a shape may be a feature and stays; near shades and edge stitches still fold", () => {
  // Two nostrils (3) two apart in a red face, a near-shade speck (2) in green, a stray on the edge.
  const { g, W, H } = grid(["0000000000", "0444444110", "0434344121", "0444444111", "0444444110"]);
  const r = enforceMinimumPatch(g, W, H, PAL, usageOf(g), undefined, 0, 3, "features");
  assertEquals(g[2 * 10 + 2], 3);
  assertEquals(g[2 * 10 + 4], 3);
  assertEquals(r.keptFeatures, 2);
  assertEquals(g[2 * 10 + 8], 1);
  // The same nostrils in a photograph are folded (they repeat close by).
  const p = grid(["0000000000", "0444444110", "0434344121", "0444444111", "0444444110"]);
  enforceMinimumPatch(p.g, p.W, p.H, PAL, usageOf(p.g), undefined, 0, 3, "strict");
  assertEquals(p.g[2 * 10 + 2], 4);
});

Deno.test("a shade used for a sliver of the design folds into its near shade; a colour that stands apart stays", () => {
  // 200 green, 1 near shade of green, 1 red (far from everything), background round it.
  const g = new Uint16Array(400);
  for (let i = 0; i < 200; i++) g[i] = 1;
  g[200] = 2; g[201] = 4;
  const u = usageOf(g);
  const r = foldMinorShades(g, PAL, u, 0.005, 20);
  assertEquals(r.folded.map((f) => [f.from, f.to]), [[2, 1]]);
  assertEquals(g[200], 1);
  assertEquals(g[201], 4);
});

Deno.test("an eye's thread and a thread placed on purpose are never folded as minor shades", () => {
  const g = new Uint16Array(400);
  for (let i = 0; i < 200; i++) g[i] = 1;
  g[200] = 2; g[201] = 2;
  const eyes = new Uint8Array(400); eyes[200] = 1;
  foldMinorShades(g, PAL, usageOf(g), 0.005, 20, eyes);
  assertEquals(g[201], 2);
  const h = new Uint16Array(400);
  for (let i = 0; i < 200; i++) h[i] = 1;
  h[200] = 2;
  const placed = new Uint8Array(400); placed[200] = 1;
  foldMinorShades(h, PAL, usageOf(h), 0.005, 20, undefined, placed);
  assertEquals(h[200], 2);
});

Deno.test("over the count, a colour that stands apart is kept rather than merged", () => {
  // Greens 1 and 2 are near shades; red 4 and near black 3 stand apart. Limit 3 of 5.
  const { g } = grid([...Array(10)].map((_, y) => "0000" + "1".repeat(15) + "4".repeat(15) + (y === 0 ? "3" : y < 3 ? "2" : "1")));
  const r = holdColourCount(g, PAL, usageOf(g), 3);
  assertEquals(r.folded.map((f) => [f.from, f.to]), [[2, 1]]);
  assert(g.includes(3) && g.includes(4), "distinct colours kept");
  assertEquals(r.after, 4);
});

Deno.test("over the count, a near shade covering a real area (a duck's chest) is not merged", () => {
  // Green 2 is a near shade of green 1 but covers a third of the design.
  const { g } = grid(["0000111122", "0000111122", "0004444443"]);
  const r = holdColourCount(g, PAL, usageOf(g), 3);
  assertEquals(r.folded.length, 0);
  assert(g.includes(2));
});

Deno.test("a near shade that makes a part of the picture is not folded as a minor shade", () => {
  // A door (2) of a near shade of the wall (1), 12 stitches, and specks of 2 elsewhere.
  const { g } = grid([
    "1111111111111111", "1111122221111111", "1111122221111111", "1111122221111111",
    "1111111111111111", "1111111111111111", "1111111111111111", "1111111111111111",
    "1111111111111111", "1111111111111111", "1111111111111111", "1111111111111111",
  ].map((r) => r));
  const r = foldMinorShades(g, PAL, usageOf(g), 0.2, 20, undefined, undefined, 12, 16);
  assertEquals(r.folded.length, 0);
  const r2 = foldMinorShades(g, PAL, usageOf(g), 0.2, 20, undefined, undefined, 13, 16);
  assertEquals(r2.folded.length, 1);
});

Deno.test("a count with no gap limit merges the two most alike shades first, whatever their size", () => {
  // Greens 1 and 2 are the most alike, both large areas (2 the smaller); red 4 and near black 3 stand apart.
  const { g } = grid([...Array(10)].map(() => "0000" + "1".repeat(11) + "2".repeat(9) + "4".repeat(8) + "33"));
  const r = holdColourCount(g, PAL, usageOf(g), 4, undefined, Infinity, Infinity);
  assertEquals(r.folded.map((f) => [f.from, f.to]), [[2, 1]]);
  assert(g.includes(3) && g.includes(4) && !g.includes(2));
});
