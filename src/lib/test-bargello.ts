// Run: bun run src/lib/test-bargello.ts
import assert from "node:assert/strict";
import { BARGELLO_PATTERNS, bargelloAt, bargelloRepeat, bargelloSegments, bargelloStitchId } from "./bargello";
import { STITCH_BY_ID, applyStitch, decodeStitchLayer, visibleStitchLines } from "./stitch-types";

for (const p of BARGELLO_PATTERNS) {
  const { w, h } = bargelloRepeat(p);
  const segs = bargelloSegments(p);
  // Every segment is upright, and every square of one repeat is covered by exactly one stitch.
  const cover = new Map<string, number>();
  for (const [x1, y1, x2, y2] of segs) {
    assert.equal(x1, x2, `${p.id}: stitch not upright`);
    for (let y = y1; y < y2; y++) {
      const k = `${x1 - 0.5},${((y % h) + h) % h}`;
      cover.set(k, (cover.get(k) ?? 0) + 1);
    }
  }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) assert.equal(cover.get(`${x},${y}`), 1, `${p.id}: square ${x},${y}`);
  // One colour per stitch, and the colour repeats with the pattern.
  for (const [x1, y1, , y2] of segs) {
    const x = x1 - 0.5, slot = bargelloAt(p, x, y1).slot;
    for (let y = y1; y < y2; y++) assert.equal(bargelloAt(p, x, y).slot, slot);
    assert.equal(bargelloAt(p, x + w, y1).key !== undefined, true);
  }
  // Line patterns: stitch lengths are the stated thread counts.
  if (p.kind === "line") {
    const lens = new Set(segs.map(([, a, , b]) => b - a));
    for (const l of lens) assert.ok(p.rows.includes(l), `${p.id}: length ${l}`);
    // Neighbouring columns overlap (a step smaller than the stitch), so rows join up.
    for (let x = 0; x < w; x++) assert.ok(Math.abs(p.tops[x] - p.tops[(x + 1) % w]) < Math.min(...p.rows), `${p.id}: step too big at ${x}`);
  }
  console.log(`${p.name.padEnd(18)} repeat ${w}x${h}, ${segs.length} stitches per repeat`);
}

// Stitch layer: lines drawn for an anchored fill line up with the colours.
const p = BARGELLO_PATTERNS[0];
const W = 40, H = 30, ox = 7, oy = 3;
const all = Array.from({ length: W * H }, (_, i) => i);
const id = bargelloStitchId(p, ox, oy);
const layer = decodeStitchLayer(applyStitch(undefined, W, H, all, id), W, H)!;
const lines = visibleStitchLines(layer, W, H, 0, 0, W, H);
assert.ok(STITCH_BY_ID.get(id), "registry builds bargello stitches");
for (const { seg: [x1, y1, , y2] } of lines) {
  const x = x1 - 0.5;
  const slot = bargelloAt(p, x - ox, y1 - oy).slot;
  for (let y = y1; y < y2; y++) assert.equal(bargelloAt(p, x - ox, y - oy).slot, slot, `line ${x},${y1} crosses a colour change`);
  if (y1 > 0) assert.notEqual(bargelloAt(p, x - ox, y1 - 1 - oy).key, bargelloAt(p, x - ox, y1 - oy).key, "line starts mid-stitch");
}
console.log(`ok: ${lines.length} stitch lines on a ${W}x${H} fill all match their colours`);

// Larger sizes keep the pattern's shape: every stitch k times longer, and the
// stitch id round-trips to the same scaled pattern.
import { scaleBargello, parseBargelloStitchId } from "./bargello";
for (const base of BARGELLO_PATTERNS) {
  const k = 3, big = scaleBargello(base, k);
  const segs = bargelloSegments(big);
  if (base.kind === "line") for (const [, a, , b] of segs) assert.ok(base.rows.map((r) => r * k).includes(b - a), `${base.id} x3 length`);
  const back = parseBargelloStitchId(bargelloStitchId(base, 5, 7, k))!;
  assert.deepEqual(bargelloRepeat(back.pattern), bargelloRepeat(big));
}
console.log("ok: larger sizes scale every stitch and round-trip");
