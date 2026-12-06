// Run: bun run src/lib/test-progress-sync.ts
import { mergeProgress, gridsEqual, encodeGrid, decodeGrid, loadedGrid } from "./progress-sync";
import { makeProgressGrid, type ProgressGrid } from "./progress-tracking";

let failed = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "  ok" : "FAIL"}  ${name}`);
  if (!ok) failed++;
}
const g = (rows: string[]): ProgressGrid => rows.map((r) => [...r].map((c) => c === "x"));

// Phone and tablet both start from the same saved grid.
const base = g(["x...", "...."]);
const phone = g(["xx..", "...."]); // phone marks (1,0)
const tablet = g(["....", "...x"]); // tablet un-marks (0,0), marks (3,1)
// Tablet saved first, so the server holds the tablet's grid; the phone merges.
const merged = mergeProgress(base, phone, tablet);
check("both devices' marks kept", gridsEqual(merged, g([".x..", "...x"])));
check("un-mark on the other device kept", merged[0][0] === false);
check("no remote: local unchanged", mergeProgress(base, phone, null) === phone);
check("resized chart: local wins", mergeProgress(base, phone, makeProgressGrid(3, 3)) === phone);
check("no local changes: takes remote", gridsEqual(mergeProgress(base, base, tablet), tablet));
check("same both sides: returns local", mergeProgress(base, phone, phone) === phone);
check("round trip", gridsEqual(decodeGrid(encodeGrid(merged)), merged));
check("bad data decodes to null", decodeGrid("nonsense") === null);
check("loaded grid of wrong size is replaced", loadedGrid(encodeGrid(phone), 5, 5).mismatch);
console.log(failed ? `${failed} failed` : "all passed");
if (failed) process.exit(1);
