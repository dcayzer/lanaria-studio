// Run: bun src/lib/test-painting-picture.ts
import { changedColours, drawStitches } from "./painting-picture";
let passed = 0, failed = 0;
const t = (name: string, fn: () => void) => { try { fn(); passed++; console.log("ok  ", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); } };
const assert = (c: boolean, m: string) => { if (!c) throw new Error(m); };
const S = 10, W = 6, H = 6;
const blankPicture = () => new Uint8ClampedArray(W * S * H * S * 4).fill(200);
const px = (a: Uint8ClampedArray, x: number, y: number) => [a[(y * W * S + x) * 4], a[(y * W * S + x) * 4 + 1], a[(y * W * S + x) * 4 + 2]];

t("an unchanged chart leaves the picture alone", () => {
  const cells = new Array(W * H).fill(0);
  const chart = { width: W, height: H, palette: [{ hex: "#112233" }], cells };
  const pic = blankPicture();
  assert(drawStitches(pic, W * S, H * S, W, H, changedColours(chart, chart, () => false)) === 0, "painted nothing");
  assert(px(pic, 30, 30).join() === "200,200,200", "picture kept");
});
t("a painted stitch is drawn into the picture in its thread colour", () => {
  const base = { width: W, height: H, palette: [{ hex: "#112233" }, { hex: "#FF0000" }], cells: new Array(W * H).fill(0) };
  const cur = { ...base, cells: base.cells.slice() };
  cur.cells[2 * W + 2] = 1; cur.cells[2 * W + 3] = 1;
  const pic = blankPicture();
  drawStitches(pic, W * S, H * S, W, H, changedColours(cur, base, () => false));
  assert(px(pic, 25, 25).join() === "255,0,0", "centre of the painted stitch is red");
  assert(px(pic, 5, 5).join() === "200,200,200", "far away keeps the picture");
});
t("a one-stitch line stays whole", () => {
  const base = { width: W, height: H, palette: [{ hex: "#112233" }, { hex: "#000000" }], cells: new Array(W * H).fill(0) };
  const cur = { ...base, cells: base.cells.slice() };
  for (let y = 0; y < H; y++) cur.cells[y * W + 3] = 1;
  const pic = blankPicture();
  drawStitches(pic, W * S, H * S, W, H, changedColours(cur, base, () => false));
  for (let y = 0; y < H * S; y++) assert(px(pic, 35, y).join() === "0,0,0", `line broken at ${y}`);
});
t("with nothing to compare, every stitch is drawn", () => {
  const cur = { width: W, height: H, palette: [{ hex: "#00FF00" }], cells: new Array(W * H).fill(0) };
  const pic = blankPicture();
  drawStitches(pic, W * S, H * S, W, H, changedColours(cur, null, () => false));
  assert(px(pic, 1, 1).join() === "0,255,0" && px(pic, 58, 58).join() === "0,255,0", "all green");
});
t("stitches outside a shaped canvas are never drawn", () => {
  const cur = { width: W, height: H, palette: [{ hex: "#00FF00" }, { hex: "#000000" }], cells: new Array(W * H).fill(1) };
  const pic = blankPicture();
  drawStitches(pic, W * S, H * S, W, H, changedColours(cur, null, (c) => c === 1));
  assert(px(pic, 30, 30).join() === "200,200,200", "kept");
});
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} failed`);
