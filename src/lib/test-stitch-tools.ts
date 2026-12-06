// Tests for stitch types, the tidy brush and near-colour pairs.
// Run: bun run src/lib/test-stitch-tools.ts

let passed = 0;
let failed = 0;
const Deno = {
  test(name: string, fn: () => void) {
    try {
      fn();
      passed++;
      console.log(`  ok  ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name}: ${(e as Error).message}`);
    }
  },
};
function assert(cond: unknown, msg = "assertion failed") {
  if (!cond) throw new Error(msg);
}
function assertEquals(a: unknown, b: unknown) {
  const x = JSON.stringify(a),
    y = JSON.stringify(b);
  if (x !== y) throw new Error(`${x} !== ${y}`);
}
import { applyStitch, decodeStitchLayer, visibleStitchLines, STITCH_BY_ID } from "./stitch-types";
import { tidyArea } from "./tidy-area";
import { findNearPairs } from "./near-colours";
import { estimateWithStitchTypes } from "./stitch-quantities";

Deno.test("stitch layer round-trips and drops unused kinds", () => {
  const W = 6,
    H = 6;
  let layer = applyStitch(undefined, W, H, [0, 1, 2, 6, 7, 8], "mosaic");
  layer = applyStitch(layer, W, H, [35], "scotch");
  const d = decodeStitchLayer(layer, W, H)!;
  assertEquals(d.kinds, ["mosaic", "scotch"]);
  assertEquals(d.cells[0], 1);
  assertEquals(d.cells[35], 2);
  layer = applyStitch(layer, W, H, [35], "tent");
  assertEquals(decodeStitchLayer(layer, W, H)!.kinds, ["mosaic"]);
  assertEquals(applyStitch(layer, W, H, [0, 1, 2, 6, 7, 8], "tent"), undefined);
  // A layer from a different size is ignored, not misplaced.
  assertEquals(decodeStitchLayer(layer, 7, 7), null);
});

Deno.test("lines stay inside their area", () => {
  const W = 6,
    H = 6;
  // Scotch over a 3x3 area: one whole tile, five lines.
  const idx: number[] = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) idx.push(y * W + x);
  const d = decodeStitchLayer(applyStitch(undefined, W, H, idx, "scotch"), W, H)!;
  assertEquals(visibleStitchLines(d, W, H, 0, 0, W, H).length, 5);
  // Remove one corner stitch: the lines crossing it are dropped.
  const d2 = decodeStitchLayer(applyStitch(undefined, W, H, idx.slice(1), "scotch"), W, H)!;
  const n = visibleStitchLines(d2, W, H, 0, 0, W, H).length;
  assert(n < 5 && n > 0, `got ${n}`);
  assert(STITCH_BY_ID.size >= 7);
});

Deno.test("tidy brush folds close specks inside the area and keeps contrast", () => {
  const W = 7,
    H = 3;
  // Colours: 0 mid green, 1 a slightly darker green, 2 black.
  const hexes = ["#5a8a4a", "#557f46", "#000000"];
  const px = new Uint16Array(W * H);
  px[1 * W + 1] = 1; // close speck, inside area
  px[1 * W + 3] = 2; // black speck (an eye), inside area
  px[1 * W + 5] = 1; // close speck, outside area
  const area = new Set<number>();
  for (let y = 0; y < H; y++) for (let x = 0; x < 5; x++) area.add(y * W + x);
  const r = tidyArea({
    pixels: px,
    width: W,
    height: H,
    hexes,
    area,
    maxSize: 3,
    strength: "strong",
  });
  assertEquals(r.changed, 1);
  assertEquals(r.pixels[1 * W + 1], 0);
  assertEquals(r.pixels[1 * W + 3], 2);
  assertEquals(r.pixels[1 * W + 5], 1);
});

Deno.test("near pairs: close colours found, distinct and background excluded", () => {
  const px = new Uint16Array([0, 0, 0, 1, 2, 3]);
  const pairs = findNearPairs({
    pixels: px,
    width: 6,
    height: 1,
    hexes: ["#f4f1e8", "#f2efe6", "#1a1a1a", null],
    limit: 7,
  });
  assertEquals(pairs.length, 1);
  assertEquals([pairs[0].a, pairs[0].b], [0, 1]);
  assertEquals(pairs[0].touching, 1);
});

Deno.test("decorative share adds to the tent estimate", () => {
  const base = estimateWithStitchTypes({
    usage: [{ id: "a", tent: 2000, decorative: 0 }],
    mesh: 13,
    stitchType: "continental",
    knownThreadKey: "milan-skein",
  });
  const split = estimateWithStitchTypes({
    usage: [{ id: "a", tent: 1000, decorative: 1000 }],
    mesh: 13,
    stitchType: "continental",
    knownThreadKey: "milan-skein",
  });
  assert(split.totalYards > base.totalYards, "decorative uses at least basketweave rate");
  assertEquals(split.lines[0].decorative, 1000);
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
