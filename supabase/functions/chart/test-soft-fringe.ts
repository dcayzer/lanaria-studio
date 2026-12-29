// Deno test — no pale outline round a flat motif where the picture has only a
// soft edge (soft-fringe.ts).
// Run: deno test --allow-read supabase/functions/chart/test-soft-fringe.ts

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { clearSoftFringe } from "./soft-fringe.ts";

type Rgb = [number, number, number];
const WHITE: Rgb = [252, 252, 252], YELLOW: Rgb = [243, 214, 27], PALE: Rgb = [248, 242, 199], BROWN: Rgb = [193, 128, 82];
const PAL: Rgb[] = [WHITE, YELLOW, PALE, BROWN];
const S = 10; // picture pixels per stitch
const W = 20, H = 20;

/** A picture of a yellow disc on white, its edge blended over `soft` pixels,
 *  optionally drawn round with a ring of `ring` colour `ringWidth` pixels wide. */
function picture(soft: number, ring?: Rgb, ringWidth = 0): Uint8Array {
  const P = W * S, out = new Uint8Array(P * P * 3);
  const cx = P / 2, cy = P / 2, r = 6.3 * S;
  for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    let c: Rgb;
    if (ring && d > r && d <= r + ringWidth) c = ring;
    else {
      const t = Math.min(1, Math.max(0, (r + soft / 2 - d) / Math.max(1, soft)));
      c = [0, 1, 2].map((i) => Math.round(WHITE[i] + t * (YELLOW[i] - WHITE[i]))) as Rgb;
    }
    out.set(c, (y * P + x) * 3);
  }
  return out;
}

/** The chart as earlier steps leave it: the disc (1) ringed in thread `ringIdx`
 *  wherever a stitch straddles the edge, on the ground (0). */
function chartWithRing(ringIdx: number): Uint16Array {
  const g = new Uint16Array(W * H);
  const r = 6.3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x + 0.5 - W / 2, y + 0.5 - H / 2);
    g[y * W + x] = d < r - 0.5 ? 1 : d < r + 0.6 ? ringIdx : 0;
  }
  return g;
}
const count = (g: Uint16Array, v: number) => g.reduce((n, x) => n + (x === v ? 1 : 0), 0);

Deno.test("a pale ring that is only the motif's soft edge goes to the motif or the ground", () => {
  const src = picture(4);
  const g = chartWithRing(2);
  const before = count(g, 2);
  assert(before > 20);
  const usage: Record<string, number> = {};
  const r = clearSoftFringe(src, W * S, H * S, g, W, H, W, H, 0, 0, PAL, 0, usage, new Uint8Array(W * H));
  assertEquals(count(g, 2), 0);
  assertEquals(r.stitches, before);
  assert(r.toShape > 0 && r.toGround > 0);
});

Deno.test("a pale ring the picture draws, and a dark outline, are kept", () => {
  // A pale yellow ring drawn six pixels wide round the disc.
  const drawn = picture(1, PALE, 6);
  const g1 = chartWithRing(2), n1 = count(g1, 2);
  clearSoftFringe(drawn, W * S, H * S, g1, W, H, W, H, 0, 0, PAL, 0, {}, new Uint8Array(W * H));
  assert(count(g1, 2) >= n1 * 0.8);
  // A brown outline is no blend of yellow and white.
  const outlined = picture(1, BROWN, 3);
  const g2 = chartWithRing(3), n2 = count(g2, 3);
  clearSoftFringe(outlined, W * S, H * S, g2, W, H, W, H, 0, 0, PAL, 0, {}, new Uint8Array(W * H));
  assertEquals(count(g2, 3), n2);
});

Deno.test("a pale part of the motif with an inside of its own, and stitches kept on purpose, stay", () => {
  // The top half of the disc is pale yellow in the picture and on the chart.
  const P = W * S, src = picture(4);
  for (let y = 0; y < P / 2; y++) for (let x = 0; x < P; x++) {
    const p = (y * P + x) * 3;
    if (src[p + 2] < 240) src.set(PALE, p);
  }
  const g = chartWithRing(2);
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W; x++) if (g[y * W + x] === 1) g[y * W + x] = 2;
  // The colour is a real part of the picture, so its thread is left alone
  // everywhere, the lower half's soft-edge ring included.
  const n = count(g, 2);
  clearSoftFringe(src, P, P, g, W, H, W, H, 0, 0, PAL, 0, {}, new Uint8Array(W * H));
  assertEquals(count(g, 2), n);
  // Every ring stitch marked as placed on purpose is left.
  const g2 = chartWithRing(2), keep = new Uint8Array(W * H);
  for (let i = 0; i < keep.length; i++) if (g2[i] === 2) keep[i] = 1;
  const n2 = count(g2, 2);
  clearSoftFringe(picture(4), P, P, g2, W, H, W, H, 0, 0, PAL, 0, {}, keep);
  assertEquals(count(g2, 2), n2);
});

Deno.test("a deeper shade along the motif's edge (a shadow on the chest) stays", () => {
  const GOLD: Rgb = [228, 175, 50];
  const pal: Rgb[] = [WHITE, YELLOW, PALE, BROWN, GOLD];
  // The right third of the disc is gold in the picture and on the chart,
  // right up to its edge.
  const P = W * S, src = picture(4);
  for (let y = 0; y < P; y++) for (let x = Math.floor(P * 0.6); x < P; x++) {
    const p = (y * P + x) * 3, t = (252 - src[p + 2]) / (252 - 27);
    if (t > 0) src.set([0, 1, 2].map((i) => Math.round(WHITE[i] + t * (GOLD[i] - WHITE[i]))), p);
  }
  const g = chartWithRing(1);
  for (let y = 0; y < H; y++) for (let x = Math.floor(W * 0.6); x < W; x++) if (g[y * W + x] === 1) g[y * W + x] = 4;
  const n = count(g, 4);
  assert(n > 10);
  clearSoftFringe(src, P, P, g, W, H, W, H, 0, 0, pal, 0, {}, new Uint8Array(W * H));
  assertEquals(count(g, 4), n);
});

Deno.test("a stripe drawn in the picture beside the motif stays, even where it meets it", () => {
  // A mid-green stripe two stitches wide (a blend, by colour, of the white
  // ground and the dark green leaf beside it), drawn solid in the picture.
  const GREEN: Rgb = [141, 166, 117], DARK: Rgb = [97, 122, 82];
  const pal: Rgb[] = [WHITE, DARK, GREEN];
  const P = W * S, src = new Uint8Array(P * P * 3);
  for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
    const c = x >= 4 * S && x < 6 * S ? GREEN : x >= 6 * S && x < 10 * S && y >= 6 * S && y < 12 * S ? DARK : WHITE;
    src.set(c, (y * P + x) * 3);
  }
  const g = new Uint16Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = x >= 4 && x < 6 ? 2 : x >= 6 && x < 10 && y >= 6 && y < 12 ? 1 : 0;
  const n = count(g, 2);
  const r = clearSoftFringe(src, P, P, g, W, H, W, H, 0, 0, pal, 0, {}, new Uint8Array(W * H));
  assertEquals(count(g, 2), n);
  assertEquals(r.stitches, 0);
});
