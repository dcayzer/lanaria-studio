// Tests for motif-sizes.ts. Run via: bun run src/lib/test-motif-sizes.ts
import { atSize, colourChanges, everySize, packCells, readPacked, sizeForCanvas, swapCodes, unpackCells, type SizeableMotif } from "./motif-sizes";
import { flipMotifCells } from "./lasso-transform";

const E = "__LAYER_TRANSPARENT__";
let passed = 0, failed = 0;
function t(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ok  ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}: ${(e as Error).message}`); }
}
function eq(a: unknown, b: unknown, what = "") {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what} got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
}
const fill = (w: number, h: number, f: (x: number, y: number) => string) =>
  Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => f(x, y)));
const of = (cells: string[][]) => ({ width: cells[0].length, height: cells.length, cells });
// A red motif with one blue corner, in three sizes.
const art = (n: number) => of(fill(n, n, (x, y) => (x < n / 3 && y < n / 3 ? "blue" : x === n - 1 && y === n - 1 ? E : "red")));
const pack = (n: number) => packCells(art(n).cells, E);
const placed = (): SizeableMotif => ({
  ...art(90), offset: { x: -10, y: -10 }, scale: 1, rotation: 0, size: "large",
  sizes: { small: pack(42), medium: pack(60), large: pack(90) },
});

t("a stored size comes back exactly as it was", () => {
  const a = art(42);
  eq(unpackCells(readPacked(JSON.parse(JSON.stringify(packCells(a.cells, E))))!, E), a);
});
t("a damaged size is skipped, not shown", () => {
  eq(readPacked(null), null);
  eq(readPacked({ codes: ["1"], rows: ["AA", "A"] }), null);
  eq(readPacked({ codes: ["1"], rows: ["AB"] }), null);
  eq(readPacked({ codes: ["1"], rows: [] }), null);
});
t("the canvas decides the size offered first", () => {
  const { sizes } = placed();
  eq(sizeForCanvas(sizes!, 112, 112), "large");
  eq(sizeForCanvas(sizes!, 70, 70), "medium");
  eq(sizeForCanvas(sizes!, 56, 56), "small");
  eq(sizeForCanvas(sizes!, 30, 30), "small", "smaller than every size:");
  eq(sizeForCanvas(sizes!, 112, 50), "small", "a wide, shallow canvas:");
});
t("changing size keeps the motif's centre", () => {
  const m = atSize(placed(), "small", E);
  eq([m.width, m.height, m.offset, m.size], [42, 42, { x: 14, y: 14 }, "small"]);
  eq(atSize(m, "large", E).offset, { x: -10, y: -10 });
});
t("a turned motif keeps its centre too", () => {
  const wide = (w: number, h: number) => of(fill(w, h, () => "red"));
  const m: SizeableMotif = { ...wide(90, 30), offset: { x: 0, y: 0 }, scale: 1, rotation: 90, size: "large", sizes: { small: packCells(wide(42, 14).cells, E), large: packCells(wide(90, 30).cells, E) } };
  eq(atSize(m, "small", E).offset, { x: 8, y: 24 });
});
t("a colour changed in one size is changed in all of them", () => {
  const p = placed();
  const green = { ...p, cells: p.cells.map((r) => r.map((c) => (c === "blue" ? "green" : c))) };
  const s = atSize(green, "small", E);
  eq(s.cells[0][0], "green"); eq(s.cells.flat().includes("blue"), false);
  eq(atSize(s, "medium", E).cells[0][0], "green");
});
t("a colour made background stays background", () => {
  const p = placed();
  const s = atSize({ ...p, cells: p.cells.map((r) => r.map((c) => (c === "blue" ? E : c))) }, "small", E);
  eq(s.cells[0][0], E);
});
t("a few stitches painted by hand do not recolour the other sizes, and are kept", () => {
  const p = placed();
  const cells = p.cells.map((r) => r.slice()); cells[50][50] = "gold"; cells[50][51] = "gold";
  const s = atSize({ ...p, cells }, "small", E);
  eq(s.cells.flat().includes("gold"), false);
  eq(atSize(s, "large", E).cells[50][50], "gold");
});
t("a flip is kept in every size", () => {
  const f = everySize(placed(), (c) => flipMotifCells(c, 0, "h"), E);
  eq(atSize(f, "small", E).cells[0][41], "blue"); eq(atSize(f, "small", E).cells[0][0], "red");
  eq(atSize(atSize(f, "small", E), "large", E).cells[0][89], "blue");
});
t("a motif with one size is left as it is", () => {
  const { sizes: _s, size: _z, ...one } = placed();
  eq(atSize(one, "small", E), one);
  eq(everySize(one, (c) => c.slice().reverse(), E).cells[0], one.cells[89]);
});
t("a motif re-threaded in another brand is re-threaded in every size", () => {
  const p = swapCodes(packCells([["red", E, "blue"]], E), (c) => c.toUpperCase());
  eq(unpackCells(p, E).cells, [["RED", E, "BLUE"]]);
});
t("colours are compared stitch by stitch, ignoring empties", () => {
  eq([...colourChanges([["a", "a", E]], [["b", "b", "c"]], E)], [["a", "b"]]);
});
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} failed`);
