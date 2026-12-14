// The open alphabets with Delaney's hand fixes applied (open-font-fixes.ts):
// fixed letters replace the generated ones, and a moved baseline replaces the
// generated baseline; a taller box (room for letters moved up or down) replaces boxH. Import OPEN_FONTS from here, not from open-fonts.ts.
import { OPEN_FONTS as GENERATED } from "./open-fonts";
import { OPEN_FONT_FIXES } from "./open-font-fixes";

export const OPEN_FONTS = GENERATED.map((f) => {
  const fix = OPEN_FONT_FIXES[f.id];
  if (!fix) return f;
  return {
    ...f,
    baseline: typeof fix.baseline === "number" ? fix.baseline : f.baseline,
    boxH: typeof fix.boxH === "number" ? fix.boxH : f.boxH,
    glyphs: { ...f.glyphs, ...fix.glyphs },
  };
});
