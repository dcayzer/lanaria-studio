// Run: deno run test-geometric-clean.ts
import { geometricClean } from "./geometric-clean.ts";
const W = 30, H = 30;
const g = new Uint16Array(W * H); // colour 0 background
for (let y = 5; y < 20; y++) for (let x = 5; x < 20; x++) g[y * W + x] = 1; // red square
g[10 * W + 10] = 2; g[12 * W + 14] = 2; g[11 * W + 14] = 2; // specks inside
g[4 * W + 9] = 1; // bump on top edge
for (let x = 5; x < 20; x++) g[20 * W + x] = 3; // one-stitch fringe under the square
geometricClean(g, W, H);
const at = (x: number, y: number) => g[y * W + x];
const ok = (c: boolean, m: string) => { if (!c) throw new Error(m); };
ok(at(10, 10) === 1 && at(14, 12) === 1, "specks cleared");
ok(at(9, 4) === 0, "bump removed");
ok(at(5, 5) === 1 && at(19, 19) === 1, "square corners kept");
ok(at(10, 20) !== 3, "fringe removed");
let edge = true;
for (let x = 5; x < 20; x++) if (at(x, 5) !== 1 || at(x, 4) !== 0) edge = false;
ok(edge, "top edge straight");
console.log("ok: specks, bumps and fringes removed; corners and straight edges kept");
