// Run: bun run src/lib/test-background-suggest.ts
import assert from "node:assert/strict";
import { suggestBackgroundCells } from "./background";
// 6x4: colour 0 is a big L-shaped area, colour 1 a motif, colour 2 outside the shape.
const W = 6, H = 4;
const px = [
  2, 0, 0, 0, 0, 2,
  0, 1, 1, 0, 0, 0,
  0, 1, 1, 0, 3, 0,
  2, 0, 0, 0, 0, 2,
];
const pal = [{ id: "310" }, { id: "666" }, { id: "__ns" }, { id: "B5200" }];
const got = suggestBackgroundCells(px, W, H, pal, 2).sort((a, b) => a - b);
// Cells 6 and 12 are colour 0 too but cut off from the main area.
assert.deepEqual(got, [1, 2, 3, 4, 9, 10, 11, 15, 17, 19, 20, 21, 22]);
const withB = suggestBackgroundCells(px, W, H, [...pal.slice(0, 3), { id: "BG" }], 2);
assert.deepEqual(withB, [16]);
console.log("ok: largest single-colour area chosen, outside-shape stitches skipped");
