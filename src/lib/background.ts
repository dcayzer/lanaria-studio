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
