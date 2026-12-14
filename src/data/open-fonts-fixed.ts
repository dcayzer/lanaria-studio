// The open alphabets with Delaney's hand fixes applied (open-font-fixes.ts):
// fixed letters replace the generated ones, and a moved baseline replaces the
// generated baseline. Import OPEN_FONTS from here, not from open-fonts.ts.
import { OPEN_FONTS as GENERATED } from "./open-fonts";
import { OPEN_FONT_FIXES } from "./open-font-fixes";

export const OPEN_FONTS = GENERATED.map((f) => {
  const fix = OPEN_FONT_FIXES[f.id];
  if (!fix) return f;
  return {
    ...f,
    baseline: typeof fix.baseline === "number" ? fix.baseline : f.baseline,
    glyphs: { ...f.glyphs, ...fix.glyphs },
  };
});
