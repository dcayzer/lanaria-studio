// Run: bun run src/lib/test-detail-fit.ts
import assert from "node:assert/strict";
import { checkCanvasFit, CROWDED_LIMIT, crowding, findLettering, MIN_LETTERING_STITCHES, type Pixels } from "./detail-fit";

const W = 900, MESHES = [12, 13, 14, 18];
type Rgb = [number, number, number];
const blank = (h = W): Pixels & { data: Uint8ClampedArray } => ({ data: new Uint8ClampedArray(W * h * 4).fill(255), w: W, h });
const rect = (p: ReturnType<typeof blank>, x: number, y: number, w: number, h: number, [r, g, b]: Rgb) => {
  for (let Y = Math.round(y); Y < y + h; Y++) for (let X = Math.round(x); X < x + w; X++) if (X >= 0 && Y >= 0 && X < p.w && Y < p.h) { const i = (Y * p.w + X) * 4; p.data[i] = r; p.data[i + 1] = g; p.data[i + 2] = b; }
};
const INK: Rgb = [25, 35, 80];

// Letters on a five by seven grid, enough to spell a sign.
const FONT: Record<string, string[]> = {
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"], L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"], S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"], H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["111", "010", "010", "010", "010", "010", "111"], O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
};
const write = (p: ReturnType<typeof blank>, words: string, x: number, y: number, cap: number) => {
  const u = cap / 7;
  for (const c of words) {
    if (c === " ") { x += 4 * u; continue; }
    const rows = FONT[c];
    rows.forEach((row, j) => [...row].forEach((v, i) => { if (v === "1") rect(p, x + i * u, y + j * u, Math.ceil(u), Math.ceil(u), INK); }));
    x += (rows[0].length + 1.2) * u;
  }
};
const on = (inches: number) => ({ mesh: 14, widthIn: inches, heightIn: inches });

// A plain motif, however small the canvas: nothing to say.
const plain = blank();
rect(plain, 200, 200, 500, 500, [200, 60, 60]);
rect(plain, 320, 340, 60, 60, INK); rect(plain, 520, 340, 60, 60, INK); rect(plain, 340, 560, 220, 14, INK);
for (const size of [2, 3, 6]) assert.equal(checkCanvasFit(plain, on(size), MESHES), null, `plain motif at ${size} in`);

// A thin line is not a reason to warn: it is charted a stitch wide.
const whiskers = blank();
rect(whiskers, 250, 300, 400, 300, [230, 160, 90]);
for (let k = 0; k < 3; k++) { rect(whiskers, 60, 380 + k * 70, 190, 4, INK); rect(whiskers, 650, 380 + k * 70, 190, 4, INK); }
assert.equal(checkCanvasFit(whiskers, on(3), MESHES), null, "whiskers");

// Strings closer together than the stitches: crowded when small, fine when larger.
const strings = blank();
for (let k = 0; k <= 30; k++) { rect(strings, 150 + k * 20, 150, 5, 605, INK); rect(strings, 150, 150 + k * 20, 605, 5, INK); }
const tight = checkCanvasFit(strings, on(4), MESHES);
assert.ok(tight?.crowded && !tight.letteringStitches, "strings are crowded at 4 in");
assert.ok(tight.larger && tight.larger.widthIn > 4 && tight.larger.widthIn === tight.larger.heightIn, "and a larger square is offered");
assert.ok(crowding(strings, Math.round(tight.larger.widthIn * 14), Math.round(tight.larger.heightIn * 14)) <= CROWDED_LIMIT, "which is large enough");
assert.equal(checkCanvasFit(strings, tight.larger, MESHES), null, "so that it is not asked twice");

// Words: found, measured, and only mentioned when too small.
const sign = blank();
write(sign, "BLESS THIS", 120, 300, 70); write(sign, "HOUSE", 280, 420, 70);
const words = findLettering(sign);
assert.ok(words && words.letters === 14 && Math.abs(words.height * W - 70) < 3, `words found: ${JSON.stringify(words)}`);
const short = checkCanvasFit(sign, on(6), MESHES);
assert.ok(short?.letteringStitches && short.letteringStitches < MIN_LETTERING_STITCHES, "too short at 6 in");
assert.ok(short.larger && (short.larger.widthIn * 14 * 70) / W >= MIN_LETTERING_STITCHES, "and the canvas offered is large enough");
assert.equal(checkCanvasFit(sign, on(10), MESHES), null, "no mention at 10 in");

// Leaves and brushwork are not words.
const leaves = blank();
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let k = 0; k < 420; k++) { const x = 100 + rnd() * 700, y = 100 + rnd() * 700, a = rnd() * 3.14, l = 10 + rnd() * 26; for (let t = -l; t < l; t++) rect(leaves, x + Math.cos(a) * t, y + Math.sin(a) * t, 5, 5, [40 + rnd() * 40, 90, 50]); }
assert.equal(findLettering(leaves), null, "leaves");
// Nor is a fence.
const fence = blank();
for (let k = 0; k < 12; k++) { rect(fence, 80 + k * 60, 400, 26, 5, INK); rect(fence, 80 + k * 60, 400, 5, 120, INK); rect(fence, 101 + k * 60, 400, 5, 120, INK); }
assert.equal(findLettering(fence), null, "fence");

// A canvas that is not square keeps its shape.
const tall = blank(1350);
for (let k = 0; k <= 30; k++) { rect(tall, 150 + k * 20, 150, 5, 1000, INK); }
for (let k = 0; k <= 50; k++) rect(tall, 150, 150 + k * 20, 605, 5, INK);
const advice = checkCanvasFit(tall, { mesh: 14, widthIn: 4, heightIn: 6 }, MESHES);
assert.ok(advice?.larger && Math.abs(advice.larger.heightIn / advice.larger.widthIn - 1.5) < 0.08, `keeps its shape: ${JSON.stringify(advice)}`);

console.log("ok: warns only of crowding and of words too small to read; offers a canvas that is large enough");
