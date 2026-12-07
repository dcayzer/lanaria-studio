// Drawing styles offered when generating a picture. The wording sent to the
// image model lives in supabase/functions/generate/art-styles.ts; ids match.
export type ArtStyleId =
  | "classic" | "preppy" | "botanical" | "whimsical" | "vintage"
  | "folk" | "ornate" | "popart" | "realistic";

export const ART_STYLES: { id: ArtStyleId; label: string; hint: string }[] = [
  { id: "classic", label: "Classic", hint: "Clean, flat colour. Charts most crisply." },
  { id: "preppy", label: "Preppy", hint: "Bright, bold and graphic: hot pink, kelly green, cobalt." },
  { id: "botanical", label: "Botanical", hint: "Like a botanical illustration plate." },
  { id: "whimsical", label: "Whimsical", hint: "Charming storybook illustration." },
  { id: "vintage", label: "Vintage", hint: "Early 20th-century lithograph, soft muted colours." },
  { id: "folk", label: "Folk", hint: "Stylised shapes and rich traditional colours." },
  { id: "ornate", label: "Ornate", hint: "Scrolling heritage detail, jewel tones and gold." },
  { id: "popart", label: "Pop art", hint: "Bold outlines and bright primary colours." },
  { id: "realistic", label: "Realistic", hint: "Lifelike painting. Uses more thread colours." },
];

export function isArtStyle(v: unknown): v is ArtStyleId {
  return typeof v === "string" && ART_STYLES.some((s) => s.id === v);
}
