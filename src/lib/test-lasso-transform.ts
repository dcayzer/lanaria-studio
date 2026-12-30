// Tests for transformLasso and clearLasso in lasso-transform.ts.
// Run via: bun run src/lib/test-lasso-transform.ts

import { clearLasso, flipMotifCells, transformLasso } from "./lasso-transform";
import { rotateCells } from "./layer-model";

let passed = 0;
let failed = 0;
function t(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}: ${(e as Error).message}`);
  }
}
function eq(a: unknown, b: unknown, msg = "") {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) throw new Error(`${msg} expected ${sb}, got ${sa}`);
}
// A chart as rows of letters: "." is the background (0), letters 1, 2, 3...
const KEY = ".abcdefgh";
function grid(rows: string[]) {
  const H = rows.length, W = rows[0].length;
  const px = new Uint16Array(W * H);
  rows.forEach((row, y) => [...row].forEach((ch, x) => (px[y * W + x] = KEY.indexOf(ch))));
  return { px, W, H };
}
function show(px: ArrayLike<number>, W: number, H: number) {
  const out: string[] = [];
  for (let y = 0; y < H; y++) {
    let s = "";
    for (let x = 0; x < W; x++) s += KEY[px[y * W + x]];
    out.push(s);
  }
  return out;
}
function selOf(rows: string[]) {
  const s = new Set<number>();
  const W = rows[0].length;
  rows.forEach((row, y) => [...row].forEach((ch, x) => ch === "#" && s.add(y * W + x)));
  return s;
}

console.log("lasso-transform");

t("an L-shaped selection flipped left to right lands as its mirror image", () => {
  const { px, W, H } = grid([
    "......",
    ".ab...",
    ".c....",
    ".d....",
    "......",
  ]);
  const sel = selOf([
    "......",
    ".##...",
    ".#....",
    ".#....",
    "......",
  ]);
  const r = transformLasso(px, W, H, sel, "mirrorH", 0)!;
  eq(show(r.pixels, W, H), [
    "......",
    ".ba...",
    "..c...",
    "..d...",
    "......",
  ]);
  eq([...r.selection].sort((a, b) => a - b), [...selOf([
    "......",
    ".##...",
    "..#...",
    "..#...",
    "......",
  ])].sort((a, b) => a - b), "selection follows the stitches");
});

t("stitches the flipped shape leaves take the colour around it, not the shape's colours", () => {
  const { px, W, H } = grid([
    "eeeee",
    "eabee",
    "eaeee",
    "eeeee",
  ]);
  const sel = selOf([
    ".....",
    ".##..",
    ".#...",
    ".....",
  ]);
  const r = transformLasso(px, W, H, sel, "mirrorV", KEY.indexOf("e"))!;
  eq(show(r.pixels, W, H), [
    "eeeee",
    "eaeee",
    "eabee",
    "eeeee",
  ]);
});

t("flipping twice gives back the chart exactly", () => {
  const { px, W, H } = grid([
    "......",
    ".abc..",
    ".d.e..",
    "..f...",
  ]);
  const sel = selOf([
    "......",
    ".###..",
    ".#.#..",
    "..#...",
  ]);
  for (const k of ["mirrorH", "mirrorV", "rot180"] as const) {
    const once = transformLasso(px, W, H, sel, k, 0)!;
    const twice = transformLasso(once.pixels, W, H, once.selection, k, 0)!;
    eq(show(twice.pixels, W, H), show(px, W, H), k);
  }
});

t("four quarter turns give back the chart exactly", () => {
  const { px, W, H } = grid([
    "........",
    "..abc...",
    "..d.....",
    "........",
    "........",
    "........",
  ]);
  let cur: { pixels: ArrayLike<number>; selection: Set<number> } = { pixels: px, selection: selOf([
    "........",
    "..###...",
    "..#.....",
    "........",
    "........",
    "........",
  ]) };
  const shapes: string[][] = [];
  for (let i = 0; i < 4; i++) {
    cur = transformLasso(cur.pixels, W, H, cur.selection, "rot90", 0)!;
    shapes.push(show(cur.pixels, W, H));
  }
  eq(shapes[0], [
    "..da....",
    "...b....",
    "...c....",
    "........",
    "........",
    "........",
  ], "first turn, clockwise about the centre (half a stitch up and left)");
  eq(shapes[3], show(px, W, H), "back where it started");
});

t("a quarter turn near the edge is kept on the chart", () => {
  const { px, W, H } = grid([
    "abcd",
    "....",
    "....",
    "....",
  ]);
  const r = transformLasso(px, W, H, selOf(["####", "....", "....", "...."]), "rot90", 0)!;
  eq(r.selection.size, 4);
  for (const i of r.selection) if (i < 0 || i >= W * H) throw new Error("off the chart");
});

t("stitches outside the canvas shape are never changed", () => {
  const { px, W, H } = grid([
    "abc",
    "...",
  ]);
  const locked = (i: number) => i === 2; // the 'c' corner is outside the canvas
  const r = transformLasso(px, W, H, selOf(["###", "..."]), "mirrorH", 0, locked)!;
  eq(show(r.pixels, W, H), [
    ".bc",
    "...",
  ], "c untouched; a, whose mirror place is locked, is lifted and not put down");
});

t("clearLasso clears only the selected stitches", () => {
  const { px, W } = grid(["abc", "def"]);
  const out = clearLasso(px, selOf(["#.#", ".#."]), 0);
  eq(show(out, W, 2), [".b.", "d.f"]);
});

t("a placed motif flipped shows mirrored across the chart, whatever its rotation", () => {
  const cells = [
    ["a", "b", "c"],
    ["d", "e", "f"],
  ];
  const mirrorLR = (g: string[][]) => g.map((r) => r.slice().reverse());
  const mirrorTB = (g: string[][]) => g.slice().reverse();
  for (const deg of [0, 90, 180, 270] as const) {
    eq(rotateCells(flipMotifCells(cells, deg, "h"), deg), mirrorLR(rotateCells(cells, deg)), `left to right at ${deg}`);
    eq(rotateCells(flipMotifCells(cells, deg, "v"), deg), mirrorTB(rotateCells(cells, deg)), `top to bottom at ${deg}`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} failed`);
