// The Background tool's fill goes under the design, opens a motif's own gaps
// when asked, and is found whole again afterwards. Run: bun run src/lib/test-background-apply.ts
import { blockedStitches, currentBackground, fillBackground, hideBargelloUnder, openMotif, packArea, restoreBargelloUnder, unpackArea } from "./background-apply";
import { applyLayersToChart, chartToCodeGrid } from "./chart-layer-compositor";
import { expandRLE, type ChartData, type FillSpec } from "./chart-data";
import { makeLayer, rotateCells, type Layer } from "./layer-model";
import { shrinkMotif } from "./motif-library";
import type { ThreadColor } from "@/data/threadPalettes";

const S = "__none__", W = 40, H = 30;
const ok = (b: boolean, m: string) => { if (!b) { console.error("FAIL: " + m); process.exit(1); } };
const T = (code: string, hex: string) => ({ code, hex, name: code, family: "x" }) as unknown as ThreadColor;
const threads = [T("a", "#AA0000"), T("b", "#DD9999"), T("c", "#FFEEEE"), T("w", "#FCFCFC"), T("d", "#333333")];
const blank = (): ChartData => ({
  width: W, height: H, pixelsRLE: [[0, W * H]],
  palette: [{ id: "BG", name: "Background", family: "", hex: "#F7F4ED", count: W * H, symbol: "B" }],
}) as unknown as ChartData;
// A ring with a white middle: the gap between a duck's legs.
const ring = Array.from({ length: 10 }, (_, r) => Array.from({ length: 12 }, (_, c) => (r < 2 || r > 7 || c < 3 || c > 8 ? "d" : "w")));
const motif = (cells: string[][], x = 14, y = 10): Layer => makeLayer({ id: "placed-1", kind: "motif", cells, offset: { x, y }, scale: 1 });
const show = (base: ChartData, layers: Layer[]) => applyLayersToChart(base, layers, threads, S);

const fills: FillSpec[] = [
  { type: "solid", colours: [threads[0]] },
  { type: "stripes", colours: threads.slice(0, 2), stripeWidth: 4, orientation: "vertical" },
  { type: "bargello", colours: threads.slice(0, 3), patternId: "flame", scale: 1 },
  ...(["gingham", "plaid", "houndstooth", "polka-dot", "mini-heart", "mini-flower"] as const).map((pattern) => ({ type: "pattern", colours: threads.slice(0, 3), pattern, size: 2 }) as unknown as FillSpec),
];
const layers = [motif(ring)];
const seen = new Set<number>();
chartToCodeGrid(show(blank(), layers)).forEach((r, y) => r.forEach((c, x) => { if (c === "BG") seen.add(y * W + x); }));
for (const fill of fills) {
  const name = fill.type === "pattern" ? fill.pattern : fill.type;
  const { base, open } = fillBackground(blank(), layers, S, seen, fill);
  ok(open.size === 0, name + ": the motif is left alone");
  ok(chartToCodeGrid(base).every((r) => r.every((c) => c !== "BG")), name + ": hidden stitches filled too");
  const shown = show(base, layers);
  ok(chartToCodeGrid(shown)[11][15] === "d", name + ": the motif still shows");
  const again = currentBackground(base, shown, layers, S);
  ok(!!again && again.cells.size === seen.size && [...seen].every((i) => again.cells.has(i)), `${name}: found whole again (${again?.cells.size} of ${seen.size})`);
  // A second style replaces it completely.
  const two = fillBackground(base, layers, S, again!.cells, { type: "solid", colours: [threads[4]] });
  ok(chartToCodeGrid(two.base).every((r) => r.every((c) => c === "d")), name + ": replaced, above and below");
  // Applying the same again changes nothing that shows.
  const same = show(fillBackground(base, layers, S, again!.cells, base.backgroundFill!).base, layers);
  ok(JSON.stringify(chartToCodeGrid(same)) === JSON.stringify(chartToCodeGrid(shown)), name + ": steady when applied twice");
  // Before its area was kept (older charts), it is still found.
  const older = currentBackground({ ...base, backgroundArea: undefined }, shown, layers, S);
  ok(!!older && older.cells.size >= seen.size * 0.98, `${name}: found on an older chart (${older?.cells.size} of ${seen.size})`);
}
// The white gap inside the motif, chosen: it opens, and the fill shows there.
{
  const gap: number[] = [];
  ring.forEach((r, y) => r.forEach((c, x) => { if (c === "w") gap.push((y + 10) * W + x + 14); }));
  const { base, open } = fillBackground(blank(), layers, S, new Set([...seen, ...gap]), fills[0]);
  const holes = open.get("placed-1")!;
  ok(holes.size === gap.length, "every gap stitch opened");
  const now = show(base, [motif(openMotif(ring, holes, 0, 1, S))]);
  ok(chartToCodeGrid(now).flat().every((c) => c === "a" || c === "d"), "the fill shows through the gap");
}
// Turned or shrunk, the right stitches open.
for (const deg of [0, 90, 180, 270] as const) for (const k of [1, 2]) {
  const own = ring.map((r, y) => r.map((c, x) => (y === 2 && x === 3 ? "d" : c)));
  const drawn = rotateCells(shrinkMotif(own, k, S), deg);
  const holes = new Set<string>();
  drawn.forEach((r, y) => r.forEach((c, x) => { if (c === "w") holes.add(`${y}:${x}`); }));
  const after = rotateCells(shrinkMotif(openMotif(own, holes, deg, k, S), k, S), deg);
  ok(after.every((r, y) => r.every((c, x) => c === (holes.has(`${y}:${x}`) ? S : drawn[y][x]))), `opened right at ${deg} degrees, shrunk ${k}`);
}
// The border and lettering are never filled.
{
  const text: Layer = { ...motif([["d", "d"]], 2, 2), id: "text" } as Layer;
  const b = blockedStitches([text], W, H, S);
  ok(b.reduce((a, v) => a + v, 0) === 2 && b[2 * W + 2] === 1, "lettering blocked");
  const r = fillBackground(blank(), [text], S, new Set([2 * W + 2, 5]), fills[0]);
  ok(r.open.size === 0, "lettering never opened");
}
// Bargello's upright stitches stop at the design and come back if it moves.
{
  const { base } = fillBackground(blank(), layers, S, seen, fills[2]);
  const hid = new Uint8Array(W * H); hid.fill(1, 400, 420);
  const gone = hideBargelloUnder(base.stitchLayer, hid, W, H);
  ok(JSON.stringify(gone) !== JSON.stringify(base.stitchLayer), "hidden");
  const back = restoreBargelloUnder(gone, base.stitchLayer, hid, W, H)!;
  const dec = (l: typeof back) => Array.from(expandRLE(l.rle, W * H), (v) => (v ? l.kinds[v - 1] : "")).join();
  ok(dec(back) === dec(base.stitchLayer!), "restored");
}
ok([...unpackArea(packArea(new Set([0, 5, W * H - 1]), W * H), W * H)!].join() === [0, 5, W * H - 1].join(), "area kept");
console.log("ok: fills go under the design, gaps open, backgrounds found again");
