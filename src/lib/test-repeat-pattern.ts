// Tests for repeat-pattern.ts (Pattern art style: one motif repeated across the canvas).
// Run via: bun run src/lib/test-repeat-pattern.ts

import { composePattern } from "./repeat-pattern";

let passed = 0;
let failed = 0;
function t(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${(e as Error).message}`);
  }
}
function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

const S = "_";
const motif = ["_r_", "rrr", "_g_"].map((r) => r.split(""));
const W = 40, H = 30;
const full = Array.from({ length: H }, () => Array<boolean>(W).fill(true));

t("half-drop: a motif sits in the middle and the repeat runs edge to edge", () => {
  const g = composePattern({ width: W, height: H, mask: full, notStitchable: "X", background: ".", motif, sentinel: S, layout: "halfdrop" });
  assert(g[Math.floor(H / 2) - 1][Math.floor(W / 2)] === "r", "no motif in the middle");
  assert(g.every((row) => row.some((c) => c !== ".")), "a row with no motif stitches");
});

t("cells outside the canvas shape stay unstitchable", () => {
  const mask = full.map((row, y) => row.map((_, x) => x < 30 || y < 10));
  const g = composePattern({ width: W, height: H, mask, notStitchable: "X", background: ".", motif, sentinel: S, layout: "trellis", vine: "v" });
  for (let y = 10; y < H; y++) for (let x = 30; x < W; x++) assert(g[y][x] === "X", `stitch outside the shape at ${x},${y}`);
});

t("trellis: vine lines with a motif centred on the canvas", () => {
  const g = composePattern({ width: W, height: H, mask: full, notStitchable: "X", background: ".", motif, sentinel: S, layout: "trellis", vine: "v", leaf: "l" });
  assert(g[Math.floor(H / 2)][Math.floor(W / 2)] === "r", "no motif in the middle");
  assert(g.flat().includes("v"), "no vine");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} failed`);
