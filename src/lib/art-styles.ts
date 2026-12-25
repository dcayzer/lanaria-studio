// Drawing styles offered when generating a picture. The wording sent to the
// image model lives in supabase/functions/generate/art-styles.ts; ids match.
export type ArtStyleId =
  | "classic" | "preppy" | "botanical" | "whimsical" | "vintage"
  | "folk" | "ornate" | "popart" | "realistic" | "heritage" | "pattern";

// Two styles for launch (Delaney, 13 Dec 2026), plus Pattern (15 Dec 2026): a
// motif repeated across the canvas (src/lib/repeat-pattern.ts).
// The two drawing styles: the simple graphic house
// style, and a traditional European painted style with fuller shading. The
// other styles' wording is kept in supabase/functions/generate/art-styles.ts.
export const ART_STYLES: { id: ArtStyleId; label: string; hint: string }[] = [
  {
    id: "classic",
    label: "Graphic",
    hint: "Simple, softly coloured illustration with clean outlines and flat colour. Fewer colours and little shading, so quicker and easier to stitch.",
  },
  {
    id: "heritage",
    label: "Heritage",
    hint: "Traditional European storybook painting: more lifelike, with gentle shading in a few clear tones. A richer result with a few more colours.",
  },
  {
    id: "pattern",
    label: "Pattern",
    hint: "A small motif repeated across the whole canvas, in the layout you choose. Every repeat matches stitch for stitch.",
  },
];

/** Styles whose pictures keep their shading when charted. */
export const SHADED_ART_STYLES: ReadonlySet<ArtStyleId> = new Set(["realistic", "heritage"]);

export function isArtStyle(v: unknown): v is ArtStyleId {
  return typeof v === "string" && ART_STYLES.some((s) => s.id === v);
}
