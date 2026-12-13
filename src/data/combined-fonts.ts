// Fonts offered as one case-sensitive alphabet, made by putting two of the
// hand-charted fonts together: capitals from one, lowercase from the other.
// The stitches are used exactly as charted; the only change is extra empty
// rows above and below so both halves share one baseline.
import { HAND_FONTS, type HandFont } from "./hand-charted-fonts";

// Letters corrected at Delaney's request when the fonts were combined.
// Mini Serif Lowercase "p": its bowl started a row lower than the other
// lowercase letters, so it looked short. The bowl now starts on the same row;
// the descender is unchanged.
const LOWER_FIXES: Record<string, Record<string, string[]>> = {
  "mini-serif-lower": {
    p: [
      "00000000", "00000000", "00000000", "00000000", "00000000",
      "01110000",
      "11001000",
      "01001000",
      "01001000",
      "01110000",
      "01000000",
      "01000000",
      "11100000",
      "00000000",
    ],
  },
};

function combine(id: string, label: string, upperId: string, lowerId: string): HandFont | null {
  const up = HAND_FONTS.find((f) => f.id === upperId);
  const lo = HAND_FONTS.find((f) => f.id === lowerId);
  if (!up || !lo) return null;
  const above = Math.max(up.baseline, lo.baseline);
  const below = Math.max(up.boxH - 1 - up.baseline, lo.boxH - 1 - lo.baseline);
  const boxH = above + 1 + below;
  const pad = (f: HandFont, rows: string[]): string[] => {
    const w = rows[0]?.length ?? 0;
    const blank = "0".repeat(w);
    const top = above - f.baseline;
    const bottom = boxH - top - rows.length;
    return [...Array(top).fill(blank), ...rows, ...Array(Math.max(0, bottom)).fill(blank)];
  };
  const glyphs: Record<string, string[]> = {};
  // Lowercase first, then capitals and digits from the capitals font, so the
  // figures match the capitals.
  for (const [k, rows] of Object.entries(lo.glyphs)) if (!(k >= "0" && k <= "9")) glyphs[k] = pad(lo, LOWER_FIXES[lowerId]?.[k] ?? rows);
  for (const [k, rows] of Object.entries(up.glyphs)) glyphs[k] = pad(up, rows);
  return {
    ...up,
    id,
    label,
    boxH,
    baseline: above,
    colours: up.colours === 2 || lo.colours === 2 ? 2 : 1,
    coverage: "A-Z, a-z, 0-9",
    missing: "",
    kernAfter: { ...(lo.kernAfter ?? {}), ...(up.kernAfter ?? {}) },
    glyphs,
  };
}

export const COMBINED_FONTS: HandFont[] = [
  combine("serif-mini-both", "Serif Mini", "serif-mini", "mini-serif-lower"),
].filter((f): f is HandFont => !!f);

/** Fonts now offered inside a combined font, so they leave the pickers. */
export const COMBINED_PART_IDS = new Set(["serif-mini", "mini-serif-lower"]);
