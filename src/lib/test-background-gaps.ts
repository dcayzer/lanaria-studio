// Run: bun run src/lib/test-background-gaps.ts
import assert from "node:assert/strict";
import { suggestBackgroundCells } from "./background";
import { circledArea, findGaps, snapToGap, type GapGrid } from "./background-gaps";

const IDS: Record<string, { id: string; hex: string }> = {
  ".": { id: "BG", hex: "#FCFCFC" },
  "#": { id: "998", hex: "#2F3136" },
  "w": { id: "871", hex: "#EBE5DF" }, // a gap charted in a pale thread
  "n": { id: "852", hex: "#22304F" },
  "o": { id: "991b", hex: "#FCFCFC" },
  "r": { id: "BG:501", hex: "#C02020" }, // background given its own colour
  "x": { id: "__ns", hex: "#000000" },
};
function grid(rows: string[], extra: Partial<GapGrid> = {}): GapGrid {
  const keys = Object.keys(IDS);
  return {
    pixels: rows.join("").split("").map((c) => keys.indexOf(c)),
    width: rows[0].length, height: rows.length, palette: keys.map((k) => IDS[k]), skip: keys.indexOf("x"), ...extra,
  };
}
const main = (g: GapGrid) => suggestBackgroundCells(g.pixels, g.width, g.height, g.palette, g.skip, g.allowed);
const at = (g: GapGrid, x: number, y: number) => y * g.width + x;
const box = (g: GapGrid, x0: number, y0: number, x1: number, y1: number) => {
  const s = new Set<number>();
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) s.add(at(g, x, y));
  return s;
};

// An animal standing on ground: one gap of 6, one of 1, one in a pale thread.
const dog = grid([
  "................",
  "..############..",
  "..###.########..",
  "..##..##ww##.#..",
  "..##..##ww####..",
  "..##.###ww####..",
  "..############..",
  "................",
]);
{
  const f = findGaps(dog, main(dog));
  assert.equal(f.known, true);
  assert.deepEqual(f.gaps.map((p) => p.length), [6]);
  assert.deepEqual(f.specks.map((p) => p.length), [1]);
}
// Inside a border, the spaces in the border's own pattern are not gaps.
{
  const g = grid([
    "..............",
    ".############.",
    ".#....##....#.",
    ".############.",
    ".#..........#.",
    ".#..######..#.",
    ".#..#....#..#.",
    ".#..######..#.",
    ".#..........#.",
    ".############.",
    "..............",
  ]);
  const field: number[] = [];
  for (const y of [4, 5, 6, 7, 8]) for (let x = 2; x < 12; x++)
    if (!(y >= 5 && y <= 7 && x >= 4 && x <= 9)) field.push(at(g, x, y));
  const f = findGaps(g, field);
  assert.deepEqual(f.gaps, [[5, 6, 7, 8].map((x) => at(g, x, 6))]);
}
// A gap the stitcher gave its own background colour is left out; one still
// unchosen is taken even when the main background has a colour.
{
  const g = grid(["rrrrrrrrrrrr", "r####r#####r", "r#..#r#nn##r", "r#..#r#nn##r", "r####r#####r", "rrrrrrrrrrrr"]);
  const m = g.pixels as number[];
  const mainCells = m.map((p, i) => (p === 5 ? i : -1)).filter((i) => i >= 0);
  assert.equal(findGaps(g, mainCells).gaps.length, 1);
  const g2 = grid(["............", ".####.#####.", ".#rr#.#..##.", ".#rr#.#..##.", ".####.#####.", "............"]);
  assert.deepEqual(findGaps(g2, main(g2)).gaps.map((p) => p.length), [4]);
}
// With no "B" in the chart the same-thread pieces are only offered.
{
  const g = grid(["nnnnnnnn", "n######n", "n#nnnn#n", "n######n", "nnnnnnnn"]);
  const f = findGaps(g, main(g));
  assert.equal(f.known, false);
  assert.equal(f.gaps.length, 1);
}
// Taps: beside a gap means the gap; zoomed in, exactly the stitch tapped.
{
  const size = (seed: number) => dog.pixels[seed];
  assert.equal(size(snapToGap(dog, at(dog, 3, 4), 3)), 0, "outline beside a gap");
  assert.equal(snapToGap(dog, at(dog, 3, 4), 0.6), at(dog, 3, 4), "zoomed in");
  assert.equal(size(snapToGap(dog, at(dog, 7, 4), 1)), 2, "outline beside a pale gap");
  assert.equal(snapToGap(dog, at(dog, 5, 4), 3), at(dog, 5, 4), "already on it");
  const far = at(dog, 15, 0);
  assert.equal(snapToGap(dog, far, 2), far, "open background");
}
// A large gap under a big animal still counts, and beats a stray spot nearer.
{
  const rows = Array.from({ length: 40 }, (_, y) => Array.from({ length: 40 }, (_, x) =>
    x === 19 && y === 20 ? "." : x >= 20 && x < 30 && y >= 15 && y < 25 ? "." : x >= 5 && x < 35 && y >= 8 && y < 32 ? "#" : ".").join(""));
  rows[20] = rows[20].slice(0, 17) + "." + "##" + rows[20].slice(20);
  const g = grid(rows);
  const s = snapToGap(g, at(g, 18, 20), 4);
  assert.ok(s % 40 >= 20 && s % 40 < 30, "the gap, not the spot");
}
// Loops.
{
  const m = new Set(main(dog));
  const a = circledArea(dog, box(dog, 2, 2, 7, 6), m)!;
  assert.equal(a.add, true);
  assert.equal(a.cells.length, 6, "the gap, not the legs");
  const again = circledArea(dog, box(dog, 2, 2, 7, 6), new Set([...m, ...a.cells]))!;
  assert.equal(again.add, false, "a second loop lets it go");
  assert.equal(again.cells.length, 6);
  const pale = circledArea(dog, box(dog, 7, 2, 10, 6), m)!;
  assert.equal(pale.add, true);
  assert.equal(pale.cells.length, 6, "a gap charted in a pale thread");
  // Running over the open background does not change it.
  const sloppy = circledArea(dog, box(dog, 0, 1, 7, 7), m)!;
  assert.equal(sloppy.cells.length, 6);
  assert.ok(sloppy.cells.every((i) => !m.has(i)));
  // A loop on open background: that part of it.
  const part = circledArea(dog, box(dog, 0, 0, 6, 0), m)!;
  assert.equal(part.add, false);
  assert.equal(part.cells.length, 7);
  // A gap in quite another colour.
  const n = grid(["..........", ".########.", ".##nnnn##.", ".##nnnn##.", ".########.", ".........."]);
  assert.equal(circledArea(n, box(n, 2, 1, 7, 4), new Set(main(n)))!.cells.length, 8);
  assert.equal(circledArea(dog, new Set(), m), null);
}
// Lettering and borders are never taken, and wall a gap in.
{
  const g = grid(["........", "........", "........", "........", "........", "........"]);
  const blocked = new Uint8Array(48);
  for (const i of box(g, 2, 1, 5, 4)) blocked[i] = 1;
  for (const i of box(g, 3, 2, 4, 3)) blocked[i] = 0;
  const got = circledArea({ ...g, blocked }, box(g, 2, 1, 5, 4), new Set())!;
  assert.equal(got.cells.length, 4);
}
// White wool shut inside the design is offered, apart from the sure gaps.
{
  const g = grid(["............", ".##########.", ".#oooo#..##.", ".#oooo#..##.", ".##########.", "............"]);
  const f = findGaps(g, main(g));
  assert.deepEqual(f.pale.map((p) => p.length), [8]);
  assert.deepEqual(f.gaps.map((p) => p.length), [4]);
}
console.log("ok: gaps found, taps snapped, loops read");
