// Run: bun src/lib/test-chart-pdf-picture.ts
import { pictureTiles } from "./chart-pdf";
let passed = 0, failed = 0;
const t = (name: string, fn: () => void) => { try { fn(); passed++; console.log("ok  ", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); } };
const assert = (c: boolean, m: string) => { if (!c) throw new Error(m); };
const MM = 72 / 25.4;

t("a picture that fits takes one page", () => {
  const tiles = pictureTiles(400, 523, 10 * MM);
  assert(tiles.length === 1 && tiles[0][0] === 0 && tiles[0][1] === 400, JSON.stringify(tiles));
});
t("an 8 inch canvas splits evenly across two pages, overlapping by 10 mm", () => {
  const tiles = pictureTiles(576, 523, 10 * MM);
  assert(tiles.length === 2, `${tiles.length} pages`);
  const [a, b] = tiles;
  assert(Math.abs((a[1] - a[0]) - (b[1] - b[0])) < 0.01, "even shares");
  assert(Math.abs(a[1] - b[0] - 10 * MM) < 0.01, "10 mm overlap");
  assert(a[0] === 0 && Math.abs(b[1] - 576) < 0.01, "covers it all");
});
t("every share fits on a page and the whole length is covered", () => {
  for (const total of [600, 900, 1200, 1500, 2016]) {
    const tiles = pictureTiles(total, 523, 10 * MM);
    assert(tiles.every(([s, e]) => e - s <= 523 + 0.01), `fits ${total}`);
    assert(tiles[0][0] === 0 && Math.abs(tiles[tiles.length - 1][1] - total) < 0.01, `covers ${total}`);
    for (let i = 1; i < tiles.length; i++) assert(tiles[i - 1][1] - tiles[i][0] > 10 * MM - 0.01, `overlap ${total}`);
  }
});
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} failed`);
