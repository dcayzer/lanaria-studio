// Run: deno run test-shape-fit.ts
import { fitShapes } from "./shape-fit.ts";
import { geometricClean } from "./geometric-clean.ts";
const ok = (c: boolean, m: string) => { if (!c) throw new Error(m); };
const W = 40, H = 40;
// Ragged 16x16 square: some edge stitches missing, some extra.
const g = new Uint16Array(W * H);
for (let y = 10; y < 26; y++) for (let x = 10; x < 26; x++) g[y * W + x] = 1;
g[10 * W + 15] = 0; g[17 * W + 25] = 0; g[9 * W + 20] = 1; g[18 * W + 26] = 1;
fitShapes(g, W, H);
let exact = true;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const want = x >= 10 && x < 26 && y >= 10 && y < 26 ? 1 : 0;
  if (g[y * W + x] !== want) exact = false;
}
if (!exact) { const bad: string[] = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const want = x >= 10 && x < 26 && y >= 10 && y < 26 ? 1 : 0; if (g[y * W + x] !== want) bad.push(`${x},${y}=${g[y*W+x]}`); } console.log(bad.join(" ")); }
ok(exact, "ragged square becomes an exact 16 x 16 square");
// Half-square triangle with a wobbly diagonal.
const t = new Uint16Array(W * H);
for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) if (x <= y) t[(y + 10) * W + (x + 10)] = 1;
t[(15 + 10) * W + (17 + 10)] = 1; t[(12 + 10) * W + (12 + 10)] = 0;
geometricClean(t, W, H); fitShapes(t, W, H);
let stair = true;
for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
  const want = x <= y ? 1 : 0;
  if (t[(y + 10) * W + (x + 10)] !== want) stair = false;
}
if (!stair) { const bad: string[] = []; for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) { const want = x <= y ? 1 : 0; if (t[(y + 10) * W + (x + 10)] !== want) bad.push(`${x},${y}=${t[(y+10)*W+x+10]}`); } console.log(bad.join(" ")); }
ok(stair, "half-square triangle gets an exact one-stitch staircase");
console.log("ok: squares come out square; triangles get exact diagonals");
