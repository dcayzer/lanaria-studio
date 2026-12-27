// Run: deno test --allow-read supabase/functions/chart/test-detail-keep.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { keepDetails } from "./detail-keep.ts";

type Rgb = [number, number, number];
const W = 40, H = 40, S = 12; // 12 picture pixels a stitch
const WHITE: Rgb = [255, 255, 255], OLIVE: Rgb = [118, 112, 46], BLACK: Rgb = [20, 20, 20], ORANGE: Rgb = [235, 150, 35], GREY: Rgb = [190, 190, 190];

function picture(paint: (put: (x: number, y: number, c: Rgb) => void) => void) {
  const src = new Uint8Array(W * S * H * S * 3).fill(255);
  paint((x, y, c) => { if (x >= 0 && y >= 0 && x < W * S && y < H * S) src.set(c, (Math.floor(y) * W * S + Math.floor(x)) * 3); });
  return src;
}
const disc = (put: (x: number, y: number, c: Rgb) => void, cx: number, cy: number, r: number, c: Rgb) => {
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) put(x, y, c);
};
// The chart as the stitch-by-stitch vote would give it: each stitch the
// thread most of its patch is.
function vote(src: Uint8Array, pal: Rgb[]) {
  const g = new Uint16Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const n = new Array(pal.length).fill(0);
    for (let y = cy * S; y < cy * S + S; y++) for (let x = cx * S; x < cx * S + S; x++) {
      const o = (y * W * S + x) * 3;
      let b = 0, bd = Infinity;
      pal.forEach((p, i) => { const d = (src[o] - p[0]) ** 2 + (src[o + 1] - p[1]) ** 2 + (src[o + 2] - p[2]) ** 2; if (d < bd) { bd = d; b = i; } });
      n[b]++;
    }
    g[cy * W + cx] = n.indexOf(Math.max(...n));
  }
  return g;
}
const run = (src: Uint8Array, g: Uint16Array, pal: (Rgb | null)[], threadFor = (_: Rgb) => -1) =>
  keepDetails(src, W * S, H * S, g, W, H, W, H, 0, 0, pal, 0, {}, threadFor);

Deno.test("details: a line thinner than a stitch is drawn back one stitch wide and joined", () => {
  const pal: Rgb[] = [WHITE, BLACK];
  // A diagonal line a third of a stitch wide.
  const src = picture((put) => { for (let t = 0; t <= 1; t += 0.0005) for (let w = -2; w <= 2; w++) put(60 + t * 200 + w, 60 + t * 240, BLACK); });
  const g = vote(src, pal);
  assert(g.filter((v) => v === 1).length < 5, "the vote loses the line");
  const res = run(src, g, pal);
  assertEquals(res.lines, 1);
  const on = [...g.keys()].filter((i) => g[i] === 1);
  assert(on.length >= 18, `line stitches: ${on.length}`);
  // Joined at the sides, so it stitches as one line.
  const seen = new Set([on[0]]), st = [on[0]];
  while (st.length) { const c = st.pop()!; for (const n of [c - 1, c + 1, c - W, c + W]) if (g[n] === 1 && !seen.has(n)) { seen.add(n); st.push(n); } }
  assertEquals(seen.size, on.length);
});

Deno.test("details: a small part in a colour the chart has no thread for gets one", () => {
  const pal: (Rgb | null)[] = [WHITE, OLIVE];
  const src = picture((put) => {
    for (let y = 120; y < 360; y++) for (let x = 120; x < 360; x++) put(x, y, OLIVE);
    for (let y = 200; y < 222; y++) for (let x = 100; x < 120; x++) put(x, y, ORANGE);
  });
  const g = vote(src, [WHITE, OLIVE]);
  let asked: Rgb | null = null;
  const res = run(src, g, pal, (rgb) => { asked = rgb; pal[2] = ORANGE; return 2; });
  assert(asked, "a thread is asked for");
  assertEquals(res.accents, 1);
  assert(g.includes(2), "the light is stitched");
});

Deno.test("details: two parts the same in the picture are charted the same", () => {
  const pal: Rgb[] = [WHITE, BLACK, GREY];
  // Two wheels, a little over 14 stitches apart, so they fall differently
  // on the grid.
  const src = picture((put) => { for (const cx of [100, 100 + 14.4 * S]) { disc(put, cx, 200, 50, BLACK); disc(put, cx, 200, 26, GREY); } });
  const g = vote(src, pal);
  const block = (x0: number) => { const b: number[] = []; for (let y = 10; y < 24; y++) for (let x = x0; x < x0 + 14; x++) b.push(g[y * W + x]); return b.join(""); };
  const res = run(src, g, pal);
  assertEquals(res.repeats, 1);
  // The copy lands 14 stitches along.
  const a = [...g.keys()].filter((i) => g[i] && i % W < 20), xa = Math.min(...a.map((i) => i % W));
  assertEquals(block(xa - 1), block(xa + 13));
});

Deno.test("details: a stem charted two stitches wide is left as it is", () => {
  const pal: Rgb[] = [WHITE, OLIVE];
  const src = picture((put) => { for (let y = 60; y < 420; y++) for (let x = 236; x < 246; x++) put(x, y, OLIVE); });
  const g = vote(src, pal);
  // Two wide, as the line evening charts a stem that falls across two.
  for (let y = 5; y < 35; y++) { g[y * W + 19] = 1; g[y * W + 20] = 1; }
  const before = g.slice();
  run(src, g, pal);
  assertEquals([...g], [...before]);
});

Deno.test("details: an opening inside the design that the chart filled is opened again", () => {
  const pal: Rgb[] = [WHITE, OLIVE];
  // A ring: an olive disc with a white middle three stitches across.
  const src = picture((put) => { disc(put, 240, 240, 90, OLIVE); disc(put, 240, 240, 20, WHITE); });
  const g = vote(src, pal);
  const mid = 20 * W + 20;
  for (const c of [mid, mid - 1, mid - W, mid - W - 1]) g[c] = 1; // filled, as a hole fill would
  const res = run(src, g, pal);
  assert(res.openings >= 1, "nothing opened");
  assertEquals(g[mid - W - 1] === 0 || g[mid] === 0, true);
});

Deno.test("details: two parts that mirror each other are charted as mirror images", () => {
  const pal: Rgb[] = [WHITE, OLIVE, BLACK];
  // A bell-like shape either side of a stem, mirrored, and not centred on a
  // stitch, so the two sides fall on the grid differently.
  const cx = 240 + 5;
  const src = picture((put) => {
    for (let y = 120; y < 380; y++) for (let x = cx - 4; x < cx + 4; x++) put(x, y, OLIVE);
    for (let y = 150; y < 260; y++) {
      const reach = 30 + (y - 150) * 0.9;
      for (let d = 12; d < 12 + reach; d++) { put(cx + d, y, BLACK); put(cx - d, y, BLACK); }
    }
  });
  const g = vote(src, pal);
  const res = run(src, g, pal);
  assert(res.repeats >= 1, "no pair found");
  // Find the mirror line from the stem and compare the two sides.
  const stemCols = [...Array(W).keys()].filter((x) => g[25 * W + x] === 1);
  const S = stemCols[0] + stemCols[stemCols.length - 1];
  let diff = 0;
  for (let y = 10; y < 24; y++) for (let x = 0; x < W; x++) {
    const m = S - x;
    if (m < 0 || m >= W || x * 2 >= S) continue;
    if ((g[y * W + x] === 2) !== (g[y * W + m] === 2)) diff++;
  }
  assertEquals(diff, 0);
});
