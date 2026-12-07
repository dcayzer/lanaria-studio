// Background as "B".
//
// The plain area round a design is usually the stitcher's own choice, not part
// of the artwork. The chart engine finds that area and gives it its own key
// entry, shown with a bold "B", separate from every thread in the design: the
// subject's whites stay their own colours, and choosing a background colour
// recolours only the background.
//
// The entry is identified by its code so it survives every edit and layer
// pass, all of which work in codes:
//   "BG"          background, no colour chosen yet (shown in the suggested
//                 colour the engine found, so the preview still looks right)
//   "BG:<code>"   background, stitched in thread <code>
// Every place that needs a real thread code (shopping list, stash, PDF)
// asks threadCodeOf().

import type { ChartPaletteEntry } from "@/components/StitchChart";
import type { ThreadColor } from "@/data/threadPalettes";

export const BACKGROUND_CODE = "BG";
export const BACKGROUND_SYMBOL = "B";

export function isBackground(entry: { id: string } | null | undefined): boolean {
  return !!entry && (entry.id === BACKGROUND_CODE || entry.id.startsWith(`${BACKGROUND_CODE}:`));
}

/** True when the background still has no colour chosen. */
export function isBackgroundUnchosen(entry: { id: string } | null | undefined): boolean {
  return !!entry && entry.id === BACKGROUND_CODE;
}

/** The real thread code behind an entry; null for an unchosen background. */
export function threadCodeOf(entry: { id: string }): string | null {
  if (entry.id === BACKGROUND_CODE) return null;
  if (entry.id.startsWith(`${BACKGROUND_CODE}:`)) return entry.id.slice(BACKGROUND_CODE.length + 1);
  return entry.id;
}

/** Background entry stitched in `thread`. */
export function backgroundEntry(thread: ThreadColor): ChartPaletteEntry {
  return {
    id: `${BACKGROUND_CODE}:${thread.code}`,
    name: `Background: ${thread.name}`,
    family: "Background",
    hex: thread.hex,
  };
}

/** Background with no colour chosen, shown in `suggestedHex`. */
export function unchosenBackgroundEntry(suggestedHex: string): ChartPaletteEntry {
  return {
    id: BACKGROUND_CODE,
    name: "Background (your choice)",
    family: "Background",
    hex: suggestedHex,
  };
}

/** How a background entry is labelled in keys and lists. */
export function backgroundLabel(entry: ChartPaletteEntry): string {
  if (isBackgroundUnchosen(entry)) return "Background: choose a colour";
  return entry.name.startsWith("Background") ? entry.name : `Background: ${entry.name}`;
}

/** Symbols for chart colours. "B" is kept for the background alone. */
export const SYMBOL_POOL =
  "ACDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*+=?<>/\\|~○●□■△▲▽▼◇◆☆★";

/** Symbol for palette entry `idx`: "B" for the background, otherwise by position. */
export function symbolForEntry(entry: { id: string } | undefined, idx: number): string {
  if (isBackground(entry)) return BACKGROUND_SYMBOL;
  return SYMBOL_POOL[idx % SYMBOL_POOL.length];
}

/**
 * The stitches most likely to be the background, for the Background tool to
 * select on opening: the largest touching area of "B" stitches when the
 * chart has any (so the field inside a border, not the specks between its
 * motifs); otherwise the largest single-colour area (4-connected). With
 * `allowed`, only stitches marked 1 are considered (inside the border). Stitches outside the canvas shape
 * (`skip`) are never chosen. Returns flat cell indexes.
 */
export function suggestBackgroundCells(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  palette: { id: string }[],
  skip?: number,
  allowed?: Uint8Array | null,
): number[] {
  const n = width * height;
  let anyBg = false;
  const ok = (i: number) => pixels[i] !== skip && (!allowed || allowed[i] === 1);
  for (let i = 0; i < n && !anyBg; i++) anyBg = ok(i) && isBackground(palette[pixels[i]]);

  const label = new Int32Array(n).fill(-1);
  let best: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (label[s] !== -1 || !ok(s)) continue;
    if (anyBg && !isBackground(palette[pixels[s]])) continue;
    const colour = pixels[s];
    const region: number[] = [];
    label[s] = s;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      region.push(i);
      const x = i % width, y = (i / width) | 0;
      const near = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
      for (const j of near) {
        if (j >= 0 && label[j] === -1 && pixels[j] === colour && ok(j)) {
          label[j] = s;
          stack.push(j);
        }
      }
    }
    if (region.length > best.length) best = region;
  }
  return best;
}
