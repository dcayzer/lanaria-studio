// Drawing styles offered when generating a picture. The wording sent to the
// image model lives in supabase/functions/generate/art-styles.ts; ids match.
export type ArtStyleId =
  | "classic" | "preppy" | "botanical" | "whimsical" | "vintage"
  | "folk" | "ornate" | "popart" | "realistic" | "heritage" | "pattern" | "scene";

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
export const SHADED_ART_STYLES: ReadonlySet<ArtStyleId> = new Set(["realistic", "heritage", "scene"]);

/** Scenes have one look of their own, not a choice of style: a traditional
 *  hand-painted canvas, leaning heritage (Delaney, 31 Dec 2026). The wording
 *  is in supabase/functions/generate/art-styles.ts. */
export const SCENE_LOOK =
  "Painted like a traditional hand-painted canvas: a storybook scene in rich heritage colours that fills the whole canvas shape, with calm skies and fields and shading in natural patches.";

export function isArtStyle(v: unknown): v is ArtStyleId {
  return typeof v === "string" && (v === "scene" || ART_STYLES.some((s) => s.id === v));
}
