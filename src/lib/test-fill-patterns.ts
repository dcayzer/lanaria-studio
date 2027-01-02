// Run: bun run src/lib/test-fill-patterns.ts
import assert from "node:assert/strict";
import {
  PATTERNS, DEFAULT_BORDER_FILL, EDGE_SLOT, borderBand, borderSlots, borderThreads, fillAreaSlots, isMotifPattern,
  readBorderFill, type PatternSize, type StripeWay,
} from "./fill-patterns";
import { borderToLayer, borderInsets, insideBorderMask, letterAreaInsideBorder } from "./border-layers";
import { borderBargelloStitchId, findBargello, parseBargelloStitchId } from "./bargello";
import { isBargelloStitch, STITCH_BY_ID } from "./stitch-types";
import { shapeMask } from "./canvas-shape-mask";
import { THREAD_PALETTES } from "../data/threadPalettes";

const SIZES: PatternSize[] = [1, 2, 3];
// Whole motifs only: every connected patch of motif stitches has one of the
// pattern's own sizes.
function patches(s: Int8Array, w: number, h: number): number[] {
  const seen = new Uint8Array(w * h), out: number[] = [];
  for (let a = 0; a < s.length; a++) {
    if (seen[a] || s[a] < 1 || s[a] === EDGE_SLOT) continue;
    const q = [a]; seen[a] = 1;
    for (let k = 0; k < q.length; k++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = (q[k] % w) + dx, y = Math.floor(q[k] / w) + dy, j = y * w + x;
      if (x >= 0 && y >= 0 && x < w && y < h && !seen[j] && s[j] >= 1 && s[j] !== EDGE_SLOT) { seen[j] = 1; q.push(j); }
    }
    out.push(q.length);
  }
  return out;
}
let checked = 0;
for (const [w, h] of [[96, 96], [97, 120], [60, 84], [150, 101], [48, 48]])
  for (const p of PATTERNS) for (const size of SIZES) for (const wide of [0.5, 1, 1.5, 2])
    for (const edge of [true, false]) for (const stripes of (p.id === "stripes" ? ["across", "around", "diagonal"] : ["across"]) as StripeWay[]) {
      const band = borderBand(wide, 12, w, h), fill = { ...DEFAULT_BORDER_FILL, pattern: p.id, size, widthIn: wide, edge, stripes };
      const s = borderSlots(fill, p.slots.length, band, w, h);
      const line = edge ? (band >= 14 ? 2 : 1) : 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = Math.min(x, y, w - 1 - x, h - 1 - y), v = s[y * w + x];
        if (d >= band) assert.equal(v, -1, "nothing inside the border");
        else if (d >= band - line) assert.equal(v, EDGE_SLOT, "the edging line is whole");
        else assert.ok(v >= 0 && v < p.slots.length, `${p.id}: every stitch has a thread`);
      }
      if (isMotifPattern(p.id)) {
        const sizes = new Set(patches(s, w, h));
        assert.ok(sizes.size > 0 || band < 6, `${p.id} ${size} band ${band}: never an empty border`);
        assert.ok(sizes.size <= 1, `${p.id} ${size} ${w}x${h} band ${band}: only whole motifs, got ${[...sizes]}`);
        if (w % 2 === 0 && h % 2 === 0 && p.id === "polka-dot")
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
            assert.equal(s[y * w + x], s[y * w + w - 1 - x], `dots match left and right (${w}x${h} band ${band} size ${size})`);
      }
      if (isMotifPattern(p.id)) {
        // Along the top row of motifs: one spacing throughout, except the
        // step beside each corner.
        const row = [...Array(band).keys()].find((y) => s.slice(y * w, y * w + w).some((v) => v >= 1 && v !== EDGE_SLOT));
        if (row !== undefined) {
          const starts: number[] = [];
          for (let x = 0; x < w; x++) { const on = (i: number) => i >= 0 && s[row * w + i] >= 1 && s[row * w + i] !== EDGE_SLOT; if (on(x) && !on(x - 1)) starts.push(x); }
          const per = p.id === "mini-heart" || (p.id === "mini-flower" && size === 3) ? 2 : 1; // two lobes on the top row
          const at = starts.filter((_, i) => i % per === 0), inner = at.filter((x) => x > band + 9 && x < w - band - 18);
          const steps = new Set(inner.slice(1).map((v, i) => v - inner[i]));
          assert.ok(steps.size <= 1, `${p.id} ${size} ${w}x${h} band ${band}: even spacing, got ${[...steps]}`);
        }
      }
      if (p.id === "stripes" && stripes === "across")
        for (let i = 0; i < w; i++) { assert.equal(s[i], s[w - 1 - i]); assert.equal(s[i], s[(h - 1) * w + i]); }
      checked++;
    }
// Shaped canvases: the border follows the outline and stays inside it.
for (const shape of ["circle", "oval", "stocking"] as const) {
  const w = 96, h = shape === "stocking" ? 180 : shape === "oval" ? 72 : 96;
  const m = shapeMask(shape, w, h, w / 12, h / 12);
  for (const p of PATTERNS) {
    const s = borderSlots({ ...DEFAULT_BORDER_FILL, pattern: p.id, size: 1 }, p.slots.length, 12, w, h, m);
    let on = 0;
    s.forEach((v, i) => { if (v >= 0) { on++; assert.ok(m[Math.floor(i / w)][i % w], `${shape} ${p.id} inside the shape`); } });
    assert.ok(on > 500);
    if (isMotifPattern(p.id)) {
      assert.ok(patches(s, w, h).length > 8, `${shape} ${p.id} has motifs`);
      assert.ok(new Set(patches(s, w, h)).size <= 1, `${shape} ${p.id}: whole motifs`);
    }
  }
}
// Bargello is centred: patterns that are symmetrical in themselves mirror left to right.
for (const id of ["flame-stitch", "flame", "peaks", "diamond-lattice", "gentlewave"]) for (const w of [96, 97, 120, 131]) for (const size of SIZES) {
  const s = borderSlots({ ...DEFAULT_BORDER_FILL, pattern: "bargello", bargelloId: id, size }, 4, 14, w, 96);
  // A single-stitch peak can't sit dead centre on an even canvas, so the
  // mirror line may fall half a stitch to either side, and no further.
  const off = [-1, 0, 1].map((slide) => {
    let n = 0;
    for (let y = 0; y < 96; y++) for (let x = 2; x < 12; x++) {
      const a = s[y * w + x], b = s[y * w + w - 1 - x + slide];
      if (a >= 0 && a !== EDGE_SLOT && b >= 0 && b !== EDGE_SLOT && a !== b) n++;
    }
    return n;
  });
  assert.equal(Math.min(...off), 0, `${id} ${w} size ${size} is centred to within a stitch`);
}
// Background areas: whole motifs, everything covered, same place each time.
{
  const w = 80, h = 80, a = new Set<number>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - 40, y - 40) > 22) a.add(y * w + x);
  for (const p of PATTERNS) if (p.id !== "stripes" && p.id !== "bargello") for (const size of SIZES) {
    const s = fillAreaSlots(p.id, size, a, w, h);
    for (let i = 0; i < w * h; i++) assert.equal(s[i] >= 0, a.has(i));
    if (isMotifPattern(p.id)) assert.equal(new Set(patches(s, w, h)).size, 1, p.id);
  }
}
// The layer the chart uses: real threads, room left for lettering and the
// background tool, never more than the share allowed.
{
  const pal = THREAD_PALETTES.appletons, S = "__";
  for (const wide of [0.5, 1, 4]) {
    const band = borderBand(wide, 12, 96, 96);
    const layer = borderToLayer("b", { style: "filled", colors: [], fill: { ...DEFAULT_BORDER_FILL, widthIn: wide }, band }, 96, 96, pal, S)!;
    const cells = layer.cells as string[][];
    assert.deepEqual(borderInsets(cells, S), { left: band, right: band, top: band, bottom: band });
    assert.ok(letterAreaInsideBorder(cells, S), "lettering has room");
    assert.equal(insideBorderMask(cells, S)!.reduce((n, v) => n + v, 0), (96 - 2 * band) ** 2);
    assert.ok(cells.flat().every((c) => c === S || pal.some((t) => t.code === c)));
  }
  assert.equal(borderToLayer("b", { style: "filled", colors: [] }, 96, 96, pal, S), null);
}
// A border's Bargello draws like any other but is never taken for the background.
{
  const id = borderBargelloStitchId(findBargello("flame"), 5, 3, 2);
  assert.equal(isBargelloStitch(id), false);
  assert.ok(parseBargelloStitchId(id));
  assert.ok(STITCH_BY_ID.get(id)!.segments.length > 0);
}
// Threads: chosen ones kept per pattern; damaged saves are put right.
{
  const f = { ...DEFAULT_BORDER_FILL, pattern: "mini-heart" as const, threads: { "mini-heart": [null, "#112233"], stripes: ["#010101", "#020202", "#030303"] } };
  assert.equal(borderThreads(f).hexes[1], "#112233");
  assert.equal(borderThreads({ ...f, pattern: "stripes" }).hexes.length, 3);
  assert.equal(readBorderFill({ pattern: "nope", widthIn: -2, size: 9 }).pattern, "gingham");
  assert.equal(readBorderFill(undefined).widthIn, 1);
}
console.log(`ok: ${checked} borders, shapes, background areas, layer and saves`);
