// Drawing styles offered when generating a picture. The wording sent to the
// image model lives in supabase/functions/generate/art-styles.ts; ids match.
export type ArtStyleId =
  | "classic" | "preppy" | "botanical" | "whimsical" | "vintage"
  | "folk" | "ornate" | "popart" | "realistic";

// Only the house style for launch (Delaney, 9 Dec 2026). The other styles'
// wording is kept in supabase/functions/generate/art-styles.ts for later.
export const ART_STYLES: { id: ArtStyleId; label: string; hint: string }[] = [
  { id: "classic", label: "Lanaria", hint: "The house style." },
];

export function isArtStyle(v: unknown): v is ArtStyleId {
  return typeof v === "string" && ART_STYLES.some((s) => s.id === v);
}
