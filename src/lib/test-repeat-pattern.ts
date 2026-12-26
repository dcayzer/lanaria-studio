// Tests for repeat-pattern.ts (Pattern art style: one motif repeated across the canvas).
// Run via: bun run src/lib/test-repeat-pattern.ts

import { composePattern, motifSize, thinnestPart, MIN_MOTIF } from "./repeat-pattern";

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

// A picture (RGBA) of a green stem `stem` pixels wide under a wide blue bell,
// on white, with soft one-pixel edges.
function picture(w: number, h: number, stem: number) {
  const d = new Uint8ClampedArray(w * h * 4).fill(255);
  const put = (x: number, y: number, c: number[]) => { const o = (y * w + x) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; };
  const cx = w >> 1;
  for (let y = 20; y < 120; y++) for (let x = cx - 50; x < cx + 50; x++) put(x, y, [90, 100, 200]);
  for (let y = 120; y < h - 20; y++) for (let x = cx - (stem >> 1); x < cx - (stem >> 1) + stem; x++) put(x, y, [45, 135, 60]);
  // Soft edges either side of the stem.
  for (let y = 120; y < h - 20; y++) { put(cx - (stem >> 1) - 1, y, [150, 195, 157]); put(cx - (stem >> 1) + stem, y, [150, 195, 157]); }
  return d;
}

t("thinnest part: a stem's width is found, soft edges are not a part", () => {
  const w = 200, h = 400;
  const thin = thinnestPart(picture(w, h, 18), w, h);
  // A soft edge pixel either side may count with the stem.
  assert(thin >= 17 && thin <= 20, `thinnest ${thin}`);
});

t("motif size: as many stitches as the thinnest part needs, within the canvas", () => {
  // A 400-pixel motif with an 18-pixel stem: 18 pixels should be at least
  // three quarters of a stitch, so about 17 stitches.
  assert(motifSize("halfdrop", 112, 112, 400, 200, 18) === 17, `got ${motifSize("halfdrop", 112, 112, 400, 200, 18)}`);
  // A finer stem needs more, up to what the canvas holds two of.
  assert(motifSize("halfdrop", 78, 78, 400, 200, 4) === 30, `got ${motifSize("halfdrop", 78, 78, 400, 200, 4)}`);
  // A chunky motif stays small, never under the floor.
  assert(motifSize("halfdrop", 112, 112, 400, 400, 200) === MIN_MOTIF, "below the floor");
  // A trellis leaves room for its diamonds.
  assert(motifSize("trellis", 78, 78, 400, 200, 4) === 19, `got ${motifSize("trellis", 78, 78, 400, 200, 4)}`);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} failed`);
